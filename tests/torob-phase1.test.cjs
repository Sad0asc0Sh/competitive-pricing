'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const { loadTsModule } = require('./helpers/ts-loader.cjs')
const { mcpOffer } = require('./helpers/fake-torob-mcp.cjs')

const { resolveTorobSource } = loadTsModule('src/lib/sources/torob-discovery.ts')
const { DEFAULT_PROFILE_CONFIG } = loadTsModule('src/lib/pricing/types.ts')
const { reviewTorobPanelsWithSubq } = loadTsModule('src/lib/ai/client.ts')
const { getTorobSubqReviewConfig, invalidateAIConfigCache } = loadTsModule('src/lib/ai/config.ts')
const { subqQuestionLimit } = loadTsModule('src/lib/pricing/systemone-supervisor.ts')
const engine = loadTsModule('src/lib/pricing/engine.ts')
const now = new Date('2026-12-09T15:00:00Z')
const target = 'ریموت بلوتوثی 315 بنزی 5 دکمه HSP'
const coreTitles = [
  target,
  'ریموت بلوتوثی بنزی 315 HSP پنج دکمه',
  'ریموت 5 دکمه بلوتوثی بنزی HSP 315',
  'ریموت بنزی HSP بلوتوثی 315 پنج دکمه',
]
const profile = { ...DEFAULT_PROFILE_CONFIG.supervisor, mode: 'hybrid_subq_and_local', apiKey: 'subq-fixture-key' }
const testDb = process.env.TOROB_TEST_DATABASE_URL
delete process.env.DATABASE_URL
process.env.SUBQ_API_KEY = profile.apiKey
process.env.SUBQ_BASE_URL = 'https://phase-1-subq.invalid/v1'
process.env.TOROB_LEGACY_AI_ENABLED = '0'
delete process.env.SUBQ_TOROB_BATCH_SIZE
delete process.env.SUBQ_TOROB_REJECT_BELOW
delete process.env.SUBQ_TOROB_CONFIRM_AT

function setEnv(t, name, value) {
  const before = process.env[name]
  if (value == null) delete process.env[name]
  else process.env[name] = value
  t.after(() => {
    if (before == null) delete process.env[name]
    else process.env[name] = before
  })
}

function listing(prk, title, shops = [prk], extra = {}) {
  const offers = shops.map((shop, i) => ({
    shopName: typeof shop === 'string' ? shop : shop.shopName,
    shopId: typeof shop === 'string' ? shop : shop.shopId,
    sellerType: 'online', inStock: true, price: 589000 + i * 5000, shopScore: 4.7, shopVotes: 90,
    lastChangedAt: now, observedAt: now, listingTitle: title, currency: 'toman',
    ...(typeof shop === 'string' ? {} : shop),
  }))
  return {
    prk, titleFa: title, titleEvidence: { fields: ['name1'], parsed: true }, specs: [],
    offers, sellerRows: offers.length, totalSellerCount: offers.length, inPersonSellerCount: 0,
    onlineOfferCount: offers.length, offersTruncated: false, ...extra,
  }
}

function inquire(cards, overrides = {}) {
  const byPrk = new Map(cards.map((card) => [card.prk, card]))
  return resolveTorobSource({
    productName: target, sku: '52101', anchorPriceToman: 450000, now, via: 'phase1-fixture',
    matchConfig: { subqSupervisor: profile, aiIdentityEnabled: true },
    search: async () => ({ data: { results: cards.map((card) => ({
      random_key: card.prk, name1: card.titleFa, shop_count: card.sellerRows, price: 589000,
    })) } }),
    details: async ({ prk }) => ({ data: byPrk.get(prk), origin: 'torob_mcp' }),
    priceTrend: async () => null,
    ...overrides,
  })
}

const panelEvidence = (source, prk) => source.torob.torobEvidence.find((item) => item.prk === prk)
const vote = (questions, noul) => Response.json({
  answers: Object.fromEntries(Object.keys(questions).reverse().map((key) => [key, { type: 'noul', noul }])),
})

