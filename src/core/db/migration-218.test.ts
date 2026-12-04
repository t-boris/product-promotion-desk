// Migration 218 (DEC-105): the other addresses of a channel's place, who a channel posts as, and its last account check. Kept per channel, so a database
// with channels and accounts gains two empty tables and nothing of what was there changes.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-04T00:00:00.000Z'

describe('migration 218: places and the identity a channel posts as', () => {
  it('adds two empty tables to a database that has every other migration, leaves the account\'s identity as it was, and goes with the channel', () => {
    const db = new Database(':memory:')
    db.pragma('foreign_keys = ON')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((x) => x.id !== 218)) {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
    }
    const product = newId()
    const account = newId()
    const channel = newId()
    db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
    db.prepare("INSERT INTO accounts (id, platform, label, partition, status, created_at) VALUES (?, 'facebook', 'A', ?, 'ready', ?)").run(account, `persist:${account}`, NOW)
    db.prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, created_at) VALUES (?, ?, ?, 'facebook', 'universal', 'VIVAA', 'https://www.facebook.com/1486598477868133', 'approval', '{}', '[]', ?)").run(channel, product, account, NOW)

    migrate(db)

    expect(db.prepare('SELECT COUNT(*) AS n FROM channel_places').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM channel_identities').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT identity FROM accounts WHERE id = ?').get(account)).toEqual({ identity: null })

    db.prepare("INSERT INTO channel_places (channel_id, address, how, learned_at) VALUES (?, 'https://facebook.com/profile.php?id=61596875050054', 'redirect', ?)").run(channel, NOW)
    db.prepare("INSERT INTO channel_identities (channel_id, name, how) VALUES (?, 'Boris Marenko', 'first_check')").run(channel)
    // One place is kept once.
    expect(() => db.prepare("INSERT INTO channel_places (channel_id, address, how, learned_at) VALUES (?, 'https://facebook.com/profile.php?id=61596875050054', 'seen', ?)").run(channel, NOW)).toThrow()
    db.prepare('DELETE FROM channels WHERE id = ?').run(channel)
    expect(db.prepare('SELECT COUNT(*) AS n FROM channel_places').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM channel_identities').get()).toEqual({ n: 0 })
    expect(MIGRATIONS.filter((m) => m.id === 218)).toHaveLength(1)
  })
})
