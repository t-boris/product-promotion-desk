// Migration 340: the picture or video the AI suggests with a post it wrote from an idea. Nothing kept before changes: a post already linked to its
// idea has no suggestion. A suggestion goes with its product, and a post outlives the suggestion it was made with.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-04T00:00:00.000Z'

/** A database as the series left it: every migration before 340, with a product, a channel, an idea and a post made from it. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 340)) {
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
  const idea = newId()
  db.prepare("INSERT INTO studio_ideas (id, product_id, title, source, created_at, updated_at) VALUES (?, ?, 'An idea', 'owner', ?, ?)").run(idea, product, NOW, NOW)
  db.prepare('INSERT INTO studio_idea_posts (idea_id, opportunity_id, created_at) VALUES (?, ?, ?)').run(idea, post, NOW)
  return { db, product, post, idea }
}

const count = (db: Database.Database, table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n
const linked = (db: Database.Database, post: string): unknown => db.prepare('SELECT idea_id, suggestion_id FROM studio_idea_posts WHERE opportunity_id = ?').get(post)

describe('migration 340: the suggestion of a picture or a video', () => {
  it('adds the table and the link; a post made before keeps its idea and has no suggestion', () => {
    const { db, post, idea } = olderDatabase()
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 340').get()).toEqual({ n: 1 })
    expect(linked(db, post)).toEqual({ idea_id: idea, suggestion_id: null })
    expect(count(db, 'studio_suggestions')).toBe(0)
  })

  it('a post outlives its suggestion, and a suggestion goes with its product', () => {
    const { db, product, post, idea } = olderDatabase()
    migrate(db)
    const suggestion = newId()
    db.prepare("INSERT INTO studio_suggestions (id, product_id, kind, text, created_at) VALUES (?, ?, 'video', 'A yacht leaving the harbour.', ?)").run(suggestion, product, NOW)
    db.prepare('UPDATE studio_idea_posts SET suggestion_id = ? WHERE opportunity_id = ?').run(suggestion, post)
    expect(linked(db, post)).toEqual({ idea_id: idea, suggestion_id: suggestion })
    // A suggestion that names nothing kept is refused.
    expect(() => db.prepare("UPDATE studio_idea_posts SET suggestion_id = 'nope' WHERE opportunity_id = ?").run(post)).toThrow(/FOREIGN KEY/)

    db.prepare('DELETE FROM studio_suggestions WHERE id = ?').run(suggestion)
    expect(linked(db, post)).toEqual({ idea_id: idea, suggestion_id: null })

    db.prepare("INSERT INTO studio_suggestions (id, product_id, kind, text, created_at) VALUES (?, ?, 'picture', 'A ring.', ?)").run(newId(), product, NOW)
    db.prepare('DELETE FROM products WHERE id = ?').run(product)
    expect(count(db, 'studio_suggestions')).toBe(0)
  })
})
