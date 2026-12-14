'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { loadTsModule } = require('./helpers/ts-loader.cjs')
const { installFakeTorob, mcpOffer } = require('./helpers/fake-torob-mcp.cjs')

const client = loadTsModule('src/lib/sources/torob-mcp-client.ts')
const { runPricingPipeline } = loadTsModule('src/lib/pricing/engine.ts')
const { DEFAULT_PROFILE_CONFIG } = loadTsModule('src/lib/pricing/types.ts')

const NOW = new Date('2026-10-23T08:00:00.000Z')
const NAME = 'دوربین مداربسته تحت شبکه بولت هایک ویژن مدل DS-2CD1023G0E-I'
const card = (prk, fa, en, price = 2400000, n = 12) => ({ prk, name_fa: fa, name_en: en, price_toman: price, available: true, shop_name: `در ${n} فروشگاه`, shop_count: n, url: `https://torob.com/p/${prk}/`, details_url: `https://api.torob.com/v4/base-product/details/?prk=${prk}` })

const GOOD = card('good', 'دوربین مداربسته بولت هایک ویژن مدل DS-2CD1023G0E-I', 'Hikvision DS-2CD1023G0E-I IP Camera')
const MOUNT = card('mount', 'پایه دوربین هایک ویژن مدل DS-1280ZJ-DM18', 'Hikvision DS-1280ZJ-DM18 Bracket', 350000)
const SIBLING = card('sib', 'دوربین مداربسته تحت شبکه هایک ویژن مدل DS-2CD1043G0-I', 'Hikvision DS-2CD1043G0-I IP Camera', 3100000)

function market(prices) {
  return prices.map((p, i) => ({ ...mcpOffer({ shop: `ف${i}`, price: p, ageDays: 0.2 + i * 0.1, score: 4.7, votes: 90 }), product_title: NAME }))
}

function similarFixture(t) {
  const rpc = (structuredContent) => Response.json({ result: { structuredContent } })
  let clock = NOW.getTime()
  let similarReply
  let attempts = 0
  let offline = false
  t.mock.method(Date, 'now', () => clock)
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const { params } = JSON.parse(init.body)
    if (params.name === 'similar_products') {
      attempts++
      return similarReply()
    }
    if (params.name === 'search_products') return offline ? new Response(null, { status: 503 }) : rpc({ products: [GOOD] })
    if (params.name === 'product_details') return rpc({ ...GOOD, offers: market([2380000, 2390000, 2400000, 2410000]) })
    return rpc({ series: [] })
  })
  const hints = [{ prk: GOOD.prk, title: GOOD.name_fa, identityStatus: 'MATCH_CONFIRMED', lastVerifiedAt: NOW, externalCompetitorCount: 4 }]
  return async (reply, { elapsed = 250, fallback = async () => ({ data: { results: [] } }), cache, skipMcp = false, timeoutMs = 1200 } = {}) => {
    const calls = []
    attempts = 0
    offline = skipMcp
    similarReply = () => {
      clock += elapsed
      return typeof reply === 'function' ? reply() : rpc(reply)
    }
    const source = await client.fetchViaTorobMcpServer({
      mcpUrl: 'http://fake', productName: NAME, now: NOW, knownPrkHints: hints, cache,
      budgets: { searchTimeoutMs: timeoutMs, maxSearchRequests: 12 },
      fallbackSearch: async () => ({ data: { products: [GOOD] } }),
      fallbackSimilar: async (card, limit, remaining) => {
        calls.push([card.prk, limit, remaining])
        return fallback()
      },
    })
    const report = source.torob
    for (const trace of [report, report.coverage]) {
      assert.equal(trace.similarProbesExecuted, 1)
      assert.equal(trace.mcpSimilarAttempts, attempts)
      assert.equal(trace.mcpSimilarFallbacks, calls.length)
    }
    return { source, report, calls, attempts, hints }
  }
}

