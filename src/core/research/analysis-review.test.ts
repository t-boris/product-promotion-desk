// The owner's reviews of labels, assumptions and conclusions, and the counts that follow from them (review round 3).

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AssumptionState, LabelReviewInput, StudyRef } from '../../shared/research'
import { DEFAULT_RESEARCH_FILTERS, computeFilteredAssumptions, computeFilteredSample, computeFilteredThemes, filterCountedStories } from '../../shared/research-filters'
import type { TestCore } from '../testing/fakes'
import { assumptionKey, assumptionsFor } from './labels'
import { webFinds } from './testkit'
import { analysisCalls, fields, openAnalysis } from './analysis-fixture'

describe('traceable research analysis (I-6)', () => {
  let app: TestCore
  let ref: StudyRef
  const { view, recalculate, review, search, ids, families } = analysisCalls(() => ({ app, ref }))
  beforeEach(async () => { ({ app, ref } = await openAnalysis()) })
  afterEach(async () => { await app.core.shutdown() })

  const manualLink = () => app.core.router.call('research.replies.attachManualLink', { ...ref,
    input: { channelId: null, url: 'https://example.test/venue', summary: 'A family paid a venue for the whole party.' } })
  const study = () => app.core.router.call('research.get', ref)
  const setState = (assumptionId: string, state: AssumptionState | null) =>
    app.core.router.call('research.analysis.setAssumptionState', { ...ref, assumptionId, state })
  const decide = (input: { expectedDecisionId: string | null; snapshotId: string | null; decision: string; nextTest: string; conclusionCorrection?: string }) =>
    app.core.router.call('research.analysis.decide', { ...ref, input: { status: 'decided', ...input } })

  it('R59: an owner stance correction keeps deciding the count after a question edit, a new search and a recalculation', async () => {
    const first = families()[0]!
    const [cleanup] = ids()
    webFinds(app.engine, [first])
    await search()
    const id = (await view()).current.stories[0]!.evidence.id
    const corrected = await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for', value: 'against' })
    expect(corrected.current.assumptions.find((a) => a.id === cleanup)).toMatchObject({
      suggestedState: 'insufficient', support: { evidenceIds: [] }, counter: { evidenceIds: [id], unconfirmedLabels: 0 } })
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'What did families pay for?' } })
    const { plan } = await app.core.router.call('research.search', ref)
    await app.core.router.call('research.search.run', { ...ref, version: 2, plan })
    const again = await recalculate(2)
    expect(again.current.stories[0]!.stances.filter((s) => s.id === cleanup)).toEqual([
      expect.objectContaining({ questionVersion: 1, stance: 'against', review: 'corrected' }),
      expect.objectContaining({ questionVersion: 2, stance: 'for', review: 'unconfirmed' })
    ])
    for (const result of [again.current, again.snapshots[0]!.result]) {
      expect(result.assumptions.find((a) => a.id === cleanup)).toMatchObject({
        suggestedState: 'insufficient', support: { evidenceIds: [] }, unclear: { evidenceIds: [] }, counter: { evidenceIds: [id], unconfirmed: 0 } })
      expect(result.themes.find((t) => t.kind === 'assumption' && t.title === 'Parents pay to avoid cleanup')).toMatchObject({
        support: { evidenceIds: [] }, counter: { evidenceIds: [id] }, unclear: { evidenceIds: [] } })
    }
    // A confirmed stance is not cancelled either.
    const [, venue] = ids()
    await review(id, { label: 'stance', assumptionId: venue, questionVersion: 2, expectedValue: 'unclear', value: 'for' })
    await review(id, { label: 'stance', assumptionId: venue, questionVersion: 2, expectedValue: 'for', value: null })
    const confirmed = await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 2, expectedValue: 'for' })
    // Both versions are reviewed now: the owner's word on the latest question version stands.
    expect(confirmed.current.assumptions.find((a) => a.id === cleanup)).toMatchObject({ suggestedState: 'insufficient', support: { evidenceIds: [id] } })
  })

  it('R60 and R135: theme counts reach zero unconfirmed by reviewing their own labels, and are a partition', async () => {
    const [cleanup, venue] = ids()
    const found = families()
    Object.assign(found[0]!, { payment: 'willing', scenario: 'search' })
    Object.assign(found[1]!, { payment: 'paid', scenario: 'alternative' })
    Object.assign(found[2]!, { payment: 'no_data', scenario: 'purchase', theme: 'Cleanup' })
    webFinds(app.engine, found)
    await search()
    const before = (await view()).current
    const theme = () => view().then((v) => v.current.themes.find((t) => t.kind === 'topic' && t.title === 'Cleanup')!)
    const initial = await theme()
    // Three stories, each listed once; the paid alternative and the described purchase are supporting stories.
    expect(initial.support.evidenceIds).toHaveLength(3)
    expect([...initial.counter.evidenceIds, ...initial.unclear.evidenceIds]).toEqual([])
    expect(initial.support).toMatchObject({ unconfirmed: 3, unconfirmedLabels: 9 })
    for (const story of before.stories) {
      await review(story.evidence.id, { label: 'payment', expectedValue: story.payment })
      await review(story.evidence.id, { label: 'scenario', expectedValue: story.scenario })
      await review(story.evidence.id, { label: 'theme', expectedValue: story.theme })
    }
    expect((await theme()).support).toMatchObject({ unconfirmed: 0, unconfirmedLabels: 0 })
    const after = (await view()).current
    expect(after.sample.payment.willing).toMatchObject({ unconfirmed: 0, unconfirmedLabels: 0 })
    // The stance links and extracted fields are still unreviewed, and the whole-story number still says so.
    expect(after.sample.stories.unconfirmed).toBe(3)
    expect([cleanup, venue].every((id) => after.assumptions.find((a) => a.id === id)!.linked.unconfirmedLabels > 0)).toBe(true)
  })

  it('counts the summary with the same engine as the filtered tabs: sample, themes and assumptions are equal', async () => {
    const [cleanup] = ids()
    webFinds(app.engine, families())
    await search()
    await manualLink()
    const stories = (await view()).current.stories
    const paid = stories.find((s) => s.payment === 'paid')!
    await review(paid.evidence.id, { label: 'payment', expectedValue: 'paid', value: 'willing' })
    await review(paid.evidence.id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for' })
    await review(stories.find((s) => s.payment === 'free')!.evidence.id, { label: 'theme', expectedValue: 'Cleanup', value: 'Venue' })
    await app.core.router.call('research.evidence.setIncluded', { ...ref, evidenceId: stories.find((s) => s.scenario === 'search')!.evidence.id, included: false })
    await app.core.router.call('research.update', { ...ref, version: 1, changes: { question: 'What did families pay for?' } })
    const { plan } = await app.core.router.call('research.search', ref)
    webFinds(app.engine, families().slice(0, 2).map((f) => ({ ...f, stances: [{ assumptionId: cleanup, stance: 'against' }] })))
    await app.core.router.call('research.search.run', { ...ref, version: 2, plan })
    const { current } = await view()
    const counted = filterCountedStories(current.stories, DEFAULT_RESEARCH_FILTERS)
    expect(counted.length).toBeGreaterThan(2)
    expect(current.sample.pendingLabels.evidenceIds).toHaveLength(1)
    expect(computeFilteredSample(current.sample, counted)).toEqual(current.sample)
    expect(computeFilteredThemes(current, counted)).toEqual(current.themes)
    expect(computeFilteredAssumptions(current.assumptions, counted)).toEqual(current.assumptions)
  })

  it('R130: a story waiting for AI labels has no unconfirmed labels, refuses Confirm on placeholders, and shows the AI label once it arrives', async () => {
    await manualLink()
    const [cleanup] = ids()
    const waiting = await view()
    const story = waiting.current.stories[0]!
    const id = story.evidence.id
    expect(story.labelled).toBe(false)
    expect(waiting.current.sample.stories).toEqual({ evidenceIds: [id], unconfirmed: 0, unconfirmedLabels: 0 })
    expect(waiting.current.sample.unknownPrice.evidenceIds).toEqual([])
    expect(waiting.current.assumptions.every((a) => a.linked.evidenceIds.length === 0)).toBe(true)
    await expect(review(id, { label: 'payment', expectedValue: 'no_data' })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(review(id, { label: 'situation', expectedValue: '' })).rejects.toMatchObject({ code: 'invalid_state' })
    await expect(review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'unclear' })).rejects.toMatchObject({ code: 'invalid_state' })
    expect(app.core.db.prepare('SELECT count(*) AS n FROM research_label_reviews').get()).toEqual({ n: 0 })
    // Confirmations stored by an earlier version of the application before the AI answered.
    const confirm = app.core.db.prepare("INSERT INTO research_label_reviews (evidence_id, label, value, kind) VALUES (?, ?, ?, 'confirmed')")
    confirm.run(id, 'payment', 'no_data')
    confirm.run(id, 'scenario', 'other')
    confirm.run(id, `stance:1:${cleanup}`, 'unclear')
    app.engine.on('research.analysis.label', JSON.stringify({ ...fields, payment: 'paid', price: '$300', scenario: 'purchase', theme: 'Venue',
      names: [], stances: [{ assumptionId: cleanup, stance: 'for' }] }))
    const labelled = await recalculate()
    expect(labelled.current.stories[0]).toMatchObject({ labelled: true, payment: 'paid', price: '$300', scenario: 'purchase',
      reviews: { payment: 'unconfirmed', scenario: 'unconfirmed', price: 'unconfirmed' } })
    expect(labelled.current.stories[0]!.stances.find((s) => s.id === cleanup)).toMatchObject({ stance: 'for', review: 'unconfirmed' })
    expect(labelled.current.sample.payment.paid.evidenceIds).toEqual([id])
    expect(labelled.current.sample.payment.no_data.evidenceIds).toEqual([])
    expect(labelled.current.sample.stories.unconfirmedLabels).toBeGreaterThan(0)
    // Now there is an AI label to confirm.
    expect((await review(id, { label: 'payment', expectedValue: 'paid' })).current.stories[0]!.reviews.payment).toBe('confirmed')
  })

  it('R130: the value the owner sets on a waiting story is kept as the owner\'s and counted', async () => {
    await manualLink()
    const [cleanup] = ids()
    const id = (await view()).current.stories[0]!.evidence.id
    await review(id, { label: 'payment', expectedValue: 'no_data', value: 'paid' })
    const set = await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'unclear', value: 'unclear' })
    expect(set.current.stories[0]).toMatchObject({ payment: 'paid', reviews: { payment: 'corrected' } })
    expect(set.current.stories[0]!.stances.find((s) => s.id === cleanup)).toMatchObject({ stance: 'unclear', review: 'corrected' })
    expect(set.current.sample.payment.paid.evidenceIds).toEqual([id])
    expect(set.current.assumptions.find((a) => a.id === cleanup)!.unclear.evidenceIds).toEqual([id])
    expect(set.current.sample.stories.unconfirmedLabels).toBe(0)
  })

  it('R131: corrected labels, corrected conclusions and decision revisions count what the owner really changed', async () => {
    webFinds(app.engine, families())
    await search()
    const [cleanup] = ids()
    const id = (await view()).current.stories.find((s) => s.payment === 'paid')!.evidence.id
    const metrics = () => view().then((v) => v.metrics)
    // (b) back to what the AI said is a confirmation, for a label, an extracted field and a stance.
    await review(id, { label: 'payment', expectedValue: 'paid', value: 'free' })
    await review(id, { label: 'difficulty', expectedValue: 'Cleanup', value: 'Mess' })
    await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for', value: 'against' })
    expect((await metrics()).correctedLabels).toBe(3)
    await review(id, { label: 'payment', expectedValue: 'free', value: 'paid' })
    await review(id, { label: 'difficulty', expectedValue: 'Mess', value: 'Cleanup' })
    const back = await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'against', value: 'for' })
    const story = back.current.stories.find((s) => s.evidence.id === id)!
    expect(story).toMatchObject({ payment: 'paid', evidence: { difficulty: 'Cleanup' }, reviews: { payment: 'confirmed', difficulty: 'confirmed' } })
    expect(story.stances.find((s) => s.id === cleanup)).toMatchObject({ stance: 'for', review: 'confirmed' })
    expect(back.metrics).toMatchObject({ correctedLabels: 0, labelCorrectionEvents: 3 })
    // (a) grouping two stories into one moves the reviews; nothing is counted twice.
    const other = back.current.stories.find((s) => s.payment === 'free')!.evidence.id
    await review(other, { label: 'scenario', expectedValue: 'alternative', value: 'search' })
    await review(id, { label: 'theme', expectedValue: 'Cleanup', value: 'Tidying' })
    expect((await metrics()).correctedLabels).toBe(2)
    app.core.services.researchEvidence!.mergeReplyAliases(ref, id, [other])
    expect((await metrics()).correctedLabels).toBe(2)
    // (d) the same decision saved again for every new summary is not a revision.
    const first = await recalculate()
    const one = await decide({ expectedDecisionId: null, snapshotId: first.snapshots[0]!.id, decision: 'Sell cleanup', nextTest: 'Ask ten families', conclusionCorrection: 'Too few stories.' })
    expect(one.metrics).toMatchObject({ decisionCorrections: 0, correctedConclusions: 1 })
    let last = one
    for (let round = 0; round < 3; round++) {
      const next = await recalculate()
      last = await decide({ expectedDecisionId: last.decisions[0]!.id, snapshotId: next.snapshots[0]!.id, decision: 'Sell cleanup', nextTest: 'Ask ten families' })
    }
    expect(last.decisions).toHaveLength(4)
    expect(last.metrics.decisionCorrections).toBe(0)
    const revised = await decide({ expectedDecisionId: last.decisions[0]!.id, snapshotId: last.snapshots[0]!.id, decision: 'Sell cleanup', nextTest: 'Ask twenty families' })
    expect(revised.metrics.decisionCorrections).toBe(1)
    // (c) a correction that was taken back no longer counts.
    expect(revised.metrics.correctedConclusions).toBe(1)
    const cleared = await decide({ expectedDecisionId: revised.decisions[0]!.id, snapshotId: first.snapshots[0]!.id, decision: 'Sell cleanup', nextTest: 'Ask twenty families', conclusionCorrection: '' })
    expect(cleared.metrics).toMatchObject({ correctedConclusions: 0, decisionCorrections: 1 })
  })

  it('R132: touching up an assumption line keeps its identity and confirmed state; another claim is another assumption', async () => {
    const [cleanup, venue] = ids()
    await setState(cleanup!, 'supported')
    for (const wording of ['Parents pay to avoid cleanup.', 'parents  pay to avoid CLEANUP', 'Parents pay to avoid cleanup!']) {
      const version = (await study()).version
      const edited = await app.core.router.call('research.update', { ...ref, version, changes: { hypothesis: `${wording}\nFamilies need help finding venues` } })
      expect(assumptionsFor(app.core, ref.studyId, edited.version)).toEqual([
        { id: cleanup, statement: wording.replace('  ', ' ') }, { id: venue, statement: 'Families need help finding venues' }])
      const shown = (await view()).current.assumptions.filter((a) => a.inCurrentQuestion)
      expect(shown).toHaveLength(2)
      expect(shown.find((a) => a.id === cleanup)).toMatchObject({ ownerState: 'supported', state: 'supported', statement: wording.replace('  ', ' ') })
    }
    expect((await view()).current.assumptions).toHaveLength(2)
    expect(assumptionKey('Parents book 4+ weeks ahead')).not.toBe(assumptionKey('Parents book 4 weeks ahead'))
    // A different claim never inherits the state or the answers of the line it replaced.
    const version = (await study()).version
    await app.core.router.call('research.update', { ...ref, version, changes: { hypothesis: 'Parents refuse to pay for cleanup\nFamilies need help finding venues' } })
    const after = (await view()).current.assumptions
    expect(after.find((a) => a.statement === 'Parents refuse to pay for cleanup')).toMatchObject({ ownerState: null, inCurrentQuestion: true })
    expect(after.find((a) => a.id === cleanup)).toMatchObject({ ownerState: 'supported', inCurrentQuestion: false })
  })

  it('R132: a confirmed assumption state is marked when the counted evidence changes after the confirmation', async () => {
    const [cleanup] = ids()
    const found = families()
    webFinds(app.engine, [found[0]])
    await search()
    const confirmed = await setState(cleanup!, 'supported')
    const summary = () => view().then((v) => v.current.assumptions.find((a) => a.id === cleanup)!)
    expect(confirmed.current.assumptions.find((a) => a.id === cleanup)).toMatchObject({ suggestedState: 'insufficient', ownerState: 'supported', evidenceChangedSinceConfirmation: false })
    // No summary was calculated, so there is no stale bar: the card itself has to say it.
    expect((await study()).summaryVersion).toBeNull()
    webFinds(app.engine, found)
    await search()
    expect(await summary()).toMatchObject({ suggestedState: 'insufficient', ownerState: 'supported', state: 'supported', evidenceChangedSinceConfirmation: true })
    // Evidence that keeps the suggestion but is not what the owner confirmed for is marked as well.
    const against = (await view()).current.stories.find((s) => s.payment === 'free')!.evidence.id
    await review(against, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'against', value: 'for' })
    expect(await summary()).toMatchObject({ suggestedState: 'insufficient', ownerState: 'supported', evidenceChangedSinceConfirmation: true })
    const before = (await summary()).ownerConfirmedAt
    app.clock.advance(60_000)
    const again = await setState(cleanup!, 'supported')
    expect(again.current.assumptions.find((a) => a.id === cleanup)).toMatchObject({ ownerState: 'supported', evidenceChangedSinceConfirmation: false })
    // Confirming once more for the same stories writes nothing.
    const updatedAt = (await study()).updatedAt
    await setState(cleanup!, 'supported')
    expect((await study()).updatedAt).toBe(updatedAt)
    expect((await summary()).ownerConfirmedAt).toBe(again.current.assumptions.find((a) => a.id === cleanup)!.ownerConfirmedAt)
    expect(before).toEqual(expect.any(String))
  })

  it('R133: Revert to AI on a stance the owner created removes the link and leaves no AI label behind', async () => {
    webFinds(app.engine, families())
    await search()
    const v2 = await app.core.router.call('research.update', { ...ref, version: 1,
      changes: { hypothesis: 'Parents pay to avoid cleanup\nFamilies need help finding venues\nParents book 4+ weeks ahead' } })
    const booking = assumptionsFor(app.core, ref.studyId, v2.version).find((a) => a.statement === 'Parents book 4+ weeks ahead')!.id
    const id = (await view()).current.stories[0]!.evidence.id
    const rows = () => app.core.db.prepare(`SELECT (SELECT count(*) FROM research_story_stances WHERE assumption_id = ?) AS stances,
      (SELECT count(*) FROM research_evidence_versions WHERE evidence_id = ? AND question_version = ?) AS versions,
      (SELECT count(*) FROM research_label_reviews WHERE evidence_id = ?) AS reviews`).get(booking, id, v2.version, id)
    const clean = rows()
    const linked = await review(id, { label: 'stance', assumptionId: booking, questionVersion: v2.version, expectedValue: '', value: 'for' })
    expect(linked.current.assumptions.find((a) => a.id === booking)).toMatchObject({ suggestedState: 'insufficient', linked: { evidenceIds: [id], unconfirmedLabels: 0 } })
    const changed = await review(id, { label: 'stance', assumptionId: booking, questionVersion: v2.version, expectedValue: 'for', value: 'against' })
    expect(changed.current.stories.find((s) => s.evidence.id === id)!.stances.find((s) => s.id === booking)).toMatchObject({ stance: 'against', review: 'corrected' })
    const reverted = await review(id, { label: 'stance', assumptionId: booking, questionVersion: v2.version, expectedValue: 'against', value: null })
    expect(reverted.current.stories.find((s) => s.evidence.id === id)!.stances.some((s) => s.id === booking)).toBe(false)
    expect(reverted.current.assumptions.find((a) => a.id === booking)).toMatchObject({ suggestedState: 'no_data',
      linked: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 } })
    expect(rows()).toEqual(clean)
    // The story can be linked again from "Not linked yet".
    await expect(review(id, { label: 'stance', assumptionId: booking, questionVersion: v2.version, expectedValue: '', value: 'unclear' })).resolves.toBeTruthy()
  })

  it('R136: a review that writes nothing leaves a fresh summary fresh', async () => {
    webFinds(app.engine, families())
    await search()
    const [cleanup] = ids()
    const id = (await view()).current.stories.find((s) => s.payment === 'paid')!.evidence.id
    await review(id, { label: 'payment', expectedValue: 'paid' })
    await review(id, { label: 'scenario', expectedValue: 'purchase', value: 'search' })
    await review(id, { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for' })
    await setState(cleanup!, 'mixed')
    await recalculate()
    const fresh = await study()
    expect(fresh.summaryStale).toBe(false)
    let events = 0
    app.core.events.subscribe(() => { events += 1 })
    app.clock.advance(60_000)
    const nothing: LabelReviewInput[] = [
      { label: 'payment', expectedValue: 'paid', value: 'paid' },
      { label: 'payment', expectedValue: 'paid' },
      { label: 'scenario', expectedValue: 'search', value: 'search' },
      { label: 'scenario', expectedValue: 'search' },
      { label: 'price', expectedValue: '', value: null },
      { label: 'theme', expectedValue: 'Cleanup', value: null },
      { label: 'difficulty', expectedValue: 'Cleanup', value: 'Cleanup' },
      { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for', value: 'for' },
      { label: 'stance', assumptionId: cleanup, questionVersion: 1, expectedValue: 'for' }
    ]
    for (const input of nothing) await review(id, input)
    await setState(cleanup!, 'mixed')
    await setState(ids()[1]!, null)
    expect(await study()).toMatchObject({ summaryStale: false, updatedAt: fresh.updatedAt })
    expect(events).toBe(0)
    // A review that changes something still marks the summary.
    await review(id, { label: 'payment', expectedValue: 'paid', value: 'free' })
    expect((await study()).summaryStale).toBe(true)
  })
})
