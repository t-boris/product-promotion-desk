import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { seedChannel } from '../../connectors/test-helpers'
import { RedditConnector } from '../../connectors/reddit/connector'
import type { LabelReviewInput, StudyRef } from '../../shared/research'
import { DEFAULT_RESEARCH_FILTERS, versionScopedStory, matchesNonInclusionFilters } from '../../shared/research-filters'
import { AiError } from '../ports'
import { makeTestCore, type TestCore } from '../testing/fakes'
import { MIGRATIONS } from '../db/migrations'
import { assumptionsFor } from './labels'

const fields = { situation: 'Family party', difficulty: 'Cleanup', action: '', outcome: '', spending: '' }

describe('traceable research analysis (I-6)', () => {
  let app: TestCore
  let ref: StudyRef
  const view = () => app.core.router.call('research.analysis', ref)
  const recalculate = (version = 1) => app.core.router.call('research.analysis.recalculate', { ...ref, version })
  const review = (evidenceId: string, input: LabelReviewInput) => app.core.router.call('research.analysis.review', { ...ref, evidenceId, input })
  const search = async () => {
    const { plan } = await app.core.router.call('research.search', ref)
    return app.core.router.call('research.search.run', { ...ref, version: 1, plan })
  }
  beforeEach(async () => {
    app = makeTestCore({ connectors: [new RedditConnector({ pacingMs: 0 })] })
    const seeded = seedChannel(app)
    const study = await app.core.router.call('research.create', {
      productId: seeded.productId, question: 'What did families buy?', geography: 'Miami',
      hypothesis: 'Parents pay to avoid cleanup\nFamilies need help finding venues'
    })
    ref = { productId: study.productId, studyId: study.id }
  })
  afterEach(async () => { await app.core.shutdown() })

  const ids = () => assumptionsFor(app.core, ref.studyId, 1).map((a) => a.id)
  const families = () => {
    const [cleanup, venue] = ids()
    return [
      { ...fields, url: 'https://reddit.com/r/Miami/comments/p1/package/', publishedAt: '2025-10-02', region: 'Miami',
        sourceText: 'We were in Miami and booked the whole birthday bundle because someone else would clean up afterwards. It was worth it.',
        summary: 'A family bought a party package for the cleanup.', relevance: 'Described purchase', action: 'Bought package',
        outcome: 'Cleanup handled', spending: 'Amount not disclosed', payment: 'paid', price: '', scenario: 'purchase', theme: 'Cleanup',
        stances: [{ assumptionId: cleanup, stance: 'for' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://reddit.com/r/Miami/comments/p1/package/c2/', region: null,
        sourceText: 'Instead of throwing a big event we took our own food to the park, did all the tidying, and had a great time for nothing.',
        summary: 'A second family simplified the celebration to a park picnic and spent $0.', relevance: 'An alternative', action: 'Simplified event',
        outcome: 'Handled cleanup themselves', spending: 'Free alternative', payment: 'free', price: '$0', scenario: 'alternative', theme: 'Cleanup',
        stances: [{ assumptionId: cleanup, stance: 'against' }, { assumptionId: venue, stance: 'unclear' }] },
      { ...fields, url: 'https://example.test/discussions/venue', region: 'Orlando',
        sourceText: 'I am trying to find a suitable place in Orlando but have not decided on any of the options yet.',
        summary: 'A third family looked for a venue without booking.', relevance: 'No confirmed purchase', difficulty: 'Venue',
        action: 'Searched for venues', outcome: 'No booking stated', payment: 'no_data', price: '', scenario: 'search', theme: 'Venue',
        stances: [{ assumptionId: venue, stance: 'for' }] }
    ]
  }

  it('labels at collection, distinguishes the three families without inferred prices, and uses exact membership for counts and themes', async () => {
    app.engine.on('research.search.web', JSON.stringify({ issue: 'login', finds: families() }))
    expect((await search()).results).toEqual([{ status: 'partial', issue: 'login', found: 3 }])
    const first = await view()
    const { sample, themes, stories } = first.current
    expect(sample.stories).toMatchObject({ evidenceIds: expect.any(Array), unconfirmed: 3 })
    expect(sample.stories.evidenceIds).toHaveLength(3)
    expect(sample.threads).toHaveLength(2) // two distinct stories in one Reddit thread
    expect(sample.messages).toHaveLength(1) // only the explicitly identified comment
    expect(sample.payment.paid.evidenceIds).toHaveLength(1)
    expect(sample.payment.free.evidenceIds).toHaveLength(1)
    expect(sample.payment.no_data.evidenceIds).toHaveLength(1)
    expect(sample.payment.willing.evidenceIds).toHaveLength(0)
    expect(sample.scenarios.purchase.evidenceIds).toHaveLength(1)
    expect(sample.scenarios.alternative.evidenceIds).toHaveLength(1)
    expect(sample.scenarios.search.evidenceIds).toHaveLength(1)
    expect(sample.unknownPrice.evidenceIds).toHaveLength(2)
    expect(sample.regions.find((r) => r.region === '')?.count.evidenceIds).toHaveLength(1)
    expect(sample.regions.find((r) => r.region === 'Miami')?.count.evidenceIds).toHaveLength(1)
    expect(stories.every((s) => s.labelled && Object.values(s.reviews).every((r) => r === 'unconfirmed'))).toBe(true)
    expect(stories.find((s) => s.payment === 'paid')).toMatchObject({ price: null, stances: expect.arrayContaining([{ id: ids()[0], statement: 'Parents pay to avoid cleanup', questionVersion: 1, stance: 'for', review: 'unconfirmed' }]) })
    expect(stories.find((s) => s.payment === 'free')?.price).toBe('$0')
    const cleanup = themes.find((t) => t.title === 'Parents pay to avoid cleanup')!
    expect(cleanup.support.evidenceIds).toHaveLength(1)
    expect(cleanup.counter.evidenceIds).toHaveLength(1)
    expect(first.current.collectionIssues).toEqual([{ questionVersion: 1, source: 'web', status: 'partial: login' }])
    expect(app.engine.calls.at(-1)?.prompt).toContain('Parents pay to avoid cleanup')
    expect(app.engine.calls.at(-1)?.prompt).toContain('Never infer a price')
    const excluded = sample.payment.free.evidenceIds[0]!
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: excluded, included: false })
    expect((await view()).current.sample.stories.evidenceIds).toHaveLength(2)
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: excluded, included: true })
    expect((await view()).current.sample.stories.evidenceIds).toHaveLength(3)
  })

  it('retains owner-confirmed and corrected labels and independent stance links across canonical re-search and recalculation; snapshots and decisions stay intact', async () => {
    app.engine.on('research.search.web', JSON.stringify({ finds: families() }))
    await search()
    const original = (await view()).current.stories.find((s) => s.payment === 'paid')!
    const id = original.evidence.id
    const unchanged = await review(id, { label: 'payment', expectedValue: 'paid', value: 'paid' })
    expect(unchanged.current.stories.find((story) => story.evidence.id === id)?.reviews.payment).toBe('unconfirmed')
    await review(id, { label: 'difficulty', expectedValue: 'Cleanup' })
    await review(id, { label: 'payment', expectedValue: 'paid', value: 'willing' })
    await review(id, { label: 'stance', assumptionId: ids()[0], questionVersion: 1, expectedValue: 'for', value: 'unclear' })
    await review(id, { label: 'stance', assumptionId: ids()[1], questionVersion: 1, expectedValue: 'unclear' })
    await expect(review(id, { label: 'payment', expectedValue: 'paid', value: 'free' })).rejects.toMatchObject({ code: 'invalid_state' })
    const saved = await recalculate()
    const snapshot = saved.snapshots[0]!
    expect(snapshot.result.stories).toHaveLength(3)
    expect(saved.metrics).toMatchObject({ correctedLabels: 2, labelCorrectionEvents: 2 })
    expect((await app.core.router.call('research.get', ref)).summaryStale).toBe(false)
    const decided = await app.core.router.call('research.analysis.decide', { ...ref, input: {
      expectedDecisionId: null, snapshotId: snapshot.id, status: 'decided', decision: 'Try cleanup add-on', nextTest: 'Interview ten families',
      conclusionCorrection: 'Payment is still unclear.'
    } })
    expect(decided.metrics.correctedConclusions).toBe(1)
    const decision = decided.decisions[0]
    const changed = families()
    Object.assign(changed[0]!, { url: 'https://old.reddit.com/comments/P1/other/?utm_source=share', difficulty: 'Party organization', payment: 'paid',
      stances: [{ assumptionId: ids()[0], stance: 'against' }, { assumptionId: ids()[1], stance: 'for' }] })
    app.engine.on('research.search.web', JSON.stringify({ finds: changed }))
    await search()
    const again = (await view()).current.stories.find((s) => s.evidence.id === id)!
    expect(again).toMatchObject({ payment: 'willing', evidence: { difficulty: 'Cleanup' }, reviews: { difficulty: 'confirmed', payment: 'corrected' } })
    expect(again.stances).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: ids()[0], stance: 'unclear', review: 'corrected' }),
      expect.objectContaining({ id: ids()[1], stance: 'unclear', review: 'confirmed' })
    ]))
    expect((await app.core.router.call('research.get', ref)).summaryStale).toBe(true)
    app.core.services.researchEvidence!.setSourceState({ ...ref, evidenceId: id }, 'unverifiable')
    const next = await recalculate()
    expect(next.snapshots[0]?.result.stories).toHaveLength(2)
    expect(next.snapshots[1]).toEqual(snapshot)
    expect(next.decisions[0]).toEqual(decision)
    app.core.services.research!.repliesAdded(ref, 1)
    expect((await app.core.router.call('research.get', ref)).summaryStale).toBe(true)
    expect(() => app.core.db.prepare('UPDATE research_conclusions SET text = ? WHERE id = ?').run('changed', snapshot.id)).toThrow(/never rewritten/)
    expect(() => app.core.db.prepare('UPDATE research_owner_decisions SET decision = ? WHERE id = ?').run('changed', decision!.id)).toThrow(/never rewritten/)
    for (const table of ['opportunities', 'drafts', 'approvals', 'send_actions']) {
      expect(app.core.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 })
    }
    const foreign = seedChannel(app)
    await expect(app.core.router.call('research.analysis', { ...ref, productId: foreign.productId })).rejects.toMatchObject({ code: 'not_found' })
  })

  it('counts explicit corrections per conclusion snapshot, preserves decisions, and does not carry corrections to another snapshot', async () => {
    app.engine.on('research.search.web', JSON.stringify({ finds: families() }))
    await search()
    const first = await recalculate()
    const firstId = first.snapshots[0]!.id
    const decision = 'Test a baby shower package with kids activities'
    const nextTest = 'Ask about cleanup'
    const correction = 'Check whether cleanup was included.'
    const save = (snapshotId: string, expectedDecisionId: string | null, conclusionCorrection?: string) =>
      app.core.router.call('research.analysis.decide', { ...ref, input: {
        snapshotId, expectedDecisionId, decision, nextTest, status: 'decided', ...(conclusionCorrection !== undefined && { conclusionCorrection })
      } })
    const one = await save(firstId, null, correction)
    expect(one.decisions[0]).toMatchObject({ decision, nextTest, conclusionCorrection: correction })
    expect(one.metrics.correctedConclusions).toBe(1)
    const second = await recalculate()
    const secondId = second.snapshots[0]!.id
    const carried = await save(secondId, one.decisions[0]!.id)
    expect(carried.decisions[0]).toMatchObject({ decision, nextTest, conclusionCorrection: '' })
    expect(carried.metrics.correctedConclusions).toBe(1)
    const two = await save(secondId, carried.decisions[0]!.id, correction)
    expect(two.metrics.correctedConclusions).toBe(2)
    expect(two.decisions.find((d) => d.snapshotId === firstId)?.conclusionCorrection).toBe(correction)
    const again = await save(secondId, two.decisions[0]!.id)
    expect(again.decisions).toEqual(two.decisions)
  })

  it('groups case variants of a stated region into one exact count and retains unknown separately', async () => {
    const found = families()
    found[2]!.region = 'miami'
    app.engine.on('research.search.web', JSON.stringify({ finds: found }))
    await search()
    const { sample, stories } = (await view()).current
    const expected = stories.filter((s) => s.evidence.region.toLowerCase() === 'miami').map((s) => s.evidence.id)
    expect(sample.regions).toHaveLength(2)
    expect(sample.regions.find((r) => r.region.toLowerCase() === 'miami')?.count.evidenceIds).toEqual(expected)
    expect(expected).toHaveLength(2)
    expect(sample.regions.find((r) => r.region === '')?.count.evidenceIds).toHaveLength(1)
  })

  it('keeps earlier assumption contexts, labels manual links from minimized text, and distinguishes pending labels from no data', async () => {
    const manual = { channelId: null, url: 'https://example.test/venue', summary: 'A family looked for a venue with Zoe. Contact mom@example.com.' }
    await app.core.router.call('research.replies.attachManualLink', { ...ref, input: manual })
    const initial = (await view()).current.stories[0]!
    expect(initial.labelled).toBe(false)
    expect(initial.price).toBeNull()
    const pending = (await view()).current.sample
    expect(pending.pendingLabels.evidenceIds).toEqual([initial.evidence.id])
    expect(pending.payment.no_data.evidenceIds).toEqual([])
    expect(pending.scenarios.other.evidenceIds).toEqual([])
    expect(matchesNonInclusionFilters(initial, { ...DEFAULT_RESEARCH_FILTERS, payment: 'no_data' })).toBe(false)
    app.engine.on('research.analysis.label', (task) => {
      expect(task.prompt).not.toContain('mom@example.com')
      return JSON.stringify({ ...fields, action: 'Looked for venue', outcome: 'No booking stated', payment: 'no_data',
        price: '3055551234', scenario: 'search', theme: 'Venue', names: ['Zoe'], stances: [{ assumptionId: ids()[1], stance: 'for' }] })
    })
    const labelled = await recalculate()
    expect(labelled.current.stories[0]).toMatchObject({ labelled: true, scenario: 'search', price: null })
    expect(JSON.stringify(labelled)).not.toContain('Zoe')
    expect(JSON.stringify(app.core.db.prepare('SELECT * FROM research_evidence').all())).not.toContain('Zoe')
    expect(labelled.current.sample.pendingLabels.evidenceIds).toHaveLength(0)
    const revised = await app.core.router.call('research.update', { ...ref, version: 1, changes: { hypothesis: 'Families value convenience' } })
    expect(revised.version).toBe(2)
    const next = await recalculate(2)
    expect(next.current.stories[0]?.stances).toEqual(expect.arrayContaining([expect.objectContaining({ questionVersion: 1, statement: 'Families need help finding venues', stance: 'for' })]))
    const insufficient = await app.core.router.call('research.analysis.decide', { ...ref, input: {
      expectedDecisionId: null, snapshotId: next.snapshots[0]!.id, status: 'insufficient', decision: '', nextTest: ''
    } })
    expect(insufficient.decisions[0]?.status).toBe('insufficient')
    expect(JSON.stringify(insufficient)).not.toContain('mom@example.com')
  })

  it('retains distinct collection versions and their stances for the same canonical story', async () => {
    const first = families()[0]!
    const assumption = ids()[0]!
    app.engine.on('research.search.web', JSON.stringify({ finds: [first] }))
    await search()
    const id = (await view()).current.stories[0]!.evidence.id
    await review(id, { label: 'stance', assumptionId: assumption, questionVersion: 1, expectedValue: 'for' })
    const revised = await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'What did other families pay for?' } })
    expect(revised.version).toBe(2)
    const { plan } = await app.core.router.call('research.search', ref)
    app.engine.on('research.search.web', JSON.stringify({ finds: [{ ...first, stances: [{ assumptionId: assumption, stance: 'against' }] }] }))
    await app.core.router.call('research.search.run', { ...ref, version: 2, plan })
    const current = (await view()).current
    expect(current.sample.stories.evidenceIds).toEqual([id])
    const story = current.stories[0]!
    expect(story.questionVersions).toEqual([1, 2])
    for (const version of [1, 2]) expect(matchesNonInclusionFilters(story, { ...DEFAULT_RESEARCH_FILTERS, questionVersion: version })).toBe(true)
    expect(versionScopedStory(story, 1).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'for', review: 'confirmed' })
    expect(versionScopedStory(story, 2).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'against', review: 'unconfirmed' })
    const corrected = await review(id, { label: 'stance', assumptionId: assumption, questionVersion: 1, expectedValue: 'for', value: 'unclear' })
    const reviewed = corrected.current.stories[0]!
    expect(versionScopedStory(reviewed, 1).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'unclear', review: 'corrected' })
    expect(versionScopedStory(reviewed, 2).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'against', review: 'unconfirmed' })
    expect(corrected.current.assumptions.find((s) => s.id === assumption)?.counter.evidenceIds).toEqual([id])
    const reverted = await review(id, { label: 'stance', assumptionId: assumption, questionVersion: 1, expectedValue: 'unclear', value: null })
    expect(versionScopedStory(reverted.current.stories[0]!, 1).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'for', review: 'unconfirmed' })
  })

  it('retries the pending question version without overwriting the earlier AI stance', async () => {
    const first = families()[0]!
    const [original] = ids()
    app.engine.on('research.search.web', JSON.stringify({ finds: [first] }))
    await search()
    const id = (await view()).current.stories[0]!.evidence.id
    const { version } = await app.core.router.call('research.update', { ...ref, version: 1,
      changes: { hypothesis: 'Families want a convenient venue' } })
    const [newAssumption] = assumptionsFor(app.core, ref.studyId, version)
    const { plan } = await app.core.router.call('research.search', ref)
    const missingLabels: Partial<typeof first> = { ...first }
    delete missingLabels.payment
    app.engine.on('research.search.web', JSON.stringify({ finds: [missingLabels] }))
    app.engine.on('research.analysis.label', () => { throw new AiError('unavailable', 'Unavailable') })
    await app.core.router.call('research.search.run', { ...ref, version, plan })
    expect((await view()).current.stories[0]?.pendingQuestionVersions).toEqual([version])
    app.engine.on('research.analysis.label', (task) => {
      expect(task.prompt).toContain(newAssumption!.id)
      expect(task.prompt).not.toContain(original!)
      return JSON.stringify({ ...fields, payment: 'paid', price: '', scenario: 'purchase', theme: 'Cleanup',
        stances: [{ assumptionId: newAssumption!.id, stance: 'for' }] })
    })
    const story = (await recalculate(version)).current.stories.find((item) => item.evidence.id === id)!
    expect(story.pendingQuestionVersions).toEqual([])
    expect(story.stances).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: original, questionVersion: 1, stance: 'for' }),
      expect.objectContaining({ id: newAssumption!.id, questionVersion: version, stance: 'for' })
    ]))
  })

  it('does not record or acknowledge a conclusion when the owner stops AI labelling', async () => {
    await app.core.router.call('research.replies.attachManualLink', { ...ref,
      input: { channelId: null, url: 'https://example.test/venue', summary: 'A family sought a venue.' } })
    app.core.services.research!.repliesAdded(ref, 2)
    app.engine.on('research.analysis.label', () => { throw new AiError('cancelled', 'Stopped') })
    await expect(recalculate()).rejects.toThrow('The research AI task was stopped.')
    expect((await view()).snapshots).toEqual([])
    expect(await app.core.router.call('research.get', ref)).toMatchObject({ newReplies: 2, summaryVersion: null })
  })

  it('scrubs child names across decision fields and retains ordinary category and price wording', async () => {
    const result = await app.core.router.call('research.analysis.decide', { ...ref, input: {
      expectedDecisionId: null, snapshotId: null, status: 'decided', decision: 'My son Toby asked for kids dance classes.',
      nextTest: 'Offer Toby a package for 1500-2000 and ask if kids enjoy parties.'
    } })
    expect(result.decisions[0]?.decision).toBe('My son [name] asked for kids dance classes.')
    expect(result.decisions[0]?.nextTest).toBe('Offer [name] a package for 1500-2000 and ask if kids enjoy parties.')
    expect(JSON.stringify(app.core.db.prepare('SELECT * FROM research_owner_decisions').all())).not.toContain('Toby')
  })

  it('preserves confirmed assumption context when editing before the first evidence read', async () => {
    const [assumption] = ids()
    await app.core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId: assumption!, state: 'supported' })
    const revised = await app.core.router.call('research.update', { ...ref, version: 1, changes: { hypothesis: 'Families need setup help' } })
    expect(revised.version).toBe(2)
    expect((await view()).current.assumptions.find((a) => a.id === assumption)).toMatchObject({
      inCurrentQuestion: false, state: 'supported', questionVersions: [1]
    })
  })

  it('tracks qualitative assumption states with owner confirmation, creates stances on existing stories, and isolates products (I-7)', async () => {
    app.engine.on('research.search.web', JSON.stringify({ finds: families() }))
    await search()
    const initial = await view()
    const [cleanupId, venueId] = ids()
    const cleanup = initial.current.assumptions.find((a) => a.id === cleanupId)!
    const venue = initial.current.assumptions.find((a) => a.id === venueId)!
    expect(cleanup).toMatchObject({
      suggestedState: 'mixed', ownerState: null, state: 'mixed', inCurrentQuestion: true, questionVersions: [1]
    })
    expect(cleanup.linked.evidenceIds).toHaveLength(3)
    expect(cleanup.support.evidenceIds).toHaveLength(1)
    expect(cleanup.counter.evidenceIds).toHaveLength(1)
    expect(cleanup.unclear.evidenceIds).toHaveLength(1)
    expect(venue).toMatchObject({ suggestedState: 'supported', ownerState: null, state: 'supported' })
    // Confirm owner state on cleanup -> persists across re-search and recalculation
    const confirmed = await app.core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId: cleanupId!, state: 'contested' })
    expect(confirmed.current.assumptions.find((a) => a.id === cleanupId)).toMatchObject({
      suggestedState: 'mixed', ownerState: 'contested', state: 'contested', ownerConfirmedAt: expect.any(String)
    })
    // Add a new assumption in v2 (existing stories have no stance row yet for v2)
    const v2 = await app.core.router.call('research.update', {
      ...ref, version: 1,
      changes: { hypothesis: 'Parents pay to avoid cleanup\nFamilies need help finding venues\nParents book 4+ weeks ahead' }
    })
    expect(v2.version).toBe(2)
    const bookingId = assumptionsFor(app.core, ref.studyId, 2).find((a) => a.statement === 'Parents book 4+ weeks ahead')!.id
    expect((await view()).current.assumptions.find((a) => a.id === bookingId)).toMatchObject({
      suggestedState: 'no_data', ownerState: null, state: 'no_data', questionVersions: [2]
    })
    // Record a brand new stance on an existing story for the new v2 assumption
    const thirdId = initial.current.stories.find((s) => s.scenario === 'search')!.evidence.id
    const withStance = await review(thirdId, {
      label: 'stance', assumptionId: bookingId, questionVersion: 2, expectedValue: '', value: 'for'
    })
    expect(withStance.current.stories.find((s) => s.evidence.id === thirdId)?.stances).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: bookingId, questionVersion: 2, stance: 'for', review: 'corrected' })])
    )
    expect(withStance.current.assumptions.find((a) => a.id === bookingId)).toMatchObject({
      suggestedState: 'supported', ownerState: null, state: 'supported'
    })
    // Also update cleanup stance on thirdId (which was 'unclear' in v1) -> suggested becomes supported while owner-confirmed contested persists!
    const updatedCleanup = await review(thirdId, {
      label: 'stance', assumptionId: cleanupId!, questionVersion: 1, expectedValue: 'unclear', value: 'for'
    })
    expect(updatedCleanup.current.assumptions.find((a) => a.id === cleanupId)).toMatchObject({
      suggestedState: 'supported', ownerState: 'contested', state: 'contested'
    })
    // Revert owner confirmation -> falls back to suggestedState
    const reverted = await app.core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId: cleanupId!, state: null })
    expect(reverted.current.assumptions.find((a) => a.id === cleanupId)).toMatchObject({
      suggestedState: 'supported', ownerState: null, state: 'supported', ownerConfirmedAt: null
    })
    // Product isolation and validation
    const foreign = seedChannel(app)
    await expect(app.core.router.call('research.analysis.setAssumptionState', {
      ...ref, productId: foreign.productId, assumptionId: cleanupId!, state: 'supported'
    })).rejects.toMatchObject({ code: 'not_found' })
    await expect(app.core.router.call('research.analysis.setAssumptionState', {
      ...ref, assumptionId: 'missing', state: 'supported'
    })).rejects.toMatchObject({ code: 'not_found' })
  })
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
