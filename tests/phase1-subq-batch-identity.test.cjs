'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { loadTsModule } = require('./helpers/ts-loader.cjs')
const { mcpOffer } = require('./helpers/fake-torob-mcp.cjs')

const { DEFAULT_PROFILE_CONFIG } = loadTsModule('src/lib/pricing/types.ts')
const { parseMatchTargetTitle } = loadTsModule('src/lib/pricing/match/parse.ts')
const { evaluateTorobCandidate } = loadTsModule('src/lib/pricing/matcher.ts')
const { evaluateSubqBatchPanelIdentity, enrichSupervisorWithSubqApi } = loadTsModule('src/lib/pricing/systemone-supervisor.ts')
const { resolveTorobSource } = loadTsModule('src/lib/sources/torob-discovery.ts')
const engine = loadTsModule('src/lib/pricing/engine.ts')

const now = new Date('2026-12-09T15:00:00Z')
const target = 'ریموت بلوتوثی 315 بنزی 5 دکمه HSP'
const exact = 'ماژول ریموت‌تگ بتا مدل RTG-A12 ۱۲ ولت'
const subq = {
  enabled: true, mode: 'hybrid_subq_and_local', apiKey: 'phase1-fixture-key',
  baseUrl: 'https://phase1-subq.invalid/v1', model: 'subq-snap-preview',
  rejectBelowPct: 45, approveAbovePct: 80,
}
const endpoint = `${subq.baseUrl}/systemone`
const gray = (prk, word = 'لوکس') => listing(prk, `${target} ${word}`)

function setEnv(t, name, value) {
  const previous = process.env[name]
  process.env[name] = value
  t.after(() => {
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  })
}

function listing(prk, title, sellerTitles = [title], extra = {}) {
  const offers = sellerTitles.map((listingTitle, index) => ({
    shopName: `${prk}-seller-${index}`, shopId: `${prk}-seller-${index}`, shopScore: 4.7,
    price: 589000 + index * 1000, inStock: true, sellerType: 'online', lastChangedAt: now, listingTitle,
  }))
  return {
    prk, titleFa: title, titleEn: null, titleEvidence: { fields: ['name1'], parsed: true }, specs: [],
    offers, sellerRows: offers.length, totalSellerCount: offers.length, inPersonSellerCount: 0, onlineOfferCount: offers.length,
    ...extra,
  }
}

function discover(cards, overrides = {}) {
  const byPrk = new Map(cards.map((card) => [card.prk, card]))
  return resolveTorobSource({
    productName: target, now, via: 'phase1-fixture', anchorPriceToman: 450000,
    matchConfig: { subqIdentityConfig: subq },
    search: async () => ({ data: { results: cards.map((card) => ({
      prk: card.prk, name1: card.searchTitle ?? card.titleFa, shop_count: card.sellerRows, price_toman: 589000,
    })) } }),
    details: async ({ prk }) => ({ data: byPrk.get(prk), origin: 'torob_mcp' }),
    priceTrend: async () => null,
    ...overrides,
  })
}

function mockSubq(t, reply = (request) => votes(request, () => 0.99)) {
  return t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), endpoint)
    assert.equal(init.method, 'POST')
    assert.equal(init.headers.Authorization, `Bearer ${subq.apiKey}`)
    return reply(JSON.parse(init.body), init)
  })
}

function panelBlocks(request) {
  const [, ...lines] = request.state.split('\n')
  return lines.map((line, index) => {
    assert.ok(line.startsWith(`[P${index}] `), line)
    return JSON.parse(line.slice(line.indexOf(' ') + 1))
  })
}

function votes(request, score) {
  const panels = panelBlocks(request)
  return Response.json({ answers: Object.fromEntries(Object.keys(request.questions).reverse().map((key) => [
    key, { type: 'noul', noul: score(panels[Number(key.slice('panel_'.length))]) },
  ])) })
}

const panel = (source, prk) => source.torob.panelEvidence.find((entry) => entry.prk === prk)
const pricingContext = (overrides = {}) => ({
  productId: 1, productName: target, now, costPrice: 450000, config: DEFAULT_PROFILE_CONFIG, ...overrides,
})
const legacySupervisor = { ...DEFAULT_PROFILE_CONFIG.supervisor, ...subq }

