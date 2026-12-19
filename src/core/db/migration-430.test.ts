// Migration 430: the hypothesis state "not enough data", the fit of the sample and the reading of the stories.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate } from './database'
import { MIGRATIONS } from './migrations'

/** A database as 1.9.0 left it, with one state the owner confirmed. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = OFF')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 430)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  db.prepare("INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at, evidence_key) VALUES ('s1', 'a1', 'supported', '2026-12-18T10:00:00.000Z', 'key')").run()
  return db
}

describe('migration 430: research quality and insights', () => {
  it('keeps the states the owner confirmed and accepts "not enough data" from now on', () => {
    const db = olderDatabase()
    expect(() => db.prepare("INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at) VALUES ('s1', 'a2', 'insufficient', 'now')").run()).toThrow(/CHECK/)
    migrate(db)
    expect(db.prepare('SELECT * FROM research_assumption_states').all()).toEqual([
      { study_id: 's1', assumption_id: 'a1', state: 'supported', confirmed_at: '2026-12-18T10:00:00.000Z', evidence_key: 'key' }
    ])
    db.prepare("INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at) VALUES ('s1', 'a2', 'insufficient', 'now')").run()
    expect(() => db.prepare("INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at) VALUES ('s1', 'a3', 'proven', 'now')").run()).toThrow(/CHECK/)
    expect(() => db.prepare("INSERT INTO research_assumption_states (study_id, assumption_id, state, confirmed_at) VALUES ('s1', 'a1', 'mixed', 'now')").run()).toThrow(/UNIQUE/)
  })

  it('adds the reading of a study and the fit of each story, both of which go with their study', () => {
    const db = olderDatabase()
    migrate(db)
    const references = (table: string) => (db.prepare(`PRAGMA foreign_key_list(${table})`).all() as { table: string; on_delete: string }[]).map((key) => `${key.table}:${key.on_delete}`)
    expect(references('research_insights')).toEqual(['research_studies:CASCADE'])
    expect(references('research_story_fit')).toEqual(['research_evidence:CASCADE'])
    expect(references('research_assumption_states')).toEqual(['research_studies:CASCADE'])
    expect(db.pragma('foreign_key_check')).toEqual([{ table: 'research_assumption_states', rowid: expect.any(Number), parent: 'research_studies', fkid: 0 }])
  })
})
