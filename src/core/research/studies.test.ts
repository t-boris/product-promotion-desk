import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MIGRATIONS } from '../db/migrations'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { makeTestCore } from '../testing/fakes'

const question = 'What did families spend time on?'
const context = {
  audience: 'Parents', geography: 'Miami', language: 'English', period: 'Last year',
  hypothesis: 'Cleanup takes time', pendingDecision: 'Which service should we offer first?'
}

it('upgrades the previous database, persists a paused card and its versions, and reopens without reapplying 417', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'research-'))
  const dbPath = join(dir, 'desk.sqlite')
  const db = new Database(dbPath)
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((migration) => migration.id < 417)) {
    db.exec(m.sql)
    db.prepare("INSERT INTO schema_migrations VALUES (?, ?, 'then')").run(m.id, m.name)
  }
  db.exec("INSERT INTO products (id, name, created_at, updated_at) VALUES ('v', 'VIVAA', 'then', 'then')")
  db.close()
  const productId = 'v'
  let { core } = makeTestCore({ dbPath, dataDir: dir })
  try {
    const study = await core.router.call('research.create', { productId, question: '  ' + question + '  ' })
    const ref = { productId, studyId: study.id }
    expect(study).toMatchObject({ question, stage: 'question', paused: false, newReplies: 0, version: 1, summaryVersion: null, summaryStale: false })
    for (const field of Object.keys(context)) expect(study).toHaveProperty(field, '')
    core.services.research!.repliesAdded(ref, 3)
    expect((await core.router.call('research.get', ref)).newReplies).toBe(3)
    core.services.research!.summaryReady(ref, 1)
    await core.router.call('research.update', { ...ref, version: 1, changes: { ...context, question: 'How did parents handle cleanup?', stage: 'summary' } })
    const paused = await core.router.call('research.setPaused', { ...ref, paused: true })
    await core.shutdown()
    core = makeTestCore({ dbPath, dataDir: dir }).core
    expect(core.db.prepare('SELECT count(*) AS n FROM schema_migrations WHERE id = 417').get()).toEqual({ n: 1 })
    expect(core.db.pragma('foreign_key_check')).toEqual([])
    expect(await core.router.call('research.get', ref)).toEqual(paused)
    expect(await core.router.call('research.list', { productId })).toEqual([expect.objectContaining({
      ...context, question: 'How did parents handle cleanup?', stage: 'summary', newReplies: 0,
      updatedAt: paused.updatedAt, paused: true, summaryVersion: 1, summaryStale: true, version: 2
    })])
    expect(paused.history.map((q) => q.question)).toEqual(['How did parents handle cleanup?', question])
    expect(() => core.services.research!.startJob(ref, () => true)).toThrow(/Resume/)
    core.db.exec("DELETE FROM products WHERE id = 'v'")
    for (const table of ['research_studies', 'research_questions']) expect(core.db.prepare(`SELECT * FROM ${table}`).all()).toEqual([])
  } finally {
    await core.shutdown()
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('product research (REQ-018)', () => {
  let world: World
  beforeEach(() => { world = makeWorld() })
  afterEach(() => closeWorld(world))

  async function create(productId = world.product.id) {
    const { id } = await world.core.router.call('research.create', { productId, question })
    return { productId, studyId: id }
  }

  it('registers the module, rejects blank creates and edits, and emits no study data in change events', async () => {
    const { router, events } = world.core
    const productId = world.product.id
    const emit = vi.fn()
    events.subscribe(emit)
    for (const value of ['', ' \n\t\u00a0', null, 42]) {
      await expect(router.call('research.create', { productId, question: value as string })).rejects.toMatchObject({ code: 'invalid_input' })
    }
    await expect(create('absent')).rejects.toMatchObject({ code: 'not_found' })
    expect(await router.call('research.list', { productId })).toEqual([])
    const ref = await create()
    const invalid = { code: 'invalid_input' }
    await expect(router.call('research.update', { ...ref, version: 1, changes: { question: ' ', audience: 'Ignored' } })).rejects.toMatchObject(invalid)
    await expect(router.call('research.update', { ...ref, version: 1, changes: { stage: 'bad' as never } })).rejects.toMatchObject(invalid)
    await expect(router.call('research.setPaused', { ...ref, paused: 'false' as never })).rejects.toMatchObject(invalid)
    expect((await router.call('research.get', ref)).audience).toBe('')
    expect(emit.mock.calls).toEqual([[{ type: 'changed', scope: 'research' }]])
    expect(router.has('research.linkPost')).toBe(false)
  })

  it('R128: rejects a question that shows nothing, strips invisible edges and bounds what the owner types', async () => {
    const { router } = world.core
    const productId = world.product.id
    const invalid = { code: 'invalid_input' }
    const blank = ['\u200b\u00a0', '\u200b', '\ufeff\u2060', '\u200e\u200f \u202a', '\u3164', '\u2800 \u115f', '\u0000\u001f', '\u00ad']
    for (const value of blank) {
      await expect(router.call('research.create', { productId, question: value }), JSON.stringify(value)).rejects.toMatchObject(invalid)
    }
    expect(await router.call('research.list', { productId })).toEqual([])
    const ref = await create()
    for (const value of blank) {
      await expect(router.call('research.update', { ...ref, version: 1, changes: { question: value } }), JSON.stringify(value)).rejects.toMatchObject(invalid)
    }
    // Invisible characters around a real question are dropped; a joiner inside a word or an emoji is kept.
    const joined = 'What do families \u{1F468}\u200d\u{1F469}\u200d\u{1F467} buy?'
    const made = await router.call('research.create', { productId, question: `\u200b ${joined}\u00a0\u200b`, audience: '\u200b\u00a0', geography: '\u200b Miami ' })
    expect(made).toMatchObject({ question: joined, audience: '', geography: 'Miami' })
    // The same question typed again with invisible edges is not a new wording.
    expect((await router.call('research.update', { productId, studyId: made.id, version: 1, changes: { question: `${joined}\u200b` } })).version).toBe(1)
    // A hypothesis line that shows nothing is not an assumption.
    const lined = await router.call('research.update', { productId, studyId: made.id, version: 1, changes: { hypothesis: 'Cleanup matters\n\u200b\u00a0\nVenue is hard' } })
    expect(lined.hypothesis.split('\n').filter(Boolean)).toEqual(['Cleanup matters', 'Venue is hard'])
    // Lengths are bounded.
    await expect(router.call('research.create', { productId, question: 'q'.repeat(2_000_000) })).rejects.toMatchObject(invalid)
    await expect(router.call('research.create', { productId, question: 'q'.repeat(1001) })).rejects.toMatchObject(invalid)
    await expect(router.call('research.update', { ...ref, version: 1, changes: { question: 'q'.repeat(1001) } })).rejects.toMatchObject(invalid)
    for (const key of ['audience', 'geography', 'language', 'period', 'pendingDecision'] as const) {
      await expect(router.call('research.create', { productId, question, [key]: 'x'.repeat(501) }), key).rejects.toMatchObject(invalid)
      await expect(router.call('research.update', { ...ref, version: 1, changes: { [key]: 'x'.repeat(501) } }), key).rejects.toMatchObject(invalid)
    }
    await expect(router.call('research.update', { ...ref, version: 1, changes: { hypothesis: Array.from({ length: 61 }, (_, n) => `${n} ${'a'.repeat(100)}`).join('\n') } })).rejects.toMatchObject(invalid)
    const longest = await router.call('research.update', { ...ref, version: 1, changes: { question: 'q'.repeat(1000), audience: 'x'.repeat(500) } })
    expect([longest.question.length, longest.audience.length]).toEqual([1000, 500])
    // A study saved before the bounds existed can still be edited: text that did not change is not measured again.
    world.core.db.prepare("INSERT INTO research_studies (id, product_id, audience, created_at, updated_at) VALUES ('old', ?, ?, 'then', 'then')").run(productId, 'y'.repeat(900))
    world.core.db.prepare("INSERT INTO research_questions VALUES ('old', 1, ?, 'then')").run('z'.repeat(1500))
    const old = { productId, studyId: 'old' }
    const kept = await router.call('research.update', { ...old, version: 1, changes: { question: 'z'.repeat(1500), audience: 'y'.repeat(900), period: '2025' } })
    await expect(router.call('research.update', { ...old, version: 1, changes: { audience: 'y'.repeat(901) } })).rejects.toMatchObject(invalid)
    expect(kept).toMatchObject({ period: '2025', version: 1 })
  })

  it('rejects overlong assumptions before two distinct choices can collapse into one stance', async () => {
    const prefix = 'A'.repeat(240)
    const hypothesis = prefix + ' cleanup\n' + prefix + ' setup'
    const { router } = world.core
    await expect(router.call('research.create', { productId: world.product.id, question, hypothesis }))
      .rejects.toMatchObject({ code: 'invalid_input' })
    const ref = await create()
    await expect(router.call('research.update', { ...ref, version: 1, changes: { hypothesis } }))
      .rejects.toMatchObject({ code: 'invalid_input' })
    expect((await router.call('research.get', ref)).hypothesis).toBe('')
  })

  it('does not update the time or emit change events for a no-op edit', async () => {
    const ref = await create()
    const before = await world.core.router.call('research.get', ref)
    world.clock.advance(1000)
    const listener = vi.fn()
    world.core.events.subscribe(listener)
    expect(await world.core.router.call('research.update', { ...ref, version: before.version,
      changes: { question: ' ' + before.question, stage: before.stage } })).toEqual(before)
    expect(listener).not.toHaveBeenCalled()
  })

  it('supports partial changes, explicit clears, ordered lists and immutable earlier wording, even within one tick', async () => {
    const { router, services } = world.core
    const ref = await create()
    await create()
    world.clock.advance(1000)
    const first = await router.call('research.update', { ...ref, version: 1, changes: context })
    expect(first).toMatchObject({ ...context, updatedAt: world.clock.now().toISOString() })
    const edit = (version: number, text: string) => router.call('research.update', { ...ref, version, changes: { question: text } })
    expect((await edit(1, 'What took the most time?')).summaryStale).toBe(false)
    services.research!.summaryReady(ref, 2)
    const cleared = await router.call('research.update', { ...ref, version: 2, changes: { audience: ' ', question: ' What took the most time? ' } })
    expect(cleared).toMatchObject({ ...context, audience: '', version: 2, summaryStale: false })
    expect((await edit(2, question)).summaryStale).toBe(true)
    await expect(edit(2, 'Stale edit')).rejects.toMatchObject({ code: 'invalid_state' })
    expect(() => services.research!.summaryReady(ref, 2)).toThrow(/earlier/)
    expect((await router.call('research.get', ref)).history.map((q) => [q.version, q.question])).toEqual([
      [3, question], [2, 'What took the most time?'], [1, question]
    ])
    services.research!.summaryReady(ref, 3)
    expect((await router.call('research.get', ref)).summaryStale).toBe(false)
    services.research!.repliesAdded(ref, 2)
    const list = await router.call('research.list', { productId: ref.productId })
    expect(list[0]).toMatchObject({ id: ref.studyId, newReplies: 2, summaryStale: true })
    expect(list[1]).toMatchObject({ newReplies: 0, summaryStale: false })
  })

  it('derives child ownership from the study and channel even when the login serves both products', async () => {
    const { router, services } = world.core
    const studies = services.research!
    const other = world.addProduct('VIVAA')
    const shared = world.addChannel({ productId: other.id, accountId: world.account.id })
    const ref = await create(other.id)
    const wrong = { ...ref, productId: world.product.id }
    expect(studies.requireChannel(ref, shared.id).id).toBe(shared.id)
    expect(() => studies.requireChannel(ref, world.channel.id)).toThrow(/Channel not found/)
    expect(await router.call('research.list', { productId: wrong.productId })).toEqual([])
    const missing = { code: 'not_found' }
    await expect(router.call('research.get', wrong)).rejects.toMatchObject(missing)
    await expect(router.call('research.update', { ...wrong, version: 1, changes: { question: 'Another question' } })).rejects.toMatchObject(missing)
    await expect(router.call('research.setPaused', { ...wrong, paused: true })).rejects.toMatchObject(missing)
    expect(() => studies.repliesAdded(wrong, 3)).toThrow(/Study not found/)
    expect(() => studies.summaryReady(wrong, 1)).toThrow(/Study not found/)
    const work = vi.fn()
    expect(() => studies.startJob(wrong, work)).toThrow(/Study not found/)
    expect(work).not.toHaveBeenCalled()
    expect(studies.get(ref)).toMatchObject({ question, paused: false, newReplies: 0, summaryVersion: null })
  })

  it('checks the live pause at dispatch for pending and newly requested jobs while other studies remain usable', async () => {
    const { services, router } = world.core
    const studies = services.research!
    const ref = await create()
    const other = await create()
    const work = vi.fn((study) => study.question)
    const queued = () => studies.startJob(ref, work)
    await router.call('research.setPaused', { ...ref, paused: true })
    expect(() => queued()).toThrow(/Resume/)
    expect(() => studies.startJob(ref, work)).toThrow(/Resume/)
    expect(work).not.toHaveBeenCalled()
    expect(studies.startJob(other, work)).toBe(question)
    await router.call('research.setPaused', { ...ref, paused: false })
    expect(queued()).toBe(question)
    services.desk = { acceptsNewWork: () => false, isActiveComputer: () => true }
    expect(() => queued()).toThrow(/computer/)
    expect(work).toHaveBeenCalledTimes(2)
  })

  it('shows only linked schedules, rechecks product, study and time and clears the send through Review', async () => {
    const { services, router } = world.core
    const studies = services.research!
    const ref = await create()
    const unrelated = await create()
    const other = await create(world.addProduct('VIVAA').id)
    world.addChannel({ productId: other.productId, accountId: world.account.id })
    const at = new Date(world.clock.now().getTime() + 3600000).toISOString()
    const schedule = async (title: string) => {
      const { opportunity } = await router.call('publications.create', { channelId: world.channel.id, draft: { title, text: 'Test body' } })
      const id = opportunity.id
      await router.call('publications.schedule', { id, at })
      await router.call('opportunities.approve', { id })
      return id
    }
    const id = await schedule('Question')
    const unlinked = await schedule('Unrelated')
    expect(() => studies.linkPost(other, id)).toThrow(/Channel not found/)
    studies.linkPost(ref, id)
    const paused = await router.call('research.setPaused', { ...ref, paused: true })
    expect(paused.scheduledPosts).toEqual([{ opportunityId: id, target: world.channel.target, account: world.account.label, state: 'ready', scheduledAt: at }])
    expect(studies.get(other).scheduledPosts).toEqual([])
    const request = { ...ref, opportunityId: id, scheduledAt: at }
    for (const mismatch of [other, unrelated, { productId: other.productId }, { opportunityId: unlinked }, { scheduledAt: 'outdated' }]) {
      await expect(router.call('research.cancelScheduled', { ...request, ...mismatch })).rejects.toBeDefined()
    }
    expect(world.opportunity(id).scheduledAt).toBe(at)
    // A study with a post still scheduled is not deleted: the post would be left to go out without its study.
    await expect(router.call('research.delete', ref)).rejects.toMatchObject({ code: 'invalid_state', message: 'Cancel the scheduled posts of this study first, then delete it.' })
    expect(studies.get(ref).scheduledPosts).toHaveLength(1)
    const call = vi.spyOn(router, 'call')
    expect((await router.call('research.cancelScheduled', request)).scheduledPosts).toEqual([])
    expect(call).toHaveBeenCalledWith('publications.schedule', { id, at: null })
    expect(world.opportunity(id)).toMatchObject({ state: 'ready', scheduledAt: null })
    expect(world.opportunity(unlinked).scheduledAt).toBe(at)
    expect(world.connector.published).toHaveLength(0)
    // Once nothing is scheduled the study goes, and the post it had made stays the owner's ordinary post.
    await router.call('research.delete', ref)
    await expect(router.call('research.get', ref)).rejects.toMatchObject({ code: 'not_found' })
    expect(world.opportunity(id)).toMatchObject({ state: 'ready', scheduledAt: null })
  })
})