function assertBatchTimelineStep(result, trace, level) {
  const steps = result.steps.filter(({ step }) => step === 'subq_identity_review')
  assert.equal(steps.length, 1)
  assert.equal(steps[0].level, level)
  assert.ok(steps[0].message.startsWith(trace.reason))
  assert.deepEqual(steps[0].data, {
    status: trace.status, reason: trace.reason, evaluatedCount: trace.evaluatedCount,
    confirmedCount: trace.confirmedPrks.length, downgradedCount: trace.downgradedPrks.length, latencyMs: trace.latencyMs,
  })
}

test('one SubQ request resolves five ranked panels and merges compatible sellers before pricing', async (t) => {
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '1')
  const legacyAi = loadTsModule('src/lib/ai/client.ts')
  t.mock.method(legacyAi, 'aiEnabled', async () => true)
  const verify = t.mock.method(legacyAi, 'verifyTorobMatchesWithAI', async () => null)
  const cards = [
    gray('gray-luxury'),
    listing('top', target, [target, target, `${target} تکی`], {
      specs: [{ key: 'فرکانس کاری', value: '۳۱۵' }, { key: 'تعداد دکمه', value: '۵' }],
    }),
    gray('gray-marketing', 'شیک'),
    listing('other-a', 'ریموت 5 دکمه بلوتوثی بنزی HSP 315'),
    listing('other-b', 'ریموت بلوتوثی بنزی 315 HSP پنج دکمه'),
  ]
  const scores = new Map(cards.map(({ titleFa }, index) => [titleFa, (92 + index) / 100]))
  const fetch = mockSubq(t, (request) => votes(request, ({ TitleFa }) => scores.get(TitleFa)))
  const source = await discover(cards, {
    matchConfig: { subqIdentityConfig: subq, subqSupervisor: legacySupervisor, aiIdentityEnabled: true },
  })

  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(verify.mock.callCount(), 0)
  assert.equal(source.torob.status, 'MATCH_CONFIRMED', source.torob.reason)
  assert.equal(source.prk, 'top')
  assert.deepEqual(new Set(source.meta.mergedPanelPrks), new Set(cards.map(({ prk }) => prk)))
  assert.equal(source.offers.filter((offer) => offer.torobIdentity.status === 'MATCH_CONFIRMED').length, 7)
  const request = JSON.parse(fetch.mock.calls[0].arguments[1].body)
  assert.deepEqual(Object.keys(request.questions), ['panel_0', 'panel_1', 'panel_2', 'panel_3', 'panel_4'])
  assert.equal(panelBlocks(request)[0].TitleFa, target)
  assert.deepEqual(panelBlocks(request)[0].SellerTitles, [target, `${target} تکی`])
  assert.deepEqual(panelBlocks(request)[0].Specs.buttons, ['5'])
  assert.ok(!/priceToman|costPrice|margin|supplierQuotes|gray-marketing/i.test(JSON.stringify(request)))
  for (const [index, question] of Object.values(request.questions).entries()) {
    assert.equal(question.type, 'noul')
    assert.ok(question.instructions.includes(`[P${index}]`))
  }
  for (const { prk, titleFa } of cards) {
    const evidence = panel(source, prk)
    assert.equal(evidence.identityStatus, 'MATCH_CONFIRMED')
    assert.equal(evidence.subqNoul, scores.get(titleFa))
    assert.equal(evidence.subqScorePct, Math.round(scores.get(titleFa) * 100))
  }
  assert.ok(panel(source, 'gray-luxury').localScore < subq.approveAbovePct)
  const trace = source.torob.subqBatchIdentity
  assert.equal(trace.status, 'ok')
  assert.match(trace.reason, /داوری دسته‌ای.*انجام شد/)
  assert.equal(trace.evaluatedCount, 5)
  assert.deepEqual(new Set(trace.confirmedPrks), new Set(source.meta.mergedPanelPrks))
  assert.deepEqual(trace.downgradedPrks, [])
  assert.equal(trace.primarySubqNoul, scores.get(target))
  assert.ok(trace.latencyMs >= 0)

  const result = engine.runPricingPipeline(source, pricingContext())
  assertBatchTimelineStep(result, trace, 'info')
  assert.equal(result.offersUsed, 7)
  assert.equal(result.supervisor.gates.identity_match.subqScorePct, 93)
  assert.equal(result.supervisor.apiStatus, 'ok')
  assert.equal(await enrichSupervisorWithSubqApi(result.supervisor, legacySupervisor), result.supervisor)
  assert.equal(fetch.mock.callCount(), 1)
})