test('similar_products uses one residual deadline for schema errors, tool errors, early timeouts and valid empty results', async (t) => {
  const run = similarFixture(t)
  for (const reply of [
    {}, { products: [{}] }, { results: [] }, { products: [] },
    () => new Response('bad json'),
    () => new Response(null, { status: 503 }),
    () => Response.json({ result: { isError: true, content: [{ type: 'text', text: 'tool failed' }] } }),
    () => { throw new DOMException('early timeout', 'TimeoutError') },
  ]) {
    const { calls, attempts, report } = await run(reply, { fallback: async () => ({ data: { products: [SIBLING] } }) })
    assert.equal(attempts, 1)
    assert.deepEqual(calls, [[GOOD.prk, 30, 950]])
    assert.deepEqual(report.newSimilarPrksFound, [SIBLING.prk])
    assert.deepEqual(report.newSimilarPrksInspected, [])
    assert.equal(report.coverage.sourceUnavailable, false)
  }
  const valid = await run({ products: [GOOD] })
  assert.deepEqual([valid.attempts, valid.calls.length], [1, 0])
  const broken = await run({ bad: true }, { elapsed: 600 })
  assert.deepEqual(broken.calls, [[GOOD.prk, 30, 600]])
  for (const [payload, elapsed, unavailable] of [[{}, 700, true], [{ products: [] }, 400, false], [{}, 1200, true]]) {
    const { calls, report } = await run(payload, { elapsed })
    assert.equal(calls.length, 0)
    assert.equal(report.coverage.sourceUnavailable, unavailable)
  }
})

test('similar_products never bypasses an access restriction or advances the zero-gain counter after both reads fail', async (t) => {
  const run = similarFixture(t)
  const { nextIdentityMemory } = loadTsModule('src/lib/sources/torob-index.ts')
  for (const reply of [{ challenged: true }, { blocked: true }, ...[401, 403, 429, 490].map((status) => () => new Response(null, { status }))]) {
    const { calls, report } = await run(reply)
    assert.equal(calls.length, 0)
    assert.equal(report.coverage.accessRestricted, true)
    assert.equal(report.marketCoverageStatus, 'UNKNOWN')
  }
  const exhausted = await run(() => new Promise(() => {}), { elapsed: 0, timeoutMs: 25 })
  assert.equal(exhausted.report.marketCoverageStatus, 'UNKNOWN')
  assert.equal(exhausted.calls.length, 0)
  for (const fallback of [
    async () => ({ unavailable: true }), async () => ({ data: {} }),
    async () => { throw new Error('offline') }, async () => ({ challenged: true }),
    () => new Promise(() => {}),
  ]) {
    const { source, report, calls, hints } = await run({}, { timeoutMs: 520, elapsed: 10, fallback })
    assert.deepEqual(calls, [[GOOD.prk, 30, 510]])
    assert.equal(report.marketCoverageStatus, 'UNKNOWN')
    const memory = nextIdentityMemory(null, source, NOW, hints)
    assert.equal(memory.consecutiveZeroGainDiscoveries, 0)
    assert.equal(memory.lastDeepDiscoveryAt, null)
  }
})

test('similar_products counts actual MCP and fallback calls separately on cache hits, joins and endpoint outages', async (t) => {
  const { TorobDiscoveryCache } = loadTsModule('src/lib/sources/torob-cache.ts')
  const run = similarFixture(t)
  const cache = new TorobDiscoveryCache()
  const cold = await run({ products: [] }, { cache })
  const hit = await run({ products: [] }, { cache })
  const offline = await run({}, { skipMcp: true })
  assert.deepEqual([cold, hit, offline].map(({ attempts, calls }) => [attempts, calls.length]), [[1, 1], [0, 0], [0, 1]])
  assert.deepEqual(offline.calls, [[GOOD.prk, 30, 1200]])
  const joined = new TorobDiscoveryCache()
  let finish
  const inFlight = joined.runSingleFlight('similar', GOOD.prk + '|30', () => new Promise((resolve) => { finish = resolve }))
  const request = run({}, { cache: joined })
  setImmediate(() => finish({ data: { products: [] } }))
  const result = await request
  await inFlight.promise
  assert.deepEqual([result.attempts, result.calls.length], [0, 0])
})

