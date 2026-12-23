'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { loadTsModule: load } = require('./helpers/ts-loader.cjs')
const { phoneticSkeleton } = load('src/lib/pricing/match/text.ts')
const { parseTitle, parseIdentityTitle } = load('src/lib/pricing/match/parse.ts')
const { evaluateTorobCandidate: evaluate, areCompatibleConfirmedIdentities, selectBestTorobSearchMatch } = load('src/lib/pricing/matcher.ts')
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
const recent = { verifiedAliases: [], lastDeepDiscoveryAt: daysAgo(0.5), updatedAt: daysAgo(0.5) }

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

test('precise bilingual model queries preserve the tier and use seller order before any overflow', async () => {
  const exact = buildSearchQueryPlan('Brand AB1 LITE')
  assert.deepEqual(exact.map(q => [q.query, q.sort]), [['Brand AB1 LITE', 'sellers']])
  for (const model of ['AB1 LITE', 'AB1-PRO', 'XYZ991-PLUS', 'AB1']) {
    const name = 'دزدگیر اماکن سایلکس ' + model
    const plan = buildSearchQueryPlan(name)
    const precise = 'silex ' + model.replace('-', ' ').toLowerCase()
    assert.equal(plan.filter(q => q.sort === 'sellers').length, 1)
    if (model !== 'AB1') {
      assert.ok(plan.some(q => q.phase === 'fast' && q.query.toLowerCase() === precise.replace('silex', 'سایلکس')))
      assert.ok(plan.filter(q => q.strategy === 'model_code').every(q => parseTitle(q.query).features.tier))
    }
    const calls = []
    const main = panel('main', name)
    const source = await resolveTorobSource(fixture([main], {
      productName: name, matchConfig: {}, budgets: { maxSearchRequests: 2, searchContinuationRequests: 0 },
      search: async req => {
        calls.push([req.query.toLowerCase(), req.sort])
        const hit = req.query.toLowerCase() === precise && req.sort === 'sellers'
        return { data: { results: hit ? [{ ...row(main), seller_count: '۲۰۰' }] : [] } }
      },
    }))
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1], [precise, 'sellers'])
    assert.equal(source.torob.search.candidates[0].sellerCount, 200)
  }
})

test('search count aliases, duplicates and unknown counts remain visible in the trace', async () => {
  const cards = ['rising', 'falling', 'text', 'unknown', 'zero'].map(id => panel(id, productName))
  const source = await resolveTorobSource(fixture(cards, {
    matchConfig: {}, search: async ({ sort }) => {
      const first = sort === 'popularity'
      const counts = [
        first ? { shop_count: 1 } : { sellers_count: '۷۹' },
        first ? { sellerCount: 50 } : { shop_count: 0 },
        { shop_name: 'نام فروشگاه', shop_text: 'در ۲۶ فروشگاه' },
        { shop_count: -1, sellers_count: 1.5, seller_count: 'invalid', offer_count: Infinity },
        { shops_count: 0 },
      ]
      return { data: { results: cards.map((c, i) => ({ prk: c.prk, name1: c.titleFa, ...counts[i] })) } }
    },
  }))
  assert.deepEqual(Object.fromEntries(source.torob.search.candidates.map(c => [c.prk, c.sellerCount])),
    { rising: 79, falling: 50, text: 26, unknown: null, zero: 0 })
})

test('interactive details exhaust eligible multi-seller panels in descending order before singletons', async () => {
  const name = 'دزدگیر اماکن سایلکس AB1 LITE'
  const alt = 'سیستم اعلام سرقت سایلکس AB1-LITE'
  const counts = [200, 50, 13, 2]
  const singles = Array.from({ length: 10 }, (_, i) => panel('single-' + i, name))
  const markets = counts.map(n => panel('market-' + n, alt, 1, 600000, { sellerRows: n }))
  const vetoed = [alt + ' با تمام لوازم', alt + ' با چشمی و متعلقات', alt + ' پک کامل',
    alt.replace('AB1', 'AB2'), alt.replace('AB1', 'AB1-Q'), alt.replace('AB1', 'AB1-805Q'),
    alt.replace('سایلکس', 'هایک ویژن'), alt.replace('-LITE', ''), alt.replace('LITE', 'PRO')]
    .map((title, i) => panel('veto-' + i, title, 1, 600000, { sellerRows: 200 }))
  for (const maxDetails of [1, 5, 8]) {
    const calls = []
    const cards = [...singles, ...vetoed, ...markets.slice().reverse()]
    const source = await resolveTorobSource(fixture(cards, {
      productName: name, matchConfig: {}, budgets: { maxDetails, maxPerTitleBucket: 1 },
      knownPrkHints: singles.map(reviewHint),
      details: async ({ prk, sellerCount }) => {
        calls.push([prk, sellerCount])
        return { data: cards.find(c => c.prk === prk) }
      },
    }))
    assert.deepEqual(calls.map(([, n]) => n), [...counts, 1, 1, 1, 1].slice(0, maxDetails))
    assert.ok(calls.every(([prk]) => !prk.startsWith('veto-')))
    assert.ok(vetoed.every(c => source.torob.search.candidates.find(t => t.prk === c.prk).status === 'IDENTITY_MISMATCH'))
  }
})

test('spaced single-letter suffixes preserve the complete code, including a numeric middle segment', () => {
  for (const [canonical, forms] of [
    ['AB12C', ['AB12 C', 'AB12-C', 'ab۱۲‌c']],
    ['AB12805C', ['AB12 805 C', 'AB12 805C', 'AB12-805 C', 'AB12-805C']],
    ['XX8805Q', ['XX8 805 Q', 'XX8-805Q']],
  ]) {
    for (const form of forms) {
      assert.deepEqual(parseTitle(form).codes.map((c) => c.canon), [canonical], form)
      const result = match('دزدگیر سایلکس مدل ' + canonical, 'دزدگیر سایلکس مدل ' + form)
      assert.equal(result.codeRelation, 'equal', form)
      assert.equal(result.status, 'MATCH_CONFIRMED', form)
    }
  }
  const specs = parseTitle('AB12 12 V 25 W 32 GB')
  assert.deepEqual(specs.codes.map((c) => c.canon), ['AB12'])
  assert.deepEqual(specs.attrs, { volt: [12], watt: [25], cap: [32] })
  assert.deepEqual(parseTitle('AB12 C DE34 S').codes.map((c) => c.canon), ['AB12C', 'DE34S'])
})

test('a compatible short seller title retains its independent score while the expanded panel stays on review', async () => {
  const card = panel('expanded-review', expanded.replace('SG8-805Q', 'SG8 805 Q'), 3)
  const forms = ['SG8Q', 'SG8-Q', 'SG8 Q']
  card.offers.forEach((o, i) => { o.listingTitle = productName.replace('SG8Q', forms[i]) })
  for (const form of forms) {
    const name = productName.replace('SG8Q', form)
    const result = match(name, card.titleFa)
    assert.equal(result.codeRelation, 'tail')
    assert.equal(result.status, 'REVIEW_REQUIRED')
    const inspection = inspectSellerOffers({ productName: name }, parseTitle(name), result, card.offers,
      { complete: true, truncated: false, cardSource: 'product_details' })
    assert.equal(inspection.result.status, 'REVIEW_REQUIRED')
    assert.equal(inspection.sellerCorroborated, false)
    for (const seller of inspection.sellerAssessments) {
      assert.equal(seller.status, 'MATCH_CONFIRMED')
      assert.equal(seller.identityScore, match(name, seller.sellerListingTitle).score)
      assert.ok(seller.identityScore > 65)
      assert.deepEqual(seller.conflictingAttributes, [])
    }
  }
  for (const titleEn of [null, 'SG8-Q']) {
    const source = await resolveTorobSource(fixture([{ ...card, titleEn }], { matchConfig: {} }))
    assert.equal(source.torob.identityStatus, 'REVIEW_REQUIRED')
    assert.equal(source.offers.length, 3)
    assert.ok(source.offers.every((o) => o.torobIdentity.status === 'REVIEW_REQUIRED' &&
      o.torobIdentity.assessment.status === 'MATCH_CONFIRMED' && o.torobIdentity.identityScore > 65))
  }
})

test('spacing never overrides a different series, suffix, edition, pack, accessory or conflicting expansion', () => {
  for (const [name, bad] of [
    [productName, 'SG8 S'], [productName, 'SG9 805 Q'], [productName, 'SG8 805 S'],
    [productName, 'SG8 Q Lite'], [productName, 'SG8 Q بسته ۲ عددی'], [productName, 'SG8 Q به همراه باتری'],
    [productName, 'SG8 Q × ۲'], [productName.replace('SG8Q', 'SG8X'), 'SG8 × ۲'],
    [expanded, 'SG8 806 Q'], [expanded, 'SG8 805 Q Lite'], [expanded, 'SG8 805 Q به همراه ریموت'],
    [expanded, 'SG8 805 Q با دو ریموت'], [expanded, 'SG8 805 Q به همراه چشمی'],
  ]) {
    const listingTitle = 'دزدگیر سایلکس مدل ' + bad
    assert.equal(match(name, listingTitle).status, 'IDENTITY_MISMATCH', bad)
    const inspection = inspectSellerOffers({ productName: name }, parseTitle(name), match(name, name),
      [{ shopName: 'other', listingTitle, price: 500000 }], { complete: true, truncated: false })
    assert.equal(inspection.sellerAssessments[0].status, 'IDENTITY_MISMATCH', bad)
  }
  const conflict = inspectSellerOffers({ productName }, parseTitle(productName), match(productName, expanded),
    [{ shopName: 'other', listingTitle: expanded.replace('805', '806'), price: 500000 }], { complete: true, truncated: false })
  assert.equal(conflict.sellerAssessments[0].status, 'REVIEW_REQUIRED')
  assert.match(conflict.sellerAssessments[0].confidenceReason, /کد مدل.*متناقض/)
  assert.ok(conflict.sellerAssessments[0].identityScore <= 65)
})

const alarmTitles = [
  'دزدگیر سیمکارتی سایلکس مدل SG8-805Q',
  'دزدگیر سیم کارتی سایلکس مدل SG8-805Q',
  'دزدگیر سایلکس مدل SG8-805Q | دارای 4 رله',
  'پنل دزدگیر سایلکس مدل SG8-805Q',
  'پنل مرکزی سیم‌کارتی دزدگیر سایلکس مدل SG8-805Q',
]

