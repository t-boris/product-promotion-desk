import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RedditConnector } from '../../connectors/reddit/connector'
import { commentThing, seedChannel, threadJson, type Seeded } from '../../connectors/test-helpers'
import { researchDraftText, type ResearchDraftInput, type ResearchDraftTarget, type StudyRef } from '../../shared/research'
import { MIGRATIONS } from '../db/migrations'
import { contentHash } from '../pipeline/hash'
import { ReviewFlow } from '../pipeline/review'
import { FlowStore } from '../pipeline/store'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { ResearchRead } from './intake'

const thread = 'https://www.reddit.com/r/test/comments/abc/title/?utm_source=share'
const path = '/r/test/comments/abc.json'

describe('Research question preparation (I-4)', () => {
  let app: TestCore
  let seeded: Seeded
  let ref: StudyRef
  const view = () => app.core.router.call('research.questions', ref)
  async function save(over: Partial<ResearchDraftInput> = {}) {
    const state = await view()
    const target = state.targets[0]
    return app.core.router.call('research.questions.save', {
      ...ref, questionVersion: state.questionVersion, expectedDraftId: state.drafts[0]?.id ?? null,
      draft: { channelId: target.channelId, targetKey: target.key, ...state.suggestion, ...over }
    })
  }
  const review = (draftId: string) => app.core.router.call('research.questions.review', { ...ref, draftId })
  const link = async (target?: ResearchDraftTarget, url = thread) => {
    const state = await view()
    const choice = target ?? state.targets[0]
    return app.core.router.call('research.questions.link', {
      ...ref, questionVersion: state.questionVersion, channelId: choice.channelId, targetKey: choice.key, url
    })
  }
  const table = (name: string) => app.core.db.prepare(`SELECT * FROM ${name}`).all()

  beforeEach(async () => {
    app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
    seeded = seedChannel(app, { identity: 'maria_vivaa' })
    app.core.db.prepare("UPDATE products SET name = 'VIVAA' WHERE id = ?").run(seeded.productId)
    app.core.db.prepare("INSERT INTO profiles (id, label, kind, role_name, created_at, updated_at) VALUES ('maria', 'Maria', 'personal', 'Founder', 'then', 'then')").run()
    app.core.db.prepare("UPDATE accounts SET profile_id = 'maria' WHERE id = ?").run(seeded.accountId)
    const study = await app.core.router.call('research.create', { productId: seeded.productId, question: 'What did parents pay for?' })
    ref = { productId: study.productId, studyId: study.id }
  })
  afterEach(async () => { await app.core.shutdown() })

  it('uses the selected channel language for prepared draft text and affiliation', async () => {
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'Что покупали семьи?', language: 'Russian' } })
    const state = await view()
    expect(state.targets[0]?.disclosure).toBe('Disclosure: I am affiliated with VIVAA.')
    expect(state.targets[0]?.suggestion?.text).toMatch(/Thinking back/)
    expect(state.targets[0]?.suggestion?.title).toBe('Could you share a relevant past experience?')
    const channel = app.core.repos.channel(seeded.channel.id)
    app.core.db.prepare('UPDATE channels SET settings_json = ? WHERE id = ?').run(JSON.stringify({ ...channel.settings, languages: ['ru'] }), channel.id)
    const russian = (await view()).targets[0]!
    expect(russian.disclosure).toMatch(/[\u0400-\u04ff]/)
    expect(russian.suggestion?.text).toMatch(/[\u0400-\u04ff]/)
  })

  it('rejects private draft input before saving or reviewing any exact version', async () => {
    await expect(save({ title: 'My son Liam picked a venue', text: 'Liam was born on May 2, 2019. Contact buyer@example.test.' })).rejects.toMatchObject({ code: 'invalid_input' })
    expect(table('research_draft_versions')).toEqual([])
    expect(table('research_draft_reviews')).toEqual([])
    expect((await view()).drafts).toEqual([])
    const safe = (await save({ title: 'Kids dance classes', text: 'Which classes did you try?' })).drafts[0]
    expect(safe.title).toBe('Kids dance classes')
  })

  it('retires verified own comments at link time before any reply refresh', async () => {
    const evidence = app.core.services.researchEvidence!
    const commentUrl = (id: string) => `https://reddit.com/comments/abc/_/${id}`
    for (const id of ['c1', 'c2']) evidence.intake(ref, [{
      url: commentUrl(id), origin: 'web_search', summary: 'A family compared venues.',
      source: ResearchRead.seal('I looked for a place to celebrate.')
    }])
    seeded.page.route(path, threadJson({ id: 'abc', author: 'maria_vivaa', numComments: 2 }, [
      commentThing({ id: 'c1', postId: 'abc', author: 'maria_vivaa', body: 'I compared local options.' }),
      commentThing({ id: 'c2', postId: 'abc', author: 'buyer', body: 'I searched for a venue.' })
    ]))
    await link()
    const items = (await app.core.router.call('research.evidence', ref)).items
    expect(items.find((item) => item.url === commentUrl('c1'))?.counts).toBe(false)
    expect(items.find((item) => item.url === commentUrl('c2'))?.counts).toBe(true)
  })

  it('invalidates an old disclosure review through channel-language changes and reversal', async () => {
    const draft = (await save()).drafts[0]
    await review(draft.id)
    const channel = app.core.repos.channel(seeded.channel.id)
    const languages = (languages: string[]) => app.core.db.prepare('UPDATE channels SET settings_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...channel.settings, languages }), channel.id)
    languages(['ru'])
    expect((await view()).drafts[0]).toMatchObject({ targetCurrent: false, review: { invalidatedAt: expect.any(String) } })
    languages(channel.settings.languages)
    expect((await view()).drafts[0]).toMatchObject({ targetCurrent: true, review: { invalidatedAt: expect.any(String) } })
  })

  it('requires an owner-written affiliation in a channel without a local template and binds its exact text to review', async () => {
    const channel = app.core.repos.channel(seeded.channel.id)
    app.core.db.prepare('UPDATE channels SET settings_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...channel.settings, languages: ['es'] }), channel.id)
    expect((await view()).targets[0]).toMatchObject({ disclosure: '', disclosureRequired: true })
    const text = { title: 'Experiencias', text: '¿Qué pasó?' }
    await expect(save(text)).rejects.toMatchObject({ code: 'invalid_input' })
    const first = (await save({ ...text, disclosure: 'Trabajo con VIVAA.' })).drafts[0]
    const reviewed = (await review(first.id)).drafts[0]
    expect(reviewed.target.disclosure).toBe('Trabajo con VIVAA.')
    expect(reviewed.review?.contentHash).toBe(contentHash({
      title: first.title, text: researchDraftText(first.text, first.target.disclosure), link: null, attachments: []
    }, { id: seeded.accountId, identity: 'maria_vivaa' }, first.target.destination, 'reddit'))
    const second = (await save({ ...text, disclosure: 'Soy parte de VIVAA.' })).drafts[0]
    expect(second.id).not.toBe(first.id)
    expect((await view()).drafts[1].review?.invalidatedAt).toEqual(expect.any(String))
  })

  it('uses the selected product channel and role, keeps disclosure in the exact reviewed text, and retains immutable draft and question versions', async () => {
    const initial = await view()
    expect(initial.targets).toEqual([expect.objectContaining({
      author: 'maria_vivaa', role: 'Founder', profileKind: 'personal', target: 'r/test', platform: 'reddit',
      disclosure: 'Disclosure: I am affiliated with VIVAA.'
    })])
    expect(initial.suggestion.text).toMatch(/Thinking back.*what happened.*Did you pay/)
    await expect(save({ title: '  ' })).rejects.toMatchObject({ code: 'invalid_input' })
    const first = (await save()).drafts[0]
    const reviewed = (await review(first.id)).drafts[0]
    expect(reviewed.review).toMatchObject({
      invalidatedAt: null,
      contentHash: contentHash({ title: first.title, text: researchDraftText(first.text, first.target.disclosure), link: null, attachments: [] },
        { id: seeded.accountId, identity: 'maria_vivaa' }, first.target.destination, 'reddit')
    })
    expect((await save()).drafts).toEqual([reviewed])
    const second = (await save({ text: 'What happened at the last party?' })).drafts[0]
    expect(second).toMatchObject({ version: 2, questionVersion: 1, review: null })
    expect(second.id).not.toBe(first.id)
    expect((await view()).drafts[1]).toMatchObject({ ...first, review: { invalidatedAt: expect.any(String) } })
    await expect(review(first.id)).rejects.toMatchObject({ code: 'invalid_state' })
    const rejected = await app.core.router.call('research.questions.reject', { ...ref, draftId: second.id })
    expect(rejected.drafts[0].rejectedAt).toEqual(expect.any(String))
    await expect(review(second.id)).rejects.toMatchObject({ code: 'invalid_state' })
    const third = (await save()).drafts[0]
    await review(third.id)
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'How did families handle cleanup?' } })
    const fourth = (await save()).drafts[0]
    expect(fourth).toMatchObject({ version: 4, questionVersion: 2, review: null })
    expect((await view()).drafts[1].review?.invalidatedAt).toEqual(expect.any(String))
    expect(() => app.core.db.prepare("UPDATE research_questions SET question = 'new' WHERE study_id = ?").run(ref.studyId)).toThrow(/immutable/)
    expect(() => app.core.db.prepare("UPDATE research_draft_versions SET text = 'new' WHERE id = ?").run(first.id)).toThrow(/immutable/)
    expect(seeded.page.fetched).toEqual([])
    expect(seeded.page.writes).toEqual([])
  })

  it('invalidates review after explicit account or target selection and external changes, including reversal', async () => {
    const other = seedChannel(app, { target: 'r/other', identity: 'brand_vivaa' })
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, other.channel.id)
    app.core.db.prepare("UPDATE accounts SET role_name = 'Brand' WHERE id = ?").run(other.accountId)
    const first = (await save()).drafts[0]
    await review(first.id)
    const choices = (await view()).targets
    const brand = choices.find((c) => c.channelId === other.channel.id)!
    const state = await save({ channelId: brand.channelId, targetKey: brand.key })
    expect(state.drafts[0].target).toMatchObject({ author: 'brand_vivaa', role: 'Brand', target: 'r/other' })
    expect(state.drafts[1].target).toMatchObject({ author: 'maria_vivaa', profileKind: 'personal' })
    expect(state.drafts[1].review?.invalidatedAt).toEqual(expect.any(String))
    const second = state.drafts[0]
    await review(second.id)
    app.core.db.prepare("UPDATE accounts SET identity = 'different' WHERE id = ?").run(other.accountId)
    expect((await view()).drafts[0]).toMatchObject({ targetCurrent: false, review: { invalidatedAt: expect.any(String) } })
    await expect(review(second.id)).rejects.toMatchObject({ code: 'conflict' })
    await expect(save({ channelId: brand.channelId, targetKey: brand.key })).rejects.toMatchObject({ code: 'conflict' })
    app.core.db.prepare("UPDATE accounts SET identity = 'brand_vivaa' WHERE id = ?").run(other.accountId)
    expect((await view()).drafts[0]).toMatchObject({ targetCurrent: true, review: { invalidatedAt: expect.any(String) } })
    await review(second.id)
    app.core.db.prepare("UPDATE channels SET target = 'r/changed', url = 'https://www.reddit.com/r/changed/' WHERE id = ?").run(other.channel.id)
    expect((await view()).drafts[0]).toMatchObject({ targetCurrent: false, review: { invalidatedAt: expect.any(String) } })
    app.core.db.prepare('UPDATE channels SET target = ?, url = ? WHERE id = ?').run(brand.target, brand.destination, other.channel.id)
    expect((await view()).drafts[0].review?.invalidatedAt).toEqual(expect.any(String))
    await review(second.id)
    app.core.db.prepare('UPDATE channels SET account_id = ? WHERE id = ?').run(seeded.accountId, other.channel.id)
    expect((await view()).drafts[0].review?.invalidatedAt).toEqual(expect.any(String))
    await expect(review(second.id)).rejects.toMatchObject({ code: 'conflict' })
  })

  it('rejects stale edits and all draft/link operations across products even with a shared login', async () => {
    const foreign = seedChannel(app)
    app.core.db.prepare('UPDATE channels SET account_id = ? WHERE id = ?').run(seeded.accountId, foreign.channel.id)
    const otherStudy = await app.core.router.call('research.create', { productId: foreign.productId, question: 'Other product' })
    const otherRef = { productId: foreign.productId, studyId: otherStudy.id }
    const other = await app.core.router.call('research.questions', otherRef)
    expect(other.targets).toHaveLength(1)
    expect(other.targets[0].channelId).toBe(foreign.channel.id)
    expect((await view()).targets.map((t) => t.channelId)).toEqual([seeded.channel.id])
    const first = (await save()).drafts[0]
    await expect(save({ channelId: other.targets[0].channelId, targetKey: other.targets[0].key })).rejects.toMatchObject({ code: 'not_found' })
    await expect(link(other.targets[0])).rejects.toMatchObject({ code: 'not_found' })
    await expect(app.core.router.call('research.questions', { ...ref, productId: otherRef.productId })).rejects.toMatchObject({ code: 'not_found' })
    for (const method of ['research.questions.review', 'research.questions.reject'] as const) {
      await expect(app.core.router.call(method, { ...otherRef, draftId: first.id })).rejects.toMatchObject({ code: 'invalid_state' })
    }
    await expect(app.core.router.call('research.questions.save', {
      ...ref, questionVersion: 1, expectedDraftId: null,
      draft: { ...((await view()).suggestion), channelId: first.target.channelId, targetKey: first.target.key }
    })).rejects.toMatchObject({ code: 'conflict' })
    expect((await app.core.router.call('research.questions', otherRef)).drafts).toEqual([])
  })

  it('cannot use research draft IDs as ordinary opportunity, approval, send, schedule, Feed or group identifiers', async () => {
    const draft = (await save()).drafts[0]
    await review(draft.id)
    const id = draft.id
    const at = '2028-01-01T00:00:00.000Z'
    const router = app.core.router
    for (const method of ['opportunities.get', 'opportunities.prepareDraft', 'opportunities.approve', 'opportunities.send', 'opportunities.reconcile', 'publications.enqueue'] as const) {
      await expect(router.call(method, { id })).rejects.toMatchObject({ code: 'not_found' })
    }
    await expect(router.call('opportunities.saveDraft', { id, draft: { text: 'Change' } })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('publications.schedule', { id, at })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('postGroups.extend', { opportunityId: id, channelIds: [seeded.channel.id] })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('postGroups.approve', { id, seen: {} })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('postGroups.sendAll', { id })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('findings.send', { id, place: null, text: draft.text })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('findings.schedule', { id, place: null, text: draft.text, at })).rejects.toMatchObject({ code: 'not_found' })
    await expect(router.call('research.cancelScheduled', { ...ref, opportunityId: id, scheduledAt: at })).rejects.toMatchObject({ code: 'invalid_state' })
    const pipelineReview = new ReviewFlow(app.core, new FlowStore(app.core))
    expect(() => pipelineReview.createAutoApproval(id, draft as never, 'auto-rule')).toThrow(/Opportunity not found/)
    expect(await app.core.services.sending!.sendDuePublications()).toBe(0)
    expect(await router.call('opportunities.list', { productId: ref.productId })).toEqual([])
    expect(await router.call('postGroups.list', { productId: ref.productId })).toEqual([])
    for (const name of ['opportunities', 'drafts', 'approvals', 'send_actions', 'research_posts']) expect(table(name)).toEqual([])
    expect(router.methods().filter((name) => /^research\.questions\./.test(name)).sort()).toEqual([
      'research.questions.link', 'research.questions.reject', 'research.questions.review', 'research.questions.save'
    ])
    expect(seeded.page.writes).toEqual([])
  })

  it('verifies existing threads by channel, keeps provenance and question version, and only stores metadata', async () => {
    const body = 'A stranger wrote private details. Contact at jane@example.test.'
    seeded.page.route(path, threadJson({ id: 'abc', author: 'maria_vivaa', selftext: body, numComments: 1 }, [
      commentThing({ id: 'c1', body: 'My child Liam was born 1/1/2020.' })
    ]))
    const linked = await link()
    expect(linked.threads).toEqual([expect.objectContaining({
      questionVersion: 1, url: 'https://reddit.com/comments/abc', externalId: 't3_abc', provenance: 'owner_link',
      originalAuthorMatches: true, target: expect.objectContaining({ accountId: seeded.accountId })
    })])
    expect(app.core.services.researchEvidence!.guardsThread(seeded.channel.id, 't3_abc')).toBe(true)
    expect(JSON.stringify(table('research_threads')) + JSON.stringify(table('research_linked_threads'))).not.toMatch(/jane@|Liam|private details/)
    const first = linked.threads[0]
    expect((await link()).threads).toEqual([first])
    expect(seeded.page.fetched).toHaveLength(1)
    expect(seeded.page.writes).toEqual([])
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'New question' } })
    expect((await link()).threads).toEqual([first])
    const other = seedChannel(app, { identity: 'brand' })
    app.core.db.prepare('UPDATE channels SET product_id = ? WHERE id = ?').run(ref.productId, other.channel.id)
    const choice = (await view()).targets.find((c) => c.channelId === other.channel.id)!
    await expect(link(choice)).rejects.toMatchObject({ code: 'invalid_state' })
    expect(other.page.fetched).toEqual([])
    expect(table('research_posts')).toEqual([])
  })

  it('retires existing search evidence when verification in Questions sees an explicit deletion, but not a 404', async () => {
    const evidence = app.core.services.researchEvidence!
    const [evidenceId] = evidence.intake(ref, [{
      origin: 'web_search', url: thread, source: ResearchRead.seal('We bought an all-inclusive birthday package last spring.'),
      summary: 'A family described buying a party package.'
    }]).added
    expect(evidence.list(ref).find((item) => item.id === evidenceId)?.counts).toBe(true)
    seeded.page.route(path, {}, 404)
    await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    expect(evidence.list(ref).find((item) => item.id === evidenceId)?.counts).toBe(true)
    seeded.page.route(path, threadJson({ id: 'abc', removedByCategory: 'deleted' }, []))
    await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    expect(evidence.list(ref).find((item) => item.id === evidenceId)).toMatchObject({ source: 'unverifiable', counts: false })
    expect(evidence.conclusionEvidence(ref)).toEqual([])
  })

  it('refuses unverifiable or mismatched links, respects pause and login, and distinguishes a third-party original', async () => {
    await expect(link(undefined, 'https://www.reddit.com/r/other/comments/abc/title/')).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(link(undefined, 'https://name:password@reddit.com/comments/abc')).rejects.toMatchObject({ code: 'invalid_input' })
    for (const unavailable of [
      threadJson({ id: 'xyz' }, []),
      threadJson({ id: 'abc', subreddit: 'other' }, []),
      threadJson({ id: 'abc', removedByCategory: 'deleted' }, [])
    ]) {
      seeded.page.route(path, unavailable)
      await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    }
    seeded.page.route(path, {}, 404)
    await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    expect(table('research_threads')).toEqual([])
    expect(table('research_linked_threads')).toEqual([])
    const fetched = seeded.page.fetched.length
    await app.core.router.call('research.setPaused', { ...ref, paused: true })
    await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    await app.core.router.call('research.setPaused', { ...ref, paused: false })
    app.core.db.prepare("UPDATE accounts SET status = 'login_required' WHERE id = ?").run(seeded.accountId)
    await expect(link()).rejects.toMatchObject({ code: 'invalid_state' })
    expect(seeded.page.fetched).toHaveLength(fetched)
    app.core.db.prepare("UPDATE accounts SET status = 'ready' WHERE id = ?").run(seeded.accountId)
    seeded.page.route(path, threadJson({ id: 'abc', author: 'a_stranger' }, []))
    expect((await link()).threads[0].originalAuthorMatches).toBe(false)
    expect(JSON.stringify(table('research_linked_threads'))).not.toContain('a_stranger')
    expect(seeded.page.writes).toEqual([])
  })

  it('does not associate a read that finishes after the question or community changed', async () => {
    const connector = app.core.connectorContext(seeded.channel.id).connector
    vi.spyOn(connector, 'fetchThread').mockImplementationOnce(async () => {
      await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'Edited during verification' } })
      return { externalId: 't3_abc', url: thread, author: 'maria_vivaa', title: '', body: '', postedAt: null, comments: [] }
    })
    await expect(link()).rejects.toMatchObject({ code: 'conflict' })
    expect(table('research_threads')).toEqual([])
    expect(table('research_linked_threads')).toEqual([])
  })
})

