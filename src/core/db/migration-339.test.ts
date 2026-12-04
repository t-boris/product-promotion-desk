// Migration 339: a series of posts planned from a session of the Studio. Nothing kept before changes; a series goes with its session, a post of a
// series outlives the draft made for it (the draft's place is then empty) and the angle it was made from.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-04T00:00:00.000Z'

/** A database as the material left it: every migration before 339, with a product, a channel, a session with one angle and one post. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 339)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const product = newId()
  db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
  const account = newId()
  db.prepare("INSERT INTO accounts (id, platform, label, partition, status, created_at) VALUES (?, 'fake', 'A', ?, 'ready', ?)").run(account, `part-${account}`, NOW)
  const channel = newId()
  db.prepare(
    "INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, mode, settings_json, capabilities_json, status, created_at) VALUES (?, ?, ?, 'fake', 'fake', 'r/x', 'https://fake.test/r/x', 'approval', '{}', '[]', 'active', ?)"
  ).run(channel, product, account, NOW)
  const post = newId()
  db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'standalone', 'draft', 'https://fake.test/r/x', ?, ?)").run(post, channel, product, NOW, NOW)
  const session = newId()
  db.prepare('INSERT INTO studio_sessions (id, product_id, idea_id, title, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?)').run(session, product, 'A session', NOW, NOW)
  const turn = newId()
  db.prepare("INSERT INTO studio_turns (id, session_id, role, text, position, created_at) VALUES (?, ?, 'ai', 'A reply', 1, ?)").run(turn, session, NOW)
  const angle = newId()
  db.prepare("INSERT INTO studio_angles (id, session_id, turn_id, title, hook, sketch, format, scores_json, created_at) VALUES (?, ?, ?, 'An angle', 'A hook', 'A sketch', 'text', '{}', ?)").run(angle, session, turn, NOW)
  return { db, product, channel, post, session, turn, angle }
}

const count = (db: Database.Database, table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

describe('migration 339: a series of posts planned from a session', () => {
  it('adds the two tables and keeps the session, its angle and the post as they were', () => {
    const { db, session, angle, channel, post } = olderDatabase()
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 339').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT title FROM studio_angles WHERE id = ?').get(angle)).toEqual({ title: 'An angle' })
    expect(db.prepare('SELECT state, scheduled_at FROM opportunities WHERE id = ?').get(post)).toEqual({ state: 'draft', scheduled_at: null })

    const series = newId()
    db.prepare("INSERT INTO studio_series (id, session_id, rhythm, first_day, created_at) VALUES (?, ?, 'weekly', '2026-12-05', ?)").run(series, session, NOW)
    const row = newId()
    db.prepare('INSERT INTO studio_series_posts (id, series_id, angle_id, channel_id, planned_at, position) VALUES (?, ?, ?, ?, ?, 1)').run(row, series, angle, channel, NOW)
    // A post of a series waits until its draft is made.
    expect(db.prepare('SELECT state, error, opportunity_id FROM studio_series_posts WHERE id = ?').get(row)).toEqual({ state: 'waiting', error: null, opportunity_id: null })
  })

  it('a post of a series outlives its draft and its angle; the series goes with its session', () => {
    const { db, session, turn, angle, channel, post } = olderDatabase()
    migrate(db)
    const series = newId()
    db.prepare("INSERT INTO studio_series (id, session_id, rhythm, first_day, created_at) VALUES (?, ?, 'daily', '2026-12-05', ?)").run(series, session, NOW)
    const row = newId()
    db.prepare("INSERT INTO studio_series_posts (id, series_id, angle_id, channel_id, opportunity_id, planned_at, state, position) VALUES (?, ?, ?, ?, ?, ?, 'done', 1)").run(row, series, angle, channel, post, NOW)

    db.prepare('DELETE FROM opportunities WHERE id = ?').run(post)
    expect(db.prepare('SELECT opportunity_id, state FROM studio_series_posts WHERE id = ?').get(row)).toEqual({ opportunity_id: null, state: 'done' })
    db.prepare('DELETE FROM studio_turns WHERE id = ?').run(turn)
    expect(db.prepare('SELECT angle_id FROM studio_series_posts WHERE id = ?').get(row)).toEqual({ angle_id: null })

    db.prepare('DELETE FROM studio_sessions WHERE id = ?').run(session)
    expect(count(db, 'studio_series')).toBe(0)
    expect(count(db, 'studio_series_posts')).toBe(0)
  })
})
