import {
  PAYMENT_STATES,
  STORY_SCENARIOS,
  type AnalysisResult,
  type AnalysisStory,
  type AssumptionState,
  type AssumptionSummary,
  type EvidenceOrigin,
  type PaymentState,
  type ResearchCount,
  type ResearchSample,
  type ResearchTheme,
  type ResearchUnit,
  type Stance,
  type StoryLabel
} from './research'
import type { Id } from './types'

export type InclusionFilter = 'included' | 'all' | 'excluded'
export type OriginFilter = 'all' | 'reply' | 'found' | EvidenceOrigin
export type PaymentFilter = 'all' | PaymentState
export type LabelsFilter = 'all' | 'unconfirmed' | 'confirmed' | 'pending'
export type QuestionVersionFilter = 'all' | 'unknown' | number

export interface ResearchFilters {
  inclusion: InclusionFilter
  /** '*' means all regions, '' means region unknown, any non-empty string matches that stated region only. */
  region: string
  origin: OriginFilter
  payment: PaymentFilter
  labels: LabelsFilter
  questionVersion: QuestionVersionFilter
}

export interface ResearchDrilldown {
  label: string
  evidenceIds: Id[]
  detail?: string
  detailLiteral?: boolean
  snapshotId?: Id
  questionVersion?: QuestionVersionFilter
  units?: { kind: 'threads' | 'messages'; records: ResearchUnit[] }
}

export type ResearchDrilldownOptions = Omit<ResearchDrilldown, 'label' | 'evidenceIds'>

export function drilldownSize(drilldown: ResearchDrilldown): number {
  return drilldown.units?.records.length ?? drilldown.evidenceIds.length
}

export function effectiveStoryOrigin(story: AnalysisStory): EvidenceOrigin {
  return story.effectiveOrigin ?? story.evidence.origin
}

export function storyVersions(story: AnalysisStory): number[] {
  return [...new Set([
    ...(story.questionVersion === null ? [] : [story.questionVersion]),
    ...(story.questionVersions ?? []),
    ...story.stances.map((stance) => stance.questionVersion)
  ])].sort((a, b) => a - b)
}

export function storyLabelsPending(story: AnalysisStory): boolean {
  return !story.labelled || Boolean(story.pendingQuestionVersions?.length) || Boolean(story.awaitingSourceRefresh)
}

/** Pending extraction is distinct from a known no-data or other label. An explicit owner review still supplies a value. */
export function hasClassification(story: AnalysisStory, label: 'payment' | 'scenario'): boolean {
  return story.labelled || story.reviews[label] !== 'unconfirmed'
}

export function versionScopedStory(story: AnalysisStory, version: QuestionVersionFilter): AnalysisStory {
  if (version === 'all') return story
  return {
    ...story,
    questionVersions: storyVersions(story),
    ...(story.pendingQuestionVersions && { pendingQuestionVersions: story.pendingQuestionVersions.filter((v) => v === version) }),
    stances: story.stances.filter((stance) => stance.questionVersion === version)
  }
}

export const DEFAULT_RESEARCH_FILTERS: ResearchFilters = {
  inclusion: 'included',
  region: '*',
  origin: 'all',
  payment: 'all',
  labels: 'all',
  questionVersion: 'all'
}

export function hasActiveFilters(filters: ResearchFilters): boolean {
  return (
    filters.inclusion !== 'included' ||
    filters.region !== '*' ||
    filters.origin !== 'all' ||
    filters.payment !== 'all' ||
    filters.labels !== 'all' ||
    filters.questionVersion !== 'all'
  )
}

export function hasNarrowingFilters(filters: ResearchFilters): boolean {
  return (
    filters.region !== '*' ||
    filters.origin !== 'all' ||
    filters.payment !== 'all' ||
    filters.labels !== 'all' ||
    filters.questionVersion !== 'all'
  )
}

export function storyHasUnconfirmed(story: AnalysisStory): boolean {
  return (
    Object.values(story.reviews).includes('unconfirmed') ||
    story.stances.some((stance) => stance.review === 'unconfirmed')
  )
}

export function storyUnconfirmedLabelCount(story: AnalysisStory): number {
  return (
    Object.values(story.reviews).filter((review) => review === 'unconfirmed').length +
    story.stances.filter((stance) => stance.review === 'unconfirmed').length
  )
}

