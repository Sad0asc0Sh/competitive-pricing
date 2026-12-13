'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { loadTsModule: load } = require('./helpers/ts-loader.cjs')
const { phoneticSkeleton } = load('src/lib/pricing/match/text.ts')
const { parseTitle, parseIdentityTitle } = load('src/lib/pricing/match/parse.ts')
const { evaluateTorobCandidate: evaluate } = load('src/lib/pricing/matcher.ts')
const { assessDiscoveryEligibility, freshAliases, inspectSellerOffers } = load('src/lib/sources/torob-identity.ts')
const { buildSearchQueryPlan, resolveTorobSource } = load('src/lib/sources/torob-discovery.ts')
const { TorobDiscoveryCache } = load('src/lib/sources/torob-cache.ts')
const { InMemoryTorobHybridIndex, buildLinkRecordsFromSource, nextIdentityMemory,
  persistDiscoveryGraphAndCatalog, loadProductDiscoveryHints } = load('src/lib/sources/torob-index.ts')

const now = new Date('2026-12-13T10:00:00.000Z')
const daysAgo = (n) => new Date(now.getTime() - n * 86400000).toISOString()
const productName = 'دزدگیر سایلکس مدل SG8Q'
const expanded = 'دزدگیر سایلکس مدل SG8-805Q'
const sibling = 'دزدگیر سایلکس مدل SG8-805P'
const remote = 'ریموت سایلکس لنکس هاپینگ کد 433'
const commercial = 'ریموت کنترل سایلکس مدل Lenex 433 هاپینگ'
const subq = { enabled: true, mode: 'hybrid_subq_and_local', apiKey: 'fixture-key',
  baseUrl: 'https://fixture.invalid/v1', model: 'subq-snap-preview', rejectBelowPct: 45, approveAbovePct: 80 }
const match = (name, titleFa, verifiedAliases) => evaluate({ productName: name, verifiedAliases }, { prk: 'card', titleFa })
const confirmed = (prk, title = productName) => ({ prk, title, identityStatus: 'MATCH_CONFIRMED', lastVerifiedAt: daysAgo(1) })
const recent = { verifiedAliases: [], lastDeepDiscoveryAt: daysAgo(1), updatedAt: daysAgo(1) }

test('consonant skeletons resolve bilingual series only with corroboration and never equate the three models', () => {
  for (const [fa, en, key] of [['لنکس', 'Lenex', 'lnks'], ['پرایم', 'Prime', 'prm'], ['یونیکس', 'Unix', 'nks'], ['سایلکس', 'Silex', 'slks']]) {
    assert.equal(phoneticSkeleton(fa), key)
    assert.equal(phoneticSkeleton(en), key)
  }
  for (const [fa, en] of [['لنکس', 'Lenex'], ['پرایم', 'Prime'], ['یونیکس', 'Unix']]) {
    const name = remote.replace('لنکس', fa)
    for (const series of ['Lenex', 'Prime', 'Unix']) {
      const card = match(name, commercial.replace('Lenex', series))
      assert.equal(card.status, series === en ? 'MATCH_CONFIRMED' : 'IDENTITY_MISMATCH', series)
    }
  }
  assert.notEqual(match('ریموت سایلکس لنکس', 'ریموت سایلکس Lenex').status, 'MATCH_CONFIRMED')
  for (const title of [commercial.replace('433', '315MHz'), commercial.replace('هاپینگ', 'fixed'),
    commercial.replace('هاپینگ', 'کد لرن'), commercial.replace('سایلکس', 'بتا'), commercial + ' بسته ۲ عددی']) {
    assert.equal(match(remote, title).status, 'IDENTITY_MISMATCH', title)
  }
})

test('RF frequencies require context and protocol names normalize in titles and structured specifications', () => {
  for (const text of ['ریموت کد ۴۳۳', 'دزدگیر 433', 'هاپینگ 433', 'بلوتوثی 433', 'لرن 433']) {
    assert.deepEqual(parseTitle(text).attrs.frequency, [433000000], text)
  }
  assert.deepEqual(parseTitle('ریموت کد 315').attrs.frequency, [315000000])
  for (const text of ['دوربین کد 433', 'ریموت مدل 433', 'ریموت 315 ولت']) assert.equal(parseTitle(text).attrs.frequency, undefined)
  const withChip = 'ریموت سایلکس لنکس هاپینگ 433 چیپ EV1527'
  assert.equal(match(withChip, withChip).status, 'MATCH_CONFIRMED')
  assert.equal(match(withChip, withChip.replace('هاپینگ', 'fixed')).status, 'IDENTITY_MISMATCH')
  assert.equal(match(withChip, withChip.replace('EV1527', 'PT2262')).status, 'IDENTITY_MISMATCH')
  assert.equal(match(remote, 'ریموت سایلکس لنکس 433 چیپ EV1527').status, 'REVIEW_REQUIRED')
  assert.deepEqual(parseIdentityTitle(remote, [{ key: 'chip', value: 'EV1527' }]).evidenceConflicts ?? [], [])
  for (const mode of ['هاپینگ', 'هابینگ', 'hopping', 'rolling', 'رولینگ', 'کد متغیر']) {
    assert.deepEqual(parseTitle('ریموت ' + mode).attrs.encoding, ['hopping'])
    assert.deepEqual(parseIdentityTitle('ریموت', [{ key: 'encoding', value: mode }]).attrs.encoding, ['hopping'])
  }
})