test('the batch evaluator sends only sanitized catalog evidence and caps the ranked input at eight', async (t) => {
  const cost = 7654321
  const floor = 8765431
  const quote = 9876541
  const fetch = mockSubq(t)
  const name = `${exact} ۷٬۶۵۴٬۳۲۱ ${subq.apiKey}`
  const result = await evaluateSubqBatchPanelIdentity({
    ...subq, productName: name, sku: 'RTG-A12', category: 'Access control', targetTitle: parseMatchTargetTitle(exact, {}),
    confidentialNumbers: [cost, floor, quote], costPrice: cost, hardFloorPrice: floor, minMarginPct: 27, supplierQuotes: ['PRIVATE_QUOTE'],
    panels: Array.from({ length: 10 }, (_, i) => ({
      prk: `unsafe-key-${i}`, titleFa: exact, titleEn: 'BETA RTG-A12', priceToman: cost, hardFloorPrice: floor,
      parsed: { ...parseMatchTargetTitle(exact, {}), attrs: { volt: [12], costPrice: [cost], power: [25] } },
      sellerTitles: ['supplierQuotes PRIVATE_QUOTE', `${exact} \u0000\u202e https://private.invalid ${floor}`,
        `${exact} \u0000\u202e https://private.invalid ${floor}`, `${exact} ۹۸٬۷۶۵٬۴۱۰`, 'unused seller sample'],
    })),
  })
  assert.equal(result.status, 'ok')
  assert.equal(result.evaluatedCount, 8)
  assert.equal(fetch.mock.callCount(), 1)
  const body = fetch.mock.calls[0].arguments[1].body
  for (const value of [cost, floor, quote, '۷٬۶۵۴٬۳۲۱', '۹۸٬۷۶۵٬۴۱۰', 'private.invalid', subq.apiKey, 'PRIVATE_QUOTE', 'unsafe-key', 'unused seller sample']) {
    assert.ok(!body.includes(String(value)), `unexpected catalog disclosure: ${value}`)
  }
  assert.doesNotMatch(body, /costPrice|hardFloorPrice|minMarginPct|supplierQuotes|priceToman|\u202e|\\u0000/i)
  const request = JSON.parse(body)
  const [targetBlock] = request.state.split('\n')
  const targetFields = JSON.parse(targetBlock.slice('TargetProduct: '.length))
  assert.equal(request.model, subq.model)
  assert.equal(targetFields.SKU, 'RTG-A12')
  assert.equal(targetFields.Category, 'Access control')
  assert.deepEqual(targetFields.Specs.volt, ['12'])
  assert.deepEqual(panelBlocks(request)[0].Specs, { power: ['25'], volt: ['12'] })
  assert.equal(panelBlocks(request)[0].SellerTitles.length, 2)
  assert.deepEqual(Object.keys(result.scoresByPrk), Array.from({ length: 8 }, (_, i) => `unsafe-key-${i}`))
})

