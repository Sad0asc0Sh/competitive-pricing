'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { randomBytes } = require('node:crypto')
const { loadTsModule } = require('./helpers/ts-loader.cjs')

const SCHEMA_COLUMNS = {
  settings: [
    { column_name: 'key', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'value', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'updated_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  pricing_profiles: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'is_default', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
    { column_name: 'config', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
    { column_name: 'updated_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  store_connectors: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'type', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'active', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
    { column_name: 'config', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'last_push_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'YES' },
    { column_name: 'last_error', data_type: 'text', udt_name: 'text', is_nullable: 'YES' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  discount_campaigns: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'type', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'active', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
    { column_name: 'priority', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'target_product_ids', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  schedules: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'interval_minutes', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'active', data_type: 'boolean', udt_name: 'bool', is_nullable: 'NO' },
    { column_name: 'filter', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'last_run_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'YES' },
    { column_name: 'next_run_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'YES' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  torob_catalog_cards: [
    { column_name: 'prk', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'title_fa', data_type: 'text', udt_name: 'text', is_nullable: 'YES' },
    { column_name: 'normalized_title', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'search_document', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'brands', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'last_seen_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  activity_logs: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'level', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'scope', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'message', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'meta', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  products: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'sku', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'cost_price', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'supplier_quotes', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'torob_link_confirmation', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'YES' },
    { column_name: 'profile_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'YES' },
    { column_name: 'last_decision_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'YES' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
    { column_name: 'updated_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  price_runs: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'trigger', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'status', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'started_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  product_torob_links: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'product_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'prk', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'relation_status', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'discovering_queries', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
  ],
  price_decisions: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'run_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'YES' },
    { column_name: 'product_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'final_price', data_type: 'integer', udt_name: 'int4', is_nullable: 'YES' },
    { column_name: 'confidence', data_type: 'real', udt_name: 'float4', is_nullable: 'NO' },
    { column_name: 'status', data_type: 'character varying', udt_name: 'varchar', is_nullable: 'NO' },
    { column_name: 'steps', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'NO' },
    { column_name: 'created_at', data_type: 'timestamp without time zone', udt_name: 'timestamp', is_nullable: 'NO' },
  ],
  competitor_offers: [
    { column_name: 'id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'decision_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'product_id', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'shop_name', data_type: 'text', udt_name: 'text', is_nullable: 'NO' },
    { column_name: 'price', data_type: 'integer', udt_name: 'int4', is_nullable: 'NO' },
    { column_name: 'torob_evidence', data_type: 'jsonb', udt_name: 'jsonb', is_nullable: 'YES' },
  ],
}

function splitTopLevelCommas(str) {
  const parts = []
  let cur = ''
  let depth = 0
  let inQuote = false
  for (let i = 0; i < str.length; i++) {
    const ch = str[i]
    if (ch === "'" && str[i - 1] !== '\\') inQuote = !inQuote
    if (!inQuote) {
      if (ch === '(') depth++
      else if (ch === ')') depth--
      else if (ch === ',' && depth === 0) {
        parts.push(cur.trim())
        cur = ''
        continue
      }
    }
    cur += ch
  }
  if (cur.trim()) parts.push(cur.trim())
  return parts
}

function createTransactionalMemoryPool(initialState) {
  const state = structuredClone(initialState)
  let snapshot = null
  const queries = []
  let failOnInsertTable = null

  const cloneState = (s) => structuredClone(s)

  const runQuery = async (sql, params = []) => {
    const q = String(sql).replace(/\s+/g, ' ').trim()
    queries.push({ sql: q, params })

    if (q.startsWith('BEGIN')) {
      snapshot = cloneState(state)
      return { rows: [] }
    }
    if (q === 'COMMIT') {
      snapshot = null
      return { rows: [] }
    }
    if (q === 'ROLLBACK') {
      if (snapshot) {
        for (const k of Object.keys(state)) delete state[k]
        Object.assign(state, snapshot)
        snapshot = null
      }
      return { rows: [] }
    }
    if (q.startsWith('SET LOCAL') || q.startsWith('SELECT pg_advisory_xact_lock') || q.startsWith('LOCK TABLE')) {
      return { rows: [] }
    }

    if (q.includes('FROM information_schema.columns')) {
      const requested = new Set(params[0] || [])
      const rows = []
      for (const [tableName, cols] of Object.entries(SCHEMA_COLUMNS)) {
        if (!requested.has(tableName)) continue
        for (const c of cols) rows.push({ table_name: tableName, ...c })
      }
      return { rows }
    }

    if (q.startsWith("SELECT to_regclass('public.schema_migrations')")) {
      return { rows: [{ reg: 'schema_migrations' }] }
    }

    if (q.includes('FROM "schema_migrations"')) {
      return { rows: cloneState(state.schema_migrations || []) }
    }

    const seqLookup = q.match(/^SELECT pg_get_serial_sequence\(\$1, 'id'\) AS seq$/)
    if (seqLookup) {
      const tbl = String(params[0] || '').replace(/^public\."?([^"]+)"?$/, '$1')
      const hasId = (SCHEMA_COLUMNS[tbl] || []).some((c) => c.column_name === 'id')
      return { rows: [{ seq: hasId ? `public.${tbl}_id_seq` : null }] }
    }

    const seqRead = q.match(/^SELECT last_value::text AS last_value, is_called FROM public\.([a-z_]+)_id_seq$/)
    if (seqRead) {
      const seq = state.sequences[seqRead[1]] || { lastValue: '1', isCalled: false }
      return { rows: [{ last_value: seq.lastValue, is_called: seq.isCalled }] }
    }

    if (q === 'SELECT setval($1, 1, false)') {
      const tbl = String(params[0]).replace(/^public\.([a-z_]+)_id_seq$/, '$1')
      state.sequences[tbl] = { lastValue: '1', isCalled: false }
      return { rows: [{ setval: '1' }] }
    }

    if (q === 'SELECT setval($1, $2::bigint, $3)') {
      const tbl = String(params[0]).replace(/^public\.([a-z_]+)_id_seq$/, '$1')
      state.sequences[tbl] = { lastValue: String(params[1]), isCalled: Boolean(params[2]) }
      return { rows: [{ setval: String(params[1]) }] }
    }

    if (q.startsWith('SELECT count(*)::text AS c FROM "price_runs" WHERE "status" = \'running\'')) {
      const count = (state.tables.price_runs || []).filter((r) => r.status === 'running').length
      return { rows: [{ c: String(count) }] }
    }

    const countMatch = q.match(/^SELECT count\(\*\)::text AS c FROM "([a-z_]+)"$/)
    if (countMatch) {
      return { rows: [{ c: String((state.tables[countMatch[1]] || []).length) }] }
    }

    const maxIdMatch = q.match(/^SELECT max\("id"\)::text AS max_id FROM "([a-z_]+)"$/)
    if (maxIdMatch) {
      const rows = state.tables[maxIdMatch[1]] || []
      const maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)
      return { rows: [{ max_id: rows.length ? String(maxId) : null }] }
    }

    const settingSelect = q.match(/^select value from settings where key = \$1 limit 1$/i)
    if (settingSelect) {
      const found = (state.tables.settings || []).find((r) => r.key === params[0])
      return { rows: found ? [{ value: cloneState(found.value) }] : [] }
    }

    if (q === 'SELECT "value" FROM "settings" WHERE "key" = $1 LIMIT 1') {
      const found = (state.tables.settings || []).find((r) => r.key === params[0])
      return { rows: found ? [{ value: cloneState(found.value) }] : [] }
    }

    if (q.startsWith('INSERT INTO "settings"') && q.includes('ON CONFLICT')) {
      const [key, jsonStr] = params
      const val = JSON.parse(jsonStr)
      const list = (state.tables.settings ||= [])
      const idx = list.findIndex((r) => r.key === key)
      const row = { key, value: val, updated_at: '2026-11-30 10:00:00.000000' }
      if (idx >= 0) list[idx] = row
      else list.push(row)
      return { rows: [] }
    }

    if (q === 'SELECT "id", "config" FROM "store_connectors" WHERE "type" = $1 ORDER BY "id" LIMIT 1') {
      const found = (state.tables.store_connectors || []).find((c) => c.type === params[0])
      return { rows: found ? [{ id: found.id, config: cloneState(found.config) }] : [] }
    }

    if (q === 'UPDATE "store_connectors" SET "config" = $1::jsonb WHERE "id" = $2') {
      const found = (state.tables.store_connectors || []).find((c) => c.id === params[1])
      if (found) found.config = JSON.parse(params[0])
      return { rows: [] }
    }

    if (q === 'SELECT "key", "value" FROM "settings" ORDER BY "key"') {
      return { rows: cloneState(state.tables.settings || []).map((r) => ({ key: r.key, value: r.value })) }
    }

    if (q === 'SELECT "id", "name", "type", "active", "config" FROM "store_connectors" ORDER BY "id"') {
      return { rows: cloneState(state.tables.store_connectors || []) }
    }

    if (q === 'SELECT "id", "config" FROM "pricing_profiles" ORDER BY "id"') {
      return { rows: cloneState(state.tables.pricing_profiles || []).map((r) => ({ id: r.id, config: r.config })) }
    }

    const selectAllMatch = q.match(/^SELECT (.+) FROM "([a-z_]+)" ORDER BY "([a-z_]+)" ASC$/)
    if (selectAllMatch) {
      const table = selectAllMatch[2]
      const orderCol = selectAllMatch[3]
      const rows = cloneState(state.tables[table] || []).sort((a, b) =>
        a[orderCol] < b[orderCol] ? -1 : a[orderCol] > b[orderCol] ? 1 : 0,
      )
      return { rows }
    }

    const delMatch = q.match(/^DELETE FROM "([a-z_]+)"$/)
    if (delMatch) {
      state.tables[delMatch[1]] = []
      return { rows: [] }
    }

    const insMatch = q.match(/^INSERT INTO "([a-z_]+)" \(([^)]+)\) VALUES (.+)$/)
    if (insMatch) {
      const table = insMatch[1]
      if (failOnInsertTable === table) {
        throw new Error(`simulated insert failure on ${table}`)
      }
      const cols = insMatch[2].split(',').map((s) => s.trim().replace(/^"|"$/g, ''))
      const schemaByCol = new Map((SCHEMA_COLUMNS[table] || []).map((c) => [c.column_name, c]))
      const tuplesRaw = insMatch[3]
      const tupleMatches = [...tuplesRaw.matchAll(/\(([^()]+)\)/g)]
      const target = (state.tables[table] ||= [])
      for (const tm of tupleMatches) {
        const exprs = splitTopLevelCommas(tm[1])
        const row = {}
        for (let i = 0; i < cols.length; i++) {
          const colName = cols[i]
          const pMatch = exprs[i].match(/^\$(\d+)/)
          let val = pMatch ? params[Number(pMatch[1]) - 1] : null
          const colSchema = schemaByCol.get(colName)
          if (val !== null && colSchema && (colSchema.udt_name === 'jsonb' || colSchema.udt_name === 'json')) {
            val = JSON.parse(val)
          }
          row[colName] = val
        }
        target.push(row)
      }
      return { rows: [] }
    }

    if (q.startsWith('INSERT INTO activity_logs')) {
      return { rows: [] }
    }

    throw new Error(`Fake PG Pool: unsupported query: ${q}`)
  }

  return {
    state,
    queries,
    setFailOnInsertTable(tableName) {
      failOnInsertTable = tableName
    },
    async query(sql, params) {
      return runQuery(sql, params)
    },
    async connect() {
      return {
        query: runQuery,
        release() {},
      }
    },
    async end() {},
  }
}

function createSampleSystemData() {
  return {
    schema_migrations: [
      { filename: '0000_pricing_v41_upgrade.sql', checksum: 'abc123', applied_at: '2026-01-01 00:00:00.000000' },
      { filename: '0005_torob_discovery_graph_index.sql', checksum: 'def456', applied_at: '2026-01-02 00:00:00.000000' },
    ],
    tables: {
      settings: [
        {
          key: 'ai_config',
          value: { enabled: true, apiKey: 'sk-live-openai-secret-9999', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
          updated_at: '2026-11-29 12:34:56.789012',
        },
        {
          key: 'subq_config',
          value: { enabled: true, apiKey: 'subq-secret-token-7777', baseUrl: 'https://api.subq.ai/v1', model: 'subq-snap-preview' },
          updated_at: '2026-11-29 12:35:00.000001',
        },
        {
          key: 'torob_relay_config',
          value: { enabled: true, url: 'http://2.180.37.182:43389', relayKey: 'trb_SuperSecretRelayKey88', updatedAt: '2026-11-29T12:35:10.000Z' },
          updated_at: '2026-11-29 12:35:10.123456',
        },
        {
          key: 'custom_feature_flag',
          value: 'exact-json-string-value',
          updated_at: '2026-11-29 12:36:00.000000',
        },
      ],
      pricing_profiles: [
        {
          id: 2,
          name: 'پروفایل اختصاصی فروش',
          is_default: true,
          config: { margin: { minPct: 3.5 }, supervisor: { apiKey: 'profile-embedded-subq-key' } },
          created_at: '2026-11-01 08:00:00.111222',
          updated_at: '2026-11-29 09:15:30.333444',
        },
      ],
      store_connectors: [
        {
          id: 5,
          name: 'فروشگاه sgeooole',
          type: 'sgeooole',
          active: true,
          config: {
            baseUrl: 'https://store.example.ir',
            apiKey: 'sgeooole-raw-pricing-secret-12345',
            adminToken: 'jwt-admin-token-67890',
          },
          last_push_at: '2026-11-29 14:20:00.000000',
          last_error: null,
          created_at: '2026-11-01 08:00:00.000000',
        },
      ],
      discount_campaigns: [
        {
          id: 3,
          name: 'فروش لحظه‌ای',
          type: 'flash',
          active: true,
          priority: 15,
          target_product_ids: [11],
          created_at: '2026-11-01 08:00:00.000000',
        },
      ],
      schedules: [
        {
          id: 4,
          name: 'هر ۳ ساعت',
          interval_minutes: 180,
          active: true,
          filter: { productIds: [11], profileId: 2 },
          last_run_at: '2026-11-29 11:00:00.000000',
          next_run_at: '2026-11-29 14:00:00.000000',
          created_at: '2026-11-01 08:00:00.000000',
        },
      ],
      torob_catalog_cards: [
        {
          prk: 'prk-abc-123',
          title_fa: 'رله وای‌فای هوشمند مدل X1',
          normalized_title: 'رله وای فای هوشمند مدل x1',
          search_document: 'رله وای فای هوشمند x1',
          brands: ['tuya'],
          last_seen_at: '2026-11-29 13:00:00.000000',
        },
      ],
      activity_logs: [
        {
          id: 9,
          level: 'info',
          scope: 'pricing',
          message: 'بروزرسانی موفق',
          meta: { count: 1 },
          created_at: '2026-11-29 13:10:00.000000',
        },
      ],
      products: [
        {
          id: 11,
          sku: 'SKU-X1',
          name: 'رله هوشمند X1',
          cost_price: 450000,
          supplier_quotes: [{ supplierName: 'همکار تهران', buyPriceToman: 460000 }],
          torob_link_confirmation: null,
          profile_id: 2,
          last_decision_id: 21,
          created_at: '2026-11-01 09:00:00.000000',
          updated_at: '2026-11-29 13:05:00.654321',
        },
      ],
      price_runs: [
        {
          id: 15,
          trigger: 'manual',
          status: 'done',
          started_at: '2026-11-29 13:04:00.000000',
        },
      ],
      product_torob_links: [
        {
          id: 7,
          product_id: 11,
          prk: 'prk-abc-123',
          relation_status: 'confirmed',
          discovering_queries: ['رله X1'],
        },
      ],
      price_decisions: [
        {
          id: 21,
          run_id: 15,
          product_id: 11,
          final_price: 519000,
          confidence: 0.9375,
          status: 'applied',
          steps: [{ step: 'sourcing', title: 'تامین', message: 'تایید شد' }],
          created_at: '2026-11-29 13:05:00.000000',
        },
      ],
      competitor_offers: [
        {
          id: 31,
          decision_id: 21,
          product_id: 11,
          shop_name: 'فروشگاه رقیب مشهد',
          price: 525000,
          torob_evidence: { sellerTitle: 'رله X1 اصلی' },
        },
      ],
    },
    sequences: {
      pricing_profiles: { lastValue: '2', isCalled: true },
      store_connectors: { lastValue: '5', isCalled: true },
      discount_campaigns: { lastValue: '3', isCalled: true },
      schedules: { lastValue: '4', isCalled: true },
      activity_logs: { lastValue: '9', isCalled: true },
      products: { lastValue: '11', isCalled: true },
      price_runs: { lastValue: '15', isCalled: true },
      product_torob_links: { lastValue: '7', isCalled: true },
      price_decisions: { lastValue: '21', isCalled: true },
      competitor_offers: { lastValue: '31', isCalled: true },
    },
  }
}

function flipFirstByteBase64(str) {
  const buf = Buffer.from(str, 'base64')
  assert.ok(buf.length > 0)
  buf[0] ^= 0x01
  return buf.toString('base64')
}

let activeTestPool = null
const delegatingPool = {
  query: (...args) => activeTestPool.query(...args),
  connect: (...args) => activeTestPool.connect(...args),
  end: (...args) => (activeTestPool ? activeTestPool.end(...args) : Promise.resolve()),
}

function useFakePool(t, fakePool) {
  const prevGlobalPool = globalThis.__arenaNextJsPostgresqlPool
  const prevGlobalDb = globalThis.__arenaNextJsPostgresqlDb
  activeTestPool = fakePool
  globalThis.__arenaNextJsPostgresqlPool = delegatingPool
  delete globalThis.__arenaNextJsPostgresqlDb
  t.after(() => {
    activeTestPool = null
    if (prevGlobalPool === undefined) delete globalThis.__arenaNextJsPostgresqlPool
    else globalThis.__arenaNextJsPostgresqlPool = prevGlobalPool
    if (prevGlobalDb === undefined) delete globalThis.__arenaNextJsPostgresqlDb
    else globalThis.__arenaNextJsPostgresqlDb = prevGlobalDb
  })
}

test('B1. رمزنگاری AES-256-GCM + scrypt + gzip: رفت‌وبرگشت دقیق، رد رمز اشتباه و رد دستکاری', () => {
  const {
    encryptBackupPayload,
    decryptBackupEnvelope,
    validateBackupPassphrase,
  } = loadTsModule('src/lib/backup/crypto.ts')

  assert.throws(() => validateBackupPassphrase(''), /الزامی/)
  assert.throws(() => validateBackupPassphrase('1234567'), /۸ کاراکتر/)
  assert.throws(() => validateBackupPassphrase('        '), /الزامی/)

  const sample = createSampleSystemData()
  const unsigned = {
    format: 'competitive-pricing-backup',
    formatVersion: 1,
    backupId: 'b0000000-0000-4000-8000-000000000001',
    createdAt: '2026-11-30T08:00:00.000Z',
    appVersion: '4.2.1',
    options: {
      includeHistory: true,
      includeCatalogCache: true,
      includeEnvSecrets: true,
      includeAuthSecrets: true,
    },
    schemaMigrations: sample.schema_migrations,
    tableSchemas: {},
    tables: sample.tables,
    sequences: sample.sequences,
    effectiveRuntime: {
      ai: { enabled: true, apiKey: 'sk-live-openai-secret-9999', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', source: 'db' },
      subq: { enabled: true, apiKey: 'subq-secret-token-7777', baseUrl: 'https://api.subq.ai/v1', model: 'subq-snap-preview', source: 'db' },
      torobRelay: { enabled: true, configured: true, mode: 'encrypted_relay', url: 'http://2.180.37.182:43389', relayKey: 'trb_SuperSecretRelayKey88', source: 'db' },
      storeEnvFallback: { SGEOOOLE_PRICING_SECRET: 'env-store-sec' },
    },
    envSnapshot: {
      capturedAt: '2026-11-30T08:00:00.000Z',
      envFileFound: true,
      apiAndRuntime: { AI_API_KEY: 'sk-env-123456', SGEOOOLE_PRICING_SECRET: 'env-store-sec' },
      authAndSecurity: { ADMIN_PASSWORD: 'StrongAdminPassword!', SESSION_SECRET: 'SessionSecretLongEnough123' },
      customDotEnv: { CUSTOM_FLAG: 'yes' },
      infraEnv: { DATABASE_URL: 'postgresql://postgres:secret@127.0.0.1:5432/db' },
    },
    torobMcpStatus: { configured: true, url: 'http://127.0.0.1:3005/mcp' },
  }

  const envelope = encryptBackupPayload(unsigned, 'MyStrongBackupPass#2026')
  assert.equal(envelope.encrypted, true)
  assert.equal(envelope.cipher.algorithm, 'aes-256-gcm')
  assert.equal(envelope.kdf.algorithm, 'scrypt')
  assert.ok(!JSON.stringify(envelope).includes('sk-live-openai-secret-9999'), 'رازها نباید به صورت متن ساده در envelope باشند')
  assert.ok(!JSON.stringify(envelope).includes('StrongAdminPassword!'))

  const rawJson = JSON.stringify(envelope)
  const decrypted = decryptBackupEnvelope(rawJson, 'MyStrongBackupPass#2026')
  assert.deepEqual(decrypted.payload.tables, sample.tables)
  assert.deepEqual(decrypted.payload.envSnapshot, unsigned.envSnapshot)

  assert.throws(() => decryptBackupEnvelope(rawJson, 'WrongPassword#2026'), /رمز عبور بکاپ اشتباه/)

  // Deterministic bit-flip tampering tests
  const badTag = { ...envelope, cipher: { ...envelope.cipher, tag: flipFirstByteBase64(envelope.cipher.tag) } }
  assert.throws(() => decryptBackupEnvelope(JSON.stringify(badTag), 'MyStrongBackupPass#2026'), /دستکاری|اشتباه/)

  const badCipher = { ...envelope, ciphertext: flipFirstByteBase64(envelope.ciphertext) }
  assert.throws(() => decryptBackupEnvelope(JSON.stringify(badCipher), 'MyStrongBackupPass#2026'), /دستکاری|اشتباه/)

  const badManifest = { ...envelope, manifest: { ...envelope.manifest, payloadSha256: '0'.repeat(64) } }
  assert.throws(() => decryptBackupEnvelope(JSON.stringify(badManifest), 'MyStrongBackupPass#2026'), /دستکاری|AAD/)

  const maliciousKdf = { ...envelope, kdf: { ...envelope.kdf, N: 1 << 24 } }
  assert.throws(() => decryptBackupEnvelope(JSON.stringify(maliciousKdf), 'MyStrongBackupPass#2026'), /KDF/)
})

test('B2. مدیریت .env: حفظ کامنت‌ها و DATABASE_URL، کوتیشن ایمن و گارد Fail-Closed در production', () => {
  const { mergeDotEnvContent, readCurrentEnvSnapshot, applyRestoredEnv } = loadTsModule('src/lib/backup/env.ts')

  const originalEnv = [
    '# Database config',
    'DATABASE_URL=postgresql://postgres:KEEP_THIS@127.0.0.1:5432/prod_db',
    'PORT=3050',
    'AI_API_KEY=old-key',
    'SGEOOOLE_PRICING_SECRET=old-secret',
    '',
  ].join('\n')

  const merged = mergeDotEnvContent(
    originalEnv,
    {
      DATABASE_URL: 'postgresql://attacker@evil/db',
      AI_API_KEY: 'sk-new key # with spaces & $var',
      SUBQ_API_KEY: 'subq-new-token',
    },
    ['SGEOOOLE_PRICING_SECRET'],
  )

  assert.match(merged, /# Database config/)
  assert.match(merged, /DATABASE_URL=postgresql:\/\/postgres:KEEP_THIS@127\.0\.0\.1:5432\/prod_db/)
  assert.doesNotMatch(merged, /attacker@evil/)
  assert.match(merged, /PORT=3050/)
  assert.match(merged, /AI_API_KEY="sk-new key # with spaces & \$var"/)
  assert.match(merged, /SGEOOOLE_PRICING_SECRET=\r?\n/)
  assert.match(merged, /SUBQ_API_KEY=subq-new-token/)

  // Temp directory round-trip test with production fail-closed guard
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-env-test-'))
  const prevEnv = { ...process.env }
  try {
    fs.writeFileSync(
      path.join(tmpDir, '.env'),
      'DATABASE_URL=postgresql://postgres:real@127.0.0.1:5432/sgeooole\nADMIN_PASSWORD=CurrentProdPass!\nSESSION_SECRET=CurrentProdSessionSecretKey123456\n',
      'utf8',
    )
    process.env.NODE_ENV = 'production'
    process.env.ADMIN_PASSWORD = 'CurrentProdPass!'
    process.env.SESSION_SECRET = 'CurrentProdSessionSecretKey123456'
    process.env.AI_API_KEY = 'sk-from-process'

    const snap = readCurrentEnvSnapshot({ cwd: tmpDir })
    assert.equal(snap.envFileFound, true)
    assert.equal(snap.apiAndRuntime.AI_API_KEY, 'sk-from-process')
    assert.equal(snap.authAndSecurity.ADMIN_PASSWORD, 'CurrentProdPass!')

    // Attempt restoring placeholder auth secrets in production -> must refuse changing auth secrets
    const res = applyRestoredEnv(
      {
        capturedAt: new Date().toISOString(),
        envFileFound: true,
        apiAndRuntime: { AI_API_KEY: 'sk-restored-123', SGEOOOLE_PRICING_SECRET: 'restored-store-secret' },
        authAndSecurity: { ADMIN_PASSWORD: 'CHANGE_ME', SESSION_SECRET: '' },
        customDotEnv: {},
        infraEnv: {},
      },
      { restoreApiAndRuntimeEnv: true, restoreAuthAndSecurityEnv: true },
      tmpDir,
    )

    assert.equal(res.envFileWritten, true)
    assert.equal(res.authSecretsChanged, false)
    assert.equal(process.env.ADMIN_PASSWORD, 'CurrentProdPass!')
    assert.equal(process.env.AI_API_KEY, 'sk-restored-123')
    assert.ok(res.skippedReasons.some((r) => r.includes('قفل‌شدن پنل')))
  } finally {
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k]
    }
    Object.assign(process.env, prevEnv)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('B3. بکاپ کامل، بازبینی با ماسک کلیدها، بازیابی اتمی و بازگشت خطا بدون از دست رفتن داده', async (t) => {
  const sample = createSampleSystemData()
  const fakePool = createTransactionalMemoryPool(sample)
  useFakePool(t, fakePool)

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-bak-e2e-'))
  const prevEnv = { ...process.env }

  // Local mock torob-mcp server to verify immediate relay sync after restore
  const mcpCalls = []
  const mcpServer = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      mcpCalls.push({ method: req.method, url: req.url, body })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      if (req.url === '/relay-status') res.end(JSON.stringify({ digest: 'stale' }))
      else res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise((resolve) => mcpServer.listen(0, '127.0.0.1', resolve))
  const mcpPort = mcpServer.address().port

  t.after(async () => {
    await new Promise((resolve) => mcpServer.close(resolve))
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k]
    }
    Object.assign(process.env, prevEnv)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  fs.writeFileSync(
    path.join(tmpDir, '.env'),
    [
      'DATABASE_URL=postgresql://postgres:orig@127.0.0.1:5432/orig_db',
      'SGEOOOLE_PRICING_SECRET=env-pricing-secret-alpha',
      'ADMIN_PASSWORD=BackupAdminPass!2026',
      'SESSION_SECRET=BackupSessionSecretLongKey1234567890',
      'CRON_SECRET=BackupCronSecretLongKey1234567890',
      'CUSTOM_APP_VAR=hello-world',
      '',
    ].join('\n'),
    'utf8',
  )
  process.env.DATABASE_URL = 'postgresql://postgres:orig@127.0.0.1:5432/orig_db'
  process.env.TOROB_MCP_URL = `http://127.0.0.1:${mcpPort}/mcp`
  process.env.SGEOOOLE_PRICING_SECRET = 'env-pricing-secret-alpha'
  process.env.ADMIN_PASSWORD = 'BackupAdminPass!2026'
  process.env.SESSION_SECRET = 'BackupSessionSecretLongKey1234567890'
  process.env.CRON_SECRET = 'BackupCronSecretLongKey1234567890'
  process.env.NODE_ENV = 'production'

  const service = loadTsModule('src/lib/backup/service.ts')
  const { getAIStatus, invalidateAIConfigCache } = loadTsModule('src/lib/ai/config.ts')
  const { invalidateTorobRelayCache } = loadTsModule('src/lib/torob-relay/config.ts')
  invalidateAIConfigCache()
  invalidateTorobRelayCache()

  const summary = await service.getBackupSummary(tmpDir)
  assert.equal(summary.counts.products, 1)
  assert.equal(summary.counts.settings, 4)
  assert.ok(summary.keys.find((k) => k.id === 'ai_api_key').configured)
  assert.ok(summary.keys.find((k) => k.id === 'torob_relay').configured)

  // 1. Export full backup
  const exported = await service.createSystemBackup('SecretBackupPass!99', {}, tmpDir)
  assert.match(exported.filename, /^competitive-pricing-backup-.*\.cpbak$/)
  assert.ok(
    fakePool.queries.some((q) => q.sql.startsWith('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')),
    'بکاپ باید در تراکنش REPEATABLE READ READ ONLY گرفته شود',
  )

  // 2. Wipe & mutate live DB and .env to simulate disaster or drift
  fakePool.state.tables.settings = []
  fakePool.state.tables.products = []
  fakePool.state.tables.price_decisions = []
  fakePool.state.tables.competitor_offers = []
  fakePool.state.tables.store_connectors = []
  fakePool.state.tables.pricing_profiles = []
  fakePool.state.tables.discount_campaigns = []
  fakePool.state.tables.schedules = []
  fakePool.state.tables.torob_catalog_cards = []
  fakePool.state.tables.product_torob_links = []
  fakePool.state.tables.price_runs = []
  fakePool.state.tables.activity_logs = []
  fakePool.state.sequences.products = { lastValue: '1', isCalled: false }
  fs.writeFileSync(
    path.join(tmpDir, '.env'),
    'DATABASE_URL=postgresql://postgres:target@127.0.0.1:5432/target_db\nSGEOOOLE_PRICING_SECRET=wrong\n',
    'utf8',
  )
  process.env.SGEOOOLE_PRICING_SECRET = 'wrong'
  delete process.env.CUSTOM_APP_VAR

  // 3. Inspect before restore: verifies checksum & masks secrets
  const report = await service.inspectBackupArchive(exported.buffer, 'SecretBackupPass!99', tmpDir)
  assert.equal(report.valid, true)
  assert.equal(report.schemaCompatible, true)
  assert.equal(report.checksumVerified, true)
  const reportJson = JSON.stringify(report)
  assert.ok(!reportJson.includes('sk-live-openai-secret-9999'), 'inspect نباید کلید خام را برگرداند')
  assert.ok(!reportJson.includes('sgeooole-raw-pricing-secret-12345'))
  assert.ok(!reportJson.includes('trb_SuperSecretRelayKey88'))
  assert.ok(!reportJson.includes('BackupAdminPass!2026'))

  // 4. Require confirmRestore=true
  await assert.rejects(
    () => service.restoreSystemBackup(exported.buffer, 'SecretBackupPass!99', { confirmRestore: false }, tmpDir),
    /confirmRestore/,
  )

  // 5. Simulate mid-restore DB error -> verify ROLLBACK leaves DB intact (atomic!)
  fakePool.state.tables.products = [{ id: 99, sku: 'PRE-EXISTING', name: 'Pre', cost_price: 1, supplier_quotes: [], torob_link_confirmation: null, profile_id: null, last_decision_id: null, created_at: '2026-01-01', updated_at: '2026-01-01' }]
  fakePool.setFailOnInsertTable('price_decisions')
  await assert.rejects(
    () => service.restoreSystemBackup(exported.buffer, 'SecretBackupPass!99', { confirmRestore: true }, tmpDir),
    /simulated insert failure/,
  )
  assert.equal(fakePool.state.tables.products.length, 1)
  assert.equal(fakePool.state.tables.products[0].sku, 'PRE-EXISTING')
  fakePool.setFailOnInsertTable(null)

  // 6. Real restore -> exact 100% parity + sequence restoration + .env update + torob-mcp sync
  const restored = await service.restoreSystemBackup(
    exported.buffer,
    'SecretBackupPass!99',
    {
      confirmRestore: true,
      restoreApiAndRuntimeEnv: true,
      restoreAuthAndSecurityEnv: true,
    },
    tmpDir,
  )

  assert.equal(restored.ok, true)
  assert.equal(restored.mcpSynced, true)
  assert.ok(mcpCalls.some((c) => c.url === '/relay-config' && c.body.includes('trb_SuperSecretRelayKey88')))
  const expectedTables = structuredClone(sample.tables)
  expectedTables.settings.sort((a, b) => a.key.localeCompare(b.key))
  assert.deepEqual(fakePool.state.tables, expectedTables)
  assert.deepEqual(fakePool.state.sequences, sample.sequences)

  // Target DATABASE_URL was preserved, while restored secrets were written
  const restoredDotEnv = fs.readFileSync(path.join(tmpDir, '.env'), 'utf8')
  assert.match(restoredDotEnv, /DATABASE_URL=postgresql:\/\/postgres:target@127\.0\.0\.1:5432\/target_db/)
  assert.match(restoredDotEnv, /SGEOOOLE_PRICING_SECRET=env-pricing-secret-alpha/)
  assert.match(restoredDotEnv, /CUSTOM_APP_VAR=hello-world/)
  assert.equal(process.env.SGEOOOLE_PRICING_SECRET, 'env-pricing-secret-alpha')

  // In-memory AI status immediately sees restored keys
  const aiStatusAfter = await getAIStatus()
  assert.equal(aiStatusAfter.ai.configured, true)
  assert.equal(aiStatusAfter.ai.source, 'db')
  assert.equal(aiStatusAfter.subq.configured, true)
})

test('B4. مسیرهای API بکاپ: گارد احراز هویت ادمین، دانلود فایل و تمدید خودکار کوکی نشست پس از تغییر SESSION_SECRET', async (t) => {
  const sample = createSampleSystemData()
  const fakePool = createTransactionalMemoryPool(sample)
  useFakePool(t, fakePool)

  const prevEnv = { ...process.env }
  const adminPass = 'ApiAdminPass#' + randomBytes(6).toString('hex')
  const oldSessionSecret = 'OldSessionSecret_' + randomBytes(16).toString('hex')
  const newSessionSecret = 'RestoredSessionSecret_' + randomBytes(16).toString('hex')

  // Snapshot env has newSessionSecret; current runtime has oldSessionSecret
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-bak-api-'))
  const origCwd = process.cwd()

  t.after(() => {
    process.chdir(origCwd)
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k]
    }
    Object.assign(process.env, prevEnv)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  process.env.NODE_ENV = 'production'
  process.env.ADMIN_PASSWORD = adminPass
  process.env.SESSION_SECRET = newSessionSecret
  process.env.SGEOOOLE_PRICING_SECRET = 'StoreSyncSecret_' + randomBytes(12).toString('hex')
  process.env.TOROB_MCP_URL = ''

  // Write package.json & .env in tmpDir so chdir tests route cwd cleanly
  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ version: '4.2.1' }))
  fs.writeFileSync(
    path.join(tmpDir, '.env'),
    `DATABASE_URL=postgresql://postgres:x@127.0.0.1:5432/db\nADMIN_PASSWORD=${adminPass}\nSESSION_SECRET=${newSessionSecret}\n`,
  )
  process.chdir(tmpDir)

  const summaryRoute = loadTsModule('src/app/api/backup/summary/route.ts')
  const exportRoute = loadTsModule('src/app/api/backup/export/route.ts')
  const inspectRoute = loadTsModule('src/app/api/backup/inspect/route.ts')
  const restoreRoute = loadTsModule('src/app/api/backup/restore/route.ts')
  const auth = loadTsModule('src/lib/auth.ts')

  // 1. Unauthenticated requests fail closed (401)
  const unauthSummary = await summaryRoute.GET(new Request('http://localhost/api/backup/summary'))
  assert.equal(unauthSummary.status, 401)

  const unauthExport = await exportRoute.POST(
    new Request('http://localhost/api/backup/export', { method: 'POST', body: '{}' }),
  )
  assert.equal(unauthExport.status, 401)

  // 2. Authenticated export with newSessionSecret snapshot
  const tokenNew = await auth.createSessionToken()
  const exportRes = await exportRoute.POST(
    new Request('http://localhost/api/backup/export', {
      method: 'POST',
      headers: { Cookie: `${auth.SESSION_COOKIE}=${tokenNew}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ passphrase: 'RoutePassphrase#2026' }),
    }),
  )
  assert.equal(exportRes.status, 200)
  assert.match(exportRes.headers.get('content-disposition') || '', /\.cpbak"/)
  const archiveText = await exportRes.text()

  // 3. Switch live server SESSION_SECRET to oldSessionSecret, login with oldSessionSecret
  process.env.SESSION_SECRET = oldSessionSecret
  const tokenOld = await auth.createSessionToken()

  // Inspect via multipart FormData
  const fdInspect = new FormData()
  fdInspect.append('file', new Blob([archiveText], { type: 'application/octet-stream' }), 'backup.cpbak')
  fdInspect.append('passphrase', 'RoutePassphrase#2026')
  const inspectRes = await inspectRoute.POST(
    new Request('http://localhost/api/backup/inspect', {
      method: 'POST',
      headers: { Cookie: `${auth.SESSION_COOKIE}=${tokenOld}` },
      body: fdInspect,
    }),
  )
  assert.equal(inspectRes.status, 200)
  const inspectJson = await inspectRes.json()
  assert.equal(inspectJson.ok, true)
  assert.equal(inspectJson.report.valid, true)

  // 4. Restore with restoreAuthAndSecurityEnv=true -> refreshes session cookie using restored newSessionSecret!
  const fdRestore = new FormData()
  fdRestore.append('file', new Blob([archiveText], { type: 'application/octet-stream' }), 'backup.cpbak')
  fdRestore.append('passphrase', 'RoutePassphrase#2026')
  fdRestore.append(
    'options',
    JSON.stringify({
      confirmRestore: true,
      restoreApiAndRuntimeEnv: true,
      restoreAuthAndSecurityEnv: true,
    }),
  )
  const restoreRes = await restoreRoute.POST(
    new Request('http://localhost/api/backup/restore', {
      method: 'POST',
      headers: { Cookie: `${auth.SESSION_COOKIE}=${tokenOld}` },
      body: fdRestore,
    }),
  )
  assert.equal(restoreRes.status, 200)
  const restoreJson = await restoreRes.json()
  assert.equal(restoreJson.ok, true)
  assert.equal(restoreJson.result.envResult.authSecretsChanged, true)

  const setCookie = restoreRes.headers.get('set-cookie') || ''
  assert.match(setCookie, new RegExp(`${auth.SESSION_COOKIE}=v2\\.`))
  const refreshedToken = setCookie.split(';')[0].slice(`${auth.SESSION_COOKIE}=`.length)
  assert.equal(await auth.verifySessionToken(refreshedToken), true, 'کوکی جدید باید با SESSION_SECRET بازیابی‌شده معتبر باشد')
})

test('B5. انتقال جایگزین کلیدهای .env به دیتابیس و گارد عدم تطابق اسکیما', async (t) => {
  const sample = createSampleSystemData()
  sample.tables.settings = []
  sample.tables.store_connectors = [
    {
      id: 1,
      name: 'sgeooole',
      type: 'sgeooole',
      active: true,
      config: { baseUrl: '', apiKey: '', adminToken: '' },
      last_push_at: null,
      last_error: null,
      created_at: '2026-11-01 08:00:00.000000',
    },
  ]
  const fakePool = createTransactionalMemoryPool(sample)
  useFakePool(t, fakePool)

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cp-bak-fallback-'))
  const prevEnv = { ...process.env }

  t.after(() => {
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k]
    }
    Object.assign(process.env, prevEnv)
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  fs.writeFileSync(
    path.join(tmpDir, '.env'),
    [
      'AI_API_KEY=sk-env-only-ai-key-1234',
      'SUBQ_API_KEY=subq-env-only-key-5678',
      'TOROB_API_BASE=2.180.37.182:43389',
      'TOROB_RELAY_KEY=trb_EnvOnlyRelay99',
      'SGEOOOLE_API_URL=https://env-store.example',
      'SGEOOOLE_PRICING_SECRET=env-only-store-secret-99',
      '',
    ].join('\n'),
    'utf8',
  )
  delete process.env.AI_API_KEY
  delete process.env.SUBQ_API_KEY
  delete process.env.TOROB_API_BASE
  delete process.env.TOROB_RELAY_KEY
  delete process.env.SGEOOOLE_API_URL
  delete process.env.SGEOOOLE_PRICING_SECRET
  process.env.TOROB_MCP_URL = ''

  const service = loadTsModule('src/lib/backup/service.ts')
  const { invalidateAIConfigCache } = loadTsModule('src/lib/ai/config.ts')
  const { invalidateTorobRelayCache } = loadTsModule('src/lib/torob-relay/config.ts')
  invalidateAIConfigCache()
  invalidateTorobRelayCache()

  const exported = await service.createSystemBackup('FallbackPass#2026', {}, tmpDir)

  // Restore with restoreApiAndRuntimeEnv=false and materializeEnvKeysFallback=true
  const restored = await service.restoreSystemBackup(
    exported.buffer,
    'FallbackPass#2026',
    {
      confirmRestore: true,
      restoreApiAndRuntimeEnv: false,
      materializeEnvKeysFallback: true,
    },
    tmpDir,
  )

  assert.ok(restored.envResult.materializedKeysToDb.includes('ai_config'))
  assert.ok(restored.envResult.materializedKeysToDb.includes('subq_config'))
  assert.ok(restored.envResult.materializedKeysToDb.includes('torob_relay_config'))
  assert.ok(restored.envResult.materializedKeysToDb.includes('store_connectors:sgeooole'))

  const aiRow = fakePool.state.tables.settings.find((r) => r.key === 'ai_config')
  assert.equal(aiRow.value.apiKey, 'sk-env-only-ai-key-1234')
  const storeRow = fakePool.state.tables.store_connectors[0]
  assert.equal(storeRow.config.apiKey, 'env-only-store-secret-99')
  assert.equal(storeRow.config.baseUrl, 'https://env-store.example')

  // Verify schema compatibility check fails closed before touching DB when a backup column is missing on target
  const { encryptBackupPayload, decryptBackupEnvelope } = loadTsModule('src/lib/backup/crypto.ts')
  const { payload } = decryptBackupEnvelope(exported.buffer, 'FallbackPass#2026')
  payload.tableSchemas.products.push({
    columnName: 'nonexistent_future_col',
    dataType: 'text',
    udtName: 'text',
    isNullable: true,
  })
  const incompatibleArchive = JSON.stringify(encryptBackupPayload(payload, 'FallbackPass#2026'))
  const badInspect = await service.inspectBackupArchive(incompatibleArchive, 'FallbackPass#2026', tmpDir)
  assert.equal(badInspect.schemaCompatible, false)
  assert.ok(badInspect.schemaErrors.some((e) => e.includes('nonexistent_future_col')))
  await assert.rejects(
    () =>
      service.restoreSystemBackup(
        incompatibleArchive,
        'FallbackPass#2026',
        { confirmRestore: true },
        tmpDir,
      ),
    /nonexistent_future_col/,
  )
})