test('only a matching contracted suffix and numeric elision lead to review and an expansion query', () => {
  assert.ok(match('سایلکس SG8Q', 'سایلکس SG8-805Q').supportsSubqApproval)
  assert.ok(!match('SG8Q', 'SG8-805Q').supportsSubqApproval)
  const candidate = match(productName, expanded)
  assert.equal(candidate.codeRelation, 'tail')
  assert.equal(candidate.status, 'REVIEW_REQUIRED')
  assert.ok(candidate.supportsSubqApproval)
  assert.ok(assessDiscoveryEligibility({ productName }, parseTitle(productName), candidate).eligible)
  for (const code of ['SG8-805P', 'SG9-805Q', 'SG8', 'SG8-1Q', 'SG8-8A5Q']) {
    assert.equal(match(productName, 'دزدگیر سایلکس مدل ' + code).status, 'IDENTITY_MISMATCH', code)
  }
  const plan = buildSearchQueryPlan(productName)
  assert.ok(plan.some((q) => q.phase === 'expand' && q.query === 'SG8'))
  assert.ok(!plan.some((q) => q.phase === 'fast' && q.query === 'SG8'))
})

function panel(prk, titleFa, count = 1, price = 600000, extra = {}) {
  const offers = Array.from({ length: count }, (_, i) => ({
    shopId: prk + '-' + i, shopName: prk + '-shop-' + i, listingTitle: titleFa,
    price: price + i * 1000, lastChangedAt: now, inStock: true, sellerType: 'online',
  }))
  return { prk, titleFa, titleEn: null, specs: [], sellerRows: count, totalSellerCount: count, offers, ...extra }
}
const row = (card) => ({ random_key: card.prk, name1: card.titleFa, shop_count: card.sellerRows, price: card.offers[0]?.price })
const fixture = (cards, overrides = {}) => ({
  productName, now, via: 'adaptive-test', matchConfig: { subqIdentityConfig: subq },
  search: async () => ({ data: { results: cards.map(row) } }),
  details: async ({ prk }) => ({ data: cards.find((card) => card.prk === prk) }),
  priceTrend: async () => null,
  ...overrides,
})
function subqMock(t) {
  const batches = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), subq.baseUrl + '/systemone')
    const body = JSON.parse(init.body)
    batches.push(body.state.split('\n').slice(1).map((line) => JSON.parse(line.slice(line.indexOf(' ') + 1)).TitleFa))
    return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map((key) => [key, { type: 'noul', noul: 0.99 }])) })
  })
  return batches
}

test('very low signal coded and codeless search cards consume no details budget', async () => {
  for (const [name, title] of [[remote, 'ریموت ساده'], ['ریموت سایلکس مدل RX-789', 'ریموت کنترل ساده']]) {
    const card = panel('junk', title, 113, 50000)
    const target = { productName: name, anchorPriceToman: 600000 }
    const scored = evaluate(target, { prk: 'junk', titleFa: title, priceToman: 50000 })
    assert.ok(scored.rejected && scored.score <= 15)
    assert.equal(assessDiscoveryEligibility(target, parseTitle(name), scored).eligible, false)
    assert.equal(assessDiscoveryEligibility(target, parseTitle(name), scored, { fromSimilarOrKnown: true }).eligible, false)
    let details = 0
    const result = await resolveTorobSource(fixture([card], { ...target, details: async () => { details++; return { data: card } } }))
    assert.equal(details, 0)
    assert.equal(result.offers.length, 0)
    assert.equal(result.torob.torobEvidence.find((e) => e.prk === 'junk').local.hardVeto, undefined)
  }
})

const [kind, brand, ...model] = productName.split(' ')
const brandOnly = [kind, brand].join(' ')
const unbranded = [kind, ...model].join(' ')
const reviewHint = ({ prk, titleFa }) => ({ prk, title: titleFa, relationStatus: 'review_required', identityStatus: 'REVIEW_REQUIRED' })