test('hard model, brand, capacity, version and type vetoes never reach a SubQ returning 0.99', async (t) => {
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '0')
  const productName = 'Samsung SSD model MZ-77E1T0 1TB'
  const wrongTitles = [
    'Samsung SSD model MZ-77E2T0 1TB',
    'Kingston SSD model MZ-77E1T0 1TB',
    'Samsung SSD model MZ-77E1T0 2TB',
    'Samsung SSD model MZ-77E1T0 1024GB',
    'Samsung SSD model MZ-77E1T0 1TB Pro',
    'Samsung hard disk model MZ-77E1T0 1TB',
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) => vote(JSON.parse(init.body).questions, 0.99))
  for (const [i, title] of wrongTitles.entries()) {
    const prk = 'veto-' + i
    const source = await inquire([listing(prk, title, ['Different', { shopName: 'Contrary seller', listingTitle: productName }])],
      { productName, prk, confirmation: { prk, origin: 'admin_review', confirmedAt: now.toISOString(), decisionId: 42 } })
    assert.equal(source.torob.status, 'IDENTITY_MISMATCH', title)
    const evidence = panelEvidence(source, prk)
    assert.equal(evidence.status, 'rejected', title)
    assert.ok(evidence.local.hardVeto, title)
    assert.equal(evidence.noul, null)
    assert.ok(source.offers.every((offer) => offer.torobIdentity.status !== 'MATCH_CONFIRMED'))
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test('SubQ only reviews distinct gray PRKs and resolves harmless wording with independent evidence', async (t) => {
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '0')
  setEnv(t, 'SUBQ_TOROB_BATCH_SIZE', null)
  const cards = [
    ...coreTitles.map((title, i) => listing('local-' + i, title, i === 0 ? ['Shared', 'Shop A'] :
      i === 1 ? [{ shopName: 'S h a r e d', shopId: undefined, price: 1, isAd: true }, 'Shop B'] : ['Shop ' + i])),
    listing('gray-a', target + ' لوکس', ['Gray A']),
    listing('gray-b', target + ' شیک', ['Gray B']),
    listing('veto', target.replace('315', '433'), ['Wrong']),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.match(String(url), /\/systemone$/)
    const body = JSON.parse(init.body)
    const panels = JSON.parse(body.state).panels
    assert.deepEqual(Object.values(panels).map(({ titleFa }) => titleFa).sort(), [target + ' لوکس', target + ' شیک'].sort())
    return vote(body.questions, 0.99)
  })
  const source = await inquire([...cards, cards[4]])
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(source.torob.status, 'MATCH_CONFIRMED')
  assert.equal(source.torob.selectedPanelPrks.length, 6)
  assert.equal(source.torob.coverage.uniquePrksDiscovered, 7)
  assert.ok(coreTitles.every((_, i) => panelEvidence(source, 'local-' + i).noul === null))
  assert.equal(panelEvidence(source, 'gray-a').noul, 0.99)
  assert.equal(panelEvidence(source, 'gray-b').status, 'confirmed')
  assert.equal(panelEvidence(source, 'veto').status, 'rejected')
  assert.equal(source.totalSellerCount, 7)
  assert.equal(source.offers.filter((offer) => offer.shopId === 'Shared').length, 1)
  assert.ok(source.offers.find((offer) => offer.shopId === 'Shared').price > 1)
})

test('SubQ answer keys survive reordering, reject low scores and keep strong votes with missing specs ambiguous', async (t) => {
  const cards = [
    listing('low', target + ' لوکس'),
    listing('high', target + ' شیک'),
    listing('unknown', target.replace('315 ', '') + ' فانتزی'),
  ]
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { state } = JSON.parse(init.body)
    return Response.json({ answers: Object.fromEntries(Object.entries(JSON.parse(state).panels).reverse()
      .map(([key, { titleFa }]) => [key, { noul: titleFa.endsWith('لوکس') ? 0.1 : 0.99 }])) })
  })
  const source = await inquire(cards)
  assert.equal(panelEvidence(source, 'low').status, 'rejected')
  assert.equal(panelEvidence(source, 'low').noul, 0.1)
  assert.equal(panelEvidence(source, 'high').status, 'confirmed')
  assert.equal(panelEvidence(source, 'unknown').status, 'ambiguous')
  assert.match(panelEvidence(source, 'unknown').reason, /شواهد محلی/)
  assert.ok(source.offers.filter((o) => o.torobIdentity.status === 'MATCH_CONFIRMED').every((o) => o.torobIdentity.prk === 'high'))
})

