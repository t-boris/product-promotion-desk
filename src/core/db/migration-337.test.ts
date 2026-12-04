// Migration 337: the sessions of the Studio's workbench, their turns and their angle cards, and what a post remembers of them. Nothing kept before
// changes: an idea and a link made under 336 stay as they were.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-04T00:00:00.000Z'

/** A database as the first slice of the Studio left it: every migration before 337, with a product, a post, an idea and the link between them. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 337)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const product = newId()
  db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
  const account = newId()
  db.prepare("INSERT INTO accounts (id, platform, label, partition, created_at) VALUES (?, 'fake', 'A', ?, ?)").run(account, `persist:${account}`, NOW)
  const channel = newId()
  db.prepare("INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, url, settings_json, created_at) VALUES (?, ?, ?, 'fake', 'fake', 't', 'https://t.test', '{}', ?)").run(channel, product, account, NOW)
  const post = newId()
  db.prepare("INSERT INTO opportunities (id, channel_id, product_id, kind, state, destination, created_at, updated_at) VALUES (?, ?, ?, 'standalone', 'draft', 't', ?, ?)").run(post, channel, product, NOW, NOW)
  const idea = newId()
  db.prepare("INSERT INTO studio_ideas (id, product_id, title, source, created_at, updated_at) VALUES (?, ?, 'An idea', 'owner', ?, ?)").run(idea, product, NOW, NOW)
  db.prepare('INSERT INTO studio_idea_posts (idea_id, opportunity_id, created_at) VALUES (?, ?, ?)').run(idea, post, NOW)
  return { db, product, post, idea }
}

const session = (db: Database.Database, product: string, idea: string | null): string => {
  const id = newId()
  db.prepare('INSERT INTO studio_sessions (id, product_id, idea_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, product, idea, 'A session', NOW, NOW)
  return id
}
const turn = (db: Database.Database, sessionId: string, position: number): string => {
  const id = newId()
  db.prepare("INSERT INTO studio_turns (id, session_id, role, text, position, created_at) VALUES (?, ?, 'ai', 'A reply', ?, ?)").run(id, sessionId, position, NOW)
  return id
}
const angle = (db: Database.Database, sessionId: string, turnId: string): string => {
  const id = newId()
  db.prepare("INSERT INTO studio_angles (id, session_id, turn_id, title, hook, sketch, format, scores_json, created_at) VALUES (?, ?, ?, 'An angle', 'A hook', 'A sketch', 'text', '{}', ?)").run(id, sessionId, turnId, NOW)
  return id
}

describe('migration 337: the workbench of the Studio', () => {
  it('adds the three tables and keeps the idea and its post link, which now can name a session and an angle', () => {
    const { db, product, post, idea } = olderDatabase()
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 337').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT idea_id, opportunity_id, session_id, angle_id FROM studio_idea_posts').all()).toEqual([{ idea_id: idea, opportunity_id: post, session_id: null, angle_id: null }])

    const s = session(db, product, idea)
    expect(db.prepare('SELECT summary, chosen_angle_id FROM studio_sessions WHERE id = ?').get(s)).toEqual({ summary: '', chosen_angle_id: null })
    const t = turn(db, s, 1)
    expect(db.prepare('SELECT ask FROM studio_turns WHERE id = ?').get(t)).toEqual({ ask: 'free' })
    // Two turns of a session never stand at one place.
    expect(() => turn(db, s, 1)).toThrow()
    const a = angle(db, s, t)
    expect(db.prepare('SELECT audience, platforms_json, risks, needs, parents_json, status FROM studio_angles WHERE id = ?').get(a)).toEqual({
      audience: '',
      platforms_json: '[]',
      risks: '',
      needs: '',
      parents_json: '[]',
      status: 'new'
    })
    // A session may be on a topic, with no idea; and an idea may have more than one session.
    session(db, product, null)
    session(db, product, idea)
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_sessions').get()).toEqual({ n: 3 })
  })

  it('a session outlives its idea, and its turns and angles go with it; a post link forgets a session and an angle that are gone', () => {
    const { db, product, post, idea } = olderDatabase()
    migrate(db)
    const other = newId()
    db.prepare("INSERT INTO studio_ideas (id, product_id, title, source, created_at, updated_at) VALUES (?, ?, 'Another', 'owner', ?, ?)").run(other, product, NOW, NOW)
    const s = session(db, product, other)
    const a = angle(db, s, turn(db, s, 1))
    db.prepare('UPDATE studio_idea_posts SET session_id = ?, angle_id = ? WHERE idea_id = ?').run(s, a, idea)

    db.prepare('DELETE FROM studio_ideas WHERE id = ?').run(other)
    expect(db.prepare('SELECT idea_id FROM studio_sessions WHERE id = ?').get(s)).toEqual({ idea_id: null })

    db.prepare('DELETE FROM studio_sessions WHERE id = ?').run(s)
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_turns').get()).toEqual({
      n: 0
    })
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_angles').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT idea_id, opportunity_id, session_id, angle_id FROM studio_idea_posts').all()).toEqual([{ idea_id: idea, opportunity_id: post, session_id: null, angle_id: null }])

    session(db, product, idea)
    db.prepare('DELETE FROM products WHERE id = ?').run(product)
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_sessions').get()).toEqual({ n: 0 })
  })
})