test('buildSearchQueries: نام کامل ← کد مدل ← برند+کد، بدون تکرار', () => {
  const qs = client.buildSearchQueries(NAME, null)
  assert.equal(qs[0], NAME)
  assert.ok(qs.includes('DS-2CD1023G0E-I'), 'پرس‌وجوی فقط-کد باید ساخته شود')
  assert.ok(qs.length <= 3)
  assert.equal(new Set(qs.map((q) => q.toLowerCase())).size, qs.length)
  // کد داخل «مناسب برای ...» هویت کالا نیست
  const acc = client.buildSearchQueries('پایه دوربین مناسب برای هایک ویژن DS-2CD1023G0E-I', null)
  assert.ok(!acc.includes('DS-2CD1023G0E-I'), 'کد لوازم جانبی نباید پرس‌وجوی مستقل شود')
})

test('جستجوی چندمرحله‌ای: مرحلهٔ اول فقط کارت‌های نامرتبط، مرحلهٔ دوم (کد مدل) کارت درست', async () => {
  const fake = installFakeTorob({
    search: (q) => (q === NAME ? [MOUNT, SIBLING] : [GOOD, MOUNT]),
    details: { good: { prk: 'good', name_fa: GOOD.name_fa, name_en: GOOD.name_en, cheapest_price_toman: 2380000, available: true, offers: market([2380000, 2400000, 2410000, 2450000, 2470000]) } },
  })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    assert.ok(r && r.ok, 'باید نتیجه بدهد')
    assert.equal(r.prk, 'good')
    assert.equal(r.productTitleEn, 'Hikvision DS-2CD1023G0E-I IP Camera')
    // کف اکتشاف: توقف consolidated پس از حداقل ۳ کوئری سریع (یافتن کارت تلفیقی، اثبات پوشش کامل نیست)
    assert.equal(r.meta.searchQueries.length, 3, 'سه پرس‌وجوی سریع کف اکتشاف را می‌سازند و توقف پس از آن است')
    assert.equal(r.offers.length, 5)
    assert.equal(r.meta.offersTruncated, false)
  } finally {
    fake.restore()
  }
})

test('جستجو پس از «تایید خودکار» با کف اکتشاف متوقف می‌شود (بدون گسترش اضافه)', async () => {
  const fake = installFakeTorob({
    search: () => [GOOD, MOUNT],
    details: { good: { prk: 'good', name_fa: GOOD.name_fa, name_en: GOOD.name_en, cheapest_price_toman: 2380000, available: true, offers: market([2380000, 2400000, 2410000]) } },
  })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    // قرارداد تأخیر به‌روزشده: توقف consolidated فقط پس از کف ۳ کوئری سریع؛ فاز ۲ و continuation اجرا نمی‌شوند
    assert.equal(r.meta.searchQueries.length, 3)
    assert.equal(fake.calls.filter((c) => c.name === 'search_products').length, 3)
  } finally {
    fake.restore()
  }
})

test('model-code search resumes when a confirmed card has no independently verified offers', async (t) => {
  const sibling = card('good-later', GOOD.name_fa, GOOD.name_en)
  const fake = installFakeTorob({
    search: (query) => query === NAME ? [GOOD] : [sibling],
    details: {
      good: { ...GOOD, offers: [mcpOffer({ shop: 'missing-title', price: 2350000 })] },
      [sibling.prk]: { ...sibling, offers: market([2380000, 2400000, 2410000]) },
    },
  })
  t.after(fake.restore)
  const result = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
  assert.equal(result.torob.status, 'MATCH_CONFIRMED')
  assert.equal(result.prk, sibling.prk)
  assert.equal(result.offers.find(({ shopName }) => shopName === 'missing-title').torobIdentity.status, 'REVIEW_REQUIRED')
  assert.equal(fake.calls.filter(({ name }) => name === 'product_details').length, 2)
  assert.ok(fake.calls.filter(({ name }) => name === 'search_products').length <= 3)
})

test('همهٔ کارت‌ها نامرتبط ⇒ رد در جستجو (بدون قیمت‌گذاری روی کارت اشتباه)', async () => {
  const fake = installFakeTorob({ search: () => [MOUNT, SIBLING], details: {} })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    assert.ok(r && !r.ok)
    assert.equal(r.meta.rejectedInSearch, true)
    assert.equal(fake.calls.filter((c) => c.name === 'product_details').length, 0, 'برای کارت ردشده جزئیات نباید گرفته شود')
  } finally {
    fake.restore()
  }
})