test('SubQ batch errors keep all affected gray panels ambiguous with the error recorded', async (t) => {
  const cards = [listing('a', target + ' لوکس'), listing('b', target + ' شیک')]
  setEnv(t, 'SUBQ_TOROB_TIMEOUT_MS', '25')
  for (const [name, reply, expected] of [
    ['timeout', (_, signal) => new Promise((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })), /مهلت/],
    ['network', () => { throw new Error('fixture-private-transport-message') }, /ارتباط/],
    ['500', () => new Response(null, { status: 500 }), /HTTP 500/],
    ['429', () => new Response(null, { status: 429 }), /HTTP 429/],
    ['partial', ([key]) => Response.json({ answers: { [key]: { noul: 0.99 } } }), /ناقص/],
    ['wrong keys', ([key]) => Response.json({ answers: { [key]: { noul: 0.99 }, other_panel: { noul: 0.99 } } }), /شناسه/],
    ['positional', () => Response.json({ answers: [{ noul: 0.99 }, { noul: 0.99 }] }), /نامعتبر/],
    ['out of range', ([a, b]) => Response.json({ answers: { [a]: { noul: 0.99 }, [b]: { noul: 1.1 } } }), /noul/],
    ['wrong type', ([a, b]) => Response.json({ answers: { [a]: { noul: 0.99 }, [b]: { type: 'score', noul: 0.99 } } }), /noul/],
  ]) {
    await t.test(name, async (t) => {
      const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) => reply(Object.keys(JSON.parse(init.body).questions), init.signal))
      const source = await inquire(cards)
      assert.equal(fetch.mock.callCount(), 1)
      assert.equal(source.torob.status, 'REVIEW_REQUIRED')
      assert.equal(source.torob.torobEvidence.length, 2)
      for (const item of source.torob.torobEvidence) {
        assert.equal(item.status, 'ambiguous')
        assert.equal(item.noul, null)
        assert.match(item.reason, expected)
        assert.doesNotMatch(item.reason, /fixture-private/)
      }
      assert.ok(source.offers.every((offer) => offer.torobIdentity.status === 'REVIEW_REQUIRED'))
    })
  }
})

test('SubQ applies configured thresholds and sends only safe catalog text in bounded batches', async (t) => {
  setEnv(t, 'SUBQ_TOROB_REJECT_BELOW', '0.15')
  setEnv(t, 'SUBQ_TOROB_CONFIRM_AT', '0.98')
  setEnv(t, 'SUBQ_TOROB_BATCH_SIZE', '2')
  const config = getTorobSubqReviewConfig()
  assert.equal(config.rejectBelow, 0.15)
  assert.equal(config.confirmAt, 0.98)
  assert.equal(subqQuestionLimit('subq-snap-preview'), 128)
  assert.equal(subqQuestionLimit('subq-snap-1.3'), 256)
  const secret = 8903456
  const cards = [
    { prk: 'public-a', titleFa: `Catalog product ${secret} ${profile.apiKey}`, sku: 'PRIVATE_SKU', costPrice: secret, margin: 99 },
    { prk: 'public-b', titleFa: 'Catalog product B', titleEn: 'supplier: PRIVATE_SUPPLIER' },
    { prk: 'public-c', titleFa: 'Catalog product C', customer: 'PRIVATE_CUSTOMER', supplierQuotes: ['PRIVATE_QUOTE'] },
  ]
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body)
    calls.push(Object.keys(body.questions))
    for (const text of [String(secret), profile.apiKey, 'PRIVATE_', 'costPrice', 'margin', 'priceToman']) {
      assert.ok(!init.body.includes(text), text)
    }
    assert.equal(init.headers.Authorization, 'Bearer ' + profile.apiKey)
    return vote(body.questions, 0.97)
  })
  const result = await reviewTorobPanelsWithSubq({
    productTitle: 'Catalog product fixture@example.invalid', panels: [...cards, cards[0]], supervisor: profile,
    config, confidentialNumbers: [secret],
  })
  assert.deepEqual(calls.map((keys) => keys.length), [2, 1])
  assert.equal(result.size, 3)
  assert.ok([...result.values()].every((item) => item.noul === 0.97))
  const source = await inquire([listing('gray', target + ' لوکس')])
  assert.equal(panelEvidence(source, 'gray').status, 'ambiguous')
})