test('origin cannot supply missing identity evidence, but incomplete and technically related cards stay discoverable', () => {
  for (const name of [productName, unbranded]) {
    const target = { productName: name }
    const assess = (card) => assessDiscoveryEligibility(target, parseTitle(name), card, { fromSimilarOrKnown: true })
    const noise = match(name, kind)
    assert.ok(noise.rejected && noise.score <= 15)
    assert.equal(assess(noise).eligible, false)
    assert.equal(assess({ ...noise, score: 25, rawScore: 40 }).eligible, false)
    assert.equal(assess(match(name, '')).eligible, true)
  }
  const name = productName + ' 433'
  const technical = match(name, kind + ' 433')
  assert.ok(technical.rejected && technical.score <= 15)
  for (const fromSimilarOrKnown of [false, true]) {
    const eligibility = assessDiscoveryEligibility({ productName: name }, parseTitle(name), technical, { fromSimilarOrKnown })
    assert.ok(eligibility.matchedTechnicalAttrs.length)
    assert.equal(eligibility.eligible, true)
  }
})

test('a missing seller title cannot turn a rejected panel into a review link without plausible card evidence', async () => {
  for (const [name, title, score, expected] of [
    [productName, kind, 8, 'IDENTITY_MISMATCH'],
    [productName, brandOnly, 20, 'IDENTITY_MISMATCH'],
    [brandOnly, kind, 35, 'IDENTITY_MISMATCH'],
    [remote, 'ریموت 433', 25, 'REVIEW_REQUIRED'],
  ]) {
    const card = panel('direct', title)
    card.offers[0].listingTitle = null
    const scored = match(name, title)
    assert.ok(scored.rejected)
    assert.equal(scored.score, score)
    const inspection = inspectSellerOffers({ productName: name }, parseTitle(name), scored, card.offers,
      { complete: true, truncated: false, cardSource: 'product_details' })
    assert.equal(inspection.sellerAssessments[0].status, 'REVIEW_REQUIRED')
    assert.equal(inspection.result.status, expected)
    assert.equal(inspection.result.rejected, expected === 'IDENTITY_MISMATCH')
    const source = await resolveTorobSource(fixture([card], { productName: name, prk: card.prk, matchConfig: {} }))
    assert.equal(source.torob.identityStatus, expected)
    assert.equal(buildLinkRecordsFromSource({ productId: 1, source, now })[0].relationStatus,
      expected === 'IDENTITY_MISMATCH' ? 'rejected' : 'review_required')
  }
})

test('review hints get no priority bonus or preferred slot for a rejected card', async () => {
  const weak = panel('old', brandOnly)
  const cards = [weak, panel('ordinary', weak.titleFa), panel('strong', expanded)]
  const details = []
  const source = await resolveTorobSource(fixture(cards, {
    knownPrkHints: [reviewHint(weak)], matchConfig: {}, budgets: { maxDetails: 1 },
    details: async ({ prk }) => { details.push(prk); return { data: cards.find((card) => card.prk === prk) } },
  }))
  const priority = (prk) => source.torob.search.candidates.find((c) => c.prk === prk).inspectionPriority
  assert.equal(priority('old'), priority('ordinary'))
  assert.ok(priority('strong') > priority('old'))
  assert.deepEqual(details, ['strong'])
})

test('deep and fast discovery spend limited similar-product slots on brand-supported model evidence first', async () => {
  const seeds = Array.from({ length: 4 }, (_, i) => panel('seed-' + i, productName))
  const weaker = Array.from({ length: 4 }, (_, i) => panel('weak-' + i, unbranded, 4))
  const strong = panel('strong', expanded)
  assert.equal(match(productName, unbranded).score, match(productName, expanded).score)
  assert.ok(!match(productName, unbranded).supportsSubqApproval && match(productName, expanded).supportsSubqApproval)
  for (const [maxDetails, fast, reserved] of [[6, false, 1], [8, false, 2], [6, true, 2]]) {
    const details = []
    const beforeProbes = []
    const cards = [...seeds, ...weaker, strong]
    const source = await resolveTorobSource(fixture(weaker, {
      matchConfig: {}, budgets: { maxDetails }, knownPrkHints: seeds.map(({ prk }) => confirmed(prk)),
      identityMemory: fast ? recent : undefined,
      details: async ({ prk }) => { details.push(prk); return { data: cards.find((card) => card.prk === prk) } },
      similar: async () => {
        beforeProbes.push(details.length)
        const hits = !fast && beforeProbes.length === 1 ? [seeds[0]] : [...weaker, strong]
        return { data: { results: hits.map(row) } }
      },
    }))
    assert.equal(source.torob.discoveryPath, fast ? 'fast_known_prks' : 'deep_discovery')
    if (!fast) assert.deepEqual(beforeProbes, [maxDetails - reserved, maxDetails - reserved])
    assert.equal(details[maxDetails - reserved], strong.prk)
    assert.equal(details.length, maxDetails)
  }
})