/**
 * Qualitative assumption state suggestion from included verifiable story stances.
 * Never produces a numeric confidence score (REQ-023).
 */
export function suggestAssumptionState(forCount: number, againstCount: number): AssumptionState {
  if (forCount <= 0 && againstCount <= 0) return 'no_data'
  if (forCount > 0 && againstCount <= 0) return 'supported'
  if (againstCount > 0 && forCount <= 0) return 'contested'
  if (forCount > againstCount) return 'supported'
  if (againstCount > forCount) return 'contested'
  return 'mixed'
}

/**
 * Matches all non-inclusion filters. Stories without a region NEVER match a named region such as Miami.
 */
export function regionKey(region: string): string {
  return region.trim().toLocaleLowerCase()
}

/** One display spelling for every normalized region, including an explicit unknown key. */
export function researchRegions(stories: AnalysisStory[]): string[] {
  const names = new Map<string, string>()
  for (const story of stories) {
    const region = story.evidence.region.trim()
    const key = regionKey(region)
    if (!names.has(key)) names.set(key, region)
  }
  return [...names.values()].sort()
}

export function matchesNonInclusionFilters(story: AnalysisStory, filters: ResearchFilters): boolean {
  if (filters.region !== '*') {
    const region = story.evidence.region.trim()
    if (filters.region === '') {
      if (region !== '') return false
    } else if (regionKey(region) !== regionKey(filters.region)) {
      return false
    }
  }
  if (filters.origin !== 'all') {
    const origin = effectiveStoryOrigin(story)
    if (filters.origin === 'found') {
      if (origin !== 'web_search' && origin !== 'community') return false
    } else if (origin !== filters.origin) {
      return false
    }
  }
  if (filters.payment !== 'all' && (!hasClassification(story, 'payment') || story.payment !== filters.payment)) return false
  const scoped = versionScopedStory(story, filters.questionVersion)
  if (filters.labels === 'unconfirmed' && !storyHasUnconfirmed(scoped)) return false
  if (filters.labels === 'confirmed' && storyHasUnconfirmed(scoped)) return false
  if (filters.labels === 'pending' && !storyLabelsPending(scoped)) return false
  if (filters.questionVersion !== 'all') {
    const versions = storyVersions(story)
    if (filters.questionVersion === 'unknown') {
      if (versions.length !== 0) return false
    } else if (!versions.includes(filters.questionVersion)) {
      return false
    }
  }
  return true
}

export function matchesResearchFilters(story: AnalysisStory, filters: ResearchFilters): boolean {
  if (filters.inclusion === 'included' && !story.evidence.counts) return false
  if (filters.inclusion === 'excluded' && story.evidence.counts) return false
  return matchesNonInclusionFilters(story, filters)
}

/**
 * Stories eligible for analysis counts (Statistics, Conclusions, Assumption tallies).
 * Excluded and unverifiable stories NEVER enter analysis counts.
 */
export function filterCountedStories(stories: AnalysisStory[], filters: ResearchFilters): AnalysisStory[] {
  if (filters.inclusion === 'excluded') return []
  return stories.filter((story) => story.evidence.counts && matchesNonInclusionFilters(story, filters))
    .map((story) => versionScopedStory(story, filters.questionVersion))
}

/**
 * Stories shown in Answers: exact drilldown records when a count was clicked,
 * otherwise stories matching the shared filters.
 */
export function filterAnswerStories(
  stories: AnalysisStory[],
  filters: ResearchFilters,
  drilldown: ResearchDrilldown | null
): AnalysisStory[] {
  if (drilldown) {
    const wanted = new Set(drilldown.evidenceIds)
    return stories.filter((story) => wanted.has(story.evidence.id))
      .map((story) => versionScopedStory(story, drilldown.questionVersion ?? filters.questionVersion))
  }
  return stories.filter((story) => matchesResearchFilters(story, filters))
    .map((story) => versionScopedStory(story, filters.questionVersion))
}

