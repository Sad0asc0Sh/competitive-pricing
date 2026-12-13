'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { createServer } = require('node:net')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { loadTsModule } = require('./helpers/ts-loader.cjs')
const { installLockPool } = require('./helpers/product-lock-pool.cjs')
const { PgDialect } = require('drizzle-orm/pg-core')

const relayCrypto = loadTsModule('src/lib/torob-relay/crypto.ts')
const relayConfig = loadTsModule('src/lib/torob-relay/config.ts')

const dialect = new PgDialect()
function deferred() {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}

function lockFixture(t) {
  const dbModule = loadTsModule('src/db/index.ts')
  const schema = loadTsModule('src/db/schema.ts')
  const bootstrap = loadTsModule('src/lib/services/bootstrap.ts')
  const runner = loadTsModule('src/lib/services/runner.ts')
  const previous = dbModule.db
  const session = installLockPool(t)
  const product = { id: 7, sku: 'product-7', status: 'active', sourceType: 'torob' }
  const queries = []
  const execute = t.mock.fn(async (statement) => {
    const query = dialect.sqlToQuery(statement)
    queries.push(query)
    if (query.sql.includes('with candidates')) return { rows: [{ unlocked: 1, busy: 0 }] }
    if (query.sql.includes('locked_until <= now()')) return { rows: [] }
    return { rows: [{ id: product.id }] }
  })
  dbModule.db = {
    execute,
    select: () => ({ from: (table) => {
      const rows = table === schema.products ? [product] : []
      return {
        where(condition) {
          if (table === schema.products) queries.push(dialect.sqlToQuery(condition))
          return this
        },
        orderBy() { return this },
        limit: async () => rows,
        then: (resolve) => resolve(rows),
      }
    } }),
    insert: () => ({ values: () => ({ returning: async () => [{ id: 19 }] }) }),
    update: () => ({ set: () => ({ where: async () => {} }) }),
  }
  t.after(() => { dbModule.db = previous })
  t.mock.method(bootstrap, 'ensureDefaults', async () => {})
  const log = t.mock.method(bootstrap, 'logActivity', async () => {})
  const profile = t.mock.method(bootstrap, 'getProfileConfig', async () => { throw new Error('stop after lock') })
  t.mock.method(loadTsModule('src/lib/auth.ts'), 'requireAdminAuth', async () => null)
  const route = loadTsModule('src/app/api/torob-relay/route.ts')
  const reset = async () => {
    const response = await route.POST(new Request('http://localhost/api/torob-relay', {
      method: 'POST', body: JSON.stringify({ action: 'reset_breaker' }),
    }))
    return response.json()
  }
  const run = (trigger = 'manual') => runner.runPricing({ productIds: [product.id], trigger, runMode: 'shadow' })
  return { runner, session, execute, queries, profile, log, reset, run }
}

test('reset releases orphaned products when MCP is offline and reports DB failure separately', async (t) => {
  const { execute, queries, reset } = lockFixture(t)
  const mcp = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline') })
  const offline = await reset()
  assert.equal(offline.ok, true)
  assert.equal(offline.unlockedCount, 1)
  assert.equal(offline.skippedActiveCount, 0)
  assert.match(offline.message, /offline/)
  assert.match(offline.message, /قفل 1 محصول آزاد شد/)
  assert.match(queries[0].sql, /locked_until is not null/)
  assert.match(queries[0].sql, /pg_try_advisory_xact_lock/)
  assert.match(mcp.mock.calls[0].arguments[0], /\/reset$/)
  assert.equal(mcp.mock.calls[0].arguments[1].method, 'POST')

  execute.mock.mockImplementation(async () => { throw new Error('DB unavailable') })
  assert.equal((await reset()).ok, false)
  mcp.mock.mockImplementation(async () => new Response(null, { status: 200 }))
  const partial = await reset()
  assert.equal(partial.ok, true)
  assert.equal(partial.unlockedCount, 0)
  assert.match(partial.message, /ریست شد/)
  assert.match(partial.message, /دیتابیس انجام نشد/)
})

