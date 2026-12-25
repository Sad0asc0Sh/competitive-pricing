'use strict'
/**
 * تست‌های پایداری پنل و مسیرهای SSR/API:
 *  - بارگذاری تنبل @/db هنگام build بدون DATABASE_URL و شکست صریح در زمان کوئری واقعی
 *  - اعتبارسنجی شناسه‌های عددی برای جلوگیری از خطای 500 Postgres روی مقادیر نامعتبر
 *  - تبدیل امن تاریخ‌ها و نبود eval/Function/inline script در error boundaryهای پنل
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTsModule, pricingRoot } = require('./helpers/ts-loader.cjs')
const { countRunDecisions } = loadTsModule('src/lib/pricing/run-decision-counts.ts')

test('P1. @/db در زمان import بدون DATABASE_URL کرش نمی‌کند ولی هنگام کوئری صریحاً خطا می‌دهد', async () => {
  const prevUrl = process.env.DATABASE_URL
  delete process.env.DATABASE_URL
  delete globalThis.__arenaNextJsPostgresqlPool
  delete globalThis.__arenaNextJsPostgresqlDb

  // پاک‌سازی کش داخلی ts-loader با اجرای ایزوله در زیرفرایند
  const { execFileSync } = require('node:child_process')
  const out = execFileSync(
    process.execPath,
    [
      '-e',
      `
      const assert = require('node:assert/strict');
      const { loadTsModule } = require('./tests/helpers/ts-loader.cjs');
      const mod = loadTsModule('src/db/index.ts');
      assert.ok(mod.db && mod.pool);
      assert.throws(() => mod.pool.query('select 1'), /DATABASE_URL is required/);
      assert.throws(() => mod.db.select(), /DATABASE_URL is required/);
      console.log('LAZY_DB_OK');
      `,
    ],
    { cwd: pricingRoot, encoding: 'utf8', env: { ...process.env, DATABASE_URL: '' } },
  )
  assert.match(out, /LAZY_DB_OK/)
  if (prevUrl !== undefined) process.env.DATABASE_URL = prevUrl
})

test('P2. parsePositiveInt و توابع تاریخ ورودی‌های مخدوش را بدون کرش مدیریت می‌کنند', () => {
  const { parsePositiveInt, faDate, toIsoString } = loadTsModule('src/lib/format.ts')
  assert.equal(parsePositiveInt('1'), 1)
  assert.equal(parsePositiveInt(' 42 '), 42)
  assert.equal(parsePositiveInt(123), 123)
  assert.equal(parsePositiveInt('0'), null)
  assert.equal(parsePositiveInt('-5'), null)
  assert.equal(parsePositiveInt('1.5'), null)
  assert.equal(parsePositiveInt('abc'), null)
  assert.equal(parsePositiveInt('999999999999'), null)
  assert.equal(parsePositiveInt(NaN), null)
  assert.equal(parsePositiveInt(null), null)

  assert.equal(faDate('not-a-date'), '—')
  assert.equal(faDate(null), '—')
  assert.equal(toIsoString('not-a-date'), '')
  assert.equal(toIsoString(null), '')
  assert.equal(toIsoString(new Date('2026-01-02T03:04:05.000Z')), '2026-01-02T03:04:05.000Z')
})

test('P3. مسیرهای داینامیک [id] برای شناسه غیرعددی قبل از Postgres پاسخ 400 می‌دهند', async () => {
  const prevBypass = process.env.ALLOW_INSECURE_DEV_AUTH
  const prevEnv = process.env.NODE_ENV
  process.env.ALLOW_INSECURE_DEV_AUTH = 'true'
  process.env.NODE_ENV = 'test'
  try {
    const productsRoute = loadTsModule('src/app/api/products/[id]/route.ts')
    const decisionsRoute = loadTsModule('src/app/api/decisions/[id]/route.ts')

    for (const badId of ['abc', '0', '-1', '999999999999']) {
      const pGet = await productsRoute.GET(new Request(`http://localhost/api/products/${badId}`), {
        params: Promise.resolve({ id: badId }),
      })
      assert.equal(pGet.status, 400)

      const pPatch = await productsRoute.PATCH(
        new Request(`http://localhost/api/products/${badId}`, { method: 'PATCH', body: '{}' }),
        { params: Promise.resolve({ id: badId }) },
      )
      assert.equal(pPatch.status, 400)

      const pDel = await productsRoute.DELETE(
        new Request(`http://localhost/api/products/${badId}`, { method: 'DELETE' }),
        { params: Promise.resolve({ id: badId }) },
      )
      assert.equal(pDel.status, 400)

      const dGet = await decisionsRoute.GET(new Request(`http://localhost/api/decisions/${badId}`), {
        params: Promise.resolve({ id: badId }),
      })
      assert.equal(dGet.status, 400)
    }
  } finally {
    if (prevBypass === undefined) delete process.env.ALLOW_INSECURE_DEV_AUTH
    else process.env.ALLOW_INSECURE_DEV_AUTH = prevBypass
    if (prevEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = prevEnv
  }
})

test('P4. صفحات error.tsx و global-error.tsx بدون eval/Function/script مخرب تعریف شده‌اند', () => {
  for (const rel of ['src/app/error.tsx', 'src/app/global-error.tsx']) {
    const full = path.join(pricingRoot, rel)
    assert.ok(fs.existsSync(full), `${rel} باید وجود داشته باشد`)
    const src = fs.readFileSync(full, 'utf8')
    assert.match(src, /^"use client";/m)
    assert.ok(!/\beval\s*\(|new\s+Function\s*\(|<script\b/i.test(src), `${rel} نباید eval یا اسکریپت تزریقی داشته باشد`)
  }
})

test('run summary cards and tab filters share the recorded decision buckets', () => {
  const decisions = [
    ...Array.from({ length: 23 }, () => ({ status: 'pending_review' })),
    ...['applied', 'applied', 'rejected', 'failed', 'pending_sync', 'sync_failed', 'superseded', 'skipped']
      .map((status) => ({ status })),
  ]
  assert.deepEqual(countRunDecisions(decisions), { applied: 2, pendingReview: 23, failed: 4 })
  assert.deepEqual(countRunDecisions([]), { applied: 0, pendingReview: 0, failed: 0 })
})

const runTestDatabase = process.env.TOROB_TEST_DATABASE_URL
test('GET /api/runs reads recorded decisions during a run and after completion', { skip: !runTestDatabase }, async (t) => {
  const { randomBytes } = require('node:crypto')
  const { eq, inArray } = require('drizzle-orm')
  const url = new URL(runTestDatabase)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname.endsWith('_test'))
  const testEnv = {
    DATABASE_URL: runTestDatabase,
    ADMIN_PASSWORD: randomBytes(24).toString('hex'),
    SESSION_SECRET: randomBytes(32).toString('hex'),
    NODE_ENV: 'production',
  }
  const previousEnv = Object.fromEntries(Object.keys(testEnv).map((key) => [key, process.env[key]]))
  Object.assign(process.env, testEnv)
  t.after(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  const { db, pool } = loadTsModule('src/db/index.ts')
  t.after(() => pool.end())
  const { priceRuns, priceDecisions, products } = loadTsModule('src/db/schema.ts')
  const { createSessionToken, SESSION_COOKIE } = loadTsModule('src/lib/auth.ts')
  const { GET } = loadTsModule('src/app/api/runs/route.ts')
  const [run, emptyRun] = await db.insert(priceRuns).values([
    { trigger: 'api', status: 'in_progress', totalProducts: 31 },
    { trigger: 'api', status: 'running' },
  ]).returning()
  let productId

  try {
    const [product] = await db.insert(products).values({ sku: `runs-test-${randomBytes(8).toString('hex')}`, name: 'Run summary fixture' }).returning()
    productId = product.id
    const statuses = [...Array(23).fill('pending_review'), 'applied', 'applied', 'rejected', 'failed', 'pending_sync', 'sync_failed', 'superseded', 'skipped']
    const [review] = await db.insert(priceDecisions).values(statuses.map((status) => ({
      runId: run.id, productId, source: 'manual', status,
    }))).returning()
    const token = await createSessionToken()
    const getRuns = async () => {
      const response = await GET(new Request('http://localhost/api/runs', { headers: { Cookie: `${SESSION_COOKIE}=${token}` } }))
      assert.equal(response.status, 200)
      return response.json()
    }
    const summary = ({ status, applied, pendingReview, failed }) => ({ status, applied, pendingReview, failed })
    const running = await getRuns()
    assert.deepEqual(summary(running.find(({ id }) => id === run.id)), { status: 'in_progress', applied: 2, pendingReview: 23, failed: 4 })
    assert.deepEqual(summary(running.find(({ id }) => id === emptyRun.id)), { status: 'running', applied: 0, pendingReview: 0, failed: 0 })

    await db.update(priceRuns).set({ status: 'done', applied: 2, pendingReview: 23, failed: 4, finishedAt: new Date() }).where(eq(priceRuns.id, run.id))
    await db.update(priceDecisions).set({ status: 'applied' }).where(eq(priceDecisions.id, review.id))
    const finished = (await getRuns()).find(({ id }) => id === run.id)
    assert.deepEqual(summary(finished), { status: 'done', applied: 3, pendingReview: 22, failed: 4 })
  } finally {
    if (productId) await db.delete(products).where(eq(products.id, productId))
    await db.delete(priceRuns).where(inArray(priceRuns.id, [run.id, emptyRun.id]))
  }
})


test('panel search accepts both keyboards and campaign selections distinguish empty fields from zero', () => {
  const { parseSelection, searchKey } = loadTsModule('src/lib/format.ts')
  assert.equal(searchKey('  كالا ی ۱۲٣ CP-۴  '), searchKey('کالا‌ي 123 cp-4'))
  assert.deepEqual(parseSelection('', 0, 6), [])
  assert.deepEqual(parseSelection('۰، ٦, 2,0,', 0, 6), [0, 6, 2])
  assert.equal(parseSelection('0', 1, 100), null)
  assert.equal(parseSelection('7, 24', 0, 23), null)
  assert.equal(parseSelection('2.5', 0, 23), null)
  assert.equal(parseSelection('1 9', 0, 23), null)
})
