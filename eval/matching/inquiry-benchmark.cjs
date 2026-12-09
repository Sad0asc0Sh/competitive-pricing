'use strict'
const path = require('node:path')
const root = path.resolve(process.argv[2] ?? path.join(__dirname, '..', '..'))
const { loadTsModule } = require(path.join(root, 'tests/helpers/ts-loader.cjs'))
const { installFakeTorob, mcpOffer } = require(path.join(root, 'tests/helpers/fake-torob-mcp.cjs'))
const { eq } = require(path.join(root, 'node_modules/drizzle-orm'))
const { db, pool } = loadTsModule('src/db/index.ts')
const { competitorOffers, priceDecisions, pricingProfiles, products } = loadTsModule('src/db/schema.ts')
const { DEFAULT_PROFILE_CONFIG: defaults } = loadTsModule('src/lib/pricing/types.ts')
const engine = loadTsModule('src/lib/pricing/engine.ts')
const runEngine = engine.runPricingPipeline
let engineCalls = 0
engine.runPricingPipeline = (...args) => { engineCalls++; return runEngine(...args) }
const { runPricing } = loadTsModule('src/lib/services/runner.ts')
const target = 'ریموت بلوتوثی 315 بنزی 5 دکمه HSP'
const entries = [
  ['local-a', target, ['Shared', 'Shop A'], true],
  ['local-b', 'ریموت بلوتوثی بنزی 315 HSP پنج دکمه', ['Shared', 'Shop B'], true],
  ['local-c', 'ریموت 5 دکمه بلوتوثی بنزی HSP 315', ['Shop C'], true],
  ['local-d', 'ریموت بنزی HSP بلوتوثی 315 پنج دکمه', ['Shop D'], true],
  ['gray-a', target + ' لوکس', ['Shop E'], true],
  ['gray-b', target + ' شیک', ['Shop F'], true],
  ['wrong-frequency', target.replace('315', '433'), ['Wrong'], false],
  ['wrong-buttons', target.replace('5 دکمه', '4 دکمه'), ['Wrong 2'], false],
]
const cases = [
  { name: 'mixed-panels', entries, score: 0.99 },
  { name: 'locally-confirmed-low-ai', target: 'ماژول ریموت‌تگ بتا مدل RTG-A12 ۱۲ ولت', entries: [
    ['exact', 'BETA REMOTAG Access Controller model RTG-A12 12V', ['Shop 1', 'Shop 2'], true],
    ['wrong-model', 'BETA REMOTAG Access Controller model RTG-A14 12V', ['Wrong'], false],
  ], score: 0.18 },
  { name: 'gray-http-500', entries: [entries[4], entries[5], entries[6]], score: 0.99, aiError: 500 },
  { name: 'empty-direct-with-alternate', entries: [['empty', target, [], true], entries[0]], score: 0.99, direct: 'empty' },
  { name: 'all-vetoed', entries: entries.slice(-2), score: 0.99 },
]
const mcpUrl = 'http://torob-phase1-fixture.invalid/mcp'
process.env.TOROB_MCP_URL = mcpUrl
process.env.AI_API_KEY = 'fixture-openai-key'
process.env.AI_BASE_URL = 'https://openai-phase1-fixture.invalid/v1'
process.env.SUBQ_API_KEY = 'fixture-subq-key'
process.env.SUBQ_BASE_URL = 'https://subq-phase1-fixture.invalid/v1'
process.env.NODE_ENV = 'production'
process.env.TOROB_DISABLE_CACHE = '1'
process.env.TOROB_LEGACY_AI_ENABLED = '0'
process.env.SUBQ_TOROB_REJECT_BELOW = '0.45'
process.env.SUBQ_TOROB_CONFIRM_AT = '0.90'
delete process.env.SUBQ_TOROB_BATCH_SIZE
async function main() {
  const url = new URL(process.env.DATABASE_URL || 'about:blank')
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.pathname.endsWith('_test')) {
    throw new Error('Use a dedicated local _test database.')
  }
  await loadTsModule('src/lib/services/bootstrap.ts').ensureDefaults()
  const [profile] = await db.insert(pricingProfiles).values({
    name: 'Phase 1 replay fixture',
    config: {
      ...defaults,
      ai: { ...defaults.ai, enabled: true, torobMatchEnabled: true },
      discovery: { ...defaults.discovery, hybridIndexEnabled: false, multiPrkGraphEnabled: false },
      supervisor: { ...defaults.supervisor, mode: 'hybrid_subq_and_local', baseUrl: process.env.SUBQ_BASE_URL },
    },
  }).returning()
  const rows = []
  try {
    for (const scenario of cases) {
      const truth = new Set(scenario.entries.filter((e) => e[3]).map((e) => e[0]))
      const cards = scenario.entries.map(([prk, title, shops]) => ({ random_key: prk, name1: title, price: 589000, shop_count: shops.length }))
      const details = Object.fromEntries(scenario.entries.map(([prk, title, shops], ix) => [prk, {
        prk, name_fa: title, in_person_sellers: [],
        offers: shops.map((shop, j) => ({ ...mcpOffer({ shop, price: 580000 + ix * 9000 + j * 5000 }), product_title: title })),
      }]))
      const fake = installFakeTorob({ search: () => cards, details })
      const torobFetch = globalThis.fetch
      const calls = { openai: 0, systemone: 0, aiErrors: 0 }
      globalThis.fetch = async (address, init) => {
        if (String(address).endsWith('/chat/completions')) {
          calls.openai++
          return Response.json({ choices: [{ message: { content: JSON.stringify({
            verdict: 'uncertain', primaryPrk: null, matchedPrks: [], rejectedPrks: [], reasoning: 'fixture',
          }) } }] })
        }
        if (String(address).endsWith('/systemone')) {
          calls.systemone++
          if (scenario.aiError) {
            calls.aiErrors++
            return new Response(null, { status: scenario.aiError })
          }
          const questions = Object.keys(JSON.parse(init.body).questions)
          return Response.json({ answers: Object.fromEntries(questions.reverse().map((key) => [key, { noul: scenario.score }])) })
        }
        if (String(address) === mcpUrl) {
          const { id, params } = JSON.parse(init.body)
          if (params.name === 'similar_products') return Response.json({ jsonrpc: '2.0', id, result: { structuredContent: { products: [] } } })
          return torobFetch(address, init)
        }
        throw new Error('Unexpected fetch in replay')
      }
      const [product] = await db.insert(products).values({
        sku: String(51000 + cases.indexOf(scenario)), name: scenario.target || target, costPrice: 450000, sourceType: 'torob', profileId: profile.id,
        ...(scenario.direct ? { torobUrl: 'https://torob.com/p/' + scenario.direct + '/', torobPrk: scenario.direct } : {}),
      }).returning()
      try {
        engineCalls = 0
        const run = await runPricing({ trigger: 'manual', productIds: [product.id], runMode: 'shadow' })
        const [decision] = await db.select().from(priceDecisions).where(eq(priceDecisions.runId, run.runId))
        if (!decision) throw new Error(JSON.stringify(run))
        const offers = await db.select().from(competitorOffers).where(eq(competitorOffers.decisionId, decision.id))
        const inquiry = decision.steps.find((s) => s.step === 'torob_inquiry').data
        const selected = inquiry.status === 'MATCH_CONFIRMED' ? (inquiry.selectedPanelPrks || []) : []
        const independent = new Set(offers.filter((o) => o.included).map((o) => o.shopId || o.shopName))
        rows.push({
          name: scenario.name,
          discovered: inquiry.search?.candidates?.length ?? 0,
          inspected: inquiry.coverage.candidatePrksInspected,
          confirmed: selected.length,
          wrongConfirmed: selected.filter((prk) => !truth.has(prk)).length,
          sellersUsed: independent.size,
          ...calls, engineCalls,
          status: inquiry.status,
          decision: decision.status,
        })
      } finally {
        fake.restore()
        await db.delete(products).where(eq(products.id, product.id))
      }
    }
    const totals = { discovered: 0, inspected: 0, confirmed: 0, wrongConfirmed: 0, sellersUsed: 0,
      openai: 0, systemone: 0, aiErrors: 0, engineCalls: 0 }
    for (const row of rows) for (const key of Object.keys(totals)) totals[key] += row[key]
    console.log(JSON.stringify({ rows, totals }, null, 2))
  } finally {
    await db.delete(pricingProfiles).where(eq(pricingProfiles.id, profile.id))
    await pool.end()
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