test('hard conflicts found in search or hydrated details stay outside the batch', async (t) => {
  const fetch = mockSubq(t)
  const productName = target.replace('بنزی', 'طرح بنزی')
  const wrongFrequency = listing('frequency', productName.replace('315', '433'))
  const wrongButtons = listing('buttons', productName.replace('5 دکمه', '4 دکمه'), [productName], { searchTitle: productName })
  const accessory = listing('accessory', `قاب ${productName}`)
  const parent = listing('parent-family', productName.replace('بنزی', 'پرلا'), [productName], { searchTitle: productName })
  const verified = listing('verified-b', `${productName} تکی`, [productName, wrongFrequency.titleFa])
  const source = await discover([
    listing('verified-a', productName), verified, wrongFrequency, wrongButtons, accessory, parent,
  ], { productName })
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual([...source.torob.subqBatchIdentity.confirmedPrks].sort(), ['verified-a', 'verified-b'])
  assert.equal(source.torob.subqBatchIdentity.evaluatedCount, 2)
  for (const { prk } of [wrongFrequency, wrongButtons, accessory, parent]) {
    assert.ok(source.torob.rejectedPanelPrks.includes(prk), prk)
    assert.equal(source.torob.torobEvidence.find((item) => item.prk === prk).noul, null)
    assert.ok(!source.offers.some((offer) => offer.torobIdentity.prk === prk && offer.torobIdentity.status === 'MATCH_CONFIRMED'))
  }
  assert.ok(panel(source, 'buttons'), 'button conflict was inspected')
  assert.ok(panel(source, 'parent-family'), 'parent conflict was inspected')
  assert.match(source.torob.torobEvidence.find(({ prk }) => prk === 'parent-family').local.hardVeto, /خانواده/)
  assert.equal(source.offers.find(({ shopId }) => shopId === 'verified-b-seller-1').torobIdentity.status, 'IDENTITY_MISMATCH')
})

test('hard mismatch, exact coded identity, and a single admin link make zero SubQ calls', async (t) => {
  const fetch = mockSubq(t)
  const bad = listing('mismatch', target.replace('315', '433'))
  const mismatch = await discover([bad], { prk: bad.prk })
  assert.equal(mismatch.torob.status, 'IDENTITY_MISMATCH')
  assert.equal(mismatch.torob.subqBatchIdentity.status, 'skipped')

  const local = await discover([listing('coded', exact)], { productName: exact, sku: 'RTG-A12' })
  assert.equal(local.torob.status, 'MATCH_CONFIRMED')
  assert.equal(local.torob.subqBatchIdentity.status, 'skipped')
  assert.match(local.torob.subqBatchIdentity.reason, /شرایط اجرای داوری/)
  const result = engine.runPricingPipeline(local, pricingContext({ productName: exact }))
  assertBatchTimelineStep(result, local.torob.subqBatchIdentity, 'info')
  const { supervisor: report } = result
  assert.equal(await enrichSupervisorWithSubqApi(report, legacySupervisor), report)

  const confirmed = await discover([gray('saved')], {
    prk: 'saved', confirmation: { prk: 'saved', origin: 'admin_review', decisionId: 42, confirmedAt: now.toISOString() },
  })
  assert.equal(confirmed.torob.identityStatus, 'MATCH_CONFIRMED')
  assert.equal(confirmed.torob.adminConfirmed, true)
  assert.equal(confirmed.torob.subqBatchIdentity.status, 'skipped')

  const legacy = await discover([bad], { prk: bad.prk, matchConfig: {} })
  const legacyReport = engine.runPricingPipeline(legacy, pricingContext()).supervisor
  legacyReport.gates.identity_match.verdict = 'review'
  const enriched = await enrichSupervisorWithSubqApi(legacyReport, legacySupervisor)
  assert.equal(enriched.apiStatus, 'skipped')
  assert.equal(enriched.verdict, 'reject')
  assert.equal(fetch.mock.callCount(), 0)
})

