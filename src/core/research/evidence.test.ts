// Research evidence (I-3): what is kept, the owner's curation, sources that can no longer be verified, and every path that could keep or show a
// stranger's full words or personal data (REQ-019 criteria 4 to 7, REQ-021 criterion 6, DEC-065, DEC-066).

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StudyRef } from '../../shared/research'
import type { Channel } from '../../shared/types'
import { MIGRATIONS } from '../db/migrations'
import { EngineRegistry } from '../engines'
import { FindingStore } from '../pipeline/findings'
import type { Ingestor } from '../pipeline/ingest'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import { AiError, type RemoteDiscussion } from '../ports'
import { FakeEngine, makeTestCore } from '../testing/fakes'
import type { ResearchEvidence } from './evidence'
import { ResearchRead } from './intake'

// Random UUIDs can contain e.g. "555". Exclude only those identifiers from the privacy assertions.
const withoutIds = (text: string) => text.replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/g, '')
const PII = /Liam|Emma|305|555|jane|@|2019|Ocean Drive/

const story = (over: Record<string, unknown> = {}) => ({
  url: 'https://www.reddit.com/r/Miami/comments/1abc2/party/?utm_source=share', origin: 'community', channel: 'r/Miami', title: "Liam's 5th birthday",
  publishedAt: '2024-03-16T10:00:00Z', summary: 'A parent hired a clown for their son Liam (born 03/15/2019) and paid for cleanup.',
  relevance: 'Paid for cleanup', situation: 'Home party', difficulty: 'Cleanup', action: 'Hired a cleaner', outcome: 'Would pay again', spending: 'Paid $150',
  quote: 'best $150 I spent, email jane@example.com',
  ...(over.origin === 'web_search' ? { source: ResearchRead.seal('We got somebody to tidy up after the celebration and it cost us some money.') } : {}), ...over
})

