'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { loadTsModule } = require('./helpers/ts-loader.cjs')

process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@127.0.0.1:5432/test'

const syncMod = loadTsModule('src/lib/store/sgeooole-sync.ts')
const connMod = loadTsModule('src/lib/store/connectors.ts')

test('S-SYNC 1: normalizeStoreBaseUrl cleans trailing slashes and /api suffixes', () => {
  assert.equal(syncMod.normalizeStoreBaseUrl('http://localhost:5000/'), 'http://localhost:5000')
  assert.equal(syncMod.normalizeStoreBaseUrl('https://api.example.com/api'), 'https://api.example.com')
  assert.equal(syncMod.normalizeStoreBaseUrl('https://api.example.com/api/v1/integration/'), 'https://api.example.com')
  assert.equal(syncMod.isMaskedSecretValue('••••••'), true)
  assert.equal(syncMod.isMaskedSecretValue('ekg_live_123456'), false)
})

test('S-SYNC 2: mapExportedProductToRecord maps simple and variable products safely with autoApply=false', () => {
  const simple = syncMod.mapExportedProductToRecord({
    id: '656f1a2b3c4d5e6f7a8b9c0d',
    productCode: 'KY-1001',
    sku: 'CAM-1001',
    name: 'دوربین مداربسته',
    productType: 'simple',
    category: { name: 'دوربین' },
    brand: { name: 'داهوا' },
    pricing: { basePrice: 2000000, effectivePrice: 1800000, discountPercent: 10 },
  })

  assert.equal(simple.sku, 'CAM-1001')
  assert.equal(simple.name, 'دوربین مداربسته (داهوا)')
  assert.equal(simple.category, 'دوربین')
  assert.equal(simple.storeExternalId, 'KY-1001')
  assert.equal(simple.basePrice, 2000000)
  assert.equal(simple.finalPrice, 1800000)
  assert.equal(simple.discountPct, 10)
  assert.equal(simple.isVariable, false)
  assert.equal(simple.autoApply, false)

  const variable = syncMod.mapExportedProductToRecord({
    id: '656f1a2b3c4d5e6f7a8b9c0e',
    productCode: 'KY-2002',
    name: 'کابل شبکه',
    productType: 'variable',
    variants: [
      { id: 'v1', price: 900000, effectivePrice: 900000, discountPercent: 0, stock: 0 },
      { id: 'v2', price: 1500000, effectivePrice: 1350000, discountPercent: 10, stock: 5 },
    ],
  })

  assert.equal(variable.sku, 'KY-2002')
  assert.equal(variable.isVariable, true)
  assert.equal(variable.basePrice, 1500000)
  assert.equal(variable.finalPrice, 1350000)
  assert.equal(variable.discountPct, 10)
  assert.equal(variable.autoApply, false)
})

test('S-SYNC 3: testSgeoooleConnection sends X-API-Key to /api/v1/integration/health and probes product count', async () => {
  const calls = []
  const origFetch = global.fetch
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('/api/v1/integration/health')) {
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            success: true,
            key: { name: 'پنل قیمت‌گذاری', keyPrefix: 'ekg_live_abc', scopes: ['products:read', 'prices:write'] },
          }),
      }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: true, data: [], meta: { total: 42 } }),
    }
  }

  try {
    const res = await syncMod.testSgeoooleConnection({
      baseUrl: 'https://api.sgeooole.test/api/',
      apiKey: 'ekg_live_test_key_12345678901234567890',
    })
    assert.equal(res.ok, true)
    assert.equal(res.totalStoreProducts, 42)
    assert.equal(calls.length, 2)
    assert.equal(calls[0].url, 'https://api.sgeooole.test/api/v1/integration/health')
    assert.equal(calls[0].init.headers['X-API-Key'], 'ekg_live_test_key_12345678901234567890')
  } finally {
    global.fetch = origFetch
  }
})

test('S-SYNC 4: sgeooole connector push sends both X-API-Key and X-Pricing-Secret headers', async () => {
  const calls = []
  const origFetch = global.fetch
  global.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    if (String(url).includes('dryRun=1')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, valid: true, success: true }) }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: { finalPrice: 2430000 } }) }
  }

  try {
    const r = await connMod.sgeoooleAdapter.push(
      { baseUrl: 'https://store.test/api', apiKey: 'ekg_live_test_key_12345678901234567890', retryDelayMs: '0' },
      {
        productId: 1,
        sku: 'CAM-1',
        storeExternalId: 'KY-100',
        effectiveCostPrice: 2000000,
        hardFloorPrice: 2100000,
        basePrice: 2700000,
        finalPrice: 2430000,
        discountPct: 10,
        campaignType: 'flash',
        decisionId: 42,
        confidence: 0.95,
      },
    )
    assert.equal(r.ok, true)
    assert.equal(calls[0].url, 'https://store.test/api/products/pricing-sync?dryRun=1')
    assert.equal(calls[0].init.headers['X-API-Key'], 'ekg_live_test_key_12345678901234567890')
    assert.equal(calls[0].init.headers['X-Pricing-Secret'], 'ekg_live_test_key_12345678901234567890')
  } finally {
    global.fetch = origFetch
  }
})