test('disabled, unconfigured, incomplete and challenged discovery skip the batch', async (t) => {
  const fetch = mockSubq(t)
  const cards = [gray('gray-a'), gray('gray-b', 'شیک')]
  for (const [patch, expected, reason, level] of [
    [{ mode: 'local_instant_only' }, 'skipped', /فقط محلی/, 'warn'],
    [{ enabled: false }, 'skipped', /غیرفعال/, 'info'],
    [{ apiKey: '  ' }, 'not_configured', /کلید API.*تنظیم نشده/, 'warn'],
  ]) {
    const source = await discover(cards, { matchConfig: { subqIdentityConfig: { ...subq, ...patch } } })
    assert.equal(source.torob.subqBatchIdentity.status, expected)
    assert.equal(source.torob.subqBatchIdentity.evaluatedCount, 0)
    assert.match(source.torob.subqBatchIdentity.reason, reason)
    assertBatchTimelineStep(engine.runPricingPipeline(source, pricingContext()), source.torob.subqBatchIdentity, level)
  }
  const incomplete = await discover(cards, { details: async () => ({ issue: 'details_timeout' }) })
  assert.equal(incomplete.torob.status, 'EXTRACTION_INCOMPLETE')
  assert.equal(incomplete.torob.subqBatchIdentity.evaluatedCount, 0)
  const challenged = await discover(cards, {
    details: async ({ prk }) => ({ data: cards.find((card) => card.prk === prk), challenged: prk === 'gray-b' }),
  })
  assert.equal(challenged.torob.status, 'SOURCE_UNAVAILABLE')
  assert.equal(challenged.torob.subqBatchIdentity.evaluatedCount, 0)
  assert.equal(fetch.mock.callCount(), 0)
})

test('local-only batch timeline preserves panel vetoes and takes precedence over a legacy review', async (t) => {
  const fetch = mockSubq(t)
  const wrongFrequency = listing('frequency', target.replace('315', '433'))
  const source = await discover([wrongFrequency], {
    prk: wrongFrequency.prk,
    matchConfig: { subqIdentityConfig: { ...subq, mode: 'local_instant_only' } },
  })
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(source.torob.status, 'IDENTITY_MISMATCH')
  const evidence = source.torob.torobEvidence.find(({ prk }) => prk === wrongFrequency.prk)
  assert.match(evidence.local.hardVeto, /فرکانس/)
  assert.equal(panel(source, wrongFrequency.prk).exclusionReason, evidence.reason)
  assert.match(evidence.reason, /فرکانس/)

  const subqReview = {
    status: 'ok', eligiblePanels: 1, requests: 1, answeredPanels: 1, reason: 'گزارش داوری قدیمی',
  }
  const { subqBatchIdentity, ...legacyAssessment } = source.torob
  const withBoth = { ...source, torob: { ...source.torob, subqReview } }
  assertBatchTimelineStep(engine.runPricingPipeline(withBoth, pricingContext()), subqBatchIdentity, 'warn')

  const legacy = { ...source, torob: { ...legacyAssessment, subqReview } }
  const steps = engine.runPricingPipeline(legacy, pricingContext()).steps.filter(({ step }) => step === 'subq_identity_review')
  assert.equal(steps.length, 1)
  assert.equal(steps[0].level, 'info')
  assert.ok(steps[0].message.startsWith(subqReview.reason))
  assert.deepEqual(steps[0].data, subqReview)
})

test('the asymmetric thresholds retain local scores and prevent borderline promotions', async (t) => {
  const [localLow, localMid, softBelow, softAt] = [
    listing('low', target), listing('mid', `${target} تکی`), gray('below'), gray('at', 'شیک'),
  ]
  const scores = new Map([[localLow.titleFa, 0.2], [localMid.titleFa, 0.58], [softBelow.titleFa, 0.799], [softAt.titleFa, 0.8]])
  const fetch = mockSubq(t, (request) => votes(request, ({ TitleFa }) => scores.get(TitleFa)))
  const cards = [localLow, localMid, softBelow, softAt]
  const source = await discover(cards)
  assert.equal(fetch.mock.callCount(), 1)
  assert.deepEqual([...source.torob.subqBatchIdentity.downgradedPrks].sort(), ['low', 'mid'])
  assert.deepEqual(source.torob.selectedPanelPrks, ['at'])
  assert.equal(panel(source, 'low').localScore, 100)
  assert.equal(panel(source, 'low').subqScorePct, 20)
  assert.equal(panel(source, 'below').identityStatus, 'REVIEW_REQUIRED')
  assert.equal(panel(source, 'below').subqScorePct, 79.9)
  assert.ok(source.offers.filter((offer) => offer.torobIdentity.prk !== 'at').every((offer) => offer.torobIdentity.status !== 'MATCH_CONFIRMED'))

  const apiOnly = await discover(cards, { matchConfig: { subqIdentityConfig: { ...subq, mode: 'subq_api_only' } } })
  assert.deepEqual([...apiOnly.torob.subqBatchIdentity.downgradedPrks].sort(), ['low', 'mid'])
  assert.deepEqual(apiOnly.torob.selectedPanelPrks, ['at'])
})

