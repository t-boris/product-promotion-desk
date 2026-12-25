import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { seedChannel } from '../../connectors/test-helpers'
import type { StudyRef } from '../../shared/research'
import { DEFAULT_RESEARCH_FILTERS, versionScopedStory, matchesNonInclusionFilters } from '../../shared/research-filters'
import { AiError } from '../ports'
import type { TestCore } from '../testing/fakes'
import { assumptionsFor } from './labels'
import { webFinds } from './testkit'
import { analysisCalls, fields, openAnalysis } from './analysis-fixture'

describe('traceable research analysis (I-6)', () => {
  let app: TestCore
  let ref: StudyRef
  const { view, recalculate, review, search, ids, families } = analysisCalls(() => ({ app, ref }))
  beforeEach(async () => { ({ app, ref } = await openAnalysis()) })
  afterEach(async () => { await app.core.shutdown() })

  it('labels at collection, distinguishes the three families without inferred prices, and uses exact membership for counts and themes', async () => {
    webFinds(app.engine, families(), 'login')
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
    // The assistant's message after the search comes later and is not a label request.
    const labelled = () => app.engine.calls.filter((task) => task.label.startsWith('research.')).at(-1)
    expect(labelled()?.prompt).toContain('Parents pay to avoid cleanup')
    expect(labelled()?.prompt).toContain('Never infer a price')
    const excluded = sample.payment.free.evidenceIds[0]!
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: excluded, included: false })
    expect((await view()).current.sample.stories.evidenceIds).toHaveLength(2)
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: excluded, included: true })
    expect((await view()).current.sample.stories.evidenceIds).toHaveLength(3)
  })

  it('retains owner-confirmed and corrected labels and independent stance links across canonical re-search and recalculation; snapshots and decisions stay intact', async () => {
    webFinds(app.engine, families())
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
    webFinds(app.engine, changed)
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
    webFinds(app.engine, families())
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
    webFinds(app.engine, found)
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
    webFinds(app.engine, [first])
    await search()
    const id = (await view()).current.stories[0]!.evidence.id
    await review(id, { label: 'stance', assumptionId: assumption, questionVersion: 1, expectedValue: 'for' })
    const revised = await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'What did other families pay for?' } })
    expect(revised.version).toBe(2)
    const { plan } = await app.core.router.call('research.search', ref)
    webFinds(app.engine, [{ ...first, stances: [{ assumptionId: assumption, stance: 'against' }] }])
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
    // R59: the owner's word decides the count; the unreviewed AI stance of the later search does not cancel it.
    const tally = corrected.current.assumptions.find((s) => s.id === assumption)!
    expect(tally.counter.evidenceIds).toEqual([])
    expect(tally.unclear).toEqual({ evidenceIds: [id], unconfirmed: 0, unconfirmedLabels: 0 })
    const reverted = await review(id, { label: 'stance', assumptionId: assumption, questionVersion: 1, expectedValue: 'unclear', value: null })
    expect(versionScopedStory(reverted.current.stories[0]!, 1).stances.find((s) => s.id === assumption)).toMatchObject({ stance: 'for', review: 'unconfirmed' })
  })

  it('retries the pending question version without overwriting the earlier AI stance', async () => {
    const first = families()[0]!
    const [original] = ids()
    webFinds(app.engine, [first])
    await search()
    const id = (await view()).current.stories[0]!.evidence.id
    const { version } = await app.core.router.call('research.update', { ...ref, version: 1,
      changes: { hypothesis: 'Families want a convenient venue' } })
    const [newAssumption] = assumptionsFor(app.core, ref.studyId, version)
    const { plan } = await app.core.router.call('research.search', ref)
    const missingLabels: Partial<typeof first> = { ...first }
    delete missingLabels.payment
    webFinds(app.engine, [missingLabels])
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

  it('keeps the owner\'s plan as typed: a venue\'s telephone, the date of the test, a community and ordinary words', async () => {
    const decision = 'Offer a kids menu package; my kids love pizza so start there'
    const nextTest = 'Call venue at 305-555-1234 on March 14 and post in r/Miami via u/our_brand'
    const result = await app.core.router.call('research.analysis.decide', { ...ref, input: { expectedDecisionId: null, snapshotId: null, status: 'decided', decision, nextTest } })
    expect(result.decisions[0]).toMatchObject({ decision, nextTest })
    expect(app.core.db.prepare('SELECT decision, next_test AS nextTest FROM research_owner_decisions').all()).toEqual([{ decision, nextTest }])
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
    webFinds(app.engine, families())
    await search()
    const initial = await view()
    const [cleanupId, venueId] = ids()
    const cleanup = initial.current.assumptions.find((a) => a.id === cleanupId)!
    const venue = initial.current.assumptions.find((a) => a.id === venueId)!
    expect(cleanup).toMatchObject({
      suggestedState: 'insufficient', ownerState: null, state: 'insufficient', inCurrentQuestion: true, questionVersions: [1]
    })
    expect(cleanup.linked.evidenceIds).toHaveLength(3)
    expect(cleanup.support.evidenceIds).toHaveLength(1)
    expect(cleanup.counter.evidenceIds).toHaveLength(1)
    expect(cleanup.unclear.evidenceIds).toHaveLength(1)
    expect(venue).toMatchObject({ suggestedState: 'insufficient', ownerState: null, state: 'insufficient' })
    // Confirm owner state on cleanup -> persists across re-search and recalculation
    const confirmed = await app.core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId: cleanupId!, state: 'contested' })
    expect(confirmed.current.assumptions.find((a) => a.id === cleanupId)).toMatchObject({
      suggestedState: 'insufficient', ownerState: 'contested', state: 'contested', ownerConfirmedAt: expect.any(String)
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
      suggestedState: 'insufficient', ownerState: null, state: 'insufficient'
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