test('deep discovery backfills unused detail slots and preserves a nearly full confirmed set', async () => {
  const cards = Array.from({ length: 8 }, (_, i) => panel('card-' + i, productName))
  for (const knownCount of [4, 7]) {
    const details = []
    const beforeProbes = []
    await resolveTorobSource(fixture(cards, {
      matchConfig: {}, budgets: { maxDetails: 8 },
      knownPrkHints: cards.slice(0, knownCount).map(({ prk }) => confirmed(prk)),
      details: async ({ prk }) => { details.push(prk); return { data: cards.find((card) => card.prk === prk) } },
      similar: async () => { beforeProbes.push(details.length); return { data: { results: [] } } },
    }))
    assert.deepEqual(beforeProbes, knownCount === 7 ? [8, 8] : [6, 6])
    assert.deepEqual(details.sort(), cards.map((card) => card.prk))
  }
})

test('four stale review links leave room for a SubQ sibling and alias-based incremental discovery on the next run', async (t) => {
  const batches = subqMock(t)
  const seeds = Array.from({ length: 4 }, (_, i) => panel('seed-' + i, productName))
  const noise = Array.from({ length: 4 }, (_, i) => panel('stale-' + i, kind))
  const knownPrkHints = [...seeds.map(({ prk }) => confirmed(prk)), ...noise.map(reviewHint)]
  const learned = panel('learned', expanded, 2)
  const wrong = panel('conflict', sibling)
  const added = panel('new', expanded)
  const details = []
  const cards = [...seeds, ...noise, learned, wrong, added]
  const options = {
    budgets: { maxDetails: 8 },
    details: async ({ prk }) => { details.push(prk); return { data: cards.find((card) => card.prk === prk) } },
  }
  const first = await resolveTorobSource(fixture(seeds, {
    ...options, knownPrkHints, knownPrks: knownPrkHints.map((h) => h.prk),
    similar: async () => ({ data: { results: [wrong, learned].map(row) } }),
  }))
  const report = first.torob
  const prks = (cards) => cards.map((c) => c.prk).sort()
  assert.equal(report.discoveryPath, 'deep_discovery')
  assert.deepEqual(report.skippedRejectedPrks.slice().sort(), prks(noise))
  assert.deepEqual(details.sort(), prks([...seeds, learned]))
  assert.ok(report.rejectedPanelPrks.includes(wrong.prk))
  assert.equal(report.subqCalls, 1)
  assert.deepEqual(report.subqBatchIdentity.confirmedPrks, [learned.prk])
  assert.deepEqual(batches, [[expanded]])
  assert.deepEqual(report.selectedPanelPrks.slice().sort(), details)
  const sellers = (source) => source.offers.filter((o) => o.torobIdentity.status === 'MATCH_CONFIRMED').map((o) => o.shopId).sort()
  assert.deepEqual(sellers(first), [...seeds, learned].flatMap((c) => c.offers.map((o) => o.shopId)).sort())

  const memory = nextIdentityMemory(null, first, now, knownPrkHints)
  assert.deepEqual(memory.verifiedAliases.map((a) => [a.sourcePrk, a.source, a.value]), [[learned.prk, 'subq', expanded.split(' ').at(-1)]])
  const graph = new InMemoryTorobHybridIndex()
  graph.upsertCards(report.search.candidates.map((c) => ({ prk: c.prk, titleFa: c.inspection?.titleFa ?? c.titleFa, specs: c.detailSpecs })))
  graph.upsertProductLinks(buildLinkRecordsFromSource({ productId: 1, source: first, now }))
  const later = new Date(now.getTime() + 1000)
  details.length = 0
  const second = await resolveTorobSource(fixture([], {
    ...options, now: later, knownPrkHints: [...graph.getProductLinks(1, later), ...noise.map(reviewHint)], identityMemory: memory,
    similar: async () => ({ data: { results: [wrong, learned, added].map(row) } }),
  }))
  assert.equal(second.torob.discoveryPath, 'fast_known_prks')
  assert.deepEqual(second.torob.reusedConfirmedPrks.slice().sort(), report.selectedPanelPrks.slice().sort())
  assert.deepEqual(second.torob.newSimilarPrksFound, [added.prk])
  assert.deepEqual(details.sort(), prks([...seeds, learned, added]))
  assert.ok(second.torob.selectedPanelPrks.includes(added.prk))
  assert.deepEqual(sellers(second), [...sellers(first), added.offers[0].shopId].sort())
  assert.equal(second.torob.subqCalls, 0)
  assert.equal(batches.length, 1)
  assert.ok(second.torob.torobRequests < report.torobRequests)
  t.diagnostic(`Torob requests fell from ${report.torobRequests} to ${second.torob.torobRequests} with ${sellers(second).length} confirmed sellers`)
})