describe('research evidence (I-3)', () => {
  let world: World
  let evidence: ResearchEvidence
  let ref: StudyRef
  beforeEach(async () => {
    world = makeWorld()
    evidence = world.core.services.researchEvidence!
    const { id } = await world.core.router.call('research.create', { productId: world.product.id, question: 'What did families pay for?' })
    ref = { productId: world.product.id, studyId: id }
  })
  afterEach(() => closeWorld(world))

  const stored = (table: string): string => JSON.stringify(world.core.db.prepare(`SELECT * FROM ${table}`).all())
  const everything = (): string => ['research_evidence', 'research_corrections', 'research_conclusions', 'log_events', 'discussions', 'comments'].map(stored).join('\n')

  it('keeps only the minimal scrubbed record, includes it by default and offers no way in from a screen', async () => {
    const body = `My son Liam turned 5 on 03/15/2019. ${'We did everything ourselves and it was exhausting. '.repeat(30)}Call 305-555-1234.`
    const result = evidence.intake(ref, [
      { ...story(), body, text: body, comments: [{ body }], source: ResearchRead.seal(body), names: ['Emma'] },
      story({ url: 'https://example.com/blog/party', origin: 'web_search', channel: '', publishedAt: null, summary: 'The family found doing all the work themselves tiring.', source: ResearchRead.seal(body) }),
      story({ url: 'https://example.com/copy', summary: body.slice(0, 480), source: ResearchRead.seal(body) }),
      story({ url: 'mailto:jane@example.com' }),
      'not a source'
    ])
    expect(result).toMatchObject({ added: [expect.any(String), expect.any(String)], updated: [], unchanged: [], refused: [expect.stringMatching(/copies/), expect.stringMatching(/address/), expect.stringMatching(/record/)] })
    const { items, conclusions } = await world.core.router.call('research.evidence', ref)
    expect(conclusions).toEqual([])
    expect(items).toHaveLength(2)
    const found = items.find((item) => item.origin === 'community')!
    expect(found).toMatchObject({
      url: 'https://reddit.com/comments/1abc2', channel: 'r/Miami', publishedAt: '2024-03-16T10:00:00.000Z', region: '',
      summary: 'A parent hired a clown for their son [name] (born [date]) and paid for cleanup.', title: "[name]'s 5th birthday", quote: 'best $150 I spent, email [contact]',
      included: true, source: 'verifiable', counts: true, corrected: [], unverifiableAt: null
    })
    expect(items.find((item) => item.origin === 'web_search')).toMatchObject({ publishedAt: null, region: '', channel: '' })
    for (const item of items) expect(item.summary.length).toBeLessThanOrEqual(500)
    expect(withoutIds(everything())).not.toMatch(PII)
    expect(everything()).not.toContain('exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did everything ourselves and it was exhausting. We did')
    expect(stored('log_events')).toMatch(/3 source\(s\) were not kept/)
    for (const route of ['research.evidence.intake', 'research.intake', 'research.evidence.setSourceState', 'research.conclusions.record', 'research.threads.register']) expect(world.core.router.has(route)).toBe(false)
  })

  it('refuses a full text at the database itself, whoever writes', () => {
    const insert = (summary: string, quote = '') => world.core.db.prepare(
      "INSERT INTO research_evidence (id, study_id, address, url, origin, summary, quote, first_seen_at, last_seen_at, updated_at) VALUES ('x', ?, 'https://a.test/x', 'https://a.test/x', 'web_search', ?, ?, 't', 't', 't')"
    ).run(ref.studyId, summary, quote)
    expect(() => insert('s'.repeat(501))).toThrow(/CHECK/)
    expect(() => insert('ok', 'q'.repeat(201))).toThrow(/CHECK/)
    expect(() => insert('')).toThrow(/CHECK/)
    const columns = (world.core.db.pragma('table_info(research_evidence)') as { name: string }[]).map((c) => c.name)
    expect(columns.filter((name) => /body|text|html|raw|content|author/.test(name))).toEqual([])
  })

  it('keeps one record per canonical address, and a repeated search keeps exclusions, corrections and what is already known', async () => {
    const { router } = world.core
    const [id] = evidence.intake(ref, [story(), story({ url: 'https://example.com/other', origin: 'web_search' })]).added
    const one = { ...ref, evidenceId: id! }
    world.core.services.research!.summaryReady(ref, 1)

    expect(await router.call('research.evidence.setIncluded', { ...one, included: false })).toMatchObject({ included: false, counts: false })
    expect((await router.call('research.get', ref)).summaryStale).toBe(true)
    const corrected = await router.call('research.evidence.correct', { ...one, changes: { summary: 'The parent, Emma (emma@example.com), paid a cleaner after her son Liam\'s party.', spending: 'Paid $200', region: 'Miami' } })
    expect(corrected).toMatchObject({ summary: 'The parent, Emma ([contact]), paid a cleaner after her son [name]\'s party.', spending: 'Paid $200', region: 'Miami', corrected: ['summary', 'region', 'spending'], included: false })

    // The same publication under other addresses, extracted again with other words, a later date missing and no region.
    world.clock.advance(60_000)
    const again = evidence.intake(ref, [
      story({ url: 'https://old.reddit.com/r/miami/comments/1ABC2/another_title/#c', summary: 'A different summary by the AI.', spending: 'Paid about $100', outcome: 'Mixed', publishedAt: null, origin: 'web_search' }),
      story({ url: 'https://redd.it/1abc2', summary: 'A third summary.', spending: 'Unknown', outcome: 'Mixed' }),
      story({ url: 'https://example.com/other/?utm_source=x', origin: 'web_search' })
    ])
    expect(again).toMatchObject({ added: [], updated: [id, id], unchanged: [expect.any(String)], refused: [] })
    const { items } = await router.call('research.evidence', ref)
    expect(items).toHaveLength(2)
    const kept = items.find((item) => item.id === id)!
    expect(kept).toMatchObject({
      included: false, counts: false, origin: 'community', publishedAt: '2024-03-16T10:00:00.000Z',
      summary: 'The parent, Emma ([contact]), paid a cleaner after her son [name]\'s party.', spending: 'Paid $200', region: 'Miami', outcome: 'Mixed',
      corrected: ['summary', 'region', 'spending'], lastSeenAt: world.clock.now().toISOString()
    })
    expect(evidence.conclusionEvidence(ref).map((item) => item.id)).not.toContain(id)

    // Restoring and taking a correction back are explicit and exact.
    expect(await router.call('research.evidence.setIncluded', { ...one, included: true })).toMatchObject({ included: true, counts: true, spending: 'Paid $200' })
    expect(await router.call('research.evidence.correct', { ...one, changes: { summary: null, spending: null } })).toMatchObject({ summary: 'A third summary.', spending: 'Unknown', region: 'Miami', corrected: ['region'] })
    expect(await router.call('research.evidence.correct', { ...one, changes: { region: '' } })).toMatchObject({ region: '', corrected: ['region'] })
    expect(withoutIds(everything())).not.toMatch(PII)
    await expect(router.call('research.evidence.correct', { ...one, changes: { summary: ' ' } })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(router.call('research.evidence.correct', { ...one, changes: { url: 'https://evil.test' } as never })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(router.call('research.evidence.setIncluded', { ...one, included: 'no' as never })).rejects.toMatchObject({ code: 'invalid_input' })
  })

  it('keeps a deleted original visible and marked, out of later conclusions, and leaves earlier conclusions as they were', async () => {
    const { router } = world.core
    const [first, second] = evidence.intake(ref, [story(), story({ url: 'https://example.com/other', origin: 'web_search', summary: 'A family rented a hall.', quote: '' })]).added as [string, string]
    const before = evidence.recordConclusion(ref, { questionVersion: 1, text: 'Families pay for cleanup. The mother of a boy named Liam (305-555-1234) said so.', evidenceIds: [first, second, first] })
    expect(before).toMatchObject({ questionVersion: 1, text: 'Families pay for cleanup. The mother of a boy named [name] ([contact]) said so.' })
    expect(before.evidence.map((e) => e.evidenceId)).toEqual([first, second])

    world.clock.advance(1000)
    expect(evidence.setSourceState({ ...ref, evidenceId: first }, 'unverifiable')).toMatchObject({ source: 'unverifiable', unverifiableAt: world.clock.now().toISOString(), included: true, counts: false })
    await router.call('research.evidence.correct', { ...ref, evidenceId: second, changes: { summary: 'Corrected later.' } })

    const view = await router.call('research.evidence', ref)
    expect(view.items.map((item) => [item.id, item.source, item.counts])).toEqual(expect.arrayContaining([[first, 'unverifiable', false], [second, 'verifiable', true]]))
    expect(view.conclusions).toEqual([before])
    expect(evidence.conclusionEvidence(ref).map((item) => item.id)).toEqual([second])
    expect(() => evidence.recordConclusion(ref, { questionVersion: 1, text: 'Again.', evidenceIds: [first] })).toThrow(/can still be opened/)
    // The owner's restore does not make a deleted original count, and a repeated search does not either.
    await router.call('research.evidence.setIncluded', { ...ref, evidenceId: first, included: false })
    expect(await router.call('research.evidence.setIncluded', { ...ref, evidenceId: first, included: true })).toMatchObject({ source: 'unverifiable', counts: false })
    evidence.intake(ref, [story({ summary: 'Read from a cache.' })])
    expect(evidence.list(ref).find((item) => item.id === first)).toMatchObject({ source: 'unverifiable', counts: false })

    const later = evidence.recordConclusion(ref, { questionVersion: 1, text: 'Only the hall rental is left.', evidenceIds: [second] })
    expect(evidence.conclusions(ref)).toEqual([later, before])
    expect(later.evidence).toEqual([expect.objectContaining({ evidenceId: second, summary: 'Corrected later.' })])
    expect(() => world.core.db.prepare("UPDATE research_conclusions SET text = 'rewritten'").run()).toThrow(/never rewritten/)
    expect(() => evidence.recordConclusion(ref, { questionVersion: 9, text: 'x', evidenceIds: [] })).toThrow(/never had/)
    // Read again by a collector: it can support conclusions once more, and the old ones still do not move.
    expect(evidence.setSourceState({ ...ref, evidenceId: first }, 'verifiable')).toMatchObject({ source: 'verifiable', unverifiableAt: null, counts: true })
    expect(evidence.conclusions(ref)).toEqual([later, before])
  })

  it('removes names recognized on re-search from retained owner corrections and all extracted fields', async () => {
    const item = story({ url: 'https://forum.test/t/childrens-celebration', origin: 'web_search', summary: 'The family wanted a celebration.' })
    const [id] = evidence.intake(ref, [item]).added
    const one = { ...ref, evidenceId: id! }
    await world.core.router.call('research.evidence.correct', { ...one, changes: { summary: 'Toby asked for a separate play area', action: 'Toby helped plan it.' } })
    evidence.intake(ref, [{ ...item, source: ResearchRead.seal('Our newborn son Toby was there and we needed a playground.'), names: ['Toby'] }])
    expect(evidence.list(ref)[0]).toMatchObject({ summary: '[name] asked for a separate play area', action: '[name] helped plan it.', corrected: ['summary', 'action'] })
    expect(everything()).not.toContain('Toby')

    const corrected = await world.core.router.call('research.evidence.correct', { ...one, changes: { summary: 'My 5yo son Liam liked this.', action: 'Liam tried this.' } })
    expect(corrected).toMatchObject({ summary: 'My 5yo son [name] liked this.', action: '[name] tried this.' })
    evidence.recordConclusion(ref, { questionVersion: 1, text: 'The parent reported that her 5-year-old daughter Emma enjoyed it.', evidenceIds: [id!] })
    expect(everything()).not.toMatch(/Liam|Toby|Emma/)
  })

  it('keeps only the owner-corrected bounded quote through repeated collection', async () => {
    const item = story({ quote: 'staff would clean up', origin: 'reply' })
    const [id] = evidence.intake(ref, [item]).added
    const one = { ...ref, evidenceId: id! }
    const changed = await world.core.router.call('research.evidence.correct', { ...one, changes: { quote: 'we could save time' } })
    expect(changed.quote).toBe('we could save time')
    evidence.intake(ref, [{ ...item, quote: 'the staff cleans up' }])
    expect(stored('research_evidence')).not.toMatch(/staff would clean up|staff cleans up/)
    expect(stored('research_corrections')).toContain('we could save time')
    expect(evidence.list(ref)[0]!.quote).toBe('we could save time')
    expect((await world.core.router.call('research.evidence.correct', { ...one, changes: { quote: null } })).quote).toBe('')
  })

  it('isolates evidence by product even when one login serves both, and takes nothing for a paused study', async () => {
    const { router, services } = world.core
    const other = world.addProduct('Natal Mystic')
    const shared = world.addChannel({ productId: other.id, accountId: world.account.id })
    const [id] = evidence.intake(ref, [story({ channelId: world.channel.id })]).added
    const theirs = await router.call('research.create', { productId: other.id, question: 'Another product' })
    const otherRef = { productId: other.id, studyId: theirs.id }
    expect((await router.call('research.evidence', otherRef)).items).toEqual([])
    const missing = { code: 'not_found' }
    await expect(router.call('research.evidence', { ...ref, productId: other.id })).rejects.toMatchObject(missing)
    await expect(router.call('research.evidence.setIncluded', { ...otherRef, evidenceId: id!, included: false })).rejects.toMatchObject(missing)
    await expect(router.call('research.evidence.correct', { ...otherRef, evidenceId: id!, changes: { summary: 'x' } })).rejects.toMatchObject(missing)
    expect(() => evidence.setSourceState({ ...otherRef, evidenceId: id! }, 'unverifiable')).toThrow(/not found/)
    expect(() => evidence.recordConclusion(otherRef, { questionVersion: 1, text: 'x', evidenceIds: [id!] })).toThrow(/included sources/)
    // A channel of the other product is not linked, and the whole batch is left out.
    expect(() => evidence.intake(ref, [story({ url: 'https://example.com/a' }), story({ url: 'https://example.com/b', channelId: shared.id })])).toThrow(/Channel not found/)
    expect(evidence.list(ref)).toHaveLength(1)
    expect(() => evidence.registerThread(ref, { channelId: shared.id, externalId: 't3_x' })).toThrow(/Channel not found/)
    // The same address is a record of its own in each study.
    expect(evidence.intake(otherRef, [story()]).added).toHaveLength(1)

    await router.call('research.setPaused', { ...ref, paused: true })
    const work = vi.fn(() => evidence.intake(ref, [story({ url: 'https://example.com/new' })]))
    expect(() => services.research!.startJob(ref, work)).toThrow(/Resume/)
    expect(work).not.toHaveBeenCalled()
    world.core.db.prepare('DELETE FROM products WHERE id = ?').run(world.product.id)
    for (const table of ['research_evidence', 'research_corrections', 'research_threads']) expect(world.core.db.prepare(`SELECT count(*) AS n FROM ${table} e`).get()).toEqual({ n: table === 'research_evidence' ? 1 : 0 })
  })

  it('scrubs every line research writes to the log and every failure it reports', () => {
    const source = 'https://www.reddit.com/r/Miami/comments/1abc2/party/'
    evidence.log('error', `Could not read ${source}: "my son Liam, call 305-555-1234, mail jane@example.com, 77 Ocean Drive" ${'x'.repeat(900)}`, [source], world.channel.id)
    const [line] = world.core.log.list(1)
    expect(line).toMatchObject({ level: 'error', source: 'research', channelId: world.channel.id })
    expect(line!.message).toContain(`Could not read ${source}: "my son [name], call [contact], mail [contact], [address]"`)
    expect(line!.message.length).toBeLessThanOrEqual(400)
    expect(evidence.failure(new Error('The page said: my daughter Emma, born 03/15/2019'))).toBe('Research work could not finish. Try again when the source and AI engine are available.')
    expect(withoutIds(stored('log_events'))).not.toMatch(PII)
  })

  it('masks identified historical child names and preserves the frozen count membership and audit', async () => {
    const url = 'https://forum.test/venue'
    const [id] = evidence.intake(ref, [story({ url, summary: 'Toby chose a venue', title: '', quote: '', origin: 'web_search' })]).added
    const analysis = await world.core.router.call('research.analysis', ref)
    const prior = evidence.recordConclusion(ref, { questionVersion: 1, text: 'Toby chose venue', evidenceIds: [id!], analysis: analysis.current })
    // A legacy log line could have been kept before diagnostics began suppression.
    world.core.db.prepare("INSERT INTO log_events (ts, level, source, message) VALUES ('then','warn','research','Extraction failed: Toby chose venue')").run()
    // A later reader identifies Toby as a child. Both legacy and structured copies need masking.
    world.clock.advance(60_000)
    const newRead = story({ url, summary: 'A child selected a venue.', title: '', quote: '', origin: 'web_search',
      source: ResearchRead.seal('Our son Toby told us where he wanted the celebration.'), names: ['Toby'] })
    evidence.intake(ref, [newRead])
    const historic = evidence.conclusions(ref)[0]!
    const after = (await world.core.router.call('research.analysis', ref)).snapshots[0]!
    expect(historic).toMatchObject({ id: prior.id, createdAt: prior.createdAt, text: '[name] chose venue',
      privacyRedaction: { reason: 'privacy', fields: expect.arrayContaining(['summary', 'text']) } })
    expect(after.result.sample).toEqual(analysis.current.sample)
    expect(after.result.stories[0]?.evidence.url).toBe(url)
    expect(after.result.stories[0]?.stances).toEqual(analysis.current.stories[0]?.stances)
    expect(JSON.stringify(historic) + JSON.stringify(after) + stored('research_conclusions') + stored('research_evidence') + stored('log_events')).not.toContain('Toby')
    const audited = stored('research_conclusions')
    evidence.intake(ref, [newRead])
    expect(stored('research_conclusions')).toBe(audited)
    expect(() => world.core.db.prepare("UPDATE research_conclusions SET text = 'rewritten'").run()).toThrow(/never rewritten/)
  })

  it('retires old aliases once and scrubs each past row without reinstating their curations', () => {
    const [first, second] = evidence.intake(ref, [
      story({ url: 'https://reddit.com/comments/abc/_/c1', summary: 'Toby chose a venue', title: '' }),
      story({ url: 'https://reddit.com/comments/abc/_/c2', summary: 'Toby contacted a planner', title: '' })
    ]).added as [string, string]
    evidence.correct({ ...ref, evidenceId: second }, { action: 'Toby retained staff', region: 'Miami' })
    evidence.setIncluded({ ...ref, evidenceId: second }, false)
    evidence.mergeReplyAliases(ref, first, [second])
    expect(evidence.list(ref).find((row) => row.id === first)).toMatchObject({ included: false, action: 'Toby retained staff', region: 'Miami' })
    evidence.setIncluded({ ...ref, evidenceId: first }, true)
    evidence.correct({ ...ref, evidenceId: first }, { action: null, region: null })
    evidence.mergeReplyAliases(ref, first, [second])
    evidence.scrubRetainedAliases(ref, [first], ['Toby'])
    expect(evidence.list(ref).find((row) => row.id === first)).toMatchObject({ included: true, action: 'Hired a cleaner', region: '' })
    expect(stored('research_evidence') + stored('research_corrections') + stored('research_retired_reviews')).not.toContain('Toby')
    expect(evidence.list(ref).find((row) => row.id === second)).toMatchObject({ counts: false })
  })

  describe('a thread that belongs to a study, in the generic reader', () => {
    const body = `My son Liam turned 5 on 03/15/2019 and we did it all at home. ${'It took the whole weekend to clean up after twenty kids. '.repeat(12)}Call 305-555-1234.`
    const thread = (externalId: string, over: Partial<RemoteDiscussion> = {}): RemoteDiscussion => ({
      externalId, url: `https://fake.test/r/test/comments/${externalId}`, title: 'How did you handle cleanup after a party?', author: world.account.identity ?? '', body: 'Our own question, kept whole. '.repeat(20),
      postedAt: world.clock.now().toISOString(),
      comments: [
        { externalId: `${externalId}_a`, parentExternalId: externalId, author: 'party_mom', body, url: `https://fake.test/c/${externalId}_a`, postedAt: world.clock.now().toISOString() },
        { externalId: `${externalId}_own`, parentExternalId: `${externalId}_a`, author: world.account.identity ?? '', body: `Thanks! ${'Our own reply stays whole. '.repeat(20)}`, url: `https://fake.test/c/${externalId}_own`, postedAt: world.clock.now().toISOString() }
      ],
      ...over
    })
    const ingestor = (): Ingestor => (world.core.services.monitor as unknown as { ingestor: Ingestor }).ingestor
    const rows = (channel: Channel) => ({
      discussions: world.core.db.prepare('SELECT external_id, url, title, author, body, posted_at FROM discussions WHERE channel_id = ? ORDER BY external_id').all(channel.id),
      comments: world.core.db.prepare('SELECT external_id, parent_external_id, author, body, url, posted_at, is_own, content_hash FROM comments WHERE channel_id = ? ORDER BY external_id').all(channel.id) as { external_id: string; body: string; content_hash: string; is_own: number; author: string }[]
    })

    it('omits third parties\' words on every generic write path, and keeps our own words, the ids and the edit marks whole', () => {
      const channel = world.refresh()
      const account = world.core.repos.account(channel.accountId)
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt1', url: 'https://fake.test/r/test/comments/rt1' })
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt1' })
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt2' })
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt3' })
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt4' })

      const first = ingestor().ingest(channel, account, [thread('rt1')])
      expect(first).toMatchObject({ discussions: 1, comments: 2, newComments: 2 })
      let kept = rows(channel)
      const stranger = kept.comments.find((c) => c.external_id === 'rt1_a')!
      expect(stranger).toMatchObject({ author: 'party_mom', is_own: 0, body: '[source text omitted]' })
      expect(kept.comments.find((c) => c.external_id === 'rt1_own')).toMatchObject({ is_own: 1, body: `Thanks! ${'Our own reply stays whole. '.repeat(20)}` })
      expect(kept.discussions).toEqual([expect.objectContaining({ external_id: 'rt1', title: 'How did you handle cleanup after a party?', body: 'Our own question, kept whole. '.repeat(20) })])

      // Read again unchanged: nothing is new or changed. The content hash still detects an edit to the omitted text.
      expect(ingestor().ingest(channel, account, [thread('rt1')])).toMatchObject({ newComments: 0, changedComments: 0 })
      const edited = thread('rt1')
      edited.comments[0]!.body = `${body} PS: Emma says hi, mail jane@example.com`
      expect(ingestor().refreshThread(channel, account, edited)).toMatchObject({ newComments: 0, changedComments: 1 })
      kept = rows(channel)
      expect(kept.comments.find((c) => c.external_id === 'rt1_a')!.content_hash).not.toBe(stranger.content_hash)
      expect(kept.comments.find((c) => c.external_id === 'rt1_a')!.body).toBe(stranger.body)

      // A stranger's post in a study's thread, the inbox and a post the triage found: the same rule.
      ingestor().ingest(channel, account, [thread('rt2', { author: 'party_dad', title: "Emma's party at 77 Ocean Drive", body })])
      ingestor().ingestInbox(channel, account, [{ kind: 'reply_to_me', discussionExternalId: 'rt3', discussionUrl: 'https://fake.test/r/test/comments/rt3', discussionTitle: "Liam's party", comment: thread('rt3').comments[0]! }], { baseline: false, threads: new Map([['rt3', thread('rt3', { author: 'party_dad', body })]]) })
      const triaged = ingestor().ingestTriagedPost(channel, account, thread('rt4', { author: 'party_dad', title: "Emma's party", body }), 'The mother of a boy named Liam asks, call 305-555-1234')
      expect(triaged.opportunity?.reason).toBe('AI found it relevant: [source text omitted]')
      kept = rows(channel)
      expect(kept.discussions.map((d) => (d as { external_id: string }).external_id)).toEqual(['rt1', 'rt2', 'rt3', 'rt4'])
      expect(kept.comments.filter((c) => !c.is_own)).toHaveLength(4)
      for (const row of [...kept.discussions.slice(1) as { body: string }[], ...kept.comments.filter((c) => !c.is_own)]) expect(row.body.length).toBeLessThanOrEqual(200)
      expect(withoutIds(JSON.stringify(kept.comments.filter((c) => !c.is_own)) + JSON.stringify(kept.discussions) + stored('log_events') + stored('opportunities'))).not.toMatch(PII)
      expect(() => evidence.registerThread({ ...ref }, { channelId: channel.id, externalId: '' })).toThrow()
    })

    it('protects Reddit fullnames and Feed URL forms and scopes own identities to the platform', () => {
      const account = world.account
      world.core.db.prepare("UPDATE accounts SET platform = 'reddit' WHERE id = ?").run(account.id)
      const reddit = world.addChannel({ platform: 'reddit', accountId: account.id })
      const collision = world.addAccount({ identity: 'visitor' })
      world.core.db.prepare("UPDATE accounts SET platform = 'instagram' WHERE id = ?").run(collision.id)
      world.addChannel({ platform: 'instagram', accountId: collision.id })
      const url = 'https://www.reddit.com/r/test/comments/abc/title/'
      const remote = thread('t3_abc', { url, author: 'u/visitor', title: 'My son Liam', body })
      remote.comments[0] = { ...remote.comments[0]!, externalId: 't1_c1', url: 'https://reddit.com/comments/abc/_/c1', author: 'visitor' }
      evidence.registerThread(ref, { channelId: reddit.id, externalId: 't3_abc', url })
      expect(evidence.guardsThread(reddit.id, url)).toBe(true)
      expect(new FindingStore(world.core).addWatched(world.product.id, reddit.id, { url } as never, false)).toBe(false)
      ingestor().ingest(reddit, world.core.repos.account(account.id), [remote])
      expect(rows(reddit).discussions).toEqual([expect.objectContaining({ body: '[source text omitted]', title: '[source text omitted]' })])
      expect(rows(reddit).comments[0]).toMatchObject({ is_own: 0, body: '[source text omitted]' })
    })

    it('observes own and explicitly deleted sources in a normal monitoring read', () => {
      world.core.db.prepare("UPDATE accounts SET platform = 'reddit' WHERE id = ?").run(world.account.id)
      const channel = world.addChannel({ platform: 'reddit', accountId: world.account.id })
      const url = 'https://reddit.com/comments/abc'
      const ownCommentUrl = `${url}/_/c1`
      const removedCommentUrl = `${url}/_/c2`
      const ids = evidence.intake(ref, [story({ url }), story({ url: ownCommentUrl }), story({ url: removedCommentUrl })]).added
      const remote = thread('t3_abc', { url, author: world.account.identity!, removedCommentIds: ['t1_c2'] })
      remote.comments = [{ ...remote.comments[0]!, externalId: 't1_c1', url: ownCommentUrl, author: world.account.identity! }]
      ingestor().ingest(channel, world.core.repos.account(world.account.id), [remote])
      expect(evidence.list(ref).filter((e) => ids.includes(e.id)).map((e) => e.counts)).toEqual([false, false, false])
      expect(evidence.knownOwn(world.product.id, ownCommentUrl)).toBe(true)
      expect(evidence.knownRemoved(world.product.id, removedCommentUrl)).toBe(true)
    })

    it('stores every other thread exactly as it was read, before and after a study names a different one', () => {
      const channel = world.refresh()
      const account = world.core.repos.account(channel.accountId)
      const ordinary = thread('plain', { author: 'party_dad', title: "Emma's party", body })
      const expected = {
        discussions: [{ external_id: 'plain', url: ordinary.url, title: ordinary.title, author: 'party_dad', body, posted_at: ordinary.postedAt }],
        comments: ordinary.comments.map((c) => expect.objectContaining({ external_id: c.externalId, parent_external_id: c.parentExternalId, author: c.author, body: c.body, url: c.url, posted_at: c.postedAt }))
      }
      ingestor().ingest(channel, account, [structuredClone(ordinary)])
      expect(rows(channel)).toEqual(expected)
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'another' })
      ingestor().refreshThread(channel, account, structuredClone(ordinary))
      expect(rows(channel)).toEqual(expected)
    })

    it('a thread may be protected by several studies, and nothing read for research enters the generic reader', async () => {
      const channel = world.refresh()
      const account = world.core.repos.account(channel.accountId)
      evidence.registerThread(ref, { channelId: channel.id, externalId: 'rt1' })
      const second = await world.core.router.call('research.create', { productId: world.product.id, question: 'Second study' })
      evidence.registerThread({ productId: world.product.id, studyId: second.id }, { channelId: channel.id, externalId: 'rt1' })
      expect(world.core.db.prepare('SELECT count(*) AS n FROM research_threads WHERE channel_id = ? AND external_id = ?').get(channel.id, 'rt1')).toEqual({ n: 2 })
      const read = ResearchRead.seal(thread('rr'))
      for (const attempt of [
        () => ingestor().ingest(channel, account, [read as never]),
        () => ingestor().ingest(channel, account, [{ ...thread('rr'), body: ResearchRead.seal(body) as never }]),
        () => ingestor().refreshThread(channel, account, read as never),
        () => ingestor().ingestInbox(channel, account, [read as never], { baseline: false }),
        () => ingestor().ingestInbox(channel, account, [], { baseline: false, threads: new Map([['rr', read as never]]) }),
        () => ingestor().ingestTriagedPost(channel, account, read as never, 'x')
      ]) expect(attempt).toThrow(/kept only as summaries/)
      expect(rows(channel)).toEqual({ discussions: [], comments: [] })
    })
  })
})

