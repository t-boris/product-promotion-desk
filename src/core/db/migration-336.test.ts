// Migration 336: the ideas of the Studio and the posts made from them. Nothing that was kept before changes; an idea goes with its product, and
// the link of a post goes with the idea or with the post.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-03T00:00:00.000Z'

/** A database as 0.133.0 left it: every migration before 336 applied, with a product, a channel and a post of the owner. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 336)) {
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
  return { db, product, post }
}

describe('migration 336: the ideas of the Studio', () => {
  it('adds the two tables and touches nothing kept; an idea is new until the owner says otherwise', () => {
    const { db, product, post } = olderDatabase()
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 336').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM opportunities').get()).toEqual({ n: 1 })
    const idea = newId()
    db.prepare("INSERT INTO studio_ideas (id, product_id, title, source, created_at, updated_at) VALUES (?, ?, 'An idea', 'owner', ?, ?)").run(idea, product, NOW, NOW)
    expect(db.prepare('SELECT detail, source_note, parents_json, scores_json, platforms_json, status FROM studio_ideas WHERE id = ?').get(idea)).toEqual({ detail: '', source_note: '', parents_json: '[]', scores_json: null, platforms_json: '[]', status: 'new' })
    db.prepare('INSERT INTO studio_idea_posts (idea_id, opportunity_id, created_at) VALUES (?, ?, ?)').run(idea, post, NOW)
    // The same post is linked to an idea once.
    expect(() => db.prepare('INSERT INTO studio_idea_posts (idea_id, opportunity_id, created_at) VALUES (?, ?, ?)').run(idea, post, NOW)).toThrow()
  })

  it('the link goes with the post, and the idea and its links go with the product', () => {
    const { db, product, post } = olderDatabase()
    migrate(db)
    const idea = newId()
    db.prepare("INSERT INTO studio_ideas (id, product_id, title, source, created_at, updated_at) VALUES (?, ?, 'An idea', 'ai', ?, ?)").run(idea, product, NOW, NOW)
    db.prepare('INSERT INTO studio_idea_posts (idea_id, opportunity_id, created_at) VALUES (?, ?, ?)').run(idea, post, NOW)
    db.prepare('DELETE FROM opportunities WHERE id = ?').run(post)
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_idea_posts').get()).toEqual({ n: 0 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_ideas').get()).toEqual({ n: 1 })
    db.prepare('DELETE FROM products WHERE id = ?').run(product)
    expect(db.prepare('SELECT COUNT(*) AS n FROM studio_ideas').get()).toEqual({ n: 0 })
  })
})