test('deep → fast → incremental → drift preserves market coverage, live prices and scoped SubQ calls', async (t) => {
  const batches = subqMock(t)
  const graph = new InMemoryTorobHybridIndex()
  // Hold both caches warm but charge the same history lookup on each run.
  const cache = new TorobDiscoveryCache({ priceTrendTtlMs: 0, searchTtlMs: 0 })
  let identityMemory
  let cards = [panel('seed', productName, 4), panel('expanded', expanded), panel('wrong', sibling)]
  async function run(n) {
    const stamp = new Date(now.getTime() + n * 1000)
    const knownPrkHints = graph.getProductLinks(1, stamp)
    const calls = { search: 0, details: [], similar: [], trend: 0 }
    let similarActive = false
    let overlap = false
    const before = batches.length
    const source = await resolveTorobSource(fixture(cards, {
      now: stamp, cache, identityMemory, knownPrkHints,
      search: async () => { calls.search++; await delay(8); return { data: { results: [row(cards[0])] } } },
      details: async ({ prk }) => {
        calls.details.push(prk)
        overlap ||= similarActive
        await delay(6)
        return { data: cards.find((card) => card.prk === prk) }
      },
      similar: async ({ prk }) => {
        calls.similar.push(prk)
        similarActive = true
        await delay(5)
        similarActive = false
        return { data: { results: cards.map(row) } }
      },
      priceTrend: async () => { calls.trend++; return null },
    }))
    const report = source.torob
    assert.equal(report.torobRequests, calls.search + calls.details.length + calls.similar.length + calls.trend)
    assert.equal(report.subqCalls, batches.length - before)
    assert.equal(report.status, 'MATCH_CONFIRMED', report.reason)
    assert.ok(!calls.details.includes('wrong'))
    if (report.discoveryPath === 'fast_known_prks') {
      assert.equal(calls.search, 0)
      assert.deepEqual(calls.similar, ['seed'])
      assert.ok(overlap)
      assert.deepEqual(report.skippedRejectedPrks, ['wrong'])
    }
    graph.upsertCards(report.search.candidates.map((c) => ({ prk: c.prk, titleFa: c.inspection?.titleFa ?? c.titleFa, specs: c.detailSpecs })))
    graph.upsertProductLinks(buildLinkRecordsFromSource({ productId: 1, source, now: stamp }))
    identityMemory = nextIdentityMemory(identityMemory, source, stamp, knownPrkHints)
    return { ...report, calls, sellers: source.offers.filter((o) => o.torobIdentity.status === 'MATCH_CONFIRMED') }
  }

  const first = await run(0)
  assert.equal(first.discoveryPath, 'deep_discovery')
  assert.deepEqual(first.calls.similar, ['seed'])
  assert.equal(first.subqCalls, 1)
  assert.deepEqual(first.selectedPanelPrks, ['seed', 'expanded'])
  assert.equal(first.sellers.length, 5)
  assert.deepEqual(identityMemory.verifiedAliases, [{ kind: 'model_code', value: 'SG8-805Q', source: 'subq', sourcePrk: 'expanded', verifiedAt: now.toISOString() }])
  assert.equal(graph.getProductLinks(1, now).find((h) => h.prk === 'wrong').identityStatus, 'CONFIRMED_INCOMPATIBLE')
  assert.ok(buildSearchQueryPlan(productName, null, identityMemory.verifiedAliases).some((q) => q.query === 'SG8-805Q'))
  cards[1] = panel('expanded', expanded, 1, 620000)
  const second = await run(1)
  assert.equal(second.discoveryPath, 'fast_known_prks')
  assert.equal(second.subqCalls, 0)
  assert.deepEqual(second.calls.details.sort(), ['expanded', 'seed'])
  assert.deepEqual(second.selectedPanelPrks, first.selectedPanelPrks)
  assert.deepEqual(second.sellers.map((o) => o.shopId).sort(), first.sellers.map((o) => o.shopId).sort())
  assert.equal(second.sellers.find((o) => o.shopId === 'expanded-0').price, 620000)
  assert.equal(second.coverage.status, first.coverage.status)
  assert.deepEqual([first.torobRequests, second.torobRequests], [6, 4])
  assert.deepEqual([first.calls.search, second.calls.search], [2, 0])
  assert.equal(identityMemory.verifiedAliases[0].verifiedAt, now.toISOString(), 'reuse does not renew aliases')
  t.diagnostic('Equal coverage, 2 panels and 5 sellers. ' + [first, second].map((r) =>
    r.discoveryPath + ' ' + r.torobRequests + ' Torob, ' + r.subqCalls + ' SubQ, ' + r.elapsedMs + ' ms').join(' / '))

  const alternative = expanded.replace('-', '_')
  cards.push(panel('new', alternative))
  const third = await run(2)
  assert.equal(third.discoveryPath, 'fast_known_prks')
  assert.deepEqual(third.newSimilarPrksFound, ['new'])
  assert.deepEqual(batches[1], [alternative])
  assert.equal(third.sellers.length, 6)
  assert.ok(third.selectedPanelPrks.includes('new'))
  assert.ok(identityMemory.verifiedAliases.some((a) => a.sourcePrk === 'new'))
  cards[1] = panel('expanded', sibling)
  const drift = await run(3)
  assert.equal(drift.discoveryPath, 'deep_discovery')
  assert.equal(drift.driftFallbackTriggered, true)
  assert.ok(drift.search.queries.length > 0)
  assert.deepEqual(drift.driftedPrks, ['expanded'])
  assert.ok(!drift.selectedPanelPrks.includes('expanded'))
  assert.ok(!identityMemory.verifiedAliases.some((a) => a.sourcePrk === 'expanded'))
  assert.equal(graph.getProductLinks(1, now).find((h) => h.prk === 'expanded').relationStatus, 'rejected')
  assert.equal(drift.calls.details.filter((prk) => prk === 'expanded').length, 1)
})

