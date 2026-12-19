// Migration 431: the runs of "Continue research" (DEC-079), which go with their study and question version.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate } from './database'
import { MIGRATIONS } from './migrations'

/** A database as 1.10.0 left it, with one study and its first question. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  db.pragma('foreign_keys = OFF')
  for (const m of MIGRATIONS.filter((x) => x.id < 431)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  db.pragma('foreign_keys = ON')
  return db
}

describe('migration 431: continued research runs', () => {
  it('keeps a run per study and question version, within the limits, and deletes it with its study', () => {
    const db = olderDatabase()
    migrate(db)
    // One key over two columns: the study and its question version.
    const references = [...new Set((db.prepare('PRAGMA foreign_key_list(research_expansions)').all() as { table: string; on_delete: string }[])
      .map((key) => `${key.table}:${key.on_delete}`))]
    expect(references).toEqual(['research_questions:CASCADE'])
    const insert = (id: string, iterations: number, requests: number, version = 1) => db.prepare(`INSERT INTO research_expansions
      (id, study_id, question_version, iterations, requests, state, started_at) VALUES (?, 's1', ?, ?, ?, 'running', 'now')`).run(id, version, iterations, requests)
    expect(() => insert('orphan', 2, 80)).toThrow(/FOREIGN KEY/)
    db.pragma('foreign_keys = OFF')
    db.prepare("INSERT INTO products (id, name, created_at, updated_at) VALUES ('p1', 'Product', 'now', 'now')").run()
    db.pragma('foreign_keys = ON')
    db.prepare("INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s1', 'p1', 'now', 'now')").run()
    db.prepare("INSERT INTO research_questions (study_id, version, question, created_at) VALUES ('s1', 1, 'What do families pay for?', 'now')").run()
    insert('r1', 2, 80)
    expect(() => insert('r2', 0, 80)).toThrow(/CHECK/)
    expect(() => insert('r3', 6, 80)).toThrow(/CHECK/)
    expect(() => insert('r4', 2, 9)).toThrow(/CHECK/)
    expect(() => insert('r5', 2, 501)).toThrow(/CHECK/)
    expect(() => insert('r6', 2, 80, 2)).toThrow(/FOREIGN KEY/)
    expect(() => db.prepare("UPDATE research_expansions SET outcome = 'unknown' WHERE id = 'r1'").run()).toThrow(/CHECK/)
    db.prepare("UPDATE research_expansions SET state = 'ended', outcome = 'requests' WHERE id = 'r1'").run()
    // Stories read before the region rule have no time their region was worked out.
    expect((db.prepare('PRAGMA table_info(research_evidence)').all() as { name: string }[]).map((column) => column.name)).toContain('region_checked_at')
    db.prepare("DELETE FROM research_studies WHERE id = 's1'").run()
    expect(db.prepare('SELECT COUNT(*) AS n FROM research_expansions').get()).toEqual({ n: 0 })
  })
})
