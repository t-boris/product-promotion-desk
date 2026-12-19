import { describe, expect, it } from 'vitest'
import { PAYMENT_STATES, STORY_SCENARIOS, type AnalysisResult, type AnalysisStory, type Evidence, type StoryStance } from './research'
import {
  DEFAULT_RESEARCH_FILTERS,
  computeFilteredAssumptions,
  computeFilteredSample,
  computeFilteredThemes,
  emptySetReason,
  filterAnswerStories,
  filterCountedStories,
  suggestAssumptionState,
  assumptionCounts,
  matchesNonInclusionFilters,
  regionKey,
  researchRegions,
  sampleCounts,
  storyAssumptionStance,
  topicThemeCounts,
  storyVersions,
  drilldownSize,
  unitDrilldown,
  type ResearchFilters
} from './research-filters'

const mkEvidence = (id: string, over: Partial<Evidence> = {}): Evidence => ({
  id,
  studyId: 's1',
  url: `https://reddit.com/r/Miami/comments/${id}`,
  origin: 'community',
  channel: 'r/Miami',
  title: `Story ${id}`,
  publishedAt: '2025-10-02',
  summary: `Summary ${id}`,
  relevance: 'Relevant story',
  region: 'Miami',
  situation: 'Party',
  difficulty: 'Cleanup',
  action: 'Hired help',
  outcome: 'Done',
  spending: '$200',
  quote: 'Worth it',
  included: true,
  source: 'verifiable',
  unverifiableAt: null,
  counts: true,
  corrected: [],
  firstSeenAt: '2026-12-18T00:00:00.000Z',
  lastSeenAt: '2026-12-18T00:00:00.000Z',
  updatedAt: '2026-12-18T00:00:00.000Z',
  ...over
})

const mkStory = (id: string, over: Partial<AnalysisStory> = {}, ev: Partial<Evidence> = {}): AnalysisStory => ({
  evidence: mkEvidence(id, ev),
  questionVersion: 1,
  labelled: true,
  payment: 'paid',
  price: '$200',
  scenario: 'purchase',
  theme: 'Cleanup',
  reviews: {
    situation: 'unconfirmed',
    difficulty: 'unconfirmed',
    action: 'unconfirmed',
    outcome: 'unconfirmed',
    spending: 'unconfirmed',
    payment: 'unconfirmed',
    price: 'unconfirmed',
    scenario: 'unconfirmed',
    theme: 'unconfirmed'
  },
  stances: [],
  ...over
})