test('manual retry reclaims an orphan, rejects double clicks and survives reset and failed unlock', async (t) => {
  const { runner, session, execute, queries, profile, log, reset, run } = lockFixture(t)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 200 }))
  const started = deferred()
  const finish = deferred()
  profile.mock.mockImplementationOnce(async () => {
    started.resolve()
    await finish.promise
    throw new Error('scan interrupted')
  })
  const first = run()
  try {
    await Promise.race([started.promise, first.then(() => assert.fail('scan ended before taking lock'))])
    const duplicate = await run()
    assert.equal(duplicate.skippedLocked, 1)
    assert.match(duplicate.lastError, /در حال اجراست/)
    assert.doesNotMatch(duplicate.lastError, /ریست/)
    assert.equal(log.mock.calls[0].arguments[2].activeRun.runId, 19)
    assert.equal(log.mock.calls[0].arguments[2].activeRun.trigger, 'manual')
    assert.equal(session.query.mock.callCount(), 1)
    assert.equal(execute.mock.callCount(), 1)
    assert.match(queries[1].sql, /interval '5 minutes'/)
    assert.doesNotMatch(queries[1].sql, /locked_until <=/)
    const result = await reset()
    assert.equal(result.skippedActiveCount, 1)
    assert.match(result.message, /قفل آن‌ها حفظ شد/)
    assert.match(queries.at(-1).sql, /id not in/)
    assert.equal(queries.at(-1).params.at(-1), 7)
    assert.deepEqual(await runner.releaseStaleProductLocks({ includeAll: true }), { unlockedCount: 1, skippedActiveCount: 0 })
    assert.doesNotMatch(queries.at(-1).sql, /not in|pg_try_advisory/)
    assert.equal((await run()).skippedLocked, 1)
    execute.mock.mockImplementationOnce(async () => { throw new Error('unlock failed') })
  } finally {
    finish.resolve()
    await first
  }
  assert.equal((await first).lastError, 'scan interrupted')
  assert.equal(session.held.size, 0)
  assert.equal(session.release.mock.callCount(), 1)
  assert.equal((await run()).skippedLocked, 0)
})

test('two simultaneous manual requests reserve only one session key before the DB responds', async (t) => {
  const { session, profile, run } = lockFixture(t)
  const done = await Promise.all([run(), run()])
  assert.deepEqual(done.map((result) => result.skippedLocked).sort(), [0, 1])
  assert.equal(profile.mock.callCount(), 1)
  assert.equal(session.query.mock.callCount(), 2) // one acquire, one unlock
})

test('bootstrap attempts stale lock cleanup once and tolerates a DB error during cleanup', async (t) => {
  const dbModule = loadTsModule('src/db/index.ts')
  const bootstrap = loadTsModule('src/lib/services/bootstrap.ts')
  const previous = dbModule.db
  const execute = t.mock.fn(async (statement) => {
    if (/ALTER TABLE products ADD COLUMN IF NOT EXISTS identity_memory jsonb/.test(dialect.sqlToQuery(statement).sql)) return {}
    throw new Error('cleanup unavailable')
  })
  dbModule.db = { execute, select: () => ({ from: () => ({ limit: async () => [{ id: 1 }] }) }) }
  t.mock.method(console, 'warn', () => {})
  bootstrap.resetBootstrapCache()
  t.after(() => {
    dbModule.db = previous
    bootstrap.resetBootstrapCache()
  })
  await Promise.all([bootstrap.ensureDefaults(), bootstrap.ensureDefaults()])
  await bootstrap.ensureDefaults()
  assert.equal(execute.mock.callCount(), 2)
  assert.match(dialect.sqlToQuery(execute.mock.calls[0].arguments[0]).sql, /ALTER TABLE products ADD COLUMN IF NOT EXISTS identity_memory jsonb/)
  assert.match(dialect.sqlToQuery(execute.mock.calls[1].arguments[0]).sql, /update products set locked_until = null/)
})

test('API and scheduled scans respect DB locks, and manual retries respect another session', async (t) => {
  const { session, queries, execute, run } = lockFixture(t)
  for (const trigger of ['api', 'schedule']) {
    const result = await run(trigger)
    assert.equal(result.skippedLocked, 1)
    assert.match(result.lastError, /دیتابیس/)
    assert.match(queries.at(-1).sql, /locked_until is null or locked_until <= now\(\)/)
  }
  session.held.add(7)
  assert.match((await run()).lastError, /در حال اجراست/)
  assert.equal(execute.mock.callCount(), 2)
  session.held.delete(7)
  execute.mock.mockImplementationOnce(async () => { throw new Error('acquisition failed') })
  assert.equal((await run()).failed, 1)
  assert.equal((await run()).skippedLocked, 0)
})

test('extended refresh uses SQL time, honors the selected IDs and rechecks cooldown on acquisition', async (t) => {
  const { queries, profile } = lockFixture(t)
  await loadTsModule('src/lib/services/scheduler.ts').tickScheduler()
  const [pending, targets, lock] = queries
  assert.match(pending.sql, /"locked_until" is null or "products"."locked_until" <= now\(\)/)
  assert.match(targets.sql, /"id" in/)
  assert.deepEqual(targets.params, [7])
  for (const query of [pending, lock]) {
    assert.match(query.sql, /"last_checked_at" is null or "products"."last_checked_at" <= now\(\) - interval '3 minutes'/)
  }
  assert.equal(profile.mock.callCount(), 0)
})

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      srv.close(() => resolve(port))
    })
  })
}