test('same-model alarm titles stay compatible across all ten pairs and the ranked group', () => {
  const target = { productName: alarmTitles[0] }
  const cards = alarmTitles.map((title, i) => panel('alarm-' + i, title))
  const results = cards.map((card) => evaluate(target, card))
  for (const [i, result] of results.entries()) {
    assert.equal(result.status, 'MATCH_CONFIRMED', alarmTitles[i])
    assert.equal(result.identityKey, 'code:SG8805Q')
    assert.equal(result.parsed.head?.cls, 'alarm', alarmTitles[i])
    for (const other of results.slice(i + 1)) assert.ok(areCompatibleConfirmedIdentities(result, other))
  }
  const group = selectBestTorobSearchMatch(target, cards)
  assert.ok(group.confident)
  assert.equal(group.allRanked.filter((r) => r.status === 'MATCH_CONFIRMED').length, 5)
})

test('Decision #537 title patterns keep all five panels and their sellers confirmed in local discovery', async () => {
  const cards = alarmTitles.map((title, i) => panel('alarm-' + i, title))
  const source = await resolveTorobSource(fixture(cards, { productName: alarmTitles[0], matchConfig: {} }))
  assert.equal(source.torob.identityStatus, 'MATCH_CONFIRMED')
  assert.deepEqual([...source.torob.selectedPanelPrks].sort(), cards.map((card) => card.prk))
  assert.equal(source.torob.uniqueConfirmedExternalSellers, 5)
  assert.equal(source.offers.filter((offer) => offer.torobIdentity.status === 'MATCH_CONFIRMED').length, 5)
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

test('one detail slot goes to the supported multi-seller panel regardless of input order, without approving it', async () => {
  const main = panel('large', expanded.replace('SG8-805Q', 'SG8 805 Q'), 18)
  const single = panel('exact', productName)
  const wrong = panel('different', sibling, 50)
  const weak = panel('weak', unbranded, 45)
  for (const cards of [[single, wrong, weak, main], [main, weak, wrong, single]]) {
    const calls = []
    const source = await resolveTorobSource(fixture(cards, {
      matchConfig: {}, budgets: { maxDetails: 1 }, knownPrkHints: [reviewHint(single)],
      details: async ({ prk }) => { calls.push(prk); return { data: cards.find((c) => c.prk === prk) } },
    }))
    assert.deepEqual(calls, [main.prk])
    assert.equal(source.torob.coverage.budgetExhaustedReason, 'details_requests')
    assert.equal(source.torob.identityStatus, 'REVIEW_REQUIRED')
    assert.ok(source.offers.every(o => o.torobIdentity.status !== 'MATCH_CONFIRMED'))
  }
})

test('own-store hints and search shop names break evidence ties, without bypassing the identity veto', async () => {
  const ordinary = panel('a', productName)
  const own = panel('z', productName)
  const wrong = panel('wrong', sibling, 40)
  const cards = [ordinary, wrong, own]
  for (const fromMemory of [true, false]) {
    const calls = []
    const source = await resolveTorobSource(fixture(cards, {
      matchConfig: { ownShopNames: ['فروشگاه نمونه'] }, budgets: { maxDetails: 1 },
      knownPrkHints: fromMemory ? cards.map(c => ({ ...reviewHint(c), ownStorePresent: c !== ordinary })) : [],
      search: async () => ({ data: { results: cards.map(c => ({
        ...row(c), shop_name: !fromMemory && c !== ordinary ? 'فروشگاه‌نمونه' : undefined,
      })) } }),
      details: async ({ prk }) => { calls.push(prk); return { data: cards.find(c => c.prk === prk) } },
    }))
    assert.deepEqual(calls, [own.prk])
    assert.ok(!source.torob.selectedPanelPrks.includes(wrong.prk))
  }
})

test('a full queue of previously confirmed singletons leaves a slot for a consolidated market', async () => {
  const cards = [panel('primary', productName), panel('edge', productName), panel('market', expanded, 15)]
  const knownPrkHints = cards.slice(0, 2).map(({ prk }, i) => ({
    ...confirmed(prk), isPrimary: i === 0, externalCompetitorCount: 1,
  }))
  const calls = []
  const source = await resolveTorobSource(fixture(cards, {
    matchConfig: {}, knownPrkHints, budgets: { maxDetails: 2 },
    details: async ({ prk }) => { calls.push(prk); return { data: cards.find(c => c.prk === prk) } },
  }))
  assert.deepEqual(calls, ['primary', 'market'])
  assert.deepEqual(source.torob.missingConfirmedPrks, ['edge'])
  assert.equal(source.torob.budgetExhaustedReason, 'details_requests')
  assert.deepEqual(source.torob.selectedPanelPrks, ['primary'])
  assert.ok(source.torob.reviewPanelPrks.includes('market'))
})

test('55 offers across panels keep the high-scoring own row visible without pricing any unverified seller', async () => {
  const main = panel('large', expanded.replace('SG8-805Q', 'SG8 805 Q'), 53)
  const titles = ['SG8 Q', 'SG8-Q', 'SG8 805 Q', 'SG8 S', 'SG8 Q Lite', 'SG8 Q بسته ۲ عددی', 'SG8 Q به همراه ریموت']
  main.offers.forEach((o, i) => { o.listingTitle = productName.replace('SG8Q', titles[i % titles.length]) })
  const single = panel('single', productName)
  const ad = panel('advertised', productName)
  ad.offers[0].isAd = true
  const config = structuredClone(load('src/lib/pricing/types.ts').DEFAULT_PROFILE_CONFIG)
  config.filters.ownShopIds = [main.offers[0].shopId]
  const source = await resolveTorobSource(fixture([single, ad, main], {
    matchConfig: { ownShopIds: config.filters.ownShopIds },
  }))
  const { runPricingPipeline } = load('src/lib/pricing/engine.ts')
  const result = runPricingPipeline(source, { productId: 1, productName, now, costPrice: 350000, config, supplierQuotes: [] })
  const own = result.offers.find(o => o.shopId === main.offers[0].shopId)
  assert.equal(result.offers.length, 55)
  assert.equal(own.radarStatus, 'own_shop')
  assert.ok(own.torobIdentity.identityScore > 65)
  assert.equal(own.torobIdentity.status, 'REVIEW_REQUIRED')
  assert.equal(result.steps.find(s => s.step === 'listing').data.ownOnly, false)
  assert.deepEqual(result.offers.filter(o => o.included).map(o => o.shopId), [single.offers[0].shopId])
  assert.deepEqual([...new Set(result.offers.map(o => o.radarStatus))].sort(),
    ['identity_mismatch', 'identity_review', 'included', 'market_excluded', 'own_shop'])
})

test('a small detail budget keeps room for a strong new similar panel and backfills an empty probe', async () => {
  const singles = [panel('first', productName), panel('second', productName), panel('third', productName)]
  const main = panel('new', expanded, 16)
  for (const hits of [[panel('similar-single', productName), main], []]) {
    const calls = []
    const cards = [...singles, ...hits]
    await resolveTorobSource(fixture(singles, {
      matchConfig: {}, budgets: { maxDetails: 2 },
      details: async ({ prk }) => { calls.push(prk); return { data: cards.find(c => c.prk === prk) } },
      similar: async () => ({ data: { results: hits.map(row) } }),
    }))
    assert.equal(calls.length, 2)
    assert.equal(new Set(calls).size, 2)
    assert.equal(calls.includes(main.prk), hits.length > 0)
  }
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
      assert.deepEqual(calls.similar, identityMemory.lastCoverageStatus === 'SUFFICIENT' ? ['seed'] : ['seed', 'expanded'])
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
  assert.deepEqual([first.torobRequests, second.torobRequests], [6, 5])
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
    assert.equal(calls.length, Math.min(maxDetails, cards.length + 3))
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

test('Decision #530 replay keeps four stale low-score links out and finds a corroborated tail on the second seed', async (t) => {
  const batches = subqMock(t)
  const seeds = Array.from({ length: 4 }, (_, i) => panel('seed-' + i, productName))
  const stale = Array.from({ length: 4 }, (_, i) => panel('noise-' + i, kind, 17))
  const tail = panel('tail', expanded)
  const conflicts = [panel('suffix', sibling), panel('series', expanded.replace('SG8', 'SG9'))]
  const knownPrkHints = [
    ...seeds.map(({ prk }) => ({ ...confirmed(prk), externalCompetitorCount: 1 })),
    ...stale.map((card, i) => ({ ...reviewHint(card), confidence: (5 + i) / 100, lastVerifiedAt: daysAgo(45) })),
  ]
  const expected = [...seeds, tail].map((card) => card.offers[0].shopId)
  for (const mode of ['hybrid_subq_and_local', 'local_instant_only']) {
    const probes = []
    const result = await resolveTorobSource(fixture([...seeds, ...stale, tail, ...conflicts], {
      matchConfig: { subqIdentityConfig: { ...subq, mode } },
      knownPrkHints, identityMemory: { ...recent, lastDeepDiscoveryAt: daysAgo(0.5), lastCoverageStatus: 'SPARSE' },
      similar: async ({ prk }) => {
        probes.push(prk)
        const hits = prk === seeds[1].prk ? [tail, ...conflicts] : stale
        return { data: { results: hits.map(row) } }
      },
    }))
    const report = result.torob
    const accepted = result.offers.filter((o) => o.torobIdentity.status === 'MATCH_CONFIRMED')
    const good = accepted.filter((o) => expected.includes(o.shopId)).length
    t.diagnostic(`#530 ${mode}: precision ${good}/${accepted.length}, recall ${good}/${expected.length}, ${probes.length} probes, ${report.subqCalls} SubQ`)
    assert.equal(report.discoveryPath, 'fast_known_prks')
    assert.equal(probes.length, 3)
    assert.equal(new Set(probes).size, 3)
    assert.equal(report.marketCoverageStatus, 'SPARSE')
    assert.equal(report.similarProbesExecuted, 3)
    assert.deepEqual([report.mcpSimilarAttempts, report.mcpSimilarFallbacks], [0, 0])
    assert.deepEqual(report.newSimilarPrksFound, ['tail', 'suffix', 'series'])
    assert.deepEqual(report.newSimilarPrksInspected, ['tail'])
    assert.deepEqual(report.rejectedPanelPrks.slice().sort(), ['series', 'suffix'])
    assert.equal(result.offers.length, 5)
    assert.ok(result.offers.every((o) => expected.includes(o.shopId)))
    assert.equal(good, mode === 'local_instant_only' ? 4 : 5)
    assert.equal(report.uniqueConfirmedExternalSellers, good)
    if (mode === 'local_instant_only') assert.deepEqual(report.reviewPanelPrks, ['tail'])
  }
  assert.deepEqual(batches, [[expanded]])
})

test('coverage deduplicates a shop across three PRKs and channels, excluding own, unusable and review rows', async () => {
  const seeds = ['one', 'two', 'three'].map((prk) => panel(prk, productName, 6))
  for (const card of seeds) {
    const [shared, own, ad, out, unreliable, review] = card.offers
    Object.assign(shared, { shopId: card.prk === 'three' ? undefined : 'same', shopName: 'Same Shop',
      sellerType: card.prk === 'two' ? 'in_person' : 'online' })
    own.shopId = 'our-shop'
    ad.isAd = true
    out.inStock = false
    unreliable.priceUnreliable = true
    review.listingTitle = null
  }
  const gray = panel('gray', expanded)
  const result = await resolveTorobSource(fixture([...seeds, gray], {
    matchConfig: { ownShopIds: ['our-shop'] },
    identityMemory: recent,
    knownPrkHints: seeds.map(({ prk }) => ({ ...confirmed(prk), externalCompetitorCount: 2 })),
    similar: async () => ({ data: { products: [row(gray)] } }),
  }))
  const report = result.torob
  assert.equal(report.similarProbesExecuted, 3)
  assert.equal(report.selectedPanelPrks.length, 3)
  assert.deepEqual(report.reviewPanelPrks, ['gray'])
  assert.equal(report.uniqueConfirmedExternalSellers, 1)
  assert.equal(report.coverage.uniqueConfirmedExternalSellers, 1)
  assert.equal(report.marketCoverageStatus, 'SPARSE')
  assert.ok(report.coverageReasons.length)
  assert.ok(result.offers.some((o) => o.torobIdentity.status === 'REVIEW_REQUIRED'))
  assert.ok(result.offers.some((o) => o.shopId === 'our-shop'))
})

test('forced discovery reads fresh search, similar and panel data even with a warm cache', async () => {
  const cache = new TorobDiscoveryCache()
  const cards = [panel('seed', productName, 4), panel('other', expanded)]
  let searches = 0
  let probes = 0
  const details = []
  const options = fixture(cards, {
    cache, matchConfig: {},
    search: async () => { searches++; return { data: { products: [row(cards[0])] } } },
    details: async ({ prk }) => { details.push(prk); return { data: cards.find((c) => c.prk === prk) } },
    similar: async () => { probes++; return { data: { products: [row(cards[1])] } } },
  })
  await resolveTorobSource(options)
  const before = [searches, probes, details.length]
  const forced = await resolveTorobSource({ ...options, forceDeepDiscovery: true, mode: 'extended' })
  assert.ok(searches > before[0] && probes > before[1] && details.length > before[2])
  assert.equal(forced.torob.discoveryPath, 'deep_discovery')
  assert.deepEqual(forced.torob.newSimilarPrksInspected, ['other'])
  assert.equal(forced.torob.coverage.mode, 'extended')
})

test('fast discovery counts a failed detail only as found and stops probing after a challenge', async () => {
  const seeds = ['one', 'two', 'three'].map((prk) => panel(prk, productName))
  const other = panel('missing', expanded)
  const source = await resolveTorobSource(fixture(seeds, {
    identityMemory: recent, knownPrkHints: seeds.map(({ prk }) => confirmed(prk)), matchConfig: {},
    similar: async () => ({ data: { products: [row(other)] } }),
  }))
  assert.deepEqual(source.torob.newSimilarPrksFound, ['missing'])
  assert.deepEqual(source.torob.newSimilarPrksInspected, [])
  assert.equal(source.torob.marketCoverageStatus, 'UNKNOWN')
  assert.equal(source.torob.uninspectedDueToBudgetCount, 0)
  const restricted = await resolveTorobSource(fixture(seeds, {
    identityMemory: recent, knownPrkHints: seeds.map(({ prk }) => confirmed(prk)),
    similar: async () => ({ challenged: true }), priceTrend: async () => assert.fail('no more requests'),
  }))
  assert.equal(restricted.torob.similarProbesExecuted, 1)
  assert.equal(restricted.torob.marketCoverageStatus, 'UNKNOWN')
})

test('8 of 8 reserves one slot only for strong similar evidence and preserves the deferred confirmed link', async () => {
  const seeds = Array.from({ length: 8 }, (_, i) => panel('full-' + i, productName))
  const tail = panel('strong', expanded)
  const weak = panel('weak', unbranded)
  const hints = seeds.map(({ prk }, i) => ({ ...confirmed(prk), isPrimary: i === 7, externalCompetitorCount: i === 6 ? 3 : 1 }))
  for (const path of ['fast', 'deep', 'direct']) {
    for (const strong of [true, false]) {
      const calls = []
      const deferred = 'full-5'
      const source = await resolveTorobSource(fixture(seeds, {
        matchConfig: {}, knownPrkHints: hints, budgets: { maxDetails: 8, maxSearchRequests: 12 },
        identityMemory: path === 'fast' ? recent : null,
        prk: path === 'direct' ? 'full-7' : undefined,
        // An unverified search title must not overwrite a deferred link.
        search: async () => ({ data: { results: [row(panel(deferred, sibling))] } }),
        similar: async () => ({ data: { results: (strong ? [weak, tail] : [weak]).map(row) } }),
        details: async ({ prk }) => {
          calls.push(prk)
          return { data: [...seeds, tail, weak].find((c) => c.prk === prk) }
        },
      }))
      const r = source.torob
      assert.equal(calls.length, 8, path)
      assert.deepEqual(calls.slice(0, 2), ['full-7', 'full-6'])
      assert.equal(calls.at(-1), strong ? tail.prk : deferred)
      assert.deepEqual(r.newSimilarPrksInspected, strong ? [tail.prk] : [])
      assert.deepEqual(r.missingConfirmedPrks, strong ? [deferred] : [])
      assert.equal(r.uninspectedDueToBudgetCount, strong ? 2 : 1) // the weaker panel also remains
      assert.equal(r.budgetExhaustedReason, 'details_requests')
      assert.ok(!r.rejectedPanelPrks.includes(deferred))
      assert.ok(!r.torobEvidence.some((ev) => ev.prk === deferred && ev.status === 'rejected'))
      assert.ok(!r.discoveryDiagnostics.some((d) => d.prk === deferred && d.classification === 'CONFIRMED_INCOMPATIBLE'))
      if (strong) {
        assert.ok(!r.search.candidates.some((c) => c.prk === deferred && c.status === 'IDENTITY_MISMATCH'))
        assert.ok(!buildLinkRecordsFromSource({ productId: 1, source, now }).some((link) => link.prk === deferred))
      }
    }
  }
})

test('clean zero-gain discovery advances 24h → 72h → 168h, caps at five and verifies a small market', async () => {
  const seed = panel('small', productName)
  const hints = [{ ...confirmed(seed.prk), externalCompetitorCount: 1 }]
  const run = (identityMemory, overrides) => resolveTorobSource(fixture([seed], {
    knownPrkHints: hints, identityMemory, matchConfig: {}, similar: async () => ({ data: { products: [] } }), ...overrides,
  }))
  let memory = { ...recent, lastCoverageStatus: 'SPARSE' }
  for (const [streak, hours] of [[0, 24], [1, 72], [2, 168]]) {
    const before = await run({ ...memory, lastDeepDiscoveryAt: daysAgo((hours - 0.1) / 24) })
    assert.equal(before.torob.discoveryPath, 'fast_known_prks')
    assert.match(before.torob.discoveryPathReason, new RegExp(String(hours)))
    assert.equal(nextIdentityMemory(memory, before, now, hints).consecutiveZeroGainDiscoveries, streak)
    const due = await run({ ...memory, lastDeepDiscoveryAt: daysAgo(hours / 24) })
    assert.equal(due.torob.discoveryPath, 'deep_discovery')
    assert.equal(due.torob.marketCoverageStatus, streak ? 'SUFFICIENT' : 'SPARSE')
    memory = nextIdentityMemory(memory, due, now, hints)
    assert.equal(memory.consecutiveZeroGainDiscoveries, streak + 1)
    assert.equal(memory.lastDeepDiscoveryAt, now.toISOString())
    assert.equal(memory.lastCoverageStatus, due.torob.marketCoverageStatus)
    assert.equal(memory.lastConfirmedExternalSellers, 1)
    assert.ok(memory.identityFingerprint)
  }
  for (let i = 0; i < 4; i++) {
    memory = nextIdentityMemory(memory, await run(memory, { forceDeepDiscovery: true }), now, hints)
  }
  assert.equal(memory.consecutiveZeroGainDiscoveries, 5)
})

test('stable fragmented coverage retains the earned seven-day interval and multiple fast seeds', async () => {
  const cards = Array.from({ length: 4 }, (_, i) => panel('single-' + i, productName))
  const hints = cards.map(({ prk }) => ({ ...confirmed(prk), externalCompetitorCount: 1 }))
  const run = (identityMemory, forceDeepDiscovery) => resolveTorobSource(fixture(cards, {
    knownPrkHints: hints, identityMemory, forceDeepDiscovery, matchConfig: {},
    similar: async () => ({ data: { products: [] } }),
  }))
  let memory
  for (let i = 0; i < 2; i++) {
    memory = nextIdentityMemory(memory, await run(memory, true), now, hints)
  }
  assert.equal(memory.consecutiveZeroGainDiscoveries, 2)
  assert.equal(memory.lastConfirmedExternalSellers, 4)
  assert.equal(memory.lastCoverageStatus, 'SPARSE')
  const { torob } = await run({ ...memory, lastDeepDiscoveryAt: daysAgo(4) }, false)
  assert.equal(torob.discoveryPath, 'fast_known_prks')
  assert.equal(torob.similarProbesExecuted, 3)
})

test('unreadable, challenged, incomplete, truncated and budget-limited discovery never earns a clean run', async () => {
  const seed = panel('stable', productName, 4)
  const hints = [{ ...confirmed(seed.prk), externalCompetitorCount: 4 }]
  const memory = { ...recent, consecutiveZeroGainDiscoveries: 1, lastConfirmedExternalSellers: 4 }
  for (const [name, overrides, status] of [
    ['blocked', { search: async () => ({ blocked: true }) }, 'UNKNOWN'],
    ['challenged', { similar: async () => ({ challenged: true }) }, 'UNKNOWN'],
    ['offline', { details: async () => ({ unavailable: true }) }, 'UNKNOWN'],
    ['search error', { search: async () => { throw new Error('offline') } }, 'UNKNOWN'],
    ['unreadable', { search: async () => ({ data: {} }) }, 'UNKNOWN'],
    ['empty', { details: async () => ({ data: panel(seed.prk, productName, 0) }) }, 'UNKNOWN'],
    ['seller cut', { details: async () => ({ data: { ...seed, offersTruncated: true } }) }, 'SPARSE'],
    ['search cut', { search: async () => ({ data: { products: [row(seed)], truncated: true } }) }, 'SPARSE'],
    ['detail budget', { knownPrkHints: [...hints, confirmed('other')], budgets: { maxDetails: 1 } }, 'SPARSE'],
  ]) {
    const source = await resolveTorobSource(fixture([seed], { identityMemory: memory, knownPrkHints: hints,
      matchConfig: {}, forceDeepDiscovery: true, ...overrides }))
    const next = nextIdentityMemory(memory, source, now, overrides.knownPrkHints || hints)
    assert.equal(source.torob.marketCoverageStatus, status, name)
    assert.equal(next.lastCoverageStatus, status, name)
    assert.ok(next.consecutiveZeroGainDiscoveries <= 1, name)
    if (status === 'SPARSE') assert.equal(next.consecutiveZeroGainDiscoveries, 0, name)
  }
})

test('fresh evidence overrides stored sufficiency on fast gains, seller loss, drift, stale hints and product edits', async () => {
  const cards = [panel('main', productName, 4), panel('second', productName)]
  const hints = cards.map((card) => ({ ...confirmed(card.prk), externalCompetitorCount: card.offers.length }))
  const run = (overrides) => resolveTorobSource(fixture(cards, { matchConfig: {}, knownPrkHints: hints,
    similar: async () => ({ data: { products: [] } }), ...overrides }))
  const clean = await run()
  const memory = { ...nextIdentityMemory(null, clean, now, hints), consecutiveZeroGainDiscoveries: 3, lastDeepDiscoveryAt: daysAgo(4) }
  assert.equal(memory.lastCoverageStatus, 'SUFFICIENT')
  const fast = await run({ identityMemory: memory })
  assert.equal(fast.torob.discoveryPath, 'fast_known_prks')
  assert.equal(fast.torob.similarProbesExecuted, 1)
  for (const counts of [[1, 1], [4, null], [undefined, 1]]) {
    const stale = hints.map((h, i) => ({ ...h, externalCompetitorCount: counts[i] }))
    const check = await run({ identityMemory: memory, knownPrkHints: stale })
    assert.equal(check.torob.discoveryPath, 'deep_discovery')
    assert.match(check.torob.discoveryPathReason, /24/)
  }
  const gain = panel('fresh', productName)
  for (const [name, overrides, expectedPath] of [
    ['fast gain', { similar: async () => ({ data: { products: [row(gain)] } }),
      details: async ({ prk }) => ({ data: [...cards, gain].find((c) => c.prk === prk) }) }, 'fast_known_prks'],
    ['drop', { details: async ({ prk }) => ({ data: panel(prk, productName) }) }, 'fast_known_prks'],
    ['drift', { details: async ({ prk }) => ({ data: prk === 'second' ? panel(prk, sibling) : cards[0] }) }, 'deep_discovery'],
    ['title', { productName: productName + ' ویژه' }, 'deep_discovery'],
    ['sku', { sku: 'edited' }, 'deep_discovery'],
    ['new search panel', { forceDeepDiscovery: true, search: async () => ({ data: { products: [row(gain)] } }),
      details: async ({ prk }) => ({ data: [...cards, gain].find((c) => c.prk === prk) }) }, 'deep_discovery'],
  ]) {
    const source = await run({ identityMemory: memory, ...overrides })
    const next = nextIdentityMemory(memory, source, now, hints)
    assert.equal(source.torob.discoveryPath, expectedPath, name)
    assert.equal(next.consecutiveZeroGainDiscoveries, 0, name)
    if (name !== 'new search panel') assert.notEqual(next.lastCoverageStatus, 'SUFFICIENT', name)
    if (name === 'title' || name === 'sku') assert.notEqual(next.identityFingerprint, memory.identityFingerprint)
  }
})

test('one conflicting seller blocks every corroboratable row on a SubQ-approved tail panel', async (t) => {
  const batches = subqMock(t)
  const target = brandOnly + ' مدل RX4K'
  const title = target.replace('RX4K', 'RX4-641K')
  const known = panel('existing', target, 2)
  const scored = match(target, title)
  assert.equal(scored.codeRelation, 'tail')
  assert.equal(scored.supportsSubqApproval, true)
  const config = structuredClone(load('src/lib/pricing/types.ts').DEFAULT_PROFILE_CONFIG)
  const { runPricingPipeline } = load('src/lib/pricing/engine.ts')
  for (const conflict of [false, true]) {
    const candidate = panel('candidate', title, 7)
    const [, , shared, own, missing, incomplete, control] = candidate.offers
    shared.shopId = known.offers[0].shopId
    shared.shopName = known.offers[0].shopName
    config.filters.ownShopIds = [own.shopId]
    missing.listingTitle = null
    incomplete.listingTitle = kind
    // Change only the last row. The same four rows are eligible before the batch.
    control.listingTitle = conflict ? title.replace(/K$/, 'P') : null
    const before = inspectSellerOffers({ productName: target }, parseTitle(target), scored, candidate.offers,
      { complete: true, truncated: false, cardSource: 'product_details' })
    assert.deepEqual(before.subqCorroboratableOffers, [0, 1, 2, 3])
    assert.equal(before.sellerAssessments.filter((s) => s.conflictingAttributes.length).length, Number(conflict))
    assert.ok(before.sellerAssessments.slice(0, 6).every((s) => s.status === 'REVIEW_REQUIRED'))
    const source = await resolveTorobSource(fixture([known, candidate], {
      productName: target, knownPrkHints: [confirmed(known.prk, target)],
      matchConfig: { subqIdentityConfig: subq, ownShopIds: config.filters.ownShopIds },
    }))
    const report = source.torob
    const ev = report.panelEvidence.find((p) => p.prk === candidate.prk)
    assert.deepEqual(report.subqBatchIdentity.confirmedPrks, [candidate.prk])
    assert.deepEqual([ev.localScore, ev.subqScorePct, ev.identityStatus], [74, 99, 'MATCH_CONFIRMED'])
    const statuses = ev.sellerAssessments.map((s) => s.status)
    assert.deepEqual(statuses.slice(0, 4), Array(4).fill(conflict ? 'REVIEW_REQUIRED' : 'MATCH_CONFIRMED'))
    assert.deepEqual(statuses.slice(4), ['REVIEW_REQUIRED', 'REVIEW_REQUIRED', conflict ? 'IDENTITY_MISMATCH' : 'REVIEW_REQUIRED'])
    assert.equal(ev.confirmedCompetitorCount, conflict ? 0 : 3)
    assert.equal(report.selectedPanelPrks.includes(candidate.prk), !conflict)
    assert.equal(report.uniqueConfirmedExternalSellers, conflict ? 2 : 4)
    const result = runPricingPipeline(source, { productId: 1, productName: target, now, costPrice: 350000, config })
    const included = result.offers.filter((o) => o.included)
    assert.ok(included.every((o) => o.torobIdentity.status === 'MATCH_CONFIRMED' && o.shopId !== own.shopId))
    assert.equal(included.filter((o) => o.shopId === shared.shopId).length, 1)
    assert.equal(included.filter((o) => o.torobIdentity.prk === candidate.prk).length, conflict ? 0 : 2)
  }
  assert.deepEqual(batches, [[title], [title]])
})

test('the manual API validates each deep option before starting a run and forwards a single product', async (t) => {
  t.mock.method(load('src/lib/auth.ts'), 'requireAdminAuth', async () => null)
  const runner = t.mock.method(load('src/lib/services/runner.ts'), 'runPricing', async () => ({ runId: 18 }))
  const { POST } = load('src/app/api/runs/route.ts')
  const post = (body) => POST(new Request('http://localhost/api/runs', { method: 'POST', body: JSON.stringify(body) }))
  for (const option of [{ forceDeepDiscovery: true }, { discoveryMode: 'extended' }]) {
    for (const productIds of [undefined, [], null, 1, [0], [-1], [null], [1.5], ['1'], [true], [1, 2], [1, 1]]) {
      assert.equal((await post({ ...option, productIds })).status, 400)
    }
    for (const mixed of [{ cardRangeFrom: 0 }, { cardRangeTo: 5 }, { category: 'category' }, { category: '' }]) {
      assert.equal((await post({ ...option, productIds: [1], ...mixed })).status, 400)
    }
  }
  for (const invalid of [null, [], { forceDeepDiscovery: 'true' }, { discoveryMode: 'unknown' }]) {
    assert.equal((await post(invalid)).status, 400)
  }
  assert.equal(runner.mock.callCount(), 0)
  for (const body of [
    { productIds: [11], forceDeepDiscovery: true, discoveryMode: 'extended', runMode: 'shadow' },
    { productIds: [11, 12], forceDeepDiscovery: false, discoveryMode: 'interactive' },
    { cardRangeFrom: 1, cardRangeTo: 5 },
  ]) {
    assert.equal((await post(body)).status, 200)
    const [opts] = runner.mock.calls.at(-1).arguments
    for (const key of Object.keys(body)) assert.deepEqual(opts[key], body[key])
  }
})

const postRun = (body) => load('src/app/api/runs/route.ts').POST(
  new Request('http://localhost/api/runs', { method: 'POST', body: JSON.stringify(body) }))
const shadowRequest = { runMode: 'shadow', profileId: 77, productIds: [10] }

test('only an authenticated single-product shadow request may override a profile at both boundaries', async (t) => {
  const auth = t.mock.method(load('src/lib/auth.ts'), 'requireAdminAuth', async () => new Response(null, { status: 401 }))
  const bootstrap = load('src/lib/services/bootstrap.ts')
  const lookup = t.mock.method(bootstrap, 'requireProfile', async (id) => {
    if (id !== shadowRequest.profileId) throw new bootstrap.ProfileNotFoundError(id)
    return { id, name: 'validation' }
  })
  const service = load('src/lib/services/runner.ts')
  const direct = service.runPricing
  const runner = t.mock.method(service, 'runPricing', async () => ({ runId: 1 }))
  assert.equal((await postRun(shadowRequest)).status, 401)
  auth.mock.mockImplementation(async () => null)
  for (const change of [
    { runMode: 'live' }, { runMode: 'simulate' }, { runMode: undefined }, { runMode: undefined, trigger: 'shadow' },
    { isSimulated: true }, { isSimulated: 'false' }, { manualOffers: [{ shopName: 'a', price: 42 }] },
    { manualOffers: { 10: [{ shopName: 'b', price: 42 }] } }, { manualOffers: null },
    { category: '' }, { category: 'any' }, { cardRangeFrom: 0 }, { cardRangeTo: 1 }, { cardRangeTo: null },
    { trigger: 'schedule' }, { triggeredBy: 'scheduled' },
    ...[undefined, null, 10, [], [0], [-4], [1.5], ['10'], [true], [10, 11], [10, 10]].map((productIds) => ({ productIds })),
    ...[null, 0, -1, 0.1, '77', false, [], {}, 2147483648].map((profileId) => ({ profileId })),
  ]) {
    const body = { ...shadowRequest, ...change }
    assert.equal((await postRun(body)).status, 400, JSON.stringify(change))
    await assert.rejects(direct(body), /پروفایل/)
  }
  assert.equal(lookup.mock.callCount(), 0)
  const missing = { ...shadowRequest, profileId: 78 }
  assert.equal((await postRun(missing)).status, 404)
  await assert.rejects(direct(missing), bootstrap.ProfileNotFoundError)
  assert.equal(runner.mock.callCount(), 0)
  for (const forceDeepDiscovery of [true, false]) {
    const body = { ...shadowRequest, forceDeepDiscovery, discoveryMode: forceDeepDiscovery ? 'extended' : 'interactive' }
    assert.equal((await postRun(body)).status, 200)
    const [opts] = runner.mock.calls.at(-1).arguments
    for (const key of Object.keys(body)) assert.deepEqual(opts[key], body[key])
  }
  assert.equal(runner.mock.callCount(), 2)
})

test('experimental decisions are read-only even for authenticated actions, human edits and forced retries', async (t) => {
  const auth = t.mock.method(load('src/lib/auth.ts'), 'requireAdminAuth', async () => new Response(null, { status: 401 }))
  const service = load('src/lib/services/runner.ts')
  const { POST } = load('src/app/api/decisions/[id]/route.ts')
  const rerun = t.mock.method(service, 'runPricing', async () => assert.fail('unexpected live run'))
  const push = t.mock.method(load('src/lib/store/connectors.ts'), 'pushToStore', async () => assert.fail('unexpected push'))
  const db = load('src/db/index.ts')
  const original = db.db
  t.after(() => { db.db = original })
  let decision
  const reads = t.mock.fn((table) => {
    assert.equal(table, load('src/db/schema.ts').priceDecisions)
    return { where: () => ({ limit: async () => [decision] }) }
  })
  // No mutation or product read is available to any of the paths under test.
  db.db = { select: () => ({ from: reads }) }
  const post = (action, force = false) => POST(new Request('http://localhost/api/decisions/9', {
    method: 'POST', body: JSON.stringify({ action, force, finalPrice: 610000, torobUrl: 'https://torob.com/p/test-link/', confirmIdentity: true }),
  }), { params: Promise.resolve({ id: '9' }) })
  assert.equal((await post('reject')).status, 401)
  assert.equal(reads.mock.callCount(), 0)
  auth.mock.mockImplementation(async () => null)
  for (const origin of [
    { validationSource: 'shadow_torob' }, { validationSource: 'simulated' },
    { isSimulated: true }, { source: 'simulate', validationSource: null },
  ]) {
    decision = { id: 9, productId: 10, steps: [], status: 'pending_review', source: 'torob', basePrice: 610000,
      finalPrice: 610000, isSimulated: false, validationSource: 'live_torob', ...origin }
    const code = origin.validationSource === 'shadow_torob' ? 'SHADOW_DECISION_NOT_PUBLISHABLE' : 'SIMULATED_DECISION_BLOCKED'
    for (const action of ['approve', 'apply', 'relink_torob', 'reject', 'retry_sync', 'force']) {
      for (const force of [false, true]) {
        const res = await post(action, force)
        assert.equal(res.status, 409, action)
        assert.equal((await res.json()).code, code)
      }
    }
    assert.equal((await service.applyDecision(9, { force: true })).code, code)
    assert.equal((await service.applyDecisionToStore(9)).code, code)
    assert.equal((await service.retryDecisionSync(9, { force: true })).code, code)
    assert.equal((await service.applyHumanOverrideToDecision(9, { finalPrice: 610000 })).ok, false)
    await service.rejectDecision(9)
  }
  assert.equal(rerun.mock.callCount(), 0)
  assert.equal(push.mock.callCount(), 0)
  for (const validationSource of [undefined, null, 'live_torob']) {
    assert.equal(service.isExperimentalDecision({ source: 'torob', validationSource }), false)
  }
})

test('only live runs recover old pending_sync prices or publish campaign expiry, and persist inquiry diagnostics in every mode', async (t) => {
  const { runPricing } = load('src/lib/services/runner.ts')
  const config = structuredClone(load('src/lib/pricing/types.ts').DEFAULT_PROFILE_CONFIG)
  config.supervisor.mode = 'local_instant_only'
  config.discovery.multiPrkGraphEnabled = config.discovery.hybridIndexEnabled = false
  const bootstrap = load('src/lib/services/bootstrap.ts')
  t.mock.method(bootstrap, 'ensureDefaults', async () => {})
  t.mock.method(bootstrap, 'getProfileConfig', async () => ({ id: 2, name: 'fixture', config }))
  t.mock.method(bootstrap, 'logActivity', async () => {})
  const product = { id: 11, name: productName, sku: '11', costPrice: 350000, sourceType: 'torob', status: 'active',
    currentCampaign: 'timed_sale', currentCampaignEndsAt: new Date(Date.now() + 60000), currentFinalPrice: 610000,
    lastDecisionId: 41, supplierQuotes: [] }
  const stuck = { id: 42, productId: product.id, steps: [], source: 'torob', status: 'pending_sync', pushAttempts: 0,
    createdAt: new Date(Date.now() - 3600000), basePrice: 600000, finalPrice: 600000, campaignType: 'none' }
  const push = t.mock.method(load('src/lib/store/connectors.ts'), 'pushToStore', async () => ({ ok: true, message: 'confirmed' }))
  const schema = load('src/db/schema.ts')
  const database = load('src/db/index.ts')
  const before = database.db
  require('./helpers/product-lock-pool.cjs').installLockPool(t)
  t.after(() => { database.db = before })
  const decisions = []
  const decisionReads = []
  database.db = {
    execute: async () => ({ rows: [{ id: product.id }] }),
    select: (projection) => ({ from: (table) => {
      const fullDecisionRead = table === schema.priceDecisions && !projection
      const rows = table === schema.products ? [product] : fullDecisionRead ? [stuck] : []
      return {
        where() { return this }, orderBy() { return this },
        limit: async (limit) => {
          // Recovery selects the backlog, applyDecision then loads the individual decision.
          if (fullDecisionRead) decisionReads.push(limit)
          return rows
        },
        then: (resolve) => resolve(rows),
      }
    } }),
    insert: (table) => ({ values: (values) => {
      if (table === schema.priceDecisions) decisions.push(JSON.parse(JSON.stringify(values)))
      return { returning: async () => [{ ...values, id: decisions.length + 100 }] }
    } }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  }
  const cards = [panel('seed', productName, 4), panel('gray', expanded)]
  const source = await resolveTorobSource(fixture(cards, {
    identityMemory: recent, knownPrkHints: [confirmed('seed')],
    matchConfig: { subqIdentityConfig: { ...subq, mode: 'local_instant_only' } },
    similar: async () => ({ data: { products: [row(cards[1])] } }),
  }))
  t.mock.method(load('src/lib/sources/registry.ts'), 'fetchFromSource', async () => structuredClone(source))
  const pipeline = t.mock.method(load('src/lib/pricing/engine.ts'), 'runPricingPipeline')
  for (const opts of [
    { runMode: 'shadow' }, { runMode: 'simulate' }, { trigger: 'shadow' }, { isSimulated: true },
    { runMode: 'live', manualOffers: [{ price: 1, shopName: 'fixture' }] }, { runMode: 'live' },
  ]) {
    const run = await runPricing({ productIds: [product.id], ...opts })
    const live = opts.runMode === 'live' && !opts.manualOffers
    assert.equal(run.runMode === 'live', live)
    assert.deepEqual(decisionReads, live ? [50, 1] : [])
    assert.deepEqual(push.mock.calls.map((c) => c.arguments[0].decisionId), live ? [42, 41] : [])
    const decision = decisions.at(-1)
    const data = decision.steps.find((s) => s.step === 'torob_inquiry')?.data
    assert.ok(data, run.lastError || 'missing torob_inquiry')
    const result = pipeline.mock.calls.at(-1).result
    for (const key of ['discoveryPath', 'discoveryPathReason', 'marketCoverageStatus', 'coverageReasons',
      'similarProbesExecuted', 'mcpSimilarAttempts', 'mcpSimilarFallbacks', 'newSimilarPrksFound', 'newSimilarPrksInspected',
      'uniqueConfirmedExternalSellers', 'uninspectedDueToBudgetCount', 'stoppingReason', 'budgetExhaustedReason',
      'subqCalls', 'subqBatchIdentity']) {
      assert.ok(Object.hasOwn(data, key), key)
      assert.deepEqual(data[key], source.torob[key], key)
      assert.deepEqual(result.torobInquiry[key], data[key], key)
    }
    assert.ok(result.offers.every((o) => !o.included || o.torobIdentity.status === 'MATCH_CONFIRMED'))
  }
  assert.equal(decisions.length, 6)
})

for (const fast of [true, false]) {
  const path = fast ? 'fast_known_prks' : 'deep_discovery'
  test(`hybrid SubQ matrix on ${path} protects known panels and requires independent evidence`, async (t) => {
    const known = panel('known', productName)
    const local = panel('local', productName)
    const tail = panel('tail', expanded)
    const missing = panel('unproven', expanded.replace('-', '_'))
    missing.offers[0].listingTitle = null
    const conflicts = [panel('model', sibling), panel('brand', productName.replace(brand, 'Hikvision'))]
    const cards = [known, local, tail, missing, ...conflicts]
    const options = { knownPrkHints: [confirmed(known.prk)], identityMemory: fast ? recent : null,
      similar: async () => ({ data: { products: cards.map(row) } }) }
    const batches = subqMock(t)
    const source = await resolveTorobSource(fixture(cards, options))
    const r = source.torob
    const evidence = (prk) => r.panelEvidence.find((p) => p.prk === prk)
    assert.equal(r.discoveryPath, path)
    assert.equal(r.subqCalls, 1)
    assert.equal(r.subqBatchIdentity.status, 'ok')
    assert.deepEqual(batches, [[local.titleFa, tail.titleFa, missing.titleFa]])
    assert.deepEqual(r.reusedConfirmedPrks, [known.prk])
    assert.equal(evidence(known.prk).subqScorePct, undefined)
    assert.deepEqual(r.subqBatchIdentity.downgradedPrks, [])
    assert.deepEqual(r.subqBatchIdentity.confirmedPrks.sort(), ['local', 'tail'])
    assert.equal(evidence(local.prk).localScore, 99)
    assert.equal(evidence(tail.prk).localScore, 74)
    assert.equal(evidence(tail.prk).subqScorePct, 99)
    assert.deepEqual(r.selectedPanelPrks.slice().sort(), ['known', 'local', 'tail'])
    assert.deepEqual(r.reviewPanelPrks, ['unproven'])
    assert.deepEqual(r.rejectedPanelPrks.slice().sort(), ['brand', 'model'])
    assert.equal(r.uniqueConfirmedExternalSellers, 3)
    assert.equal(source.offers.find((o) => o.shopId === 'unproven-0').torobIdentity.status, 'REVIEW_REQUIRED')
    const next = nextIdentityMemory(options.identityMemory, source, now, options.knownPrkHints)
    assert.deepEqual(next.verifiedAliases.map((a) => [a.source, a.sourcePrk, a.value]), [['subq', 'tail', 'SG8-805Q']])

    const changed = panel('changed', sibling)
    const drift = await resolveTorobSource(fixture([known, changed], { ...options,
      knownPrkHints: [confirmed(known.prk), confirmed(changed.prk)], similar: async () => ({ data: { results: [] } }) }))
    assert.equal(drift.torob.discoveryPath, 'deep_discovery')
    assert.equal(drift.torob.driftFallbackTriggered, fast)
    assert.deepEqual(drift.torob.driftedPrks, [changed.prk])
    assert.deepEqual(drift.torob.selectedPanelPrks, [known.prk])
    assert.equal(drift.torob.subqCalls, 0)
    assert.equal(batches.length, 1)

    const own = panel('our-panel', expanded)
    const ownOnly = await resolveTorobSource(fixture([known, own], {
      ...options, matchConfig: { subqIdentityConfig: subq, ownShopIds: [own.offers[0].shopId] },
      similar: async () => ({ data: { products: [row(own)] } }),
    }))
    assert.deepEqual(ownOnly.torob.selectedPanelPrks, [known.prk])
    assert.equal(ownOnly.torob.panelEvidence.find((p) => p.prk === own.prk).identityStatus, 'REVIEW_REQUIRED')
    assert.deepEqual(ownOnly.torob.learnedAliases, [])
  })

  for (const failure of ['timeout', 'error']) {
    test(`hybrid SubQ ${failure} on ${path} cannot promote or learn an unverified tail`, async (t) => {
      const cards = [panel('known', productName), panel('tail', expanded)]
      const fetch = t.mock.method(globalThis, 'fetch', async () => {
        if (failure === 'timeout') throw new DOMException('timeout', 'AbortError')
        return new Response(null, { status: 500 })
      })
      const source = await resolveTorobSource(fixture(cards, {
        knownPrkHints: [confirmed('known')], identityMemory: fast ? recent : undefined,
        similar: async () => ({ data: { products: cards.map(row) } }),
      }))
      assert.equal(source.torob.discoveryPath, path)
      assert.equal(fetch.mock.callCount(), 1)
      assert.equal(source.torob.subqBatchIdentity.status, 'error')
      assert.equal(source.torob.marketCoverageStatus, 'UNKNOWN')
      assert.deepEqual(source.torob.selectedPanelPrks, ['known'])
      assert.deepEqual(source.torob.reviewPanelPrks, ['tail'])
      assert.deepEqual(source.torob.learnedAliases, [])
      assert.equal(source.torob.uniqueConfirmedExternalSellers, 1)
      assert.equal(source.offers.find((o) => o.shopId === 'tail-0').torobIdentity.status, 'REVIEW_REQUIRED')
    })
  }
}

const testUrl = process.env.TOROB_TEST_DATABASE_URL

// Session-local tables keep the queue tests independent of all other PostgreSQL test workers.
async function shadowDatabase(t) {
  const url = new URL(testUrl)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname.endsWith('_test'))
  const client = new (require('pg').Client)({ connectionString: testUrl })
  await client.connect()
  const database = load('src/db/index.ts')
  const original = database.db
  const bootstrap = load('src/lib/services/bootstrap.ts')
  t.after(async () => {
    database.db = original
    bootstrap.resetBootstrapCache()
    await client.query('ROLLBACK')
    await client.end()
  })
  await client.query('BEGIN')
  for (const table of ['products', 'pricing_profiles', 'price_runs', 'price_decisions', 'competitor_offers',
    'activity_logs', 'discount_campaigns', 'schedules', 'torob_catalog_cards', 'product_torob_links']) {
    await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL) ON COMMIT DROP`)
  }
  // Only the test table accepts the legacy null marker.
  await client.query('ALTER TABLE pg_temp.price_decisions ALTER COLUMN validation_source DROP NOT NULL')
  database.db = require('drizzle-orm/node-postgres').drizzle(client)
  require('./helpers/product-lock-pool.cjs').installLockPool(t)
  database.pool.query = client.query.bind(client)
  bootstrap.resetBootstrapCache({ bootstrapped: true })
  const config = structuredClone(load('src/lib/pricing/types.ts').DEFAULT_PROFILE_CONFIG)
  config.supervisor.mode = 'local_instant_only'
  config.discovery.hybridIndexEnabled = false
  await client.query('INSERT INTO pricing_profiles (id,name,is_default,config) VALUES (1,$1,true,$2)', ['base', config])
  await client.query('INSERT INTO products (id,sku,name,cost_price,profile_id,needs_refresh) VALUES (10,$1,$2,350000,1,true)',
    ['10', productName])
  const push = t.mock.method(load('src/lib/store/connectors.ts'), 'pushToStore', async () => ({ ok: true, message: 'fixture' }))
  return { client, config, push, bootstrap, runner: load('src/lib/services/runner.ts') }
}

test('PostgreSQL shadow profile reports and learns twice while operational state stays intact, including simulation', { skip: !testUrl }, async (t) => {
  const { client, config, push, runner } = await shadowDatabase(t)
  t.mock.method(load('src/lib/auth.ts'), 'requireAdminAuth', async () => null)
  const batches = subqMock(t)
  t.mock.method(load('src/lib/ai/config.ts'), 'resolveSubqRuntime', async () => ({ ...subq, providerDisabled: false }))
  const name = 'Hybrid validation fixture'
  config.supervisor.mode = 'hybrid_subq_and_local'
  await client.query('INSERT INTO pricing_profiles (id,name,config) VALUES (77,$1,$2)', [name, config])
  await client.query(`INSERT INTO price_decisions (product_id,source,status,validation_source)
    VALUES (10,'torob','pending_review',NULL),(10,'torob','pending_review','live_torob')`)
  await client.query(`UPDATE products SET last_decision_id=(SELECT max(id) FROM price_decisions),
    current_hard_floor_price=355000, replacement_cost=355555, replacement_cost_at=now(),
    selected_supplier_name='original', last_checked_at=now() - interval '1 day'`)
  const state = async () => (await client.query(`SELECT to_jsonb(p)-'identity_memory' AS product,
    (SELECT to_jsonb(f) FROM pricing_profiles f WHERE f.id=1) AS base,
    (SELECT jsonb_agg(d ORDER BY d.id) FROM price_decisions d WHERE d.validation_source IS NULL OR d.validation_source='live_torob') AS live
    FROM products p WHERE p.id=10`)).rows[0]
  const before = await state()
  const seed = panel('seed', productName, 4)
  const variant = panel('tail', expanded)
  const fetch = t.mock.method(load('src/lib/sources/registry.ts'), 'fetchFromSource', async (p) =>
    resolveTorobSource(fixture([seed, variant], {
      now: new Date(), identityMemory: p.identityMemory, knownPrkHints: p.knownPrkHints,
      forceDeepDiscovery: p.forceDeepDiscovery, matchConfig: p.matchConfig,
      similar: async () => ({ data: { products: [row(variant)] } }),
    })))
  const learning = async () => (await client.query(`SELECT identity_memory,
    (SELECT jsonb_agg(l ORDER BY l.prk) FROM product_torob_links l WHERE product_id=10) AS links
    FROM products WHERE id=10`)).rows[0]
  for (const forceDeepDiscovery of [true, false]) {
    const discoveryMode = forceDeepDiscovery ? 'extended' : 'interactive'
    const response = await postRun({ ...shadowRequest, forceDeepDiscovery, discoveryMode })
    const summary = await response.json()
    assert.equal(response.status, 200)
    assert.equal(summary.pendingReview, 1, summary.lastError)
    assert.deepEqual([summary.profileId, summary.profileName], [77, name])
    const { rows: [decision] } = await client.query('SELECT * FROM price_decisions WHERE run_id=$1', [summary.runId])
    assert.equal(decision.validation_source, 'shadow_torob')
    const step = (key) => decision.steps.find((s) => s.step === key).data
    for (const key of ['subq_identity_review', 'shadow_validation', 'torob_inquiry']) {
      assert.deepEqual([step(key).profileId, step(key).profileName], [77, name], key)
    }
    assert.equal(step('subq_identity_review').supervisor.mode, config.supervisor.mode)
    assert.equal(step('torob_inquiry').coverage.mode, discoveryMode)
    assert.equal(step('torob_inquiry').discoveryPath, forceDeepDiscovery ? 'deep_discovery' : 'fast_known_prks')
    assert.equal(step('torob_inquiry').subqCalls, forceDeepDiscovery ? 1 : 0)
    const learned = await learning()
    assert.deepEqual(learned.links.map((link) => link.prk), ['seed', 'tail'])
    assert.deepEqual(learned.identity_memory.verifiedAliases.map((alias) => alias.sourcePrk), ['tail'])
    assert.deepEqual(await state(), before)
  }
  assert.equal(fetch.mock.calls[1].arguments[0].identityMemory.verifiedAliases[0].sourcePrk, 'tail')
  assert.equal(batches.length, 1)
  const learned = await learning()
  for (const options of [{ runMode: 'simulate' }, { isSimulated: true }, { manualOffers: [{ shopName: 'a', price: 600000 }] }]) {
    const summary = await runner.runPricing({ ...options, productIds: [10] })
    assert.equal(summary.runMode, 'simulate')
    assert.equal(summary.pendingReview, 1, summary.lastError)
    assert.deepEqual(await state(), before)
    assert.deepEqual(await learning(), learned)
    await runner.rejectDecision(summary.decisionIds[0])
    assert.deepEqual(await state(), before)
  }
  assert.equal(push.mock.callCount(), 0)
})

test('PostgreSQL deleted profile fails at execution without default fallback or any inquiry', { skip: !testUrl }, async (t) => {
  const { client, bootstrap, config, push } = await shadowDatabase(t)
  t.mock.method(load('src/lib/auth.ts'), 'requireAdminAuth', async () => null)
  const fetch = t.mock.method(load('src/lib/sources/registry.ts'), 'fetchFromSource', async () => assert.fail('unexpected inquiry'))
  assert.equal((await postRun(shadowRequest)).status, 404)
  assert.equal((await client.query('SELECT id FROM price_runs')).rowCount, 0)
  await client.query("INSERT INTO pricing_profiles (id,name,config) VALUES (77,'temporary',$1)", [config])
  const getProfileConfig = bootstrap.getProfileConfig
  const lookup = t.mock.method(bootstrap, 'getProfileConfig', async (...args) => {
    await client.query('DELETE FROM pricing_profiles WHERE id=77')
    return getProfileConfig(...args)
  })
  const response = await postRun(shadowRequest)
  const summary = await response.json()
  assert.equal(response.status, 404)
  assert.equal(summary.errorCode, 'PROFILE_NOT_FOUND')
  assert.equal(summary.failed, 1)
  assert.equal(lookup.mock.callCount(), 1)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(push.mock.callCount(), 0)
  assert.equal((await getProfileConfig(77)).id, 1) // ordinary callers retain legacy behavior
  assert.deepEqual((await client.query('SELECT profile_id,last_decision_id FROM products')).rows, [{ profile_id: 1, last_decision_id: null }])
})

test('PostgreSQL recovery and sync exclude experiments before limits and latest selection, including legacy live rows', { skip: !testUrl }, async (t) => {
  const { client, runner, push } = await shadowDatabase(t)
  const add = (id, marker, status = 'pending_sync', simulated = false, source = 'torob') =>
    client.query(`INSERT INTO price_decisions
      (id, product_id, source, status, is_simulated, validation_source, created_at, base_price, final_price, push_status)
      VALUES ($1,10,$2,$3,$4,$5,now() - interval '30 minutes',610000,610000,$6)`,
    [id, source, status, simulated, marker, status === 'applied' ? 'pushed' : null])
  const get = async (id) => (await client.query('SELECT * FROM price_decisions WHERE id=$1', [id])).rows[0]
  await add(1, 'shadow_torob')
  await add(2, 'simulated', 'sync_failed')
  await add(3, 'live_torob', 'pending_sync', true)
  await add(4, null, 'pending_sync', false, 'simulate')
  await add(5, null)
  await add(50, 'shadow_torob', 'applied')
  await add(51, 'simulated')
  const experiments = async () => (await client.query(
    'SELECT * FROM price_decisions WHERE id IN (1, 2, 3, 4, 50, 51) ORDER BY id')).rows
  const snapshots = await experiments()
  const sent = () => push.mock.calls.map((c) => c.arguments[0].decisionId)
  assert.equal(await runner.recoverStuckAppliedDecisions(1), 1)
  assert.deepEqual(sent(), [5])
  assert.equal((await get(5)).status, 'applied')
  await add(6, 'live_torob', 'sync_failed')
  await add(7, null)
  // The newer operational row is beyond the first batch. No stale price may go out.
  const first = await runner.reconcilePendingDecisions({ limit: 1, force: true })
  assert.deepEqual([first.checked, first.superseded, first.synced], [1, 1, 0])
  assert.equal((await get(6)).status, 'superseded')
  assert.deepEqual(sent(), [5])
  const second = await runner.reconcilePendingDecisions({ productId: 10, force: true })
  assert.deepEqual([second.checked, second.superseded, second.synced], [1, 0, 1])
  assert.deepEqual(sent(), [5, 7])
  await add(8, null)
  await add(9, 'live_torob')
  assert.equal(await runner.recoverStuckAppliedDecisions(), 2)
  assert.equal((await get(8)).status, 'superseded')
  assert.deepEqual(sent(), [5, 7, 9])
  assert.equal(await runner.recoverStuckAppliedDecisions(), 0)
  assert.equal((await runner.reconcilePendingDecisions()).checked, 0)
  assert.deepEqual(await experiments(), snapshots)
})

test('PostgreSQL operational review filters precede latest selection and live runs leave experimental reviews alone', { skip: !testUrl }, async (t) => {
  const { client, runner, push } = await shadowDatabase(t)
  const { db } = load('src/db/index.ts')
  const { priceDecisions } = load('src/db/schema.ts')
  const { desc } = require('drizzle-orm')
  const latest = async () => (await db.select({ id: priceDecisions.id }).from(priceDecisions)
    .where(runner.operationalDecisionFilter).orderBy(desc(priceDecisions.id)).limit(1))[0].id
  await client.query(`INSERT INTO price_decisions (product_id,source,status,validation_source)
    VALUES (10,'torob','pending_review',NULL),(10,'torob','pending_review','live_torob'),
      (10,'torob','pending_review','shadow_torob'),(10,'simulate','pending_review','simulated')`)
  const { rows } = await client.query('SELECT id FROM price_decisions ORDER BY id')
  assert.equal(await latest(), rows[1].id)
  // A pre-hardening last_decision_id must not be sent by the live campaign expiry guard.
  await client.query(`UPDATE products SET last_decision_id=$1,current_campaign='timed_sale',
    current_campaign_ends_at=now() + interval '1 minute',current_final_price=610000`, [rows[2].id])
  const source = await resolveTorobSource(fixture([panel('live', productName, 4)], { matchConfig: {} }))
  t.mock.method(load('src/lib/sources/registry.ts'), 'fetchFromSource', async () => source)
  const run = await runner.runPricing({ runMode: 'live', productIds: [10] })
  assert.equal(run.pendingReview, 1, run.lastError)
  assert.equal(await latest(), run.decisionIds[0])
  assert.deepEqual((await client.query('SELECT status FROM price_decisions ORDER BY id')).rows.map((d) => d.status),
    ['superseded', 'superseded', 'pending_review', 'pending_review', 'pending_review'])
  assert.equal(push.mock.callCount(), 0)
})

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

test('synthetic spaced and contracted codes avoid false 65% conflicts while rejecting mismatched suffixes, series and packs', () => {
  const { relateCodes } = load('src/lib/pricing/match/compare.ts')
  const { conflictingEvidence } = load('src/lib/sources/torob-identity.ts')
  const targetShort = 'پنل دزدگیر برند آزمایش مدل AB7Q'
  const expandedForms = ['AB7-805Q', 'AB7 805 Q', 'AB7-805 Q', 'AB7 805Q', 'AB7-805-Q']
  const shortForms = ['AB7Q', 'AB7-Q', 'AB7 Q']

  for (const exp of expandedForms) {
    const expCode = parseTitle('پنل دزدگیر برند آزمایش مدل ' + exp).codes[0]
    for (const sh of shortForms) {
      const shCode = parseTitle('پنل دزدگیر برند آزمایش مدل ' + sh).codes[0]
      assert.equal(relateCodes(expCode, shCode), 'tail', `${exp} vs ${sh}`)
      assert.equal(conflictingEvidence(
        parseTitle('پنل دزدگیر برند آزمایش مدل ' + exp),
        parseTitle('پنل دزدگیر برند آزمایش مدل ' + sh),
      ), undefined, `${exp} vs ${sh}`)

      const card = { prk: 'exp-card', titleFa: 'پنل دزدگیر برند آزمایش مدل ' + exp, specs: [{ key: 'مدل', value: exp }] }
      const cardResult = evaluate({ productName: targetShort }, card)
      const insp = inspectSellerOffers(
        { productName: targetShort },
        parseTitle(targetShort),
        cardResult,
        [{ shopName: 'فروشنده نمونه', price: 1000000, listingTitle: 'پنل دزدگیر برند آزمایش مدل ' + sh, inStock: true }],
        { complete: true, truncated: false, cardSource: 'product_details' },
      )
      const a = insp.sellerAssessments[0]
      assert.equal(insp.result.status, 'REVIEW_REQUIRED', `panel stays REVIEW_REQUIRED for ${exp} / ${sh}`)
      assert.ok(a.identityScore > 65, `expected >65 for ${exp} / ${sh}, got ${a.identityScore}`)
      assert.deepEqual(a.conflictingAttributes, [], `${exp} / ${sh}`)
    }
  }

  // Negative/fail-closed cases: different suffix, tier, series, or multipack must stay rejected / conflicting.
  const cardBase = { prk: 'exp-card', titleFa: 'پنل دزدگیر برند آزمایش مدل AB7-805Q' }
  const cardBaseResult = evaluate({ productName: targetShort }, cardBase)
  for (const [badSeller, expectedStatus] of [
    ['پنل دزدگیر برند آزمایش مدل AB7 S', 'IDENTITY_MISMATCH'],
    ['پنل دزدگیر برند آزمایش مدل AB7-805S', 'IDENTITY_MISMATCH'],
    ['پنل دزدگیر برند آزمایش مدل AB7Q Lite', 'IDENTITY_MISMATCH'],
    ['پنل دزدگیر برند آزمایش مدل AB7Q بسته 2 عددی', 'IDENTITY_MISMATCH'],
  ]) {
    const insp = inspectSellerOffers(
      { productName: targetShort },
      parseTitle(targetShort),
      cardBaseResult,
      [{ shopName: 'فروشنده متضاد', price: 1000000, listingTitle: badSeller, inStock: true }],
      { complete: true, truncated: false, cardSource: 'product_details' },
    )
    assert.equal(insp.sellerAssessments[0].status, expectedStatus, badSeller)
  }
  const wrongSeries = inspectSellerOffers(
    { productName: targetShort },
    parseTitle(targetShort),
    cardBaseResult,
    [{ shopName: 'فروشنده سری دیگر', price: 1000000, listingTitle: 'پنل دزدگیر برند آزمایش مدل AB7-900Q', inStock: true }],
    { complete: true, truncated: false, cardSource: 'product_details' },
  )
  assert.notEqual(wrongSeries.sellerAssessments[0].status, 'MATCH_CONFIRMED')
  assert.ok(wrongSeries.sellerAssessments[0].conflictingAttributes.length > 0)
})

test('discovery prioritizes unbranded peers over distinct-brand cards for unbranded codeless targets and avoids priority label on branded fallback', async () => {
  const targetName = 'آداپتور 12 ولت 2 آمپر'
  const branded = panel('branded', 'آداپتور 12 ولت 2 آمپر دلتا', 12, 300000)
  const peer = panel('peer', 'آداپتور 12 ولت 2 آمپر', 1, 300000)

  const calledBoth = []
  const both = await resolveTorobSource(fixture([branded, peer], {
    productName: targetName,
    matchConfig: {},
    budgets: { maxDetails: 2, maxSearchRequests: 4, searchContinuationRequests: 0 },
    details: async ({ prk }) => { calledBoth.push(prk); return { data: prk === branded.prk ? branded : peer } },
  }))
  assert.equal(calledBoth[0], peer.prk, 'unbranded peer must be inspected before distinct-brand card')
  assert.equal(both.prk, peer.prk, 'unbranded peer must be primary review candidate')
  assert.equal(both.torob.identityStatus, 'REVIEW_REQUIRED')
  assert.ok(both.torob.panelEvidence.every((p) => p.identityStatus === 'REVIEW_REQUIRED'))

  const tightCalls = []
  await resolveTorobSource(fixture([branded, peer], {
    productName: targetName,
    matchConfig: {},
    budgets: { maxDetails: 1, maxSearchRequests: 4, searchContinuationRequests: 0 },
    details: async ({ prk }) => { tightCalls.push(prk); return { data: prk === branded.prk ? branded : peer } },
  }))
  assert.deepEqual(tightCalls, [peer.prk])

  // If only a branded card exists, keep fail-closed REVIEW_REQUIRED and do not recommend it as a priority review candidate.
  const onlyBranded = await resolveTorobSource(fixture([branded], {
    productName: targetName,
    matchConfig: {},
    budgets: { maxDetails: 2, maxSearchRequests: 4, searchContinuationRequests: 0 },
  }))
  assert.equal(onlyBranded.torob.identityStatus, 'REVIEW_REQUIRED')
  assert.match(onlyBranded.torob.panelEvidence[0].selectionReason, /برند متمایز.*نامزد اولویت‌دار بازبینی/)
})

test('searchCacheKey normalizes Persian/Arabic/ZWNJ/digit variants and discovery avoids duplicate search and similar probes', async () => {
  const { searchCacheKey } = load('src/lib/sources/torob-cache.ts')
  const k1 = searchCacheKey({ query: 'دزدگیر سیم‌کارتی ۴ رله', limit: 30, page: 1, sort: 'popularity' })
  const k2 = searchCacheKey({ query: 'دزدگير  سيم کارتی 4 رله', limit: 30, page: 1, sort: 'popularity' })
  assert.equal(k1, k2)

  // Normalized query reuse hits cache instead of repeating network calls.
  const cache = new TorobDiscoveryCache()
  cache.setSearch(k1, { data: { results: [row(panel('p-norm', productName, 2))] }, origin: 'torob_api' }, false, now.getTime())
  const cached = cache.getSearch(k2, now.getTime() + 1000)
  assert.ok(cached, 'normalized variant must hit the same search cache entry')

  // Guarded details-exhausted coded product skips extra vocabulary expansion searches.
  const seed = panel('seed-full', productName, 3, 600000)
  seed.offers.forEach((o, idx) => { o.listingTitle = `${productName} وایرلس ویژه ${idx}` })
  const seenQueries = []
  const similarPrks = []
  const res = await resolveTorobSource(fixture([seed], {
    matchConfig: {},
    budgets: { maxDetails: 1, maxSearchRequests: 3, searchContinuationRequests: 4 },
    search: async (req) => {
      seenQueries.push(req.query)
      return { data: { results: [row(seed)] } }
    },
    similar: async (card) => {
      similarPrks.push(card.prk)
      return { data: { results: [] } }
    },
    details: async () => ({ data: seed }),
  }))
  assert.equal(new Set(similarPrks).size, similarPrks.length, 'same seed PRK must never be probed twice')
  assert.equal(res.torob.coverage.candidatePrksInspected, 1)
  assert.ok(seenQueries.every((q) => !q.includes('وایرلس')), 'must not spend continuation searches on vocab once maxDetails is exhausted')
})

// Derive both spellings from the catalog fixture; no particular alias or PRK is required.
const { brandDisplayAliases } = load('src/lib/pricing/match/lexicon.ts')
const aliases = brandDisplayAliases(parseTitle(productName).brands[0])

test('Persian seller search finds a local-only consolidated panel with and without a model tier', async () => {
  for (const model of ['AZ91', 'AZ91 LITE']) {
    const name = `دزدگیر اماکن ${aliases.fa} ${model}`
    const single = panel('single', name)
    const local = panel('local', `سیستم اعلام سرقت ${aliases.fa} ${model}`, 6)
    const queries = []
    const details = []
    const source = await resolveTorobSource(fixture([], {
      productName: name, matchConfig: {},
      budgets: { maxSearchRequests: 4, searchContinuationRequests: 0, maxDetails: 1 },
      search: async ({ query, sort }) => {
        queries.push([query, sort])
        const hit = query === `${aliases.fa} ${model}` && sort === 'sellers'
        return { data: { results: [row(hit ? local : single)] } }
      },
      details: async ({ prk }) => { details.push(prk); return { data: prk === local.prk ? local : single } },
    }))
    for (const alias of [aliases.en, aliases.fa]) {
      assert.equal(queries.filter(([q, sort]) => q === `${alias} ${model}` && sort === 'sellers').length, 1)
    }
    assert.ok(queries.length <= 4)
    assert.deepEqual(details, [local.prk])
    assert.equal(source.torob.identityStatus, 'MATCH_CONFIRMED')
  }
})

test('hyphenated model-tier expansion survives an early consolidated match and runs once', async () => {
  const name = `دزدگیر اماکن ${aliases.fa} AZ91 LITE`
  const spaced = panel('spaced', name, 5)
  const joined = panel('joined', name.replace('AZ91 LITE', 'AZ91-LITE'), 12)
  const variant = `${aliases.fa} AZ91-LITE`
  assert.ok(buildSearchQueryPlan(name).some(q => q.query === variant && q.phase === 'expand'))
  const queries = []
  const details = []
  await resolveTorobSource(fixture([], {
    productName: name, matchConfig: {},
    budgets: { maxSearchRequests: 4, searchContinuationRequests: 0, maxDetails: 2 },
    search: async ({ query, sort }) => {
      queries.push([query, sort])
      return { data: { results: [row(query === variant && sort === 'sellers' ? joined : spaced)] } }
    },
    details: async ({ prk }) => { details.push(prk); return { data: prk === joined.prk ? joined : spaced } },
  }))
  assert.deepEqual(queries.filter(([query]) => query === variant), [[variant, 'sellers']])
  assert.deepEqual(details, [joined.prk, spaced.prk])
})

test('two distinct overflowing popularity streams get seller order within the base budget', async () => {
  const name = `دزدگیر اماکن ${aliases.fa} AZ912 LITE`
  const card = panel('base', name)
  const calls = []
  await resolveTorobSource(fixture([card], {
    productName: name, matchConfig: {},
    budgets: { maxSearchRequests: 8, searchContinuationRequests: 0, maxPagesPerQuery: 1 },
    search: async ({ query, sort }) => {
      calls.push([query, sort])
      return { data: { results: [row(card)], has_next_page: sort === 'popularity', total_matches: 65 } }
    },
  }))
  const popular = new Set(calls.filter(([, s]) => s === 'popularity').map(([q]) => q))
  const repeats = calls.filter(([q, s]) => s === 'sellers' && popular.has(q))
  assert.equal(repeats.length, 2)
  assert.equal(new Set(repeats.map(([q]) => q)).size, 2)
  assert.ok(calls.length <= 8)
})

test('similar probes cover the largest confirmed market and a small seed, reserving details for a new market', async () => {
  const name = `دزدگیر اماکن ${aliases.fa} AZ91`
  const large = panel('large', name, 6, 600000, { totalSellerCount: 70, sellerRows: 70 })
  const medium = panel('medium', name, 5)
  const small = [panel('one', name), panel('two', name)]
  const other = panel('other', name, 15)
  const single = panel('similar-single', name)
  const conflict = panel('wrong', name.replace('AZ91', 'AZ92'), 1, 600000, { sellerRows: 200 })
  const cards = [medium, ...small, large]
  const seeds = []
  const details = []
  const source = await resolveTorobSource(fixture(cards, {
    productName: name, matchConfig: {},
    budgets: { maxDetails: 5, maxSearchRequests: 8, searchContinuationRequests: 0 },
    similar: async ({ prk }) => {
      seeds.push(prk)
      return { data: { results: prk === large.prk ? [single, conflict, other].map(row) : [] } }
    },
    details: async ({ prk }) => {
      details.push(prk)
      return { data: [...cards, other, single, conflict].find(c => c.prk === prk) }
    },
  }))
  assert.equal(seeds.length, 2)
  assert.ok(seeds.includes(large.prk) && small.some(c => seeds.includes(c.prk)))
  assert.equal(details.length, 5)
  assert.equal(details.at(-1), other.prk)
  assert.deepEqual(source.torob.newSimilarPrksInspected, [other.prk])
  assert.ok(source.torob.selectedPanelPrks.includes(other.prk))
})
