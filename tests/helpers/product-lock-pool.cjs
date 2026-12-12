'use strict'
const { EventEmitter } = require('node:events')
const { loadTsModule } = require('./ts-loader.cjs')

// Model session ownership separately from the products table and its five-minute TTL.
function installLockPool(t) {
  const dbModule = loadTsModule('src/db/index.ts')
  const previous = dbModule.pool
  const held = new Set()
  const query = t.mock.fn(async (sql, [, id]) => {
    if (sql.includes('pg_try_advisory_lock')) {
      const acquired = !held.has(id)
      if (acquired) held.add(id)
      return { rows: [{ acquired }] }
    }
    if (sql.includes('pg_advisory_unlock')) held.delete(id)
    return { rows: [] }
  })
  const release = t.mock.fn()
  dbModule.pool = { connect: async () => Object.assign(new EventEmitter(), { query, release }) }
  t.after(() => { dbModule.pool = previous })
  return { held, query, release }
}

module.exports = { installLockPool }
