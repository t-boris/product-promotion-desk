import {
  PAYMENT_STATES,
  STORY_LABELS,
  STORY_SCENARIOS,
  type AnalysisResult,
  type AnalysisStory,
  MIN_DECISIVE_STORIES,
  type AssumptionState,
  type AssumptionSummary,
  type EvidenceOrigin,
  type PaymentState,
  type ResearchCount,
  type ResearchSample,
  type ResearchTheme,
  type ResearchUnit,
  type Stance,
  type StoryLabel,
  type StoryStance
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

/**
 * A label the AI has not produced yet: the story still waits for labelling and the owner gave no value of their own.
 * Its stored value is a placeholder. It is never counted, never offered for confirmation and never an unconfirmed AI label.
 */
export function labelAwaitingAi(story: AnalysisStory, label: StoryLabel): boolean {
  return !story.labelled && story.reviews[label] === 'unconfirmed'
}

/** The same for a stance link: the story, or this question version of it, still waits for labelling. */
export function stanceAwaitingAi(story: AnalysisStory, stance: StoryStance): boolean {
  return stance.review === 'unconfirmed' &&
    (!story.labelled || Boolean(story.pendingQuestionVersions?.includes(stance.questionVersion)))
}

/** Pending extraction is distinct from a known no-data or other label. An explicit owner review still supplies a value. */
export function hasClassification(story: AnalysisStory, label: 'payment' | 'scenario'): boolean {
  return !labelAwaitingAi(story, label)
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

/** AI labels among `labels` that the owner has not reviewed. A placeholder that waits for the AI is not one of them. */
function unconfirmedAmong(story: AnalysisStory, labels: readonly StoryLabel[]): number {
  return labels.filter((label) => story.reviews[label] === 'unconfirmed' && !labelAwaitingAi(story, label)).length
}

export function storyUnconfirmedLabelCount(story: AnalysisStory): number {
  return (
    unconfirmedAmong(story, STORY_LABELS) +
    story.stances.filter((stance) => stance.review === 'unconfirmed' && !stanceAwaitingAi(story, stance)).length
  )
}

export function storyHasUnconfirmed(story: AnalysisStory): boolean {
  return storyUnconfirmedLabelCount(story) > 0
}

/**
 * Qualitative assumption state suggestion from included verifiable story stances.
 * Never produces a numeric confidence score (REQ-023).
 */
export function suggestAssumptionState(forCount: number, againstCount: number): AssumptionState {
  if (forCount <= 0 && againstCount <= 0) return 'no_data'
  // One or two stories show that something happens. They say nothing about how common it is, so they decide nothing.
  if (forCount + againstCount < MIN_DECISIVE_STORIES) return 'insufficient'
  // A side leads only when it has at least twice the stories of the other.
  if (forCount >= againstCount * 2) return 'supported'
  if (againstCount >= forCount * 2) return 'contested'
  return 'mixed'
}

/** One spelling of a region name: composed Unicode form, single inner spaces, no outer ones. */
function regionName(region: string): string {
  return region.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/**
 * The one identity of a region for the filter options, the filter itself and every count.
 * The same name typed in another Unicode form, letter case or spacing is the same region.
 * Lower-casing is locale-independent, so the key does not depend on the computer's language.
 */
export function regionKey(region: string): string {
  return regionName(region).toLowerCase()
}

/** One display spelling for every normalized region, including an explicit unknown key. */
export function researchRegions(stories: AnalysisStory[]): string[] {
  const names = new Map<string, string>()
  for (const story of stories) {
    const region = regionName(story.evidence.region)
    const key = regionKey(region)
    if (!names.has(key)) names.set(key, region)
  }
  return [...names.values()].sort()
}

/**
 * Matches all non-inclusion filters. Stories without a region NEVER match a named region such as Miami.
 */
export function matchesNonInclusionFilters(story: AnalysisStory, filters: ResearchFilters): boolean {
  if (filters.region !== '*') {
    const region = regionKey(story.evidence.region)
    if (regionKey(filters.region) === '') {
      if (region !== '') return false
    } else if (region !== regionKey(filters.region)) {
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
  if (filters.labels === 'confirmed' && (storyHasUnconfirmed(scoped) || storyLabelsPending(scoped))) return false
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

/**
 * A count with its exact membership. With `labels`, only those labels feed the count, so reviewing them brings
 * its unconfirmed numbers to zero; without, every label and stance link of the stories does.
 */
export function countStories(stories: AnalysisStory[], labels?: StoryLabel | readonly StoryLabel[]): ResearchCount {
  const feeding = labels === undefined ? undefined : typeof labels === 'string' ? [labels] : labels
  const open = (story: AnalysisStory): number =>
    feeding ? unconfirmedAmong(story, feeding) : storyUnconfirmedLabelCount(story)
  return {
    evidenceIds: stories.map((story) => story.evidence.id),
    unconfirmed: stories.filter((story) => open(story) > 0).length,
    unconfirmedLabels: stories.reduce((total, story) => total + open(story), 0)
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
 * Every count of a sample except its thread and message units. The core summary and the filtered tabs
 * both call this, so a number cannot differ between them.
 */
export function sampleCounts(
  stories: AnalysisStory[],
  replyIds: ReadonlySet<Id>,
  knownMessages: ReadonlySet<Id>
): Omit<ResearchSample, 'threads' | 'messages'> {
  const isReply = (story: AnalysisStory): boolean =>
    effectiveStoryOrigin(story) === 'reply' || replyIds.has(story.evidence.id)
  const dates = stories.flatMap((story) => (story.evidence.publishedAt ? [story.evidence.publishedAt] : [])).sort()
  return {
    stories: countStories(stories),
    found: countStories(stories.filter((story) =>
      !isReply(story) && ['web_search', 'community'].includes(effectiveStoryOrigin(story)))),
    replies: countStories(stories.filter(isReply)),
    manual: countStories(stories.filter((story) => !isReply(story) && effectiveStoryOrigin(story) === 'owner_link')),
    payment: Object.fromEntries(PAYMENT_STATES.map((value) => [
      value,
      countStories(stories.filter((story) => hasClassification(story, 'payment') && story.payment === value), 'payment')
    ])) as ResearchSample['payment'],
    scenarios: Object.fromEntries(STORY_SCENARIOS.map((value) => [
      value,
      countStories(stories.filter((story) => hasClassification(story, 'scenario') && story.scenario === value), 'scenario')
    ])) as ResearchSample['scenarios'],
    regions: researchRegions(stories).map((region) => ({
      region,
      count: countStories(stories.filter((story) => regionKey(story.evidence.region) === regionKey(region)))
    })),
    unknownDate: countStories(stories.filter((story) => !story.evidence.publishedAt)),
    // A story that waits for labels has no known price yet. It is under pending labels, not here.
    unknownPrice: countStories(stories.filter((story) => story.price === null && !labelAwaitingAi(story, 'price')), 'price'),
    unknownMessages: countStories(stories.filter((story) => !knownMessages.has(story.evidence.id))),
    pendingLabels: countStories(stories.filter(storyLabelsPending)),
    earliestDate: dates[0] ?? null,
    latestDate: dates.at(-1) ?? null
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
  return {
    threads,
    messages,
    ...sampleCounts(
      filteredIncluded,
      new Set(baseSample.replies.evidenceIds),
      new Set(messages.flatMap((unit) => unit.evidenceIds))
    )
  }
}

/**
 * What one story says about one assumption, and how many unreviewed AI stance links that rests on.
 * The owner decides: a stance the owner confirmed or corrected is the story's stance, and of several
 * the one for the latest question version. An unreviewed AI stance from another search never cancels it.
 * Without an owner review, the AI stances count when they agree and the story is unclear when they do not.
 * Null when the story has no stance link for the assumption, or only ones that still wait for the AI.
 */
export function storyAssumptionStance(
  story: AnalysisStory,
  assumptionId: Id
): { stance: Stance; unconfirmedLabels: number } | null {
  const links = story.stances.filter((stance) => stance.id === assumptionId && !stanceAwaitingAi(story, stance))
  if (!links.length) return null
  const reviewed = links.filter((stance) => stance.review !== 'unconfirmed')
  if (reviewed.length) {
    const latest = reviewed.reduce((a, b) => (b.questionVersion >= a.questionVersion ? b : a))
    return { stance: latest.stance, unconfirmedLabels: 0 }
  }
  const values = new Set(links.filter((stance) => stance.stance !== 'unclear').map((stance) => stance.stance))
  return { stance: values.size === 1 ? [...values][0]! : 'unclear', unconfirmedLabels: links.length }
}

/** For, against and unclear are a partition of the linked stories of one assumption. */
export function assumptionCounts(
  stories: AnalysisStory[],
  assumptionId: Id
): Pick<AssumptionSummary, 'linked' | 'support' | 'counter' | 'unclear' | 'suggestedState'> {
  const resolved = stories.flatMap((story) => {
    const own = storyAssumptionStance(story, assumptionId)
    return own ? [{ id: story.evidence.id, ...own }] : []
  })
  const tally = (value?: Stance): ResearchCount => {
    const selected = value ? resolved.filter((entry) => entry.stance === value) : resolved
    return {
      evidenceIds: selected.map((entry) => entry.id),
      unconfirmed: selected.filter((entry) => entry.unconfirmedLabels > 0).length,
      unconfirmedLabels: selected.reduce((total, entry) => total + entry.unconfirmedLabels, 0)
    }
  }
  const support = tally('for')
  const counter = tally('against')
  return {
    linked: tally(),
    support,
    counter,
    unclear: tally('unclear'),
    suggestedState: suggestAssumptionState(support.evidenceIds.length, counter.evidenceIds.length)
  }
}

/**
 * Counts follow the filtered stories. The suggested state and the owner's confirmation belong to the
 * assumption over the complete study, so a filter never changes what is shown as its state or what Confirm saves.
 */
export function computeFilteredAssumptions(
  baseAssumptions: AssumptionSummary[],
  filteredIncluded: AnalysisStory[]
): AssumptionSummary[] {
  return baseAssumptions.map((assumption) => {
    const { linked, support, counter, unclear } = assumptionCounts(filteredIncluded, assumption.id)
    return { ...assumption, linked, support, counter, unclear }
  })
}

/** The labels that decide a story's place in a topic theme. Reviewing them brings the theme's unconfirmed numbers to zero. */
const TOPIC_THEME_LABELS = ['theme', 'payment', 'scenario'] as const

/** Stories grouped by their theme label, whatever its letter case. */
export function topicGroups(stories: AnalysisStory[]): AnalysisStory[][] {
  const topics = new Map<string, AnalysisStory[]>()
  for (const story of stories) {
    if (!story.theme) continue
    const key = story.theme.normalize('NFC').toLowerCase()
    topics.set(key, [...(topics.get(key) ?? []), story])
  }
  return [...topics.values()]
}

/**
 * A topic theme's stories, each counted once. A purchase or a payment that happened comes first; then a stated willingness to pay
 * without one (a promise is weaker evidence of demand than a purchase, so the two are counted apart); otherwise an alternative or a
 * search without a deal; every other story is unclear. A payment or scenario label that still waits for the AI decides nothing.
 */
export function topicThemeCounts(group: AnalysisStory[]): Required<Pick<ResearchTheme, 'support' | 'paid' | 'willing' | 'counter' | 'unclear'>> {
  const payment = (story: AnalysisStory): PaymentState | null => (hasClassification(story, 'payment') ? story.payment : null)
  const scenario = (story: AnalysisStory) => (hasClassification(story, 'scenario') ? story.scenario : null)
  const paid = (story: AnalysisStory): boolean => payment(story) === 'paid' || scenario(story) === 'purchase'
  const willing = (story: AnalysisStory): boolean => !paid(story) && payment(story) === 'willing'
  const supports = (story: AnalysisStory): boolean => paid(story) || willing(story)
  const counters = (story: AnalysisStory): boolean =>
    !supports(story) && (scenario(story) === 'alternative' || scenario(story) === 'search')
  return {
    support: countStories(group.filter(supports), TOPIC_THEME_LABELS),
    paid: countStories(group.filter(paid), TOPIC_THEME_LABELS),
    willing: countStories(group.filter(willing), TOPIC_THEME_LABELS),
    counter: countStories(group.filter(counters), TOPIC_THEME_LABELS),
    unclear: countStories(group.filter((story) => !supports(story) && !counters(story)), TOPIC_THEME_LABELS)
  }
}

export function computeFilteredThemes(
  baseResult: AnalysisResult,
  filteredIncluded: AnalysisStory[]
): ResearchTheme[] {
  const themes: ResearchTheme[] = []
  for (const group of topicGroups(filteredIncluded)) {
    themes.push({
      title: group[0]!.theme,
      kind: 'topic',
      ...topicThemeCounts(group),
      sample: computeFilteredSample(baseResult.sample, group)
    })
  }
  for (const assumption of computeFilteredAssumptions(baseResult.assumptions, filteredIncluded)) {
    const linked = new Set(assumption.linked.evidenceIds)
    const group = filteredIncluded.filter((story) => linked.has(story.evidence.id))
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