test('the confirmed set has priority over new PRKs with bounded parallelism and explicit partial coverage', async (t) => {
  const batches = subqMock(t)
  const cards = Array.from({ length: 7 }, (_, i) => panel('known-' + i, productName))
  const extra = Array.from({ length: 4 }, (_, i) => panel('extra-' + i, productName))
  const hints = cards.map(({ prk }) => confirmed(prk))
  hints.at(-1).isPrimary = true
  for (const maxDetails of [4, 10]) {
    let active = 0
    let peak = 0
    const calls = []
    const seeds = []
    const result = await resolveTorobSource(fixture(cards, {
      knownPrkHints: hints, identityMemory: recent, budgets: { maxDetails, detailsConcurrency: 2 },
      similar: async ({ prk }) => { seeds.push(prk); return { data: { results: extra.map(row) } } },
      details: async ({ prk }) => {
        calls.push(prk)
        peak = Math.max(peak, ++active)
        await delay(2)
        active--
        return { data: panel(prk, productName) }
      },
    }))
    assert.deepEqual(seeds, ['known-6'])
    assert.equal(peak, 2)
    assert.equal(calls.length, Math.min(maxDetails, cards.length + 2))
    assert.ok(calls.slice(0, 7).every((key) => key.startsWith('known-')))
    assert.equal(result.torob.missingConfirmedPrks.length, Math.max(0, 7 - maxDetails))
    assert.equal(result.torob.coverage.status, 'partial')
    if (maxDetails < 7) assert.equal(result.torob.coverage.budgetExhaustedReason, 'details_requests')
    assert.equal(result.torob.discoveryPath, 'fast_known_prks')
  }
  assert.deepEqual(batches, [])
})

test('expired, future, untitled, extended and explicitly refreshed identities use deep discovery', async () => {
  const seed = panel('seed', productName, 4)
  for (const change of [
    { forceDeepDiscovery: true }, { mode: 'extended' }, { identityMemory: { ...recent, lastDeepDiscoveryAt: daysAgo(8) } },
    { knownPrkHints: [{ ...confirmed('seed'), lastVerifiedAt: daysAgo(15) }] },
    { knownPrkHints: [{ ...confirmed('seed'), lastVerifiedAt: daysAgo(-1) }] },
    { knownPrkHints: [confirmed('seed', '')] },
  ]) {
    const result = await resolveTorobSource(fixture([seed], {
      identityMemory: recent, knownPrkHints: [confirmed('seed')], ...change,
    }))
    assert.equal(result.torob.discoveryPath, 'deep_discovery')
    assert.ok(result.torob.search.queries.length)
  }
})

test('the current matcher can revalidate a historical rejection but keeps a proven sibling out', async (t) => {
  subqMock(t)
  const knownPrkHints = [expanded, sibling].map((title, i) => ({
    prk: 'old-' + i, title, relationStatus: 'rejected', identityStatus: 'CONFIRMED_INCOMPATIBLE', lastReason: 'legacy',
  }))
  const calls = []
  const source = await resolveTorobSource(fixture([], {
    knownPrkHints, details: async ({ prk }) => { calls.push(prk); return { data: panel(prk, expanded) } },
  }))
  assert.deepEqual(calls, ['old-0'])
  assert.deepEqual(source.torob.selectedPanelPrks, ['old-0'])
  assert.deepEqual(source.torob.skippedRejectedPrks, ['old-1'])
  assert.equal(source.torob.subqCalls, 1)
})