describe('AI work on research sources', () => {
  it('suppresses source text in research progress and failures; any other task is untouched', async () => {
    const { core } = makeTestCore()
    const leak = 'reading: my son Liam, call 305-555-1234'
    const engine = new FakeEngine()
    engine.run = async (task, options) => {
      options?.onProgress?.(leak)
      if (task.prompt === 'fail') throw new AiError('failed', `engine echoed ${leak}`)
      return 'answer about Liam'
    }
    const registry = new EngineRegistry([engine], core.settings, core.aiActivity)
    const tracked = registry.get('claude')!
    const heard: string[] = []
    const onProgress = (line: string): void => void heard.push(line)

    expect(await tracked.run({ label: 'research.extract', prompt: 'ok' }, { onProgress })).toBe('answer about Liam')
    await expect(tracked.run({ label: 'research.extract', prompt: 'fail' }, { onProgress })).rejects.toMatchObject({ name: 'AiError', kind: 'failed', message: 'The research AI task failed. Try again.' })
    expect(heard).toEqual([])
    expect(JSON.stringify(core.aiActivity.list())).not.toMatch(/Liam|555|reading:|engine echoed/)
    expect(core.aiActivity.list().map((run) => run.status).sort()).toEqual(['done', 'failed'])

    await expect(tracked.run({ label: 'drafts.write', prompt: 'fail' }, { onProgress })).rejects.toMatchObject({ message: `engine echoed ${leak}` })
    expect(heard.at(-1)).toBe(leak)
    await core.shutdown()
  })
})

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
