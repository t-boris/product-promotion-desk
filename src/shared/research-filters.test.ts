import { describe, expect, it } from 'vitest'
import type { AnalysisResult, AnalysisStory, Evidence } from './research'
import {
  DEFAULT_RESEARCH_FILTERS,
  computeFilteredAssumptions,
  computeFilteredSample,
  computeFilteredThemes,
  emptySetReason,
  filterAnswerStories,
  filterCountedStories,
  suggestAssumptionState,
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
    expect(suggestAssumptionState(2, 0)).toBe('supported')
    expect(suggestAssumptionState(0, 2)).toBe('contested')
    expect(suggestAssumptionState(2, 2)).toBe('mixed')
    expect(suggestAssumptionState(3, 1)).toBe('supported')
    expect(suggestAssumptionState(1, 3)).toBe('contested')

    const filtered = filterCountedStories([s1, s2, s3], { ...DEFAULT_RESEARCH_FILTERS, region: 'Miami' })
    const assumptions = computeFilteredAssumptions(baseResult.assumptions, filtered)
    expect(assumptions[0]).toMatchObject({ id: 'a1', suggestedState: 'supported', ownerState: 'supported', state: 'supported' })
    expect(assumptions[1]).toMatchObject({ id: 'a2', suggestedState: 'contested', ownerState: null, state: 'contested' })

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