describe('research shared filters and consistent counts (REQ-023)', () => {
  const s1 = mkStory(
    'e1',
    {
      payment: 'paid',
      price: null,
      scenario: 'purchase',
      stances: [
        { id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'for', review: 'unconfirmed' },
        { id: 'a2', statement: 'Venue is hard', questionVersion: 1, stance: 'against', review: 'confirmed' }
      ]
    },
    { region: 'Miami', origin: 'reply' }
  )
  const s2 = mkStory(
    'e2',
    {
      payment: 'free',
      price: '$0',
      scenario: 'alternative',
      stances: [{ id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'against', review: 'unconfirmed' }]
    },
    { region: '', origin: 'web_search' }
  )
  const s3 = mkStory(
    'e3',
    {
      payment: 'no_data',
      price: null,
      scenario: 'search',
      theme: 'Venue',
      questionVersion: 2,
      stances: [{ id: 'a2', statement: 'Venue is hard', questionVersion: 2, stance: 'for', review: 'unconfirmed' }]
    },
    { region: 'Orlando', origin: 'community' }
  )
  const baseResult: AnalysisResult = {
    questionVersion: 2,
    stories: [s1, s2, s3],
    sample: {
      stories: { evidenceIds: ['e1', 'e2', 'e3'], unconfirmed: 3, unconfirmedLabels: 30 },
      threads: [
        { id: 't1', url: 'https://reddit.com/comments/t1', evidenceIds: ['e1', 'e2'] },
        { id: 't2', url: 'https://example.test/t2', evidenceIds: ['e3'] }
      ],
      messages: [
        { id: 'm1', url: 'https://reddit.com/comments/t1/_/1', evidenceIds: ['e1'] },
        { id: 'm2', url: 'https://reddit.com/comments/t1/_/2', evidenceIds: ['e1'] }
      ],
      found: { evidenceIds: ['e2', 'e3'], unconfirmed: 2, unconfirmedLabels: 20 },
      replies: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 10 },
      manual: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      payment: {
        paid: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        willing: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
        free: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        no_data: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 }
      },
      scenarios: {
        purchase: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        alternative: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        search: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        other: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      },
      regions: [
        { region: '', count: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 10 } },
        { region: 'Miami', count: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 10 } },
        { region: 'Orlando', count: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 10 } }
      ],
      unknownDate: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      unknownPrice: { evidenceIds: ['e1', 'e3'], unconfirmed: 2, unconfirmedLabels: 2 },
      unknownMessages: { evidenceIds: ['e2', 'e3'], unconfirmed: 2, unconfirmedLabels: 20 },
      pendingLabels: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 },
      earliestDate: '2025-10-02',
      latestDate: '2025-10-02'
    },
    themes: [],
    assumptions: [
      {
        id: 'a1',
        statement: 'Cleanup matters',
        questionVersions: [1],
        inCurrentQuestion: true,
        suggestedState: 'mixed',
        ownerState: 'supported',
        ownerConfirmedAt: '2026-12-18T00:00:00.000Z',
        state: 'supported',
        linked: { evidenceIds: ['e1', 'e2'], unconfirmed: 2, unconfirmedLabels: 2 },
        support: { evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 },
        counter: { evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 },
        unclear: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      },
      {
        id: 'a2',
        statement: 'Venue is hard',
        questionVersions: [1, 2],
        inCurrentQuestion: true,
        suggestedState: 'mixed',
        ownerState: null,
        ownerConfirmedAt: null,
        state: 'mixed',
        linked: { evidenceIds: ['e1', 'e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        support: { evidenceIds: ['e3'], unconfirmed: 1, unconfirmedLabels: 1 },
        counter: { evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 },
        unclear: { evidenceIds: [], unconfirmed: 0, unconfirmedLabels: 0 }
      }
    ],
    collectionIssues: []
  }

  it('groups trimmed case variants in one region while keeping its unknown membership separate', () => {
    const stories = [s1, s2, { ...s3, evidence: { ...s3.evidence, region: ' miami ' } }]
    const filters = { ...DEFAULT_RESEARCH_FILTERS, region: 'miami' }
    const filtered = filterCountedStories(stories, filters)
    const sample = computeFilteredSample(baseResult.sample, stories)
    expect(sample.regions).toHaveLength(2)
    expect(sample.regions.find((row) => row.region === 'Miami')?.count.evidenceIds).toEqual(['e1', 'e3'])
    expect(sample.regions.find((row) => row.region === '')?.count.evidenceIds).toEqual(['e2'])
    expect(filtered.map((story) => story.evidence.id)).toEqual(['e1', 'e3'])
  })

  it('uses the same version-scoped stances for counted stories and exact Answers selections', () => {
    const story = { ...s1, questionVersions: [1, 2], stances: [
      ...s1.stances, { ...s1.stances[0], questionVersion: 2, stance: 'against' as const }
    ] }
    const filters = { ...DEFAULT_RESEARCH_FILTERS, questionVersion: 1 }
    expect(filterAnswerStories([story], filters, null)[0].stances.map((stance) => stance.questionVersion)).toEqual([1, 1])
    expect(filterAnswerStories([story], filters, { label: 'For', evidenceIds: ['e1'] })[0].stances.map((stance) => stance.questionVersion)).toEqual([1, 1])
  })

  it('counts 3 stories without double-counting a story linked to two assumptions, moving 3 -> 2 -> 3 on exclude/restore', () => {
    const all3 = filterCountedStories([s1, s2, s3], DEFAULT_RESEARCH_FILTERS)
    expect(computeFilteredSample(baseResult.sample, all3).stories.evidenceIds).toEqual(['e1', 'e2', 'e3'])
    // Exclude s1 (the story linked to both a1 and a2)
    const excluded = [{ ...s1, evidence: { ...s1.evidence, included: false, counts: false } }, s2, s3]
    const two = filterCountedStories(excluded, DEFAULT_RESEARCH_FILTERS)
    expect(computeFilteredSample(baseResult.sample, two).stories.evidenceIds).toEqual(['e2', 'e3'])
    // Restore s1
    const restored = filterCountedStories([s1, s2, s3], DEFAULT_RESEARCH_FILTERS)
    expect(computeFilteredSample(baseResult.sample, restored).stories.evidenceIds).toEqual(['e1', 'e2', 'e3'])
  })

  it('never counts unknown regions as Miami and preserves separate thread, message and story units', () => {
    const miami: ResearchFilters = { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami' }
    const miamiStories = filterCountedStories([s1, s2, s3], miami)
    const miamiSample = computeFilteredSample(baseResult.sample, miamiStories)
    expect(miamiSample.stories.evidenceIds).toEqual(['e1'])
    expect(miamiSample.threads).toHaveLength(1)
    expect(miamiSample.messages).toHaveLength(2)
    expect(miamiSample.unknownMessages.evidenceIds).toEqual([])

    const unknown: ResearchFilters = { ...DEFAULT_RESEARCH_FILTERS, region: '' }
    const unknownStories = filterCountedStories([s1, s2, s3], unknown)
    const unknownSample = computeFilteredSample(baseResult.sample, unknownStories)
    expect(unknownSample.stories.evidenceIds).toEqual(['e2'])
    expect(unknownSample.regions).toEqual([{ region: '', count: expect.objectContaining({ evidenceIds: ['e2'] }) }])
    expect(unknownSample.unknownMessages.evidenceIds).toEqual(['e2'])
  })

  it('derives qualitative assumption states without numeric scores and preserves owner confirmation across filtering', () => {
    expect(suggestAssumptionState(0, 0)).toBe('no_data')
    // One or two stories that take a side show that something happens, not how common it is: they decide nothing.
    expect(suggestAssumptionState(1, 0)).toBe('insufficient')
    expect(suggestAssumptionState(0, 1)).toBe('insufficient')
    expect(suggestAssumptionState(2, 0)).toBe('insufficient')
    expect(suggestAssumptionState(1, 1)).toBe('insufficient')
    // From three stories on, a side leads only with at least twice the stories of the other.
    expect(suggestAssumptionState(3, 0)).toBe('supported')
    expect(suggestAssumptionState(0, 3)).toBe('contested')
    expect(suggestAssumptionState(2, 2)).toBe('mixed')
    expect(suggestAssumptionState(3, 2)).toBe('mixed')
    expect(suggestAssumptionState(4, 2)).toBe('supported')
    expect(suggestAssumptionState(3, 1)).toBe('supported')
    expect(suggestAssumptionState(1, 3)).toBe('contested')

    const filtered = filterCountedStories([s1, s2, s3], { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami' })
    const assumptions = computeFilteredAssumptions(baseResult.assumptions, filtered)
    // R62: the counts follow the filter; the suggested state and what Confirm would save stay those of the complete study.
    expect(assumptions[0]).toMatchObject({ id: 'a1', suggestedState: baseResult.assumptions[0]!.suggestedState, ownerState: 'supported', state: 'supported' })
    expect(assumptions[0]!.support.evidenceIds).toEqual(['e1'])
    expect(assumptions[0]!.counter.evidenceIds).toEqual([])
    expect(assumptions[1]).toMatchObject({ id: 'a2', suggestedState: baseResult.assumptions[1]!.suggestedState, ownerState: null, state: baseResult.assumptions[1]!.state })
    expect(assumptions[1]!.counter.evidenceIds).toEqual(['e1'])
    const none = computeFilteredAssumptions(baseResult.assumptions, [])
    expect(none.map((a) => a.suggestedState)).toEqual(baseResult.assumptions.map((a) => a.suggestedState))
    expect(none.every((a) => a.linked.evidenceIds.length === 0)).toBe(true)

    const themes = computeFilteredThemes(baseResult, filtered)
    expect(themes.find((t) => t.kind === 'topic' && t.title === 'Cleanup')?.sample.stories.evidenceIds).toEqual(['e1'])
  })

  it('returns exact drilldown records and explains why an empty set is empty', () => {
    const exact = filterAnswerStories([s1, s2, s3], DEFAULT_RESEARCH_FILTERS, { label: 'Paid', evidenceIds: ['e1'] })
    expect(exact.map((s) => s.evidence.id)).toEqual(['e1'])

    const none = filterCountedStories([s1, s2, s3], { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami', origin: 'found' })
    expect(emptySetReason([s1, s2, s3], none, { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami', origin: 'found' })).toBe('filtered_out')
    expect(emptySetReason([s1, s2, s3], [], { ...DEFAULT_RESEARCH_FILTERS, inclusion: 'excluded' })).toBe('excluded_only_filter')
    expect(emptySetReason([], [], DEFAULT_RESEARCH_FILTERS)).toBe('no_stories')
  })

  it('uses effective origin consistently without discarding initial discovery', () => {
    const linked = mkStory('e1', { effectiveOrigin: 'reply' }, { origin: 'web_search' })
    const replies = filterCountedStories([linked], { ...DEFAULT_RESEARCH_FILTERS, origin: 'reply' })
    const found = filterCountedStories([linked], { ...DEFAULT_RESEARCH_FILTERS, origin: 'found' })
    expect(replies).toEqual([linked])
    expect(found).toEqual([])
    expect(linked.evidence.origin).toBe('web_search')
    expect(computeFilteredSample(baseResult.sample, replies).replies.evidenceIds).toEqual(['e1'])
    expect(computeFilteredSample(baseResult.sample, replies).found.evidenceIds).toEqual([])
  })

  it('counts one story under earlier and later question versions without mixing stances', () => {
    const story = mkStory('e1', {
      questionVersions: [1, 2, 3],
      stances: [
        { id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'for', review: 'confirmed' },
        { id: 'a1', statement: 'Cleanup matters', questionVersion: 2, stance: 'against', review: 'unconfirmed' }
      ]
    })
    expect(storyVersions(story)).toEqual([1, 2, 3])
    const first = filterCountedStories([story], { ...DEFAULT_RESEARCH_FILTERS, questionVersion: 1 })
    const second = filterCountedStories([story], { ...DEFAULT_RESEARCH_FILTERS, questionVersion: 2 })
    const third = filterCountedStories([story], { ...DEFAULT_RESEARCH_FILTERS, questionVersion: 3 })
    const firstAssumption = computeFilteredAssumptions(baseResult.assumptions, first)[0]!
    const secondAssumption = computeFilteredAssumptions(baseResult.assumptions, second)[0]!
    expect(firstAssumption.support).toEqual({ evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 })
    expect(firstAssumption.counter.evidenceIds).toEqual([])
    expect(secondAssumption.support.evidenceIds).toEqual([])
    expect(secondAssumption.counter).toEqual({ evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 1 })
    expect(third.map((story) => story.evidence.id)).toEqual(['e1'])
    expect(computeFilteredSample(baseResult.sample, filterCountedStories([story], DEFAULT_RESEARCH_FILTERS)).stories.evidenceIds).toEqual(['e1'])
  })

  it('omits empty historic assumption themes and preserves exact thread and message drilldown units', () => {
    const obsolete = { ...baseResult.assumptions[0]!, id: 'old', inCurrentQuestion: false }
    const result = { ...baseResult, assumptions: [obsolete, ...baseResult.assumptions] }
    expect(computeFilteredThemes(result, [s1]).some((theme) => theme.title === obsolete.statement && theme.kind === 'assumption')).toBe(true)
    const onlyHistoric = { ...result, assumptions: [{ ...obsolete, statement: 'Earlier assumption' }] }
    expect(computeFilteredThemes(onlyHistoric, [s1]).filter((theme) => theme.kind === 'assumption')).toEqual([])

    const messages = unitDrilldown('messages', baseResult.sample.messages)
    expect(drilldownSize(messages)).toBe(2)
    expect(messages.evidenceIds).toEqual(['e1'])
    expect(messages.units?.records.map((unit) => unit.id)).toEqual(['m1', 'm2'])
    const threads = unitDrilldown('threads', baseResult.sample.threads)
    expect(drilldownSize(threads)).toBe(2)
    expect(threads.evidenceIds).toEqual(['e1', 'e2', 'e3'])
    expect(threads.units?.records.map((unit) => unit.id)).toEqual(['t1', 't2'])
  })
})

describe('one counting rule for the summary and the filtered tabs (review round 3)', () => {
  const confirmedAll = Object.fromEntries(Object.keys(mkStory('x').reviews).map((label) => [label, 'confirmed'])) as AnalysisStory['reviews']
  const link = (over: Partial<StoryStance>): StoryStance => ({ id: 'a1', statement: 'Cleanup matters', questionVersion: 1, stance: 'for', review: 'unconfirmed', ...over })
  const counts = (stories: AnalysisStory[]) => sampleCounts(stories, new Set(), new Set())

  it('R59: a stance the owner corrected or confirmed decides the count against an unreviewed AI stance of a later search', () => {
    const corrected = mkStory('e1', { stances: [link({ stance: 'against', review: 'corrected' }), link({ questionVersion: 2, stance: 'for' })] })
    expect(storyAssumptionStance(corrected, 'a1')).toEqual({ stance: 'against', unconfirmedLabels: 0 })
    const tally = assumptionCounts([corrected], 'a1')
    expect(tally).toMatchObject({ suggestedState: 'insufficient', support: { evidenceIds: [] }, unclear: { evidenceIds: [] },
      counter: { evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 } })
    const confirmed = mkStory('e2', { stances: [link({ stance: 'for', review: 'confirmed' }), link({ questionVersion: 2, stance: 'against' })] })
    expect(assumptionCounts([confirmed], 'a1')).toMatchObject({ suggestedState: 'insufficient', support: { evidenceIds: ['e2'] } })
    // The owner said unclear: an AI stance does not turn the story into evidence either way.
    const unclear = mkStory('e3', { stances: [link({ stance: 'unclear', review: 'corrected' }), link({ questionVersion: 2, stance: 'for' })] })
    expect(assumptionCounts([unclear], 'a1')).toMatchObject({ suggestedState: 'no_data', unclear: { evidenceIds: ['e3'] } })
    // Two owner reviews: the one for the latest question version stands, whatever order they are stored in.
    const twice = mkStory('e4', { stances: [link({ questionVersion: 2, stance: 'for', review: 'corrected' }), link({ stance: 'against', review: 'confirmed' })] })
    expect(storyAssumptionStance(twice, 'a1')?.stance).toBe('for')
    // No owner review: the AI stances count when they agree, and every one of them is an unconfirmed label of the count.
    const disagree = mkStory('e5', { stances: [link({ stance: 'against' }), link({ questionVersion: 2, stance: 'for' })] })
    expect(assumptionCounts([disagree], 'a1').unclear).toEqual({ evidenceIds: ['e5'], unconfirmed: 1, unconfirmedLabels: 2 })
    const agree = mkStory('e6', { stances: [link({ stance: 'for' }), link({ questionVersion: 2, stance: 'unclear' })] })
    expect(assumptionCounts([agree], 'a1').support).toEqual({ evidenceIds: ['e6'], unconfirmed: 1, unconfirmedLabels: 2 })
    // For, against and unclear always add up to the linked stories.
    const all = assumptionCounts([corrected, confirmed, unclear, twice, disagree, agree, mkStory('e7')], 'a1')
    expect([...all.support.evidenceIds, ...all.counter.evidenceIds, ...all.unclear.evidenceIds].sort()).toEqual(all.linked.evidenceIds)
    expect(all.linked.evidenceIds).toEqual(['e1', 'e2', 'e3', 'e4', 'e5', 'e6'])
  })

  it('R60: reviewing the labels a theme count is built from brings its unconfirmed numbers to zero', () => {
    const story = mkStory('e1', { payment: 'willing', scenario: 'search', theme: 'Cleanup', stances: [link({})] })
    const before = topicThemeCounts([story])
    expect(before.support).toEqual({ evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 3 })
    const reviewed = { ...story, reviews: { ...story.reviews, payment: 'confirmed', scenario: 'confirmed', theme: 'corrected' } } as AnalysisStory
    expect(topicThemeCounts([reviewed]).support).toEqual({ evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 })
    expect(counts([reviewed]).payment.willing).toEqual({ evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 })
    // The other labels of the story stay visible on the whole-story count.
    expect(counts([reviewed]).stories).toEqual({ evidenceIds: ['e1'], unconfirmed: 1, unconfirmedLabels: 7 })
    for (const part of ['counter', 'unclear'] as const) {
      const other = mkStory('e2', { payment: 'no_data', scenario: part === 'counter' ? 'alternative' : 'other' })
      expect(topicThemeCounts([other])[part]).toEqual({ evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 3 })
      expect(topicThemeCounts([{ ...other, reviews: confirmedAll }])[part]).toEqual({ evidenceIds: ['e2'], unconfirmed: 0, unconfirmedLabels: 0 })
    }
  })

  it('R130: a story that waits for AI labels is in no payment, scenario, price or stance bucket and has no unconfirmed labels', () => {
    const waiting = mkStory('e1', { labelled: false, payment: 'no_data', price: null, scenario: 'other', theme: '', stances: [link({ stance: 'unclear' })] })
    const sample = counts([waiting])
    expect(PAYMENT_STATES.flatMap((state) => sample.payment[state].evidenceIds)).toEqual([])
    expect(STORY_SCENARIOS.flatMap((scenario) => sample.scenarios[scenario].evidenceIds)).toEqual([])
    expect(sample.unknownPrice.evidenceIds).toEqual([])
    expect(sample.pendingLabels).toEqual({ evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 })
    expect(sample.stories).toEqual({ evidenceIds: ['e1'], unconfirmed: 0, unconfirmedLabels: 0 })
    expect(assumptionCounts([waiting], 'a1')).toMatchObject({ suggestedState: 'no_data', linked: { evidenceIds: [] }, unclear: { evidenceIds: [] } })
    const matches = (labels: ResearchFilters['labels']) => matchesNonInclusionFilters(waiting, { ...DEFAULT_RESEARCH_FILTERS, labels })
    expect([matches('pending'), matches('unconfirmed'), matches('confirmed')]).toEqual([true, false, false])
    // What the owner sets on such a story is a real value and is counted.
    const owned = { ...waiting, payment: 'paid', reviews: { ...waiting.reviews, payment: 'corrected' },
      stances: [link({ stance: 'against', review: 'corrected' })] } as AnalysisStory
    expect(counts([owned]).payment.paid.evidenceIds).toEqual(['e1'])
    expect(assumptionCounts([owned], 'a1').counter.evidenceIds).toEqual(['e1'])
    // A labelled story with one question version still pending: only that version's stance waits.
    const partly = mkStory('e2', { pendingQuestionVersions: [2], stances: [link({ stance: 'for' }), link({ questionVersion: 2, stance: 'unclear' })] })
    expect(assumptionCounts([partly], 'a1').support).toEqual({ evidenceIds: ['e2'], unconfirmed: 1, unconfirmedLabels: 1 })
    expect(counts([partly]).stories.unconfirmedLabels).toBe(10)
  })

  it('R134: one region, whatever Unicode form, letter case or spacing its name was typed in', () => {
    const composed = 'S\u00e3o Paulo'
    const combining = 'Sa\u0303o  paulo '
    expect(composed).not.toBe(combining.normalize('NFD'))
    expect(regionKey(combining)).toBe(regionKey(composed))
    expect(regionKey('Miami\u0301')).toBe(regionKey('MIAM\u00cd'))
    expect(regionKey('Miami')).not.toBe(regionKey('Miam\u00ed'))
    const stories = [mkStory('e1', {}, { region: composed }), mkStory('e2', {}, { region: combining }), mkStory('e3', {}, { region: ' ' })]
    expect(researchRegions(stories)).toEqual(['', composed])
    expect(counts(stories).regions.map((row) => [row.region, row.count.evidenceIds])).toEqual([['', ['e3']], [composed, ['e1', 'e2']]])
    for (const typed of [composed, combining, combining.toUpperCase()]) {
      expect(filterCountedStories(stories, { ...DEFAULT_RESEARCH_FILTERS, region: typed }).map((s) => s.evidence.id)).toEqual(['e1', 'e2'])
    }
    expect(filterCountedStories(stories, { ...DEFAULT_RESEARCH_FILTERS, region: '' }).map((s) => s.evidence.id)).toEqual(['e3'])
  })

  it('R135: the supporting, contradicting and unclear stories of a theme are a partition with purchase and payment first', () => {
    const both = mkStory('e1', { payment: 'paid', scenario: 'alternative' })
    const purchase = mkStory('e2', { payment: 'no_data', scenario: 'purchase' })
    const found = topicThemeCounts([both, purchase])
    expect([found.support.evidenceIds, found.counter.evidenceIds, found.unclear.evidenceIds]).toEqual([['e1', 'e2'], [], []])
    const group = PAYMENT_STATES.flatMap((payment) => STORY_SCENARIOS.flatMap((scenario) => [true, false].map((labelled) =>
      mkStory(`${payment}-${scenario}-${labelled}`, { payment, scenario, labelled }))))
    const parts = topicThemeCounts(group)
    const listed = [...parts.support.evidenceIds, ...parts.counter.evidenceIds, ...parts.unclear.evidenceIds]
    expect(listed).toHaveLength(group.length)
    expect(new Set(listed)).toEqual(new Set(group.map((story) => story.evidence.id)))
    expect(parts.counter.evidenceIds).toEqual(['free-alternative-true', 'free-search-true', 'no_data-alternative-true', 'no_data-search-true'])
    // A placeholder decides nothing: every story that waits for labels is unclear.
    expect(group.filter((story) => !story.labelled).every((story) => parts.unclear.evidenceIds.includes(story.evidence.id))).toBe(true)
    const themes = computeFilteredThemes({ questionVersion: 1, stories: group, sample: { ...counts(group), threads: [], messages: [] }, themes: [], assumptions: [], collectionIssues: [] }, group)
    expect(themes).toHaveLength(1)
    expect(themes[0]).toMatchObject(parts)
  })

  it('DEC-079: a purchase or a payment is counted apart from a stated willingness to pay, each story once', () => {
    const paid = mkStory('paid', { payment: 'paid', scenario: 'alternative' })
    const bought = mkStory('bought', { payment: 'no_data', scenario: 'purchase' })
    // A willingness to pay stated in a story that also tells of a purchase is a purchase: the stronger evidence decides.
    const boughtAndWilling = mkStory('bought-willing', { payment: 'willing', scenario: 'purchase' })
    const willing = mkStory('willing', { payment: 'willing', scenario: 'search' })
    const waiting = mkStory('waiting', { labelled: false, payment: 'willing', scenario: 'other' })
    const found = topicThemeCounts([paid, bought, boughtAndWilling, willing, waiting])
    expect(found.paid.evidenceIds).toEqual(['paid', 'bought', 'bought-willing'])
    expect(found.willing.evidenceIds).toEqual(['willing'])
    // The theme's "for" side is still both together, so nothing that read it changes.
    expect(found.support.evidenceIds).toEqual(['paid', 'bought', 'bought-willing', 'willing'])
    expect(found.unclear.evidenceIds).toEqual(['waiting'])
    const group = PAYMENT_STATES.flatMap((payment) => STORY_SCENARIOS.map((scenario) => mkStory(`${payment}-${scenario}`, { payment, scenario })))
    const parts = topicThemeCounts(group)
    expect(parts.paid.evidenceIds.filter((id) => parts.willing.evidenceIds.includes(id))).toEqual([])
    expect(new Set([...parts.paid.evidenceIds, ...parts.willing.evidenceIds])).toEqual(new Set(parts.support.evidenceIds))
  })
})