test('commercial aliases need live corroborating listings, expire in 30 days, and cannot override hard conflicts', async () => {
  const valid = panel('commercial', commercial)
  const get = (card, overrides = {}) => resolveTorobSource(fixture([card], { productName: remote, matchConfig: {}, ...overrides }))
  const source = await get(valid)
  const memory = nextIdentityMemory(null, source, now)
  assert.deepEqual(memory.verifiedAliases.map((a) => [a.value, a.source]), [['lenex', 'local_high_confidence']])
  const expired = { ...memory, verifiedAliases: memory.verifiedAliases.map((a) => ({ ...a, verifiedAt: daysAgo(31) })) }
  assert.deepEqual(freshAliases(expired, now), [])
  assert.deepEqual(nextIdentityMemory(memory, source, now, []).verifiedAliases, memory.verifiedAliases)
  assert.notEqual(match(remote, commercial.replace('433', '315'), memory.verifiedAliases).status, 'MATCH_CONFIRMED')
  const simulation = await get(valid, { matchConfig: { isSimulated: true } })
  assert.deepEqual(simulation.torob.learnedAliases, [])
  const own = await get(valid, { matchConfig: { ownShopIds: ['commercial-0'] } })
  assert.deepEqual(own.torob.learnedAliases, [])
  const insufficient = await get(panel('empty', commercial, 0))
  assert.deepEqual(insufficient.torob.learnedAliases, [])
  const review = await get(panel('review', commercial.replace('هاپینگ', '')))
  assert.deepEqual(review.torob.learnedAliases, [])
  assert.deepEqual(nextIdentityMemory(memory, { ...source, torob: { ...source.torob,
    learnedAliases: [], rejectedPanelPrks: ['commercial'] } }, now).verifiedAliases, [])
})

test('a changed detail spec invalidates only the affected PRK, even if the target omits that spec', async () => {
  const cards = [panel('seed', productName), panel('changed', productName, 1, 600000,
    { specs: [{ key: 'ولتاژ', value: '24' }] })]
  const source = await resolveTorobSource(fixture(cards, {
    knownPrkHints: [confirmed('seed'), { ...confirmed('changed'), specs: [{ key: 'ولتاژ', value: '12' }] }],
    identityMemory: recent,
  }))
  assert.equal(source.torob.discoveryPath, 'deep_discovery')
  assert.deepEqual(source.torob.driftedPrks, ['changed'])
  assert.deepEqual(source.torob.selectedPanelPrks, ['seed'])
  assert.equal(source.torob.subqCalls, 0)
})

test('unavailable, empty and unpriced markets expand discovery without erasing previously verified identity', async () => {
  const memory = { ...recent, verifiedAliases: [{ value: 'SG8-805Q', kind: 'model_code', sourcePrk: 'known', source: 'subq', verifiedAt: daysAgo(1) }] }
  for (const read of [{ unavailable: true }, { data: panel('known', expanded, 0) }, { data: panel('known', expanded, 1, 0) }]) {
    const source = await resolveTorobSource(fixture([], {
      identityMemory: memory, knownPrkHints: [confirmed('known', expanded)], details: async () => read,
    }))
    assert.equal(source.torob.discoveryPath, 'deep_discovery')
    assert.equal(source.torob.driftFallbackTriggered, true)
    assert.deepEqual(source.torob.driftedPrks, [])
    assert.deepEqual(nextIdentityMemory(memory, source, now).verifiedAliases, memory.verifiedAliases)
  }
})

test('MCP repricing sends a verified address for both live calls without a name search', async (t) => {
  const { fetchViaTorobMcpServer } = load('src/lib/sources/torob-mcp-client.ts')
  const calls = []
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { params } = JSON.parse(init.body)
    calls.push(params)
    const payload = params.name === 'product_details'
      ? { prk: 'seed', name_fa: productName, offer_count: 1, offers: [{ shop_id: '1', shop_name: 'Seller',
        product_title: productName, price_toman: 600000, available: true }], in_person_sellers: [] }
      : params.name === 'similar_products' ? { products: [] } : { series: [] }
    return Response.json({ result: { structuredContent: payload } })
  })
  const source = await fetchViaTorobMcpServer({ mcpUrl: 'https://fixture.invalid/mcp', productName, now,
    knownPrkHints: [confirmed('seed')], identityMemory: recent })
  assert.equal(source.torob.discoveryPath, 'fast_known_prks')
  assert.equal(source.torob.torobRequests, calls.length)
  assert.deepEqual(calls.map((c) => c.name).sort(), ['price_history', 'product_details', 'similar_products'])
  for (const { arguments: args } of calls.filter((c) => c.name !== 'price_history')) {
    assert.equal(args.query, undefined)
    assert.equal(new URL(args.details_url).searchParams.get('prk'), 'seed')
  }
})

