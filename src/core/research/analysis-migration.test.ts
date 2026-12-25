// Databases of earlier versions with a research analysis in them: upgraded once, nothing of the owner lost, reopened cleanly.

import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { MIGRATIONS } from '../db/migrations'
import { makeTestCore } from '../testing/fakes'
import { assumptionsFor } from './labels'

it('upgrades a database before 429: a confirmed assumption state survives, is not marked without a reason, and reopens', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-429-migration-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 429)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec(`
    INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then');
    INSERT INTO research_studies (id, product_id, hypothesis, created_at, updated_at) VALUES ('s', 'v', 'Cleanup matters', 'then', 'then');
    INSERT INTO research_questions VALUES ('s', 1, 'What did families buy?', 'then');
    INSERT INTO research_question_context VALUES ('s', 1, 'Cleanup matters');
  `)
  // The ID an assumption had before this change: the hash of its exact wording.
  const id = createHash('sha256').update(JSON.stringify(['s', 'Cleanup matters'])).digest('hex')
  db.prepare("INSERT INTO research_assumption_states VALUES ('s', ?, 'supported', '2026-12-01T00:00:00.000Z')").run(id)
  db.close()
  const ref = { productId: 'v', studyId: 's' }
  let core = makeTestCore({ dbPath, dataDir: dir }).core
  try {
    expect(assumptionsFor(core, 's', 1)).toEqual([{ id, statement: 'Cleanup matters' }])
    const upgraded = await core.router.call('research.analysis', ref)
    expect(upgraded.current.assumptions[0]).toMatchObject({ id, ownerState: 'supported', suggestedState: 'no_data',
      ownerConfirmedAt: '2026-12-01T00:00:00.000Z', evidenceChangedSinceConfirmation: false })
    const again = await core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId: id, state: 'supported' })
    expect(again.current.assumptions[0]).toMatchObject({ ownerState: 'supported', evidenceChangedSinceConfirmation: false })
    expect(core.db.prepare('SELECT evidence_key IS NOT NULL AS kept FROM research_assumption_states').get()).toEqual({ kept: 1 })
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect((await core.router.call('research.analysis', ref)).current.assumptions[0]).toMatchObject({ ownerState: 'supported', evidenceChangedSinceConfirmation: false })
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 429').get()).toEqual({ n: 1 })
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('upgrades 422 database to 423 preserving prior analysis snapshots and persisting assumption states across reopen', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-i7-migration-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 423)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec(`
    INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then');
    INSERT INTO research_studies (id, product_id, hypothesis, created_at, updated_at) VALUES ('s', 'v', 'Cleanup matters', 'then', 'then');
    INSERT INTO research_questions VALUES ('s', 1, 'What did families buy?', 'then');
    INSERT INTO research_question_context VALUES ('s', 1, 'Cleanup matters');
    INSERT INTO research_conclusions VALUES ('snap1', 's', 1, 'Prior snapshot', '[]', 'then',
      '{"questionVersion":1,"stories":[],"sample":{"stories":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"threads":[],"messages":[],"found":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"replies":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"manual":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"payment":{"paid":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"willing":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"free":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"no_data":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0}},"scenarios":{"purchase":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"alternative":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"search":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"other":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0}},"regions":[],"unknownDate":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"unknownPrice":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"unknownMessages":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"pendingLabels":{"evidenceIds":[],"unconfirmed":0,"unconfirmedLabels":0},"earliestDate":null,"latestDate":null},"themes":[],"collectionIssues":[]}');
  `)
  db.close()
  const ref = { productId: 'v', studyId: 's' }
  let core = makeTestCore({ dbPath, dataDir: dir }).core
  try {
    const initial = await core.router.call('research.analysis', ref)
    expect(initial.snapshots[0]?.result.assumptions).toEqual([])
    const assumptionId = initial.current.assumptions[0]!.id
    const saved = await core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId, state: 'no_data' })
    expect(saved.current.assumptions[0]).toMatchObject({ ownerState: 'no_data', state: 'no_data' })
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    const reopened = await core.router.call('research.analysis', ref)
    expect(reopened.current.assumptions[0]).toMatchObject({ ownerState: 'no_data', state: 'no_data' })
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 423').get()).toEqual({ n: 1 })
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('upgrades 421 evidence and preserves prior corrections and snapshots, without inventing an old question association', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-i6-migration-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 422)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec(`
    INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then');
    INSERT INTO research_studies (id, product_id, hypothesis, created_at, updated_at) VALUES ('s', 'v', 'Cleanup matters', 'then', 'then');
    INSERT INTO research_questions VALUES ('s', 1, 'What did families buy?', 'then');
    INSERT INTO research_questions VALUES ('s', 2, 'What alternatives did they use?', 'later');
    INSERT INTO research_evidence (id, study_id, address, url, origin, summary, difficulty, first_seen_at, last_seen_at, updated_at)
      VALUES ('e', 's', 'https://example.test/story', 'https://example.test/story', 'web_search', 'Family experience.', 'Setup', 'then', 'then', 'then');
    INSERT INTO research_corrections VALUES ('e', 'difficulty', 'Cleanup', 'then');
    INSERT INTO research_conclusions VALUES ('prior', 's', 1, 'Earlier conclusion', '[]', 'then');
  `)
  db.close()
  const ref = { productId: 'v', studyId: 's' }
  let core = makeTestCore({ dbPath, dataDir: dir }).core
  try {
    const view = await core.router.call('research.analysis', ref)
    expect(view.current.stories[0]).toMatchObject({ questionVersion: null, labelled: false, evidence: { difficulty: 'Cleanup' }, reviews: { difficulty: 'corrected' } })
    expect(view.metrics.correctedLabels).toBe(1)
    expect((await core.router.call('research.evidence', ref)).conclusions[0]).toMatchObject({ id: 'prior', questionVersion: 1, text: 'Earlier conclusion' })
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect(await core.router.call('research.analysis', ref)).toEqual(view)
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 422').get()).toEqual({ n: 1 })
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('upgrades 423 research records with new version membership and clears stored reply body excerpts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-review-migration-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 424)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec(`
    INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then');
    INSERT INTO accounts (id, platform, label, status, identity, partition, created_at) VALUES ('a', 'reddit', 'Maria', 'ready', 'maria', 'persist:a', 'then');
    INSERT INTO channels (id, product_id, account_id, connector_id, platform, target, url, settings_json, created_at) VALUES ('c', 'v', 'a', 'reddit', 'reddit', 'r/test', 'https://reddit.com/r/test/', '{}', 'then');
    INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'v', 'then', 'then');
    INSERT INTO research_questions VALUES ('s', 1, 'Question one', 'then'), ('s', 2, 'Question two', 'later');
    INSERT INTO research_threads VALUES ('s', 'c', 't3_abc', 'https://reddit.com/comments/abc', 'then');
    INSERT INTO research_linked_threads (id, study_id, question_version, target_json, external_id, url, provenance, original_author_matches, verified_at)
      VALUES ('lt', 's', 1, '{}', 't3_abc', 'https://reddit.com/comments/abc', 'owner_link', 1, 'then');
    INSERT INTO research_evidence (id, study_id, address, url, origin, summary, first_seen_at, last_seen_at, updated_at)
      VALUES ('e', 's', 'https://reddit.com/comments/abc/_/c1', 'https://reddit.com/comments/abc/_/c1', 'reply', 'Buyer described an event.', 'then', 'then', 'then');
    INSERT INTO research_story_analysis (evidence_id, question_version) VALUES ('e', 1);
    INSERT INTO research_story_stances VALUES ('e', 'a2', 2, 'The second assumption', 'against');
    INSERT INTO research_thread_messages (id, study_id, linked_thread_id, channel_id, thread_external_id, message_external_id, author_key, story_key, evidence_id, url, content_hash, excerpt, first_seen_at, last_seen_at, updated_at)
      VALUES ('m', 's', 'lt', 'c', 't3_abc', 't1_c1', 'hash', 'hash', 'e', 'https://reddit.com/comments/abc/_/c1', 'bodyhash', 'Call me at mom@example.com', 'then', 'then', 'then');
  `)
  db.close()
  const ref = { productId: 'v', studyId: 's' }
  let core = makeTestCore({ dbPath, dataDir: dir }).core
  try {
    expect((await core.router.call('research.analysis', ref)).current.stories[0]).toMatchObject({ questionVersions: [1, 2], effectiveOrigin: 'reply' })
    expect(core.db.prepare('SELECT id, excerpt, content_hash FROM research_thread_messages').get()).toEqual({ id: 'm', excerpt: '', content_hash: 'bodyhash' })
    expect(core.services.researchEvidence!.guardsThread('c', 't3_abc')).toBe(true)
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 424').get()).toEqual({ n: 1 })
    expect(core.db.prepare('SELECT excerpt FROM research_thread_messages WHERE id = ?').get('m')).toEqual({ excerpt: '' })
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})