test('a genuinely empty direct panel opens the remaining discovery scope before no_data', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no AI expected') })
  const cards = [listing('direct-empty', target, []), listing('alternative', target, ['External'])]
  const source = await inquire(cards, { prk: 'direct-empty' })
  assert.equal(source.prk, 'alternative')
  assert.equal(source.torob.status, 'MATCH_CONFIRMED')
  assert.equal(panelEvidence(source, 'direct-empty').status, 'confirmed')
  assert.equal(source.offers.length, 1)
  assert.equal(fetch.mock.callCount(), 0)
  const price = engine.runPricingPipeline(source, { productName: target, costPrice: 450000, supplierQuotes: [], config: DEFAULT_PROFILE_CONFIG, now })
  assert.notEqual(price.strategy, 'no_data')
})

test('cross-channel duplicates contribute one market observation after the existing offer filters', async () => {
  const cards = [
    listing('online', target, [{ shopName: 'Shop X', shopId: 'shop-x', price: 580000 }, 'Shop Y']),
    listing('local', coreTitles[1], [
      { shopName: 'Shop-X', shopId: undefined, shopCity: 'مشهد', sellerType: 'in_person', price: 575000 }, 'Shop Z',
    ]),
  ]
  const source = await inquire(cards, { matchConfig: {} })
  const priced = engine.runPricingPipeline(source, { productName: target, costPrice: 450000, supplierQuotes: [], config: DEFAULT_PROFILE_CONFIG, now })
  const same = priced.offers.filter((offer) => offer.shopName === 'Shop X' || offer.shopName === 'Shop-X')
  assert.equal(same.length, 2)
  assert.equal(same.filter((offer) => offer.included).length, 1)
  assert.equal(same.find((offer) => offer.included).sellerType, 'online')
  assert.match(same.find((offer) => !offer.included).excludeReason, /تکراری/)
  assert.equal(priced.offersUsed, 3)
})

test('a shared card title cannot merge panels with conflicting seller-level variant evidence', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('no AI expected') })
  const model = 'Samsung SSD model MZ-77E1T0'
  const source = await inquire([
    listing('variant-a', model, [{ shopName: 'Seller A', listingTitle: model + ' 1TB' }]),
    listing('variant-b', model, [{ shopName: 'Seller B', listingTitle: model + ' 2TB' }]),
  ], { productName: model })
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(source.torob.status, 'REVIEW_REQUIRED')
  assert.deepEqual(source.torob.selectedPanelPrks, [])
  assert.ok(source.torob.torobEvidence.every((item) => item.status === 'ambiguous'))
  assert.ok(source.offers.every((offer) => offer.torobIdentity.status !== 'MATCH_CONFIRMED'))
})

test('rollback uses a single legacy SubQ identity vote before pricing and still blocks structural conflicts', async (t) => {
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '1')
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { questions } = JSON.parse(init.body)
    assert.deepEqual(Object.keys(questions), ['identity_match'])
    return vote(questions, 0.18)
  })
  const locked = await inquire([listing('certain', target)], { prk: 'certain', matchConfig: { subqSupervisor: profile } })
  assert.equal(locked.torob.status, 'REVIEW_REQUIRED')
  assert.equal(panelEvidence(locked, 'certain').noul, 0.18)
  const vetoed = await inquire([listing('wrong', target.replace('315', '433'))],
    { prk: 'wrong', matchConfig: { subqSupervisor: profile } })
  assert.equal(vetoed.torob.status, 'IDENTITY_MISMATCH')
  assert.equal(fetch.mock.callCount(), 1)
})