test('a limited search budget preserves one probe, including when a direct link supplies the seed', async () => {
  const seed = panel('seed', productName, 4)
  for (const prk of [undefined, seed.prk]) {
    const result = await resolveTorobSource(fixture([seed], {
      prk, budgets: { maxSearchRequests: prk ? 1 : 2, searchContinuationRequests: 0 },
      similar: async () => ({ data: { results: [] } }),
    }))
    assert.equal(result.torob.search.queries.length, prk ? 0 : 1)
    assert.equal(result.torob.coverage.similarProbesExecuted, 1)
    assert.equal(result.torob.coverage.yieldContinuationRequestsUsed, 0)
  }
})

const testUrl = process.env.TOROB_TEST_DATABASE_URL
test('PostgreSQL round trip retains catalog evidence and identity across simulation, failed reads and drift', { skip: !testUrl }, async (t) => {
  const url = new URL(testUrl)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname.endsWith('_test'))
  const db = load('src/db/index.ts')
  const oldPool = db.pool
  const client = new (require('pg').Client)({ connectionString: testUrl })
  await client.connect()
  t.after(async () => {
    db.pool = oldPool
    await client.query('ROLLBACK')
    await client.end()
  })
  await client.query('BEGIN')
  db.pool = client
  const sku = require('node:crypto').randomUUID()
  const { rows: [product] } = await client.query('INSERT INTO products (name, sku) VALUES ($1, $2) RETURNING id', [productName, sku])
  const productId = product.id
  const opts = { productId, productName, sku, hybridIndexEnabled: false, now }
  const getMemory = async () => (await client.query('SELECT identity_memory FROM products WHERE id=$1', [productId])).rows[0].identity_memory
  const specs = [{ key: 'ولتاژ', value: '12' }]
  const seed = panel('db-seed', productName, 4, 600000, { titleEn: 'Silex SG8Q', specs })
  const alias = panel('db-alias', expanded)
  const wrong = panel('db-wrong', sibling)
  subqMock(t)
  const first = await resolveTorobSource(fixture([seed], {
    similar: async () => ({ data: { results: [row(alias), row(wrong)] } }),
    details: async ({ prk }) => ({ data: prk === seed.prk ? seed : alias }),
  }))
  await persistDiscoveryGraphAndCatalog({ ...opts, source: first, isSimulated: true })
  assert.equal(await getMemory(), null)
  assert.deepEqual((await loadProductDiscoveryHints(opts)).knownPrks, [])
  await persistDiscoveryGraphAndCatalog({ ...opts, source: first })
  const identityMemory = await getMemory()
  assert.equal(identityMemory.verifiedAliases[0].value, 'SG8-805Q')
  const { knownPrkHints } = await loadProductDiscoveryHints(opts)
  assert.equal(knownPrkHints.length, 3)
  const primary = knownPrkHints.find((h) => h.isPrimary)
  assert.equal(primary.title, productName)
  assert.equal(primary.titleEn, seed.titleEn)
  assert.deepEqual(primary.specs, specs)
  assert.equal(primary.reportedSellerCount, 4)
  const rejected = knownPrkHints.find((h) => h.prk === wrong.prk)
  assert.equal(rejected.identityStatus, 'CONFIRMED_INCOMPATIBLE')
  assert.ok(rejected.lastReason)
  const repeat = { identityMemory, knownPrkHints }
  const second = await resolveTorobSource(fixture([seed, alias], {
    ...repeat, similar: async () => ({ data: { results: [row(wrong)] } }),
    details: async ({ prk }) => prk === alias.prk ? { issue: 'details_timeout' } : { data: seed },
  }))
  assert.equal(second.torob.discoveryPath, 'fast_known_prks')
  assert.equal(second.torob.coverage.status, 'partial')
  assert.deepEqual(second.torob.missingConfirmedPrks, [alias.prk])
  await persistDiscoveryGraphAndCatalog({ ...opts, ...repeat, source: second })
  assert.deepEqual((await getMemory()).verifiedAliases, identityMemory.verifiedAliases)
  assert.equal((await loadProductDiscoveryHints(opts)).knownPrkHints.find((h) => h.prk === alias.prk).identityStatus, 'MATCH_CONFIRMED')
  const changed = await resolveTorobSource(fixture([seed, panel(alias.prk, sibling)], repeat))
  await persistDiscoveryGraphAndCatalog({ ...opts, ...repeat, source: changed })
  assert.deepEqual((await getMemory()).verifiedAliases, [])
  assert.equal((await loadProductDiscoveryHints(opts)).knownPrkHints.find((h) => h.prk === alias.prk).identityStatus, 'CONFIRMED_INCOMPATIBLE')
})