test('API-only review-band scores downgrade a confirmed panel even when the hybrid blend approves', async (t) => {
  const approved = listing('approved', target)
  const borderline = listing('borderline', `${target} تکی`)
  const fetch = mockSubq(t, (request) => votes(request, ({ TitleFa }) => TitleFa === borderline.titleFa ? 0.799 : 0.8))
  const hybrid = await discover([approved, borderline])
  assert.equal(panel(hybrid, borderline.prk).identityStatus, 'MATCH_CONFIRMED')

  const source = await discover([approved, borderline], { matchConfig: { subqIdentityConfig: { ...subq, mode: 'subq_api_only' } } })
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(panel(source, borderline.prk).localScore, 100)
  assert.equal(panel(source, borderline.prk).subqScorePct, 79.9)
  assert.equal(panel(source, borderline.prk).identityStatus, 'REVIEW_REQUIRED')
  assert.deepEqual(source.torob.subqBatchIdentity.downgradedPrks, [borderline.prk])
  assert.deepEqual(source.torob.selectedPanelPrks, [approved.prk])
  assert.equal(source.offers.find((offer) => offer.torobIdentity.prk === borderline.prk).torobIdentity.status, 'REVIEW_REQUIRED')
  assertBatchTimelineStep(engine.runPricingPipeline(source, pricingContext()), source.torob.subqBatchIdentity, 'info')
})

test('a high SubQ score cannot merge a soft panel with specifications that conflict with the confirmed primary', async (t) => {
  const productName = 'ریموت بلوتوثی 315 بنزی HSP'
  const good = listing('five-buttons', `${productName} 5 دکمه`)
  const alternate = listing('four-buttons', `${productName} 4 دکمه لوکس`)
  const local = evaluateTorobCandidate({ productName }, alternate)
  assert.equal(local.status, 'REVIEW_REQUIRED')
  assert.equal(local.hasConflict, false)
  const fetch = mockSubq(t)
  const source = await discover([good, alternate], { productName })
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(panel(source, alternate.prk).subqScorePct, 99)
  assert.equal(panel(source, alternate.prk).identityStatus, 'REVIEW_REQUIRED')
  assert.deepEqual(source.torob.selectedPanelPrks, [good.prk])
})

test('a single reviewable panel must still clear the profile local floor before promotion', async (t) => {
  const fetch = mockSubq(t)
  const card = gray('soft-panel')
  const confirmed = await discover([card])
  assert.equal(confirmed.torob.status, 'MATCH_CONFIRMED')
  const reviewed = await discover([card], { matchConfig: { subqIdentityConfig: { ...subq, rejectBelowPct: 75 } } })
  assert.equal(reviewed.torob.status, 'REVIEW_REQUIRED')
  assert.equal(panel(reviewed, card.prk).localScore, 74)
  assert.equal(panel(reviewed, card.prk).subqScorePct, 99)
  assert.equal(fetch.mock.callCount(), 2)
})

