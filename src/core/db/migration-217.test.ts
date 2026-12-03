// Migration 217: the owner's star on a channel and "hidden from the Overview". Channels connected before it have neither.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-03T00:00:00.000Z'

describe('migration 217: a star and "hidden from the Overview" on channels', () => {
  it('adds both to a database that has every other migration: an existing channel is not starred and not hidden', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((x) => x.id !== 217)) {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
    }
    const product = newId()
    const account = newId()
    const channel = newId()
    db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
    db.prepare("INSERT INTO accounts (id, platform, label, partition, status, created_at) VALUES (?, 'instagram', 'A', ?, 'ready', ?)").run(account, `persist:${account}`, NOW)
    db.prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, created_at) VALUES (?, ?, ?, 'instagram', 'universal', '@a', 'https://www.instagram.com/a/', 'approval', '{}', '[]', ?)").run(channel, product, account, NOW)
    expect((db.prepare('PRAGMA table_info(channels)').all() as { name: string }[]).map((c) => c.name)).not.toContain('starred_at')
    migrate(db)
    expect(db.prepare('SELECT starred_at, overview_hidden FROM channels WHERE id = ?').get(channel)).toEqual({ starred_at: null, overview_hidden: 0 })
    expect(MIGRATIONS.filter((m) => m.id === 217)).toHaveLength(1)
  })
})