it('upgrades a pre-420 database with an existing study and reopens the local review', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-questions-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 420)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec("INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then')")
  db.exec("INSERT INTO research_studies (id, product_id, created_at, updated_at) VALUES ('s', 'v', 'then', 'then')")
  db.exec("INSERT INTO research_questions VALUES ('s', 1, 'Earlier question', 'then')")
  db.close()
  let app = makeTestCore({ dbPath, dataDir: dir, connectors: [new RedditConnector({ pacingMs: 0 })] })
  try {
    const seeded = seedChannel(app)
    app.core.db.prepare("UPDATE channels SET product_id = 'v' WHERE id = ?").run(seeded.channel.id)
    const ref = { productId: 'v', studyId: 's' }
    const questions = app.core.services.researchQuestions!
    const before = questions.view(ref)
    expect(before.suggestion.title).toBe('Earlier question')
    const choice = before.targets[0]
    const draft = questions.save(ref, 1, null, { ...before.suggestion, channelId: choice.channelId, targetKey: choice.key }).drafts[0]
    const reviewed = questions.review(ref, draft.id)
    await app.core.shutdown()
    app = makeTestCore({ dbPath, dataDir: dir, connectors: [new RedditConnector({ pacingMs: 0 })] })
    expect(app.core.services.researchQuestions!.view(ref)).toEqual(reviewed)
    expect(app.core.db.pragma('foreign_key_check')).toEqual([])
    app.core.db.exec("DELETE FROM products WHERE id = 'v'")
    for (const table of ['research_draft_versions', 'research_draft_reviews', 'research_linked_threads']) {
      expect(app.core.db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
    }
  } finally {
    await app.core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})