test('SubQ failures retain local decisions, record safe errors and are never retried after pricing', async (t) => {
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '1')
  const legacyAi = loadTsModule('src/lib/ai/client.ts')
  t.mock.method(legacyAi, 'aiEnabled', async () => true)
  const verify = t.mock.method(legacyAi, 'verifyTorobMatchesWithAI', async () => null)
  const cards = [gray('gray-a'), gray('gray-b', 'شیک')]
  for (const [name, reply, message, rawScore] of [
    ['timeout', (_, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })), /مهلت/],
    ['HTTP 500', () => new Response('private upstream details', { status: 500 }), /HTTP 500/],
    ['HTTP 429', () => new Response('private upstream details', { status: 429 }), /HTTP 429/],
    ['network', () => { throw new Error(`private upstream details ${subq.apiKey}`) }, /ارتباط/],
    ['missing response envelope', () => Response.json({}), /ناقص/],
    ['missing answer', () => Response.json({ answers: { panel_0: { noul: 0.99 } } }), /ناقص/, 0.99],
    ['non-finite noul', () => ({ ok: true, json: async () => ({ answers: { panel_0: { noul: 0.99 }, panel_1: { noul: Infinity } } }) }), /ناقص/, 0.99],
  ]) {
    await t.test(name, async (t) => {
      let timeoutMs
      if (name === 'timeout') {
        const setTimeout = globalThis.setTimeout
        t.mock.method(globalThis, 'setTimeout', (fn, delay, ...args) => {
          timeoutMs = delay
          return setTimeout(fn, 5, ...args)
        })
      }
      const fetch = mockSubq(t, reply)
      const source = await discover(cards, { matchConfig: { subqIdentityConfig: subq, aiIdentityEnabled: true } })
      if (name === 'timeout') assert.equal(timeoutMs, 8000)
      assert.equal(source.torob.status, 'REVIEW_REQUIRED')
      assert.equal(source.torob.subqBatchIdentity.status, 'error')
      assert.equal(source.torob.subqBatchIdentity.evaluatedCount, 2)
      assert.match(source.torob.subqBatchIdentity.apiError, message)
      assert.doesNotMatch(source.torob.subqBatchIdentity.apiError, /private upstream details/)
      assert.match(source.torob.subqBatchIdentity.reason, /^داوری دسته‌ای/)
      assert.match(source.torob.subqBatchIdentity.reason, message)
      assert.doesNotMatch(source.torob.subqBatchIdentity.reason, /private upstream details|phase1-fixture-key/)
      assert.deepEqual(source.torob.selectedPanelPrks, [])
      assert.ok(source.torob.panelEvidence.every(({ identityStatus }) => identityStatus === 'REVIEW_REQUIRED'))
      assert.equal(source.torob.panelEvidence.find(({ subqNoul }) => subqNoul != null)?.subqNoul, rawScore)
      assert.equal(source.torob.panelEvidence.filter(({ subqNoul }) => subqNoul != null).length, rawScore == null ? 0 : 1)
      const result = engine.runPricingPipeline(source, pricingContext())
      assertBatchTimelineStep(result, source.torob.subqBatchIdentity, 'warn')
      assert.equal(result.finalPrice, null)
      assert.equal(result.supervisor.apiStatus, 'error')
      assert.equal(result.supervisor.gates.identity_match.subqNoul, undefined)
      assert.equal(await enrichSupervisorWithSubqApi(result.supervisor, legacySupervisor), result.supervisor)
      assert.equal(fetch.mock.callCount(), 1)
    })
  }
  assert.equal(verify.mock.callCount(), 0)
})

