// Migration 334: where the times of the audience readings are kept, so that a restart reads nothing again.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-03T00:00:00.000Z'

describe('migration 334: audience readings', () => {
  it('adds the table to a database that has every migration before it, one row per channel, gone with the channel', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((x) => x.id !== 334)) {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
    }
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'audience_reads'").get()).toBeUndefined()
    migrate(db)
    const product = newId()
    const account = newId()
    const channel = newId()
    db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
    db.prepare("INSERT INTO accounts (id, platform, label, partition, status, created_at) VALUES (?, 'instagram', 'A', ?, 'ready', ?)").run(account, `persist:${account}`, NOW)
    db.prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, created_at) VALUES (?, ?, ?, 'instagram', 'universal', '@a', 'https://www.instagram.com/a/', 'approval', '{}', '[]', ?)").run(channel, product, account, NOW)
    db.prepare('INSERT INTO audience_reads (channel_id, followers_tried_at) VALUES (?, ?)').run(channel, NOW)
    expect(db.prepare('SELECT * FROM audience_reads').get()).toEqual({ channel_id: channel, followers_read_at: null, followers_tried_at: NOW, followers_seen: 0, followers_complete: 0, likes_read_at: null, likes_tried_at: null, problem: '' })
    expect(() => db.prepare('INSERT INTO audience_reads (channel_id) VALUES (?)').run(channel)).toThrow(/UNIQUE|PRIMARY/)
    db.prepare('DELETE FROM channels WHERE id = ?').run(channel)
    expect(db.prepare('SELECT COUNT(*) AS n FROM audience_reads').get()).toEqual({ n: 0 })
  })
})
