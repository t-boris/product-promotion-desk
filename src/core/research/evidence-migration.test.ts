// Databases of earlier versions with research evidence in them: upgraded once and reopened without a second change.

import { expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { MIGRATIONS } from '../db/migrations'
import { makeTestCore } from '../testing/fakes'
import { story } from './evidence-fixture'

it('upgrades a database that has studies, keeps them, and reopens without applying 418 again', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-evidence-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 418)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec("INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then')")
  db.exec("INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'v', 'then', 'then')")
  db.exec("INSERT INTO research_questions (study_id, version, question, created_at) VALUES ('s', 1, 'What did families pay for?', 'then')")
  db.close()
  const ref = { productId: 'v', studyId: 's' }
  let { core } = makeTestCore({ dbPath, dataDir: dir })
  try {
    const [id] = core.services.researchEvidence!.intake(ref, [story()]).added
    await core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: id!, included: false })
    await core.router.call('research.evidence.correct', { ...ref, evidenceId: id!, changes: { spending: 'Paid $200' } })
    const snapshot = core.services.researchEvidence!.recordConclusion(ref, { questionVersion: 1, text: 'Nothing yet.', evidenceIds: [] })
    const before = await core.router.call('research.evidence', ref)
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 418').get()).toEqual({ n: 1 })
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    expect(await core.router.call('research.evidence', ref)).toEqual(before)
    expect(before).toMatchObject({ items: [{ included: false, spending: 'Paid $200', corrected: ['spending'] }], conclusions: [snapshot] })
    expect((await core.router.call('research.get', ref)).question).toBe('What did families pay for?')
    core.db.exec("DELETE FROM research_studies WHERE id = 's'")
    for (const table of ['research_evidence', 'research_corrections', 'research_conclusions', 'research_threads']) expect(core.db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('upgrades a database from before 428: every generic copy of a guarded thread is reduced once, and a reopening changes nothing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-428-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 428)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  const words = 'My daughter Emma turned 5, call me 305-555-1234'
  db.exec(`
    INSERT INTO products (id, name, created_at, updated_at) VALUES ('p', 'VIVAA', 'then', 'then'), ('q', 'Natal Mystic', 'then', 'then');
    INSERT INTO accounts (id, platform, label, status, identity, partition, created_at) VALUES ('a', 'reddit', 'Maria', 'ready', 'maria', 'persist:a', 'then');
    INSERT INTO channels (id, product_id, account_id, connector_id, platform, target, url, settings_json, created_at) VALUES
      ('c', 'p', 'a', 'reddit', 'reddit', 'r/test', 'https://reddit.com/r/test/', '{}', 'then'),
      ('f', 'q', 'a', 'reddit', 'reddit', 'r/test', 'https://reddit.com/r/test/', '{}', 'then');
    INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'p', 'then', 'then');
    INSERT INTO research_questions VALUES ('s', 1, 'Question', 'then');
    INSERT INTO research_threads VALUES ('s', 'c', 't3_abc', 'https://reddit.com/comments/abc', 'then');
    INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, first_seen_at, last_seen_at) VALUES
      ('guarded', 'c', 't3_abc', 'https://reddit.com/comments/abc', '[source text omitted]', 'buyer', '[source text omitted]', 'then', 'then'),
      ('plain', 'c', 't3_other', 'https://reddit.com/comments/other', 'Ordinary title', 'buyer', 'Ordinary body', 'then', 'then'),
      ('foreign', 'f', 't3_abc', 'https://reddit.com/comments/abc', 'Foreign title', 'buyer', 'Foreign body', 'then', 'then');
    INSERT INTO comments (id, discussion_id, channel_id, external_id, author, body, url, is_own, content_hash, first_seen_at, last_seen_at) VALUES
      ('buyer', 'guarded', 'c', 't1_c1', 'buyer', '[source text omitted]', 'https://reddit.com/comments/abc/_/c1', 0, 'h', 'then', 'then'),
      ('other', 'plain', 'c', 't1_c2', 'buyer', 'Ordinary reply', 'https://reddit.com/comments/other/_/c2', 0, 'h', 'then', 'then'),
      ('theirs', 'foreign', 'f', 't1_c1', 'buyer', 'Foreign reply', 'https://reddit.com/comments/abc/_/c1', 0, 'h', 'then', 'then');
    INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, stage, created_at, updated_at, body) VALUES
      ('find', 'p', 'c', 'https://reddit.com/r/test/comments/abc/title', '[source text omitted]', 'https://reddit.com/r/test/comments/abc/title', 'buyer', 'read', 'then', 'then', '[source text omitted]'),
      ('plain-find', 'p', 'c', 'https://reddit.com/r/test/comments/other/title', 'Ordinary Feed title', 'https://reddit.com/r/test/comments/other/title', 'buyer', 'read', 'then', 'then', 'Ordinary Feed body'),
      ('their-find', 'q', 'f', 'https://reddit.com/r/test/comments/abc/title', 'Foreign Feed title', 'https://reddit.com/r/test/comments/abc/title', 'buyer', 'read', 'then', 'then', 'Foreign Feed body');
    INSERT INTO finding_comments (id, finding_id, position, depth, author, text, url, created_at) VALUES ('fc', 'find', 0, 0, 'buyer', '[source text omitted]', '', 'then');
    INSERT INTO finding_images (id, finding_id, position, source_url, alt, created_at) VALUES
      ('i1', 'find', 0, 'https://i.test/a.jpg', '${words}', 'then'), ('i2', 'plain-find', 0, 'https://i.test/b.jpg', 'Ordinary picture', 'then'), ('i3', 'their-find', 0, 'https://i.test/c.jpg', 'Foreign picture', 'then');
    INSERT INTO finding_translations (finding_id, language, signature, result_json, created_at) VALUES
      ('find', 'ru', 's', '{"title":"${words}","body":"${words}","comments":[]}', 'then'), ('plain-find', 'ru', 's', '{"title":"Ordinary","body":"","comments":[]}', 'then'),
      ('their-find', 'ru', 's', '{"title":"Foreign","body":"","comments":[]}', 'then');
    INSERT INTO finding_assists (finding_id, language, signature, result_json, created_at) VALUES
      ('find', 'ru', 's', '{"about":"${words}"}', 'then'), ('plain-find', 'ru', 's', '{"about":"Ordinary"}', 'then'), ('their-find', 'ru', 's', '{"about":"Foreign"}', 'then');
    INSERT INTO people (id, product_id, handle, platform, created_at, updated_at) VALUES ('buyer', 'p', 'buyer', 'reddit', 'then', 'then'), ('their-buyer', 'q', 'buyer', 'reddit', 'then', 'then');
    INSERT INTO people_interactions (person_id, met_as, product_id, kind, channel_id, at, url, post_title, text, source_key) VALUES
      ('buyer', 'buyer', 'p', 'reply', 'c', 'then', 'https://reddit.com/comments/abc/_/c1', 'Their title: ${words}', '${words}', 'c:c:t1_c1'),
      ('buyer', 'buyer', 'p', 'reply', 'c', 'then', 'https://reddit.com/r/test/comments/abc/title', 'Their title: ${words}', '${words}', 'f:c:0123456789abcdef0123456789abcdef'),
      ('buyer', 'buyer', 'p', 'reply', 'c', 'then', 'https://reddit.com/comments/other/_/c2', 'Ordinary title', 'Ordinary reply', 'c:c:t1_c2'),
      ('their-buyer', 'their-buyer', 'q', 'reply', 'f', 'then', 'https://reddit.com/comments/abc/_/c1', 'Foreign title', 'Foreign reply', 'c:f:t1_c1');
  `)
  db.close()
  let core = makeTestCore({ dbPath, dataDir: dir }).core
  const dump = () => ['people_interactions', 'finding_images', 'finding_translations', 'finding_assists', 'discussions', 'comments', 'findings', 'finding_comments', 'people']
    .map((table) => JSON.stringify(core.db.prepare(`SELECT * FROM ${table}`).all())).join('\n')
  try {
    const repaired = dump()
    expect(repaired).not.toMatch(/Emma|305-555/)
    expect(core.db.prepare('SELECT text, post_title, source_key FROM people_interactions ORDER BY id').all()).toEqual([
      { text: '', post_title: '', source_key: 'c:c:t1_c1' }, { text: '', post_title: '', source_key: 'f:c:0123456789abcdef0123456789abcdef' },
      { text: 'Ordinary reply', post_title: 'Ordinary title', source_key: 'c:c:t1_c2' }, { text: 'Foreign reply', post_title: 'Foreign title', source_key: 'c:f:t1_c1' }
    ])
    expect(core.db.prepare('SELECT id, alt FROM finding_images ORDER BY id').all()).toEqual([{ id: 'i1', alt: '' }, { id: 'i2', alt: 'Ordinary picture' }, { id: 'i3', alt: 'Foreign picture' }])
    expect(core.db.prepare('SELECT finding_id FROM finding_translations ORDER BY finding_id').all()).toEqual([{ finding_id: 'plain-find' }, { finding_id: 'their-find' }])
    expect(core.db.prepare('SELECT finding_id FROM finding_assists ORDER BY finding_id').all()).toEqual([{ finding_id: 'plain-find' }, { finding_id: 'their-find' }])
    expect(core.db.prepare("SELECT * FROM settings WHERE key LIKE 'research.%'").all()).toEqual([])
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect(dump()).toBe(repaired)
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 428').get()).toEqual({ n: 1 })
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})