test('runner prices once, persists panel decisions and retains guard and human approval on live decisions', { skip: !testDb }, async (t) => {
  const url = new URL(testDb)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname.endsWith('_test'))
  setEnv(t, 'DATABASE_URL', testDb)
  setEnv(t, 'SUBQ_API_KEY', profile.apiKey)
  setEnv(t, 'TOROB_LEGACY_AI_ENABLED', '0')
  const mcpUrl = 'http://phase-1-fixture.invalid/mcp'
  setEnv(t, 'TOROB_MCP_URL', mcpUrl)
  invalidateAIConfigCache()
  const { eq } = require('drizzle-orm')
  const { db, pool } = loadTsModule('src/db/index.ts')
  const { products, priceDecisions, competitorOffers, pricingProfiles } = loadTsModule('src/db/schema.ts')
  let savedProfile, product
  t.after(async () => {
    try {
      if (product) await db.delete(products).where(eq(products.id, product.id))
      if (savedProfile) await db.delete(pricingProfiles).where(eq(pricingProfiles.id, savedProfile.id))
    } finally {
      await pool.end()
    }
  })
  const { ensureDefaults } = loadTsModule('src/lib/services/bootstrap.ts')
  await ensureDefaults()
  savedProfile = (await db.insert(pricingProfiles).values({
    name: 'Torob Phase 1 test', config: { ...DEFAULT_PROFILE_CONFIG, supervisor: profile },
  }).returning())[0]
  product = (await db.insert(products).values({
    sku: '52093001', name: target, costPrice: 450000, sourceType: 'torob', profileId: savedProfile.id,
  }).returning())[0]
  const stored = new Map([
    ['local', [target, [580000, 590000]]],
    ['gray', [target + ' لوکس', [605000, 610000]]],
    ['veto', [target.replace('315', '433'), [250000]]],
  ])
  const pipeline = t.mock.method(engine, 'runPricingPipeline')
  const connectors = loadTsModule('src/lib/store/connectors.ts')
  const push = t.mock.method(connectors, 'pushToStore', async () => { throw new Error('No store push authorized by this test') })
  let systemOne = 0
  t.mock.method(globalThis, 'fetch', async (address, init) => {
    const body = JSON.parse(init.body)
    if (String(address).endsWith('/systemone')) {
      systemOne++
      assert.equal(pipeline.mock.callCount(), 0)
      return vote(body.questions, 0.99)
    }
    assert.equal(String(address), mcpUrl)
    const { name, arguments: args } = body.params
    let payload
    if (name === 'search_products') {
      payload = { products: [...stored].map(([prk, [name1, prices]]) => ({ prk, name1, price_toman: prices[0], shop_count: prices.length })) }
    } else if (name === 'product_details') {
      const [name_fa, prices] = stored.get(args.prk)
      payload = { prk: args.prk, name_fa, offers: prices.map((price, i) => ({
        ...mcpOffer({ shop: args.prk + '-' + i, price }), product_title: name_fa,
      })), in_person_sellers: [] }
    } else {
      payload = name === 'price_history' ? { series: [] } : { products: [] }
    }
    return Response.json({ result: { structuredContent: payload } })
  })
  const { runPricing, applyDecision } = loadTsModule('src/lib/services/runner.ts')
  const run = await runPricing({ trigger: 'manual', productIds: [product.id], runMode: 'live' })
  const [decision] = await db.select().from(priceDecisions).where(eq(priceDecisions.runId, run.runId))
  assert.equal(systemOne, 1)
  assert.equal(pipeline.mock.callCount(), 1)
  assert.equal(push.mock.callCount(), 0)
  assert.equal(decision.status, 'pending_review')
  assert.ok(decision.finalPrice > decision.effectiveCostPrice && decision.finalPrice >= decision.hardFloorPrice)
  for (const step of ['validity', 'outliers', 'guards', 'supervision_gate']) assert.ok(decision.steps.some((log) => log.step === step), step)
  const evidence = decision.steps.find((log) => log.step === 'torob_inquiry').data.torob_evidence
  assert.equal(evidence.find((item) => item.prk === 'veto').status, 'rejected')
  assert.equal(evidence.find((item) => item.prk === 'gray').noul, 0.99)
  const offers = await db.select().from(competitorOffers).where(eq(competitorOffers.decisionId, decision.id))
  assert.ok(offers.some((offer) => offer.torobEvidence.panelIdentity.prk === 'gray' && offer.torobEvidence.panelIdentity.noul === 0.99))
  await db.update(priceDecisions).set({ finalPrice: 400000 }).where(eq(priceDecisions.id, decision.id))
  const result = await applyDecision(decision.id, { force: true })
  assert.equal(result.code, 'BLOCKED_BELOW_COST')
  assert.equal(push.mock.callCount(), 0)
})