async function waitForPort(port, host = '127.0.0.1', timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      await new Promise((resolve, reject) => {
        const sock = require('node:net').connect({ port, host })
        sock.once('connect', () => { sock.end(); resolve() })
        sock.once('error', reject)
      })
      return true
    } catch {
      await new Promise((r) => setTimeout(r, 80))
    }
  }
  return false
}

test('R1. normalizeRelayUrl: آدرس خام با کلید پذیرفته می‌شود و HTTP بدون کلید رد می‌شود', () => {
  const ok = relayCrypto.normalizeRelayUrl('2.180.37.182:43389', true)
  assert.equal(ok.url, 'http://2.180.37.182:43389')
  assert.equal(ok.error, undefined)

  const noKeyHttp = relayCrypto.normalizeRelayUrl('http://2.180.37.182:43389', false)
  assert.ok(noKeyHttp.error, 'HTTP بدون کلید نباید مجاز باشد')

  const noKeyBare = relayCrypto.normalizeRelayUrl('2.180.37.182:43389', false)
  assert.ok(noKeyBare.error, 'آدرس بدون https و بدون کلید نباید مجاز باشد')

  const httpsPlain = relayCrypto.normalizeRelayUrl('https://relay.example.com/', false)
  assert.equal(httpsPlain.url, 'https://relay.example.com')
  assert.equal(httpsPlain.error, undefined)
})

test('R2. resolveTorobRelayConfig: اولویت پنل دیتابیس بر .env و پشتیبانی از خاموش‌کردن', () => {
  const fromEnv = relayConfig.resolveTorobRelayConfig(null, {
    apiBase: '2.180.37.182:43389',
    relayKey: 'EnvSecretKey1',
  })
  assert.equal(fromEnv.source, 'env')
  assert.equal(fromEnv.mode, 'encrypted_relay')
  assert.equal(fromEnv.url, 'http://2.180.37.182:43389')

  const fromDbDisabled = relayConfig.resolveTorobRelayConfig(
    { enabled: false, url: '2.180.37.182:43389', relayKey: 'DbSecretKey1' },
    { apiBase: 'https://env-fallback.example', relayKey: '' },
  )
  assert.equal(fromDbDisabled.source, 'db')
  assert.equal(fromDbDisabled.configured, false)
  assert.equal(fromDbDisabled.mode, 'direct')
})

test('R3. رمزنگاری AES-256-GCM: کلید اشتباه و دستکاری بسته رد می‌شوند', () => {
  const k1 = relayCrypto.deriveRelayKeys('SimpleKey-A1')
  const k2 = relayCrypto.deriveRelayKeys('SimpleKey-B2')
  const aad = Buffer.from('torob-relay-req-v1', 'utf8')

  const env = relayCrypto.encryptRelayEnvelope(k1.reqKey, aad, { op: 'ping', ts: 123 })
  assert.deepEqual(relayCrypto.decryptRelayEnvelope(k1.reqKey, aad, env), { op: 'ping', ts: 123 })
  assert.equal(relayCrypto.decryptRelayEnvelope(k2.reqKey, aad, env), null)

  const tampered = { ...env, tag: env.tag.slice(0, -2) + 'AA' }
  assert.equal(relayCrypto.decryptRelayEnvelope(k1.reqKey, aad, tampered), null)
})