test('the live runner resolves SubQ once, prices once and keeps market, profit and human review gates', async (t) => {
  const mcpUrl = 'http://phase1-torob.invalid/mcp'
  setEnv(t, 'TOROB_MCP_URL', mcpUrl)
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '0')
  const config = structuredClone(DEFAULT_PROFILE_CONFIG)
  config.supervisor.mode = subq.mode
  config.discovery.hybridIndexEnabled = false
  config.discovery.multiPrkGraphEnabled = false
  const bootstrap = loadTsModule('src/lib/services/bootstrap.ts')
  t.mock.method(bootstrap, 'ensureDefaults', async () => {})
  t.mock.method(bootstrap, 'getProfileConfig', async () => ({ id: 1, name: 'Test profile', config }))
  t.mock.method(bootstrap, 'logActivity', async () => {})
  const relay = loadTsModule('src/lib/torob-relay/config.ts')
  t.mock.method(relay, 'syncTorobRelayToMcp', async () => {})
  const providers = loadTsModule('src/lib/ai/config.ts')
  const runtimeModel = 'subq-snap-1.3'
  const runtime = t.mock.method(providers, 'resolveSubqRuntime', async () => ({ ...subq, providerDisabled: false, model: runtimeModel }))
  const push = t.mock.method(loadTsModule('src/lib/store/connectors.ts'), 'pushToStore', async () => assert.fail('unexpected store push'))

  const schema = loadTsModule('src/db/schema.ts')
  const dbModule = loadTsModule('src/db/index.ts')
  require('./helpers/product-lock-pool.cjs').installLockPool(t)
  const previousDb = dbModule.db
  const product = { id: 11, sku: '1234', name: target, category: 'ریموت', status: 'active', sourceType: 'torob', costPrice: 0 }
  const decisions = []
  dbModule.db = {
    execute: async () => ({ rows: [{ id: product.id }] }),
    select: () => ({ from: (table) => {
      const rows = table === schema.products ? [product] : []
      return { where() { return this }, orderBy() { return this }, limit: async () => rows, then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject) }
    } }),
    insert: (table) => ({ values: (values) => {
      if (table === schema.priceRuns) return { returning: async () => [{ id: 19 }] }
      if (table === schema.priceDecisions) {
        decisions.push(values)
        return { returning: async () => [{ ...values, id: 23 }] }
      }
      assert.equal(table, schema.competitorOffers)
    } }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  }
  t.after(() => { dbModule.db = previousDb })

  const pipeline = t.mock.method(engine, 'runPricingPipeline')
  const grayTitles = [`${target} لوکس`, `${target} شیک`]
  let subqCalls = 0
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    assert.equal(runtime.mock.callCount(), 1)
    if (String(url) === endpoint) {
      subqCalls++
      assert.equal(body.model, runtimeModel)
      assert.equal(pipeline.mock.callCount(), 0)
      return votes(body, () => 0.99)
    }
    assert.equal(String(url), mcpUrl)
    const { name, arguments: args } = body.params
    const products = grayTitles.map((name_fa, index) => ({ prk: `gray-${index}`, name_fa, price_toman: 589000, shop_count: 1 }))
    const row = products.find(({ prk }) => prk === args.prk)
    const payload = name === 'product_details' ? { ...row, offers: [
      { ...mcpOffer({ shop: 'Single seller', price: 589000 }), product_title: row.name_fa },
    ] } : name === 'price_history' ? { series: [] } : { products: name === 'search_products' ? products : [] }
    return Response.json({ result: { structuredContent: payload } })
  })
  const { runPricing } = loadTsModule('src/lib/services/runner.ts')
  const run = await runPricing({ productIds: [product.id], runMode: 'live' })
  assert.equal(runtime.mock.callCount(), 1)
  assert.equal(subqCalls, 1)
  assert.equal(pipeline.mock.callCount(), 1)
  assert.equal(decisions.length, 1)
  assert.equal(run.pendingReview, 1)
  assert.equal(run.applied, 0)
  assert.equal(push.mock.callCount(), 0)
  assert.equal(decisions[0].status, 'pending_review')
  const result = pipeline.mock.calls[0].result
  assert.equal(result.torobInquiry.status, 'MATCH_CONFIRMED')
  assert.equal(result.offersUsed, 1)
  assert.equal(result.needsReview, true)
  assert.equal(result.supervisor.model, runtimeModel)
  assert.equal(result.supervisor.gates.identity_match.verdict, 'approve')
  assert.equal(result.supervisor.gates.market_data_integrity.verdict, 'review')
  assert.equal(result.supervisor.gates.profit_and_rank_safety.verdict, 'review')
  assert.equal(result.supervisor.gates.ceiling_discount_validity.verdict, 'approve')
  for (const name of ['torob_inquiry', 'supervisor']) {
    const { data } = decisions[0].steps.find(({ step }) => step === name)
    assert.equal(data.apiStatus, 'ok')
    assert.equal(data.evaluatedCount, 2)
    assert.ok(data.latencyMs >= 0)
  }
  const review = decisions[0].steps.find(({ step }) => step === 'subq_identity_review')
  assert.equal(review.data.profileId, 1)
  assert.equal(review.data.profileName, 'Test profile')
  assert.equal(review.data.supervisor.mode, subq.mode)
  assert.ok(review.message.includes(subq.mode) && review.message.includes('Test profile'))
  assert.equal(result.torobInquiry.discoveryPath, 'deep_discovery')
  assert.equal(result.torobInquiry.subqCalls, 1)
  assert.ok(decisions[0].steps.some(({ step }) => step === 'supervision_gate'))
})
