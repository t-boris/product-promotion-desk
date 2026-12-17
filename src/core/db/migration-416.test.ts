// Migration 416: the place of posts. A product's own place, and what became of the place of each send; a send recorded before it has none.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { mapAction, mapProduct } from '../repos'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-17T00:00:00.000Z'

/** A database as 1.5.1 left it: every migration before 416 applied, with one product and one confirmed send. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = OFF')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 416)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const productId = newId()
  db.prepare("INSERT INTO products (id, name, goals_json, analysis_status, created_at, updated_at) VALUES (?, 'Vivaa', json_array(), 'complete', ?, ?)").run(productId, NOW, NOW)
  const actionId = newId()
  db.prepare(
    `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, completed_at, result_url, result_external_id, authorization_basis)
     VALUES (?, 'o1', 'd1', 'ap1', 'h', 'acc', 'https://www.instagram.com/vivaa', 'confirmed', ?, ?, 'https://www.instagram.com/p/abc/', '178', 'user approval')`
  ).run(actionId, NOW, NOW)
  return { db, productId, actionId }
}

const action = (db: Database.Database, id: string) => mapAction(db.prepare('SELECT * FROM send_actions WHERE id = ?').get(id) as Record<string, unknown>)
const product = (db: Database.Database, id: string) => mapProduct(db.prepare('SELECT * FROM products WHERE id = ?').get(id) as Record<string, unknown>)

describe('migration 416: the place of posts', () => {
  it('leaves a product with no place of its own and an earlier send with no place, never marked as missing one', () => {
    const { db, productId, actionId } = olderDatabase()
    migrate(db)
    expect(product(db, productId).location).toBeNull()
    expect(action(db, actionId).location).toBeNull()
  })

  it('reads a place that was put on and one that was not, with its reason', () => {
    const { db, actionId } = olderDatabase()
    migrate(db)
    db.prepare("UPDATE send_actions SET location_state = 'attached', location_place = 'Miami, Florida' WHERE id = ?").run(actionId)
    expect(action(db, actionId).location).toEqual({ attached: true, place: 'Miami, Florida' })
    db.prepare("UPDATE send_actions SET location_state = 'not_attached', location_note = 'no suggestion named exactly this place.' WHERE id = ?").run(actionId)
    expect(action(db, actionId).location).toEqual({ attached: false, place: 'Miami, Florida', reason: 'no suggestion named exactly this place.' })
  })
})