test('R4. سرویس واقعی scripts/torob-relay.mjs: کلید درست، کلید غلط، ضد-Replay، ضد-SSRF و 404 روی اسکن', async () => {
  const port = await freePort()
  const key = 'SimpleHomeKey2026'
  const child = spawn(process.execPath, ['scripts/torob-relay.mjs', `--port=${port}`, '--host=127.0.0.1', `--key=${key}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  try {
    const up = await waitForPort(port)
    assert.ok(up, 'رله باید سریع روی پورت تست بالا بیاید')

    // ۱. اسکن ساده GET باید 404 بگیرد (بدون افشای هویت سرویس)
    const scan = await fetch(`http://127.0.0.1:${port}/`)
    assert.equal(scan.status, 404)

    // ۲. کلید صحیح -> ping موفق
    const pingOk = await relayCrypto.pingEncryptedRelay({
      relayUrl: `http://127.0.0.1:${port}`,
      relayKey: key,
      checkTorob: false,
    })
    assert.equal(pingOk.ok, true)
    assert.equal(typeof pingOk.relayTs, 'number')

    // ۳. کلید اشتباه -> خطای احراز هویت (HTTP 401)
    await assert.rejects(
      () => relayCrypto.pingEncryptedRelay({ relayUrl: `http://127.0.0.1:${port}`, relayKey: 'WrongKey999', checkTorob: false }),
      (err) => err && err.kind === 'auth' && err.status === 401,
    )

    // ۴. ضد-SSRF: مسیر خارج از /v4/ رد می‌شود
    const ssrf = await relayCrypto.fetchViaEncryptedRelay({
      relayUrl: `http://127.0.0.1:${port}`,
      relayKey: key,
      target: 'api',
      path: '/../../etc/passwd',
    })
    assert.match(String(ssrf.error || ''), /Disallowed/)

    const protoRel = await relayCrypto.fetchViaEncryptedRelay({
      relayUrl: `http://127.0.0.1:${port}`,
      relayKey: key,
      target: 'api',
      path: '//127.0.0.1:3050/api/products',
    })
    assert.match(String(protoRel.error || ''), /Disallowed/)

    // ۵. ضد-Replay: ارسال تکراری همان بسته رمزنگاری‌شده رد می‌شود
    const { reqKey } = relayCrypto.deriveRelayKeys(key)
    const env = relayCrypto.encryptRelayEnvelope(reqKey, Buffer.from('torob-relay-req-v1', 'utf8'), {
      v: 1,
      ts: Date.now(),
      nonce: '0123456789abcdef0123456789abcdef',
      op: 'ping',
    })
    const first = await fetch(`http://127.0.0.1:${port}/_relay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(env),
    })
    assert.equal(first.status, 200)
    const replay = await fetch(`http://127.0.0.1:${port}/_relay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(env),
    })
    assert.equal(replay.status, 401)
  } finally {
    child.kill()
  }
})

test('R5. همگام‌سازی زنده پنل با vendor/torob-mcp روی HTTP و حفظ محرمانگی کلید', async () => {
  const port = await freePort()
  const home = mkdtempSync(join(tmpdir(), 'torob-mcp-relay-test-'))
  const syncSecret = 'InternalSyncTestSecret123'
  const child = spawn(process.execPath, ['vendor/torob-mcp/dist/index.js', '--http'], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      TOROB_MCP_HOME: home,
      TOROB_MCP_SYNC_SECRET: syncSecret,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  try {
    const up = await waitForPort(port)
    assert.ok(up, 'torob-mcp باید روی پورت تست بالا بیاید')

    // بدون راز همگام‌سازی باید 401 بدهد
    const unauth = await fetch(`http://127.0.0.1:${port}/relay-status`)
    assert.equal(unauth.status, 401)

    // با راز همگام‌سازی، تنظیم رله رمزنگاری‌شده اعمال می‌شود و کلید در status برنمی‌گردد
    const push = await fetch(`http://127.0.0.1:${port}/relay-config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-internal-sync-secret': syncSecret },
      body: JSON.stringify({
        enabled: true,
        mode: 'encrypted_relay',
        url: 'http://2.180.37.182:43389',
        key: 'MyTorobKey2026',
        digest: 'abc123def456',
      }),
    })
    assert.equal(push.status, 200)
    const json = await push.json()
    assert.equal(json.ok, true)
    assert.equal(json.enabled, true)
    assert.equal(json.mode, 'encrypted_relay')
    assert.equal(json.url, 'http://2.180.37.182:43389')
    assert.equal(json.hasKey, true)
    assert.equal(json.digest, 'abc123def456')
    assert.equal('key' in json, false, 'کلید خام نباید در خروجی status برگردد')
  } finally {
    child.kill()
    rmSync(home, { recursive: true, force: true })
  }
})

test('R6. torob-mcp/dist/http.js در حالت encrypted_relay درخواست‌های نسبی و details_url را از رله عبور می‌دهد', async () => {
  const httpMod = await import('../vendor/torob-mcp/dist/http.js')
  const captured = []
  httpMod.setPaceForTests(0)
  httpMod.setEncryptedRelayTransport(async (opts) => {
    captured.push(opts)
    return {
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, results: [] }),
    }
  })
  try {
    httpMod.setRelayRuntimeConfig({
      enabled: true,
      url: 'http://2.180.37.182:43389/',
      key: 'MyTorobKey2026',
      digest: 'd1',
    })
    await httpMod.torobGet('/v4/base-product/search/?q=phone')
    await httpMod.torobGet('https://api.torob.com/v4/base-product/details/?search_id=s1&prk=abc')

    assert.equal(captured.length, 2)
    assert.equal(captured[0].url, 'http://2.180.37.182:43389')
    assert.equal(captured[0].key, 'MyTorobKey2026')
    assert.equal(captured[0].path, '/v4/base-product/search/?q=phone')
    assert.equal(captured[1].path, '/v4/base-product/details/?search_id=s1&prk=abc')
  } finally {
    httpMod.setRelayRuntimeConfig({ enabled: false, url: '', key: '', digest: '' })
    httpMod.setEncryptedRelayTransport(null)
  }
})
