// ۴.۱.۲ (N3) — گاردهای مهاجرت و هم‌خوانی schema/SQL.
//  - برچسب‌گذاری 4.1.0 → 3.6.0 نباید خودکار باشد؛ فقط با SET pricing.relabel_410='on'.
//  - مهاجرت 0002 باید idempotent باشد و ستون‌های رتبه و ایندکس push را اضافه کند.
//  - ایندکس باید در schema.ts هم باشد تا drizzle-kit push آن را drift نبیند.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const root = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8')

test('0001: relabel خودکار نیست و پشت current_setting اپراتور است', () => {
  const sql = read('drizzle/0001_v411_incremental.sql')
  const guardIndex = sql.indexOf("current_setting('pricing.relabel_410', true) = 'on'")
  const relabelIndex = sql.indexOf('WHERE "engine_version" = \'4.1.0\'')
  assert.ok(guardIndex > -1, 'گارد current_setting باید وجود داشته باشد')
  assert.ok(relabelIndex > guardIndex, 'UPDATE مربوط به 4.1.0 باید بعد از گارد باشد')
  assert.match(
    sql.slice(guardIndex, relabelIndex),
    /current_setting\('pricing\.relabel_410', true\) = 'on' THEN\s+UPDATE/,
    'UPDATE باید داخل شاخه‌ی IF باشد',
  )
})

test('0002: ستون‌های رتبه و ایندکس push به‌صورت idempotent اضافه می‌شوند', () => {
  const sql = read('drizzle/0002_v412_audit_fixes.sql')
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "rank_including_suspect"/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS "total_sellers_including_suspect"/)
  assert.match(sql, /CREATE INDEX IF NOT EXISTS "decisions_push_recovery_idx"/)
  assert.match(sql, /current_setting\('pricing\.relabel_410', true\) = 'on'/)
})

test('schema.ts: ایندکس decisions_push_recovery_idx و ستون‌های رتبه تعریف شده‌اند', () => {
  const schema = read('src/db/schema.ts')
  assert.match(schema, /index\("decisions_push_recovery_idx"\)\.on\(t\.status, t\.pushStatus, t\.createdAt\)/)
  assert.match(schema, /rankIncludingSuspect: integer\("rank_including_suspect"\)/)
  assert.match(schema, /totalSellersIncludingSuspect: integer\("total_sellers_including_suspect"\)/)
})

test('journal: 0002 ثبت شده تا migrate/runner آن را ببیند', () => {
  const journal = JSON.parse(read('drizzle/meta/_journal.json'))
  assert.ok(journal.entries.some((e) => e.tag === '0002_v412_audit_fixes'))
})

test('4.2.0: ستون‌های همگام‌سازی پایدار و اعتبارسنجی واقعی در schema.ts و migrate.cjs تعریف شده‌اند', () => {
  const schema = read('src/db/schema.ts')
  assert.match(schema, /idempotencyKey: varchar\("idempotency_key"/)
  assert.match(schema, /pushAttempts: integer\("push_attempts"\)/)
  assert.match(schema, /lastPushAttemptAt: timestamp\("last_push_attempt_at"\)/)
  assert.match(schema, /storeConfirmedPrice: integer\("store_confirmed_price"\)/)
  assert.match(schema, /isSimulated: boolean\("is_simulated"\)/)
  assert.match(schema, /validationSource: varchar\("validation_source"/)
  assert.match(schema, /runMode: varchar\("run_mode"/)
  assert.match(schema, /index\("decisions_idempotency_idx"\)\.on\(t\.idempotencyKey\)/)

  const { listMigrations, BUILTIN_V420_MIGRATION_SQL } = require('../scripts/migrate.cjs')
  const migrations = listMigrations()
  const v420 = migrations.find((m) => m.name.startsWith('0003_'))
  assert.ok(v420, 'مهاجرت 0003 برای نسخه ۴.۲.۰ باید در فهرست مهاجرت‌ها باشد')
  assert.match(BUILTIN_V420_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS "idempotency_key"/)
  assert.match(BUILTIN_V420_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS "push_attempts"/)
  assert.match(BUILTIN_V420_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS "is_simulated"/)
  assert.match(BUILTIN_V420_MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS "validation_source"/)
  assert.match(BUILTIN_V420_MIGRATION_SQL, /CREATE INDEX IF NOT EXISTS "decisions_idempotency_idx"/)
})

test('Torob evidence adds nullable fields without replacing migration 0003', () => {
  const { listMigrations, BUILTIN_V420_MIGRATION_NAME } = require('../scripts/migrate.cjs')
  const migrations = listMigrations()
  const older = migrations.findIndex(({ name }) => name === BUILTIN_V420_MIGRATION_NAME)
  const evidence = migrations.findIndex(({ name }) => name === '0004_torob_evidence.sql')
  assert.ok(older >= 0 && evidence > older)
  for (const column of ['torob_link_confirmation', 'torob_evidence']) {
    assert.match(migrations[evidence].sql, new RegExp(`ADD COLUMN IF NOT EXISTS "${column}" jsonb;`))
  }
})

test('0006 adds nullable identity memory and preserves existing rows on reapplication', { skip: !process.env.TOROB_TEST_DATABASE_URL }, async (t) => {
  const url = new URL(process.env.TOROB_TEST_DATABASE_URL)
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.pathname.endsWith('_test'))
  const migration = read('drizzle/0006_product_identity_memory.sql')
  const client = new (require('pg').Client)({ connectionString: url.href })
  await client.connect()
  t.after(async () => { await client.query('ROLLBACK'); await client.end() })
  await client.query('BEGIN')
  await client.query('CREATE TEMP TABLE products (id integer primary key, torob_prk text)')
  await client.query("INSERT INTO products VALUES (1, 'before-upgrade')")
  await client.query(migration)
  await client.query("INSERT INTO products (id, torob_prk) VALUES (2, 'after-upgrade')")
  await client.query("UPDATE products SET identity_memory = $1 WHERE id=1", [{ verifiedAliases: [] }])
  await client.query(migration)
  const result = await client.query('SELECT torob_prk, identity_memory FROM products ORDER BY id')
  assert.deepEqual(result.rows, [
    { torob_prk: 'before-upgrade', identity_memory: { verifiedAliases: [] } },
    { torob_prk: 'after-upgrade', identity_memory: null },
  ])
})