export function countStories(stories: AnalysisStory[], label?: StoryLabel): ResearchCount {
  return {
    evidenceIds: stories.map((story) => story.evidence.id),
    unconfirmed: stories.filter((story) =>
      label ? story.reviews[label] === 'unconfirmed' : storyHasUnconfirmed(story)
    ).length,
    unconfirmedLabels: stories.reduce(
      (total, story) =>
        total +
        (label ? Number(story.reviews[label] === 'unconfirmed') : storyUnconfirmedLabelCount(story)),
      0
    )
  }
}

function subsetUnits(units: ResearchUnit[], allowed: Set<Id>): ResearchUnit[] {
  return units
    .map((unit) => ({ ...unit, evidenceIds: unit.evidenceIds.filter((id) => allowed.has(id)) }))
    .filter((unit) => unit.evidenceIds.length > 0)
}

export function unitDrilldown(kind: 'threads' | 'messages', records: ResearchUnit[]): ResearchDrilldown {
  return {
    label: kind === 'threads' ? 'Source threads' : 'Unique messages',
    evidenceIds: [...new Set(records.flatMap((record) => record.evidenceIds))],
    units: { kind, records }
  }
}

export function countUnits(units: ResearchUnit[], stories: AnalysisStory[]) {
  const ids = new Set(units.flatMap((unit) => unit.evidenceIds))
  const matched = stories.filter((story) => ids.has(story.evidence.id))
  const unconfirmedIds = new Set(matched.filter(storyHasUnconfirmed).map((story) => story.evidence.id))
  return {
    units: units.length,
    unconfirmed: units.filter((unit) => unit.evidenceIds.some((id) => unconfirmedIds.has(id))).length,
    unconfirmedLabels: matched.reduce((sum, story) => sum + storyUnconfirmedLabelCount(story), 0)
  }
}

/**
 * Computes sample counts over a filtered subset of included verifiable stories,
 * reusing the exact canonical thread and message unit identities from the server sample.
 */
export function computeFilteredSample(
  baseSample: ResearchSample,
  filteredIncluded: AnalysisStory[]
): ResearchSample {
  const allowed = new Set(filteredIncluded.map((story) => story.evidence.id))
  const threads = subsetUnits(baseSample.threads, allowed)
  const messages = subsetUnits(baseSample.messages, allowed)
  const knownMessages = new Set(messages.flatMap((unit) => unit.evidenceIds))
  const replyIds = new Set(baseSample.replies.evidenceIds)
  const replies = filteredIncluded.filter(
    (story) => effectiveStoryOrigin(story) === 'reply' || replyIds.has(story.evidence.id)
  )
  const found = filteredIncluded.filter(
    (story) =>
      !replyIds.has(story.evidence.id) &&
      (effectiveStoryOrigin(story) === 'web_search' || effectiveStoryOrigin(story) === 'community')
  )
  const manual = filteredIncluded.filter(
    (story) => !replyIds.has(story.evidence.id) && effectiveStoryOrigin(story) === 'owner_link'
  )
  const dates = filteredIncluded.flatMap((story) => (story.evidence.publishedAt ? [story.evidence.publishedAt] : [])).sort()
  const regions = researchRegions(filteredIncluded)
  const payment = Object.fromEntries(
    PAYMENT_STATES.map((value) => [
      value,
      countStories(
        filteredIncluded.filter((story) => hasClassification(story, 'payment') && story.payment === value),
        'payment'
      )
    ])
  ) as ResearchSample['payment']
  const scenarios = Object.fromEntries(
    STORY_SCENARIOS.map((value) => [
      value,
      countStories(
        filteredIncluded.filter((story) => hasClassification(story, 'scenario') && story.scenario === value),
        'scenario'
      )
    ])
  ) as ResearchSample['scenarios']
  return {
    stories: countStories(filteredIncluded),
    threads,
    messages,
    found: countStories(found),
    replies: countStories(replies),
    manual: countStories(manual),
    payment,
    scenarios,
    regions: regions.map((region) => ({
      region,
      count: countStories(filteredIncluded.filter((story) => regionKey(story.evidence.region) === regionKey(region)))
    })),
    unknownDate: countStories(filteredIncluded.filter((story) => !story.evidence.publishedAt)),
    unknownPrice: countStories(
      filteredIncluded.filter((story) => story.price === null),
      'price'
    ),
    unknownMessages: countStories(filteredIncluded.filter((story) => !knownMessages.has(story.evidence.id))),
    pendingLabels: countStories(filteredIncluded.filter(storyLabelsPending)),
    earliestDate: dates[0] ?? null,
    latestDate: dates.at(-1) ?? null
  }
}

