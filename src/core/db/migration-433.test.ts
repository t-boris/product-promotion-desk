// Migrations 432 and 433: the study's condition and customer answers, and the assistant's conversation with what hangs on it.
import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate } from './database'
import { MIGRATIONS } from './migrations'

describe('migrations 432 and 433', () => {
  it('keeps an older study with an empty condition, takes its old search as told, and lets everything go with the study and the product', () => {
    const db = new Database(':memory:')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((x) => x.id < 432)) {
      db.exec(m.sql)
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
    }
    db.exec(`INSERT INTO products (id, name, created_at, updated_at) VALUES ('p1', 'Product', 'now', 'now');
      INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s1', 'p1', 'now', 'now');
      INSERT INTO research_questions (study_id, version, question, created_at) VALUES ('s1', 1, 'Q?', 'now');
      INSERT INTO research_searches (study_id, question_version, plan, run_id, results) VALUES ('s1', 1, '{}', 'r1', '[{"status":"pending","found":0}]');`)
    db.pragma('foreign_keys = ON')
    migrate(db)
    expect(db.prepare("SELECT change_condition AS c FROM research_studies WHERE id = 's1'").get()).toEqual({ c: '' })
    expect(db.prepare('SELECT search_key AS k FROM assistant_searches').all()).toEqual([{ k: 'closed:r1' }])
    db.exec(`INSERT INTO research_customer_answers (id, study_id, who, answered_on, answer, created_at, updated_at) VALUES ('a1', 's1', 'A mother', '2026-11-07', 'Tired', 'now', 'now');
      INSERT INTO assistant_messages (id, product_id, role, kind, created_at) VALUES ('m1', 'p1', 'owner', 'text', 'now');
      INSERT INTO assistant_messages (id, product_id, study_id, role, kind, created_at) VALUES ('m2', 'p1', 's1', 'assistant', 'summary', 'now');
      INSERT INTO assistant_cards (id, product_id, message_id, card_json, state, study_id) VALUES ('c1', 'p1', 'm1', '{}', 'created', 's1');
      INSERT INTO assistant_memory (id, product_id, entry, created_at) VALUES ('k1', 'p1', 'Cleans in Miami', 'now');
      INSERT INTO assistant_memory_messages VALUES ('k1', 'm1');`)
    expect(() => db.prepare("INSERT INTO research_customer_answers (id, study_id, who, answered_on, answer, created_at, updated_at) VALUES ('a2', 's1', '', 'd', 't', 'n', 'n')").run()).toThrow(/CHECK/)
    db.prepare("DELETE FROM research_studies WHERE id = 's1'").run()
    expect(db.prepare('SELECT id FROM assistant_messages').all()).toEqual([{ id: 'm1' }])
    expect(db.prepare('SELECT state, study_id FROM assistant_cards').get()).toEqual({ state: 'created', study_id: null })
    expect(db.prepare('SELECT COUNT(*) AS n FROM research_customer_answers').get()).toEqual({ n: 0 })
    db.prepare("DELETE FROM products WHERE id = 'p1'").run()
    for (const table of ['assistant_messages', 'assistant_cards', 'assistant_memory', 'assistant_memory_messages', 'assistant_searches']) {
      expect(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 })
    }
  })
})
