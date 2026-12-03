// Migration 335: people can be joined. Everybody kept before is on their own, each name follows as the person did, and every meeting was met as its person.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-03T00:00:00.000Z'

/** A database as 0.131.1 left it: every migration but 335 applied, with two people the application met. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id !== 335)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const product = newId()
  db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
  const person = (handle: string, follows: number): string => {
    const id = newId()
    db.prepare("INSERT INTO people (id, product_id, handle, platform, origin, handle_key, follows, times, created_at, updated_at) VALUES (?, ?, ?, 'instagram', 'app', ?, ?, 1, ?, ?)").run(id, product, handle, handle, follows, NOW, NOW)
    db.prepare("INSERT INTO people_interactions (person_id, product_id, kind, at, source_key) VALUES (?, ?, 'comment', ?, ?)").run(id, product, NOW, `c:${id}`)
    return id
  }
  return { db, product, person }
}

describe('migration 335: joining people', () => {
  it('leaves everybody on their own, with the follow of their one name and their meetings met as themselves', () => {
    const { db, person } = olderDatabase()
    const a = person('ann', 1)
    const b = person('ben', 0)
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT id, merged_into, follows, name_follows FROM people ORDER BY handle').all()).toEqual([
      { id: a, merged_into: null, follows: 1, name_follows: 1 },
      { id: b, merged_into: null, follows: 0, name_follows: 0 }
    ])
    expect(db.prepare('SELECT COUNT(*) AS n FROM people_interactions WHERE met_as = person_id').get()).toEqual({ n: 2 })
    expect((db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'people_by_merged'").all() as unknown[]).length).toBe(1)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 335').get()).toEqual({ n: 1 })
  })

  it('a name whose person is deleted outright stands on its own again', () => {
    const { db, person } = olderDatabase()
    const a = person('ann', 0)
    const b = person('ben', 0)
    migrate(db)
    db.prepare('UPDATE people SET merged_into = ? WHERE id = ?').run(a, b)
    db.prepare('DELETE FROM people WHERE id = ?').run(a)
    expect(db.prepare('SELECT merged_into FROM people WHERE id = ?').get(b)).toEqual({ merged_into: null })
  })
})