function storyAssumptionStance(story: AnalysisStory, assumptionId: Id): Stance {
  const values = new Set(
    story.stances
      .filter((stance) => stance.id === assumptionId && stance.stance !== 'unclear')
      .map((stance) => stance.stance)
  )
  return values.size === 1 ? [...values][0]! : 'unclear'
}

function tallyAssumption(
  group: AnalysisStory[],
  assumptionId: Id,
  value?: Stance
): ResearchCount {
  const selected = value ? group.filter((story) => storyAssumptionStance(story, assumptionId) === value) : group
  return {
    evidenceIds: selected.map((story) => story.evidence.id),
    unconfirmed: selected.filter((story) =>
      story.stances.some((stance) => stance.id === assumptionId && stance.review === 'unconfirmed')
    ).length,
    unconfirmedLabels: selected.reduce(
      (total, story) =>
        total +
        story.stances.filter((stance) => stance.id === assumptionId && stance.review === 'unconfirmed').length,
      0
    )
  }
}

export function computeFilteredAssumptions(
  baseAssumptions: AssumptionSummary[],
  filteredIncluded: AnalysisStory[]
): AssumptionSummary[] {
  return baseAssumptions.map((assumption) => {
    const group = filteredIncluded.filter((story) =>
      story.stances.some((stance) => stance.id === assumption.id)
    )
    const linked = tallyAssumption(group, assumption.id)
    const support = tallyAssumption(group, assumption.id, 'for')
    const counter = tallyAssumption(group, assumption.id, 'against')
    const unclear = tallyAssumption(group, assumption.id, 'unclear')
    const suggestedState = suggestAssumptionState(
      support.evidenceIds.length,
      counter.evidenceIds.length
    )
    return {
      ...assumption,
      suggestedState,
      state: assumption.ownerState ?? suggestedState,
      linked,
      support,
      counter,
      unclear
    }
  })
}

export function computeFilteredThemes(
  baseResult: AnalysisResult,
  filteredIncluded: AnalysisStory[]
): ResearchTheme[] {
  const themes: ResearchTheme[] = []
  const topics = new Map<string, AnalysisStory[]>()
  for (const story of filteredIncluded) {
    if (!story.theme) continue
    const key = story.theme.toLocaleLowerCase()
    topics.set(key, [...(topics.get(key) ?? []), story])
  }
  for (const group of topics.values()) {
    const support = group.filter((story) => story.payment === 'paid' || story.payment === 'willing')
    const counter = group.filter((story) => story.scenario === 'alternative' || story.scenario === 'search')
    const unclear = group.filter((story) => !support.includes(story) && !counter.includes(story))
    themes.push({
      title: group[0]!.theme,
      kind: 'topic',
      support: countStories(support),
      counter: countStories(counter),
      unclear: countStories(unclear),
      sample: computeFilteredSample(baseResult.sample, group)
    })
  }
  for (const assumption of computeFilteredAssumptions(baseResult.assumptions, filteredIncluded)) {
    const group = filteredIncluded.filter((story) =>
      story.stances.some((stance) => stance.id === assumption.id)
    )
    if (!assumption.inCurrentQuestion && !group.length) continue
    themes.push({
      title: assumption.statement,
      kind: 'assumption',
      support: assumption.support,
      counter: assumption.counter,
      unclear: assumption.unclear,
      sample: computeFilteredSample(baseResult.sample, group)
    })
  }
  return themes
}

export type EmptySetReason = 'excluded_only_filter' | 'filtered_out' | 'all_excluded_or_deleted' | 'no_stories'

export function emptySetReason(
  allStories: AnalysisStory[],
  filteredCounted: AnalysisStory[],
  filters: ResearchFilters
): EmptySetReason | null {
  if (filteredCounted.length > 0) return null
  if (filters.inclusion === 'excluded') return 'excluded_only_filter'
  const totalIncluded = allStories.filter((story) => story.evidence.counts).length
  if (totalIncluded > 0) return 'filtered_out'
  if (allStories.length > 0) return 'all_excluded_or_deleted'
  return 'no_stories'
}
