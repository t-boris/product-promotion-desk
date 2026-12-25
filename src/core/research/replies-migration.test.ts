// Databases of earlier versions with linked research threads in them: upgraded once and reopened without a second change.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { MIGRATIONS } from '../db/migrations'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { openReplies } from './replies-fixture'

describe('Research linked thread reply collection & clarifications (I-5, REQ-021)', () => {
  let app: TestCore

  beforeEach(async () => { ({ app } = await openReplies()) })
  afterEach(async () => { await app.core.shutdown() })

  it('upgrades a database from 420 to 421, preserves linked threads, reopens cleanly and cascades on study deletion', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'research-i5-'))
    const dbPath = join(dir, 'desk.sqlite')
    const db = new Database(dbPath)
    db.pragma('foreign_keys = ON')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((migration) => migration.id < 421)) {
      db.exec(m.sql)
      db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
    }
    db.exec("INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then')")
    db.exec("INSERT INTO accounts (id, platform, label, status, identity, partition, created_at) VALUES ('a', 'reddit', 'Maria', 'ready', 'maria_vivaa', 'persist:a', 'then')")
    db.exec("INSERT INTO channels (id, product_id, account_id, connector_id, platform, target, url, mode, status, status_detail, reads, settings_json, created_at) VALUES ('c', 'v', 'a', 'reddit', 'reddit', 'r/test', 'https://www.reddit.com/r/test/', 'observe', 'active', '', 1, '{}', 'then')")
    db.exec("INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'v', 'then', 'then')")
    db.exec("INSERT INTO research_questions (study_id, version, question, created_at) VALUES ('s', 1, 'What did parents pay for?', 'then')")
    db.exec(`INSERT INTO research_linked_threads (id, study_id, question_version, target_json, external_id, url, provenance, original_author_matches, verified_at)
      VALUES ('lt1', 's', 1, '{"channelId":"c","platform":"reddit","target":"r/test","destination":"https://www.reddit.com/r/test/","accountId":"a","author":"maria_vivaa","identity":"maria_vivaa","role":null,"profileKind":null,"disclosure":"Disclosure: I am affiliated with VIVAA.","key":"k"}', 't3_abc', 'https://reddit.com/comments/abc', 'owner_link', 1, 'then')`)
    db.close()

    const localRef = { productId: 'v', studyId: 's' }
    let core = makeTestCore({ dbPath, dataDir: dir }).core
    try {
      expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 421').get()).toEqual({ n: 1 })
      expect(core.db.pragma('foreign_key_check')).toEqual([])
      const before = await core.router.call('research.replies', localRef)
      expect(before.threads).toHaveLength(1)
      expect(before.threads[0]).toMatchObject({ id: 'lt1', threadState: 'verifiable', newReplies: 0, lastSuccessAt: null })
      await core.router.call('research.replies.attachManualLink', {
        ...localRef, input: { channelId: 'c', url: 'https://example.org/story-1', summary: 'Manual story saved after 421.' }
      })
      await core.shutdown()

      core = makeTestCore({ dbPath, dataDir: dir }).core
      expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 421').get()).toEqual({ n: 1 })
      expect(core.db.pragma('foreign_key_check')).toEqual([])
      expect((await core.router.call('research.replies', localRef)).manualLinks).toHaveLength(1)

      core.db.exec("DELETE FROM research_studies WHERE id = 's'")
      for (const name of ['research_linked_threads', 'research_thread_messages', 'research_clarification_drafts', 'research_clarification_reviews']) {
        expect(core.db.prepare(`SELECT * FROM ${name}`).all()).toEqual([])
      }
    } finally {
      await core.shutdown()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('upgrades from 424 by minimizing guarded generic third-party rows across channels only, preserving own text and edit hashes on reopen', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'research-425-'))
    const dbPath = join(dir, 'desk.sqlite')
    const db = new Database(dbPath)
    db.pragma('foreign_keys = ON')
    db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
    for (const m of MIGRATIONS.filter((migration) => migration.id < 425)) {
      db.exec(m.sql)
      db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
    }
    db.exec(`
      INSERT INTO products (id, name, created_at, updated_at) VALUES ('p', 'VIVAA', 'then', 'then'), ('q', 'Natal Mystic', 'then', 'then');
      INSERT INTO accounts (id, platform, label, status, identity, partition, created_at) VALUES ('a', 'reddit', 'Maria', 'ready', 'maria', 'persist:a', 'then');
      INSERT INTO channels (id, product_id, account_id, connector_id, platform, target, url, settings_json, created_at) VALUES
        ('c', 'p', 'a', 'reddit', 'reddit', 'r/test', 'https://reddit.com/r/test/', '{}', 'then'),
        ('d', 'p', 'a', 'reddit', 'reddit', 'r/other', 'https://reddit.com/r/other/', '{}', 'then'),
        ('f', 'q', 'a', 'reddit', 'reddit', 'r/test', 'https://reddit.com/r/test/', '{}', 'then');
      INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'p', 'then', 'then');
      INSERT INTO research_questions VALUES ('s', 1, 'Question', 'then');
      INSERT INTO research_threads VALUES ('s', 'c', 't3_abc', 'https://reddit.com/comments/abc', 'then');
      INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, first_seen_at, last_seen_at) VALUES
        ('guarded', 'd', 't3_abc', 'https://reddit.com/comments/abc', 'Private title', 'buyer', 'Private body', 'then', 'then'),
        ('own', 'c', 't3_abc', 'https://reddit.com/comments/abc', 'Own title', 'u/maria', 'Own body', 'then', 'then'),
        ('ordinary', 'c', 't3_other', 'https://reddit.com/comments/other', 'Ordinary title', 'buyer', 'Ordinary body', 'then', 'then'),
        ('foreign', 'f', 't3_abc', 'https://reddit.com/comments/abc', 'Foreign title', 'buyer', 'Foreign body', 'then', 'then');
      INSERT INTO comments (id, discussion_id, channel_id, external_id, author, body, url, is_own, content_hash, first_seen_at, last_seen_at) VALUES
        ('buyer', 'guarded', 'd', 't1_c1', 'buyer', 'Private reply', 'https://reddit.com/comments/abc/_/c1', 0, 'buyer-hash', 'then', 'then'),
        ('own', 'guarded', 'd', 't1_c2', 'maria', 'Own reply', 'https://reddit.com/comments/abc/_/c2', 0, 'own-hash', 'then', 'then');
      INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, stage, created_at, updated_at, body)
        VALUES ('find', 'p', 'd', 'https://reddit.com/r/test/comments/abc/title', 'Private Feed title', 'https://reddit.com/r/test/comments/abc/title', 'buyer', 'read', 'then', 'then', 'Private Feed body');
    `)
    db.close()
    let core = makeTestCore({ dbPath, dataDir: dir }).core
    const dump = () => ({
      discussions: core.db.prepare('SELECT id, body FROM discussions ORDER BY id').all(),
      comments: core.db.prepare('SELECT id, body, content_hash FROM comments ORDER BY id').all(),
      findings: core.db.prepare('SELECT id, title, body FROM findings').all()
    })
    try {
      const repaired = dump()
      expect(repaired).toEqual({
        discussions: [
          { id: 'foreign', body: 'Foreign body' }, { id: 'guarded', body: '[source text omitted]' },
          { id: 'ordinary', body: 'Ordinary body' }, { id: 'own', body: 'Own body' }
        ],
        comments: [{ id: 'buyer', body: '[source text omitted]', content_hash: 'buyer-hash' }, { id: 'own', body: 'Own reply', content_hash: 'own-hash' }],
        findings: [{ id: 'find', title: '[source text omitted]', body: '[source text omitted]' }]
      })
      expect(core.db.pragma('foreign_key_check')).toEqual([])
      await core.shutdown()
      core = makeTestCore({ dbPath, dataDir: dir }).core
      expect(dump()).toEqual(repaired)
      expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 425').get()).toEqual({ n: 1 })
    } finally {
      await core.shutdown()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
