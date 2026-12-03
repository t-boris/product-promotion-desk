// Migration 333: the people typed by hand before it stay the owner's, get the key that says who is the same person, and the application may now add people.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-11-28T00:00:00.000Z'

/** A database as 0.130.3 left it: every migration but 333 and the one that builds on it (335) applied, with people the owner typed. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id !== 333 && x.id !== 335)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const product = newId()
  db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
  const person = (handle: string, platform = ''): string => {
    const id = newId()
    db.prepare("INSERT INTO people (id, product_id, handle, platform, note, owed, created_at, updated_at) VALUES (?, ?, ?, ?, 'A note.', 'A guide', ?, ?)").run(id, product, handle, platform, NOW, NOW)
    return id
  }
  const read = (id: string) => db.prepare('SELECT * FROM people WHERE id = ?').get(id) as Record<string, unknown>
  return { db, product, person, read }
}

describe('migration 333: people the application met', () => {
  it('keeps every person typed before as the owner\'s, with a handle key and nothing met', () => {
    const { db, person, read } = olderDatabase()
    const ids = [person('u/Moon_Reader', 'reddit'), person('  @Clay '), person('/u/Loud'), person('Plain Name'), person('@u/odd')]
    migrate(db)
    expect(ids.map((id) => read(id).handle_key)).toEqual(['moon_reader', 'clay', 'loud', 'plain name', 'u/odd'])
    expect(read(ids[0]!)).toMatchObject({ handle: 'u/Moon_Reader', platform: 'reddit', note: 'A note.', owed: 'A guide', origin: 'owner', profile_url: '', first_seen_at: null, last_seen_at: null, last_kind: '', times: 0, follows: 0, followed_at: null, owner_at: NOW, removed_at: null, updated_at: NOW })
  })

  it('makes the table of meetings: one per source key and product, gone with its person, kept without its channel', () => {
    const { db, product, person } = olderDatabase()
    const id = person('ann', 'reddit')
    migrate(db)
    const account = newId()
    const channel = newId()
    db.prepare("INSERT INTO accounts (id, platform, label, partition, status, created_at) VALUES (?, 'reddit', 'A', ?, 'ready', ?)").run(account, `persist:${account}`, NOW)
    db.prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, created_at) VALUES (?, ?, ?, 'reddit', 'reddit', 'r/x', 'https://www.reddit.com/r/x', 'approval', '{}', '[]', ?)").run(channel, product, account, NOW)
    const add = db.prepare("INSERT INTO people_interactions (person_id, product_id, kind, channel_id, at, source_key) VALUES (?, ?, 'comment', ?, ?, ?)")
    add.run(id, product, channel, NOW, 'c:1')
    expect(() => add.run(id, product, channel, NOW, 'c:1')).toThrow(/UNIQUE/)
    add.run(id, product, channel, NOW, 'c:2')
    expect(db.prepare('SELECT url, post_title, text FROM people_interactions WHERE source_key = ?').get('c:1')).toEqual({ url: '', post_title: '', text: '' })
    db.prepare('DELETE FROM channels WHERE id = ?').run(channel)
    expect(db.prepare('SELECT COUNT(*) AS n, COUNT(channel_id) AS with_channel FROM people_interactions').get()).toEqual({ n: 2, with_channel: 0 })
    db.prepare('DELETE FROM people WHERE id = ?').run(id)
    expect(db.prepare('SELECT COUNT(*) AS n FROM people_interactions').get()).toEqual({ n: 0 })
  })

  it('has the indexes the list and the filling read by, and is applied once', () => {
    const { db } = olderDatabase()
    migrate(db)
    migrate(db)
    const indexes = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((r) => r.name)
    expect(indexes).toEqual(expect.arrayContaining(['people_by_last_seen', 'people_by_times', 'people_by_handle', 'people_interactions_by_person', 'people_interactions_by_kind', 'people_interactions_by_channel', 'idx_comments_channel_last_seen', 'idx_finding_comments_created']))
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 333').get()).toEqual({ n: 1 })
  })
})