test('چالش امنیتی ۴۹۰ در جستجو ⇒ نتیجهٔ challenged (بدون تلاش‌های بعدی)', async () => {
  const fake = installFakeTorob({ challenge: (name) => name === 'search_products', search: () => [] })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    assert.equal(r.ok, false)
    assert.equal(r.meta.challenged, true)
    assert.equal(fake.calls.length, 1)
  } finally {
    fake.restore()
  }
})

test('prk ذخیره‌شده: جستجو انجام نمی‌شود ولی عنوان کارت برای گیت هویت در موتور می‌آید', async () => {
  const fake = installFakeTorob({
    details: { good: { prk: 'good', name_fa: GOOD.name_fa, name_en: GOOD.name_en, cheapest_price_toman: 2380000, available: true, offers: market([2380000, 2400000, 2410000, 2420000]) } },
  })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', prk: 'good', productName: NAME, now: NOW })
    assert.equal(fake.calls.filter((c) => c.name === 'search_products').length, 0)
    assert.ok(r.ok && r.productTitle === GOOD.name_fa && r.productTitleEn)
  } finally {
    fake.restore()
  }
})

test('prk ذخیره‌شده‌ی اشتباه (کارت لوازم جانبی) توسط گیت هویت موتور هم‌چنان گرفته می‌شود', async () => {
  const fake = installFakeTorob({
    details: { mount: { prk: 'mount', name_fa: MOUNT.name_fa, name_en: MOUNT.name_en, cheapest_price_toman: 350000, available: true, offers: market([350000, 360000, 370000, 380000]) } },
  })
  try {
    const src = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', prk: 'mount', productName: NAME, now: NOW })
    const res = runPricingPipeline(src, { productId: 1, productName: NAME, costPrice: 2000000, supplierQuotes: [], config: JSON.parse(JSON.stringify(DEFAULT_PROFILE_CONFIG)), now: NOW })
    assert.equal(res.needsReview, true)
    assert.ok(res.reviewReasons.some((x) => /هویت/.test(x)), 'باید دلیل هویتی ثبت شود')
  } finally {
    fake.restore()
  }
})

test('برش خروجی ۳۰تایی: پرچم truncated و تعداد کل پیشنهادها به موتور می‌رسد', async () => {
  const many = []
  for (let i = 0; i < 45; i++) many.push(mcpOffer({ shop: `ف${i}`, price: 2400000 + i * 5000, ageDays: 0.3 }))
  const fake = installFakeTorob({
    search: () => [GOOD],
    details: { good: { prk: 'good', name_fa: GOOD.name_fa, name_en: GOOD.name_en, cheapest_price_toman: 2400000, available: true, offers: many } },
  })
  try {
    const r = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    assert.equal(r.meta.offersTruncated, true)
    assert.equal(r.meta.onlineOfferCount, 45)
    assert.equal(r.offers.length, 30)
    assert.equal(r.totalSellerCount, 45)
  } finally {
    fake.restore()
  }
})

test('کل مسیر: جستجو ← جزئیات ← موتور ⇒ قیمت رتبه ۱ زیر ارزان‌ترین معتبر', async () => {
  const fake = installFakeTorob({
    search: () => [GOOD, MOUNT],
    details: { good: { prk: 'good', name_fa: GOOD.name_fa, name_en: GOOD.name_en, cheapest_price_toman: 2380000, available: true, offers: market([2380000, 2395000, 2410000, 2420000, 2440000, 2460000]) } },
  })
  try {
    const src = await client.fetchViaTorobMcpServer({ mcpUrl: 'http://fake', productName: NAME, now: NOW })
    const res = runPricingPipeline(src, { productId: 1, productName: NAME, costPrice: 2000000, supplierQuotes: [], config: JSON.parse(JSON.stringify(DEFAULT_PROFILE_CONFIG)), now: NOW })
    assert.ok(res.finalPrice != null && res.finalPrice < 2380000 && res.finalPrice >= 2370000, `قیمت ${res.finalPrice}`)
    assert.ok(res.finalPrice > res.supply.hardFloorPrice - 1)
  } finally {
    fake.restore()
  }
})
