import type { PreferredPlace } from './search-places'
import type { Id, IsoTime, OpportunityState, ProfileKind } from './types'

export const RESEARCH_STAGES = ['question', 'search', 'own_question', 'replies', 'summary', 'decision', 'ended'] as const
export type ResearchStage = (typeof RESEARCH_STAGES)[number]

export interface StudyRef {
  productId: Id
  studyId: Id
}

export interface StudyContext {
  audience: string
  geography: string
  language: string
  period: string
  hypothesis: string
  pendingDecision: string
  /** What found in the stories would change the owner's mind. Optional: empty means that nothing is judged when a search ends. */
  changeCondition: string
}

export type NewStudy = { productId: Id; question: string } & Partial<StudyContext>
export type StudyChanges = Partial<StudyContext & { question: string; stage: ResearchStage }>

export interface ResearchStudy extends StudyContext {
  id: Id
  productId: Id
  question: string
  version: number
  stage: ResearchStage
  paused: boolean
  newReplies: number
  summaryVersion: number | null
  summaryStale: boolean
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** Bounds of what the owner types into a study. The longest single assumption line is bounded by EVIDENCE_LIMITS.field. */
export const STUDY_LIMITS = { question: 1000, context: 500, hypothesis: 6000 } as const

const INVISIBLE = String.raw`\p{C}\p{Z}\u115F\u1160\u2800\u3164\uFFA0`
const INVISIBLE_EDGES = new RegExp(`^[${INVISIBLE}]+|[${INVISIBLE}]+$`, 'gu')
const INVISIBLE_ANY = new RegExp(`[${INVISIBLE}]`, 'gu')

/**
 * The text the owner typed without the spaces, control and format characters around it.
 * A text that shows nothing (only spaces, zero-width or blank filler characters) becomes empty.
 * Invisible characters inside a visible text stay: joiners are part of some scripts and emoji.
 */
export function visibleText(value: string): string {
  return value.replace(INVISIBLE_ANY, '') === '' ? '' : value.replace(INVISIBLE_EDGES, '')
}

export interface StudyPost {
  opportunityId: Id
  target: string
  account: string
  scheduledAt: IsoTime
  state: OpportunityState
}

export interface StudyDetail extends ResearchStudy {
  history: { version: number; question: string; createdAt: IsoTime }[]
  scheduledPosts: StudyPost[]
}

// ───────────── evidence (REQ-019, REQ-021, DEC-066) ─────────────

/** Where a record came from. A reply to the study's own thread is never mixed up with a discussion that was found. */
export const EVIDENCE_ORIGINS = ['web_search', 'community', 'reply', 'owner_link'] as const
export type EvidenceOrigin = (typeof EVIDENCE_ORIGINS)[number]

/** What is taken out of a story. An empty value means "not said", never zero and never a guess. */
export const EVIDENCE_FIELDS = ['situation', 'difficulty', 'action', 'outcome', 'spending'] as const
export type EvidenceField = (typeof EVIDENCE_FIELDS)[number]

/** What the owner may correct. A correction outlives every later search and recalculation. */
export const CORRECTABLE_FIELDS = ['summary', 'relevance', 'region', ...EVIDENCE_FIELDS, 'quote'] as const
export type CorrectableField = (typeof CORRECTABLE_FIELDS)[number]

/** The bounds of everything kept from a stranger's text. The database refuses longer values as well. */
export const EVIDENCE_LIMITS = { summary: 500, field: 240, quote: 200, title: 140, channel: 80, region: 80, conclusion: 4000, diagnostic: 400 } as const

export type SourceState = 'verifiable' | 'unverifiable'

export interface Evidence extends Record<CorrectableField, string> {
  id: Id
  studyId: Id
  url: string
  origin: EvidenceOrigin
  channel: string
  title: string
  /** YYYY-MM-DD when only the day is known, an ISO timestamp when given, null when the source does not say. */
  publishedAt: IsoTime | null
  included: boolean
  source: SourceState
  unverifiableAt: IsoTime | null
  /** True only for a record that may support a conclusion made now: included and still verifiable. */
  counts: boolean
  corrected: CorrectableField[]
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
  updatedAt: IsoTime
}

export type EvidenceCorrections = Partial<Record<CorrectableField, string | null>>
export type ResearchTranslation = Pick<Evidence, 'summary' | 'relevance' | EvidenceField>
export type EvidenceRef = StudyRef & { evidenceId: Id }

/** A frozen conclusion, with an explicit marker if prohibited personal data was subsequently redacted. */
export interface ResearchPrivacyRedaction {
  reason: 'privacy'
  redactedAt: IsoTime
  fields: string[]
}
export interface ConclusionSnapshot {
  id: Id
  studyId: Id
  questionVersion: number
  text: string
  evidence: { evidenceId: Id; url: string; origin: EvidenceOrigin; channel: string; summary: string; quote: string }[]
  createdAt: IsoTime
  privacyRedaction?: ResearchPrivacyRedaction
}

export interface EvidenceView {
  items: Evidence[]
  conclusions: ConclusionSnapshot[]
}

// Search is a list of independent reads. The renderer can submit a plan or retry one saved step,
// never findings, status changes or arbitrary connector instructions.
export interface SearchPlan {
  web: boolean
  phrases: string[]
  language: string
  period: string
  channelIds: Id[]
  links: { url: string; channelId: Id | null }[]
  /** Where to look first and why: guidance for the AI, which may read other sites too. Absent when none is named. */
  preferred?: PreferredPlace[]
  /** Sites never searched, as addresses (`reddit.com`): the program discards every found page of theirs. Absent when none is named. */
  excluded?: string[]
}

export type SearchSource = { kind: 'web' } | { kind: 'community'; channelId: Id } | { kind: 'link'; url: string; channelId: Id | null }
export type SearchStatus = 'pending' | 'found' | 'empty' | 'unreachable' | 'login' | 'partial' | 'failed' | 'removed' | 'interrupted'
export interface SearchResult {
  status: SearchStatus
  issue?: 'login' | 'unreachable'
  found: number
  detail?: string
  /** Found addresses the program discarded because they belong to an excluded place, by place. Absent when none was. */
  excluded?: { place: string; count: number }[]
  /** Found pages left out because a part of their site is excluded and nothing tells which part they belong to. Absent when none was. */
  unplaced?: number
}

export interface SearchView {
  version: number
  plan: SearchPlan
  channels: { id: Id; target: string; account: string }[]
  running: boolean
  runId: Id | null
  results: SearchResult[]
}

export function searchSources(plan: SearchPlan): SearchSource[] {
  return [
    ...(plan.web ? [{ kind: 'web' as const }] : []),
    ...plan.channelIds.map((channelId) => ({ kind: 'community' as const, channelId })),
    ...plan.links.map(({ url, channelId }) => ({ kind: 'link' as const, url, channelId }))
  ]
}

/** Why a source of a search gave nothing, in the application's words; null when it worked. One that needs the owner's sign-in is said first. */
export function sourceTrouble(results: readonly { status: SearchStatus; issue?: SearchResult['issue']; found: number; detail?: string; web: boolean }[]): string | null {
  const signIn = results.find((result) => (result.status === 'login' && !result.found) || (result.issue === 'login' && !result.web))
  if (signIn) return signIn.detail ?? 'A source of the search needs you to sign in.'
  const broken = results.find((result) => !result.found && ['unreachable', 'failed', 'partial'].includes(result.status))
  return broken ? broken.detail ?? 'A source of the search could not be read.' : null
}

export function retryable(status: SearchStatus): boolean {
  return ['unreachable', 'login', 'partial', 'failed', 'interrupted'].includes(status)
}

// Research questions are prepared and reviewed locally. Their IDs have no publication
// meaning: neither a draft version nor its review is a pipeline opportunity or approval.
export interface ResearchDraftTarget {
  channelId: Id
  platform: string
  target: string
  destination: string
  accountId: Id
  author: string
  identity: string | null
  role: string | null
  profileKind: ProfileKind | null
  disclosure: string
  /** Other channel languages require the owner to supply the affiliation sentence. */
  disclosureRequired?: boolean
  suggestion?: { title: string; text: string }
  /** Fingerprint of the exact choice displayed to the owner. */
  key: string
}

export interface ResearchDraftInput {
  channelId: Id
  targetKey: string
  title: string
  text: string
  disclosure?: string
}

export interface ResearchDraftReview {
  contentHash: string
  reviewedAt: IsoTime
  invalidatedAt: IsoTime | null
}

export interface ResearchDraftVersion {
  id: Id
  version: number
  questionVersion: number
  target: ResearchDraftTarget
  title: string
  /** Editable part of the question. The disclosure in target is appended to this text. */
  text: string
  createdAt: IsoTime
  rejectedAt: IsoTime | null
  review: ResearchDraftReview | null
  targetCurrent: boolean
}

export interface ResearchLinkedThread {
  id: Id
  questionVersion: number
  target: ResearchDraftTarget
  externalId: string
  url: string
  provenance: 'owner_link'
  /** The connector verified that the selected account wrote the original post. */
  originalAuthorMatches: boolean
  verifiedAt: IsoTime
  threadState?: ResearchThreadState
}

export interface ResearchQuestionsView {
  questionVersion: number
  suggestion: { title: string; text: string }
  targets: ResearchDraftTarget[]
  drafts: ResearchDraftVersion[]
  threads: ResearchLinkedThread[]
}

/** The exact text shown for review, including the affiliation sentence. */
export function researchDraftText(text: string, disclosure: string): string {
  return text.trim() + '\n\n' + disclosure
}

// ───────────── linked thread reply collection & clarification drafts (REQ-021, I-5) ─────────────

export type ResearchThreadErrorKind = 'login' | 'unreachable' | 'takeover' | 'removed' | 'failed'
export type ResearchThreadState = 'verifiable' | 'removed'
export type ResearchReplyMessageState = 'active' | 'deleted' | 'unavailable'

export interface ResearchReplyMessage {
  id: Id
  linkedThreadId: Id
  channelId: Id
  threadExternalId: string
  messageExternalId: string
  parentExternalId: string | null
  storyKey: string | null
  evidenceId: Id | null
  isOwn: boolean
  url: string
  postedAt: IsoTime | null
  /** Scrubbed short excerpt (<= 200 chars for third-party replies; own text for own replies). Never full third-party body. */
  excerpt: string
  state: ResearchReplyMessageState
  unavailableAt: IsoTime | null
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
  updatedAt: IsoTime
}

export interface ResearchClarificationReview {
  contentHash: string
  reviewedAt: IsoTime
  invalidatedAt: IsoTime | null
}

/** Clarification drafts are isolated from opportunities, pipeline drafts, approvals and send actions. */
export interface ResearchClarificationDraft {
  id: Id
  linkedThreadId: Id
  evidenceId: Id
  targetMessageId: Id
  targetUrl: string
  version: number
  author: ResearchDraftTarget
  text: string
  createdAt: IsoTime
  rejectedAt: IsoTime | null
  review: ResearchClarificationReview | null
  authorCurrent: boolean
  targetActive: boolean
}

export interface ResearchReplyStory {
  storyKey: string
  evidenceId: Id
  evidence: Evidence
  /** Unique messages written by this respondent in the linked thread. */
  messages: ResearchReplyMessage[]
  /** Contextual thread messages around this story (parent/ancestor and own replies in the branch). */
  context: ResearchReplyMessage[]
  /** Latest active buyer message in this story that can receive a clarification draft, or null. */
  clarifyTargetMessageId: Id | null
  /** Clarification draft versions for this story, newest first. */
  clarifications: ResearchClarificationDraft[]
}

export interface ResearchLinkedThreadStatus extends ResearchLinkedThread {
  clarificationSuggestion?: string
  lastRunAt: IsoTime | null
  lastSuccessAt: IsoTime | null
  lastError: string | null
  lastErrorKind: ResearchThreadErrorKind | null
  threadState: ResearchThreadState
  removedAt: IsoTime | null
  incompleteLastRead: boolean
  newReplies: number
  uniqueMessages: number
  activeMessages: number
  deletedMessages: number
  ownMessages: number
  storyCount: number
  authorCurrent: boolean
  canClarify: boolean
  canClarifyReason: string | null
  stories: ResearchReplyStory[]
}

export interface ManualReplyChannel {
  id: Id
  platform: string
  target: string
  account: string
  readsComments: boolean
}

export interface ManualReplyLinkInput {
  channelId: Id | null
  channel?: string
  url: string
  summary: string
  quote?: string
  region?: string
  publishedAt?: string | null
}

export interface ResearchRepliesView {
  threads: ResearchLinkedThreadStatus[]
  manualChannels: ManualReplyChannel[]
  manualLinks: Evidence[]
  clarificationSuggestion: string
}

// ───────────── customer answers (DEC-007 of marketing-assistant) ─────────────

/**
 * What a customer told the owner in person. It cannot be checked by a link, so it is a record of its own with its own count and is never
 * part of the public stories.
 */
export interface CustomerAnswer {
  id: Id
  studyId: Id
  /** Who answered, without personal data ("a mother, a party for 20 children"). */
  who: string
  /** YYYY-MM-DD */
  answeredOn: string
  text: string
  /** The assumption it relates to, in the words it had then; null when it relates to none. */
  assumption: Assumption | null
  createdAt: IsoTime
  updatedAt: IsoTime
}
export interface CustomerAnswerInput {
  id?: Id
  who: string
  answeredOn: string
  text: string
  assumptionId: Id | null
}
export const CUSTOMER_ANSWER_LIMITS = { who: 160, text: 1500 } as const

// Analysis over the canonical evidence records. Each count carries its exact membership.
export const PAYMENT_STATES = ['paid', 'willing', 'free', 'no_data'] as const
export type PaymentState = (typeof PAYMENT_STATES)[number]
export const STORY_SCENARIOS = ['purchase', 'alternative', 'search', 'other'] as const
export type StoryScenario = (typeof STORY_SCENARIOS)[number]
export const STANCES = ['for', 'against', 'unclear'] as const
export type Stance = (typeof STANCES)[number]
/**
 * What the stories say about an assumption. `insufficient`: some stories take a side, but too few to call it either way: they show that
 * the behaviour exists, not how common it is.
 */
export const ASSUMPTION_STATES = ['no_data', 'insufficient', 'supported', 'contested', 'mixed'] as const
/** The fewest stories taking a side (for or against) from which a state other than `insufficient` is suggested. */
export const MIN_DECISIVE_STORIES = 3
export type AssumptionState = (typeof ASSUMPTION_STATES)[number]
export const STORY_LABELS = [...EVIDENCE_FIELDS, 'payment', 'price', 'scenario', 'theme'] as const
export type StoryLabel = (typeof STORY_LABELS)[number]
export type LabelReview = 'unconfirmed' | 'confirmed' | 'corrected'

export interface Assumption {
  id: Id
  statement: string
}
export interface AssumptionSummary extends Assumption {
  /** Question versions whose hypothesis or linked answers reference this assumption. */
  questionVersions: number[]
  /** True when this assumption is part of the current question version's hypothesis. */
  inCurrentQuestion: boolean
  /** Suggested qualitative state derived from included verifiable stances (never a numeric confidence score). */
  suggestedState: AssumptionState
  /** Owner-confirmed final state, or null while unconfirmed. */
  ownerState: AssumptionState | null
  ownerConfirmedAt: IsoTime | null
  /** Effective state: ownerState when confirmed, otherwise suggestedState. */
  state: AssumptionState
  /**
   * True when the stories counted for or against are no longer the ones the owner saw when confirming the state.
   * Absent in summaries saved before this was recorded.
   */
  evidenceChangedSinceConfirmation?: boolean
  linked: ResearchCount
  support: ResearchCount
  counter: ResearchCount
  unclear: ResearchCount
}
export interface StoryStance extends Assumption {
  questionVersion: number
  stance: Stance
  review: LabelReview
}
export interface AnalysisStory {
  evidence: Evidence
  questionVersion: number | null
  /** Every question version under which this story was collected or linked. */
  questionVersions?: number[]
  /** Question versions that still require a grounded label extraction. */
  pendingQuestionVersions?: number[]
  /** Grounded reply extraction requires another source read, not AI inference from a metadata placeholder. */
  awaitingSourceRefresh?: boolean
  /** Current linked-reply provenance; evidence.origin remains the original discovery route. */
  effectiveOrigin?: EvidenceOrigin
  labelled: boolean
  payment: PaymentState
  price: string | null
  scenario: StoryScenario
  theme: string
  reviews: Record<StoryLabel, LabelReview>
  stances: StoryStance[]
}
export interface ResearchCount {
  evidenceIds: Id[]
  /** Distinct stories with unreviewed labels that feed this count. */
  unconfirmed: number
  /** Number of unreviewed labels/stance links that feed this count. */
  unconfirmedLabels: number
}
export interface ResearchUnit {
  id: string
  url: string
  evidenceIds: Id[]
}
export interface ResearchSample {
  stories: ResearchCount
  threads: ResearchUnit[]
  messages: ResearchUnit[]
  found: ResearchCount
  replies: ResearchCount
  manual: ResearchCount
  payment: Record<PaymentState, ResearchCount>
  scenarios: Record<StoryScenario, ResearchCount>
  regions: { region: string; count: ResearchCount }[]
  unknownDate: ResearchCount
  unknownPrice: ResearchCount
  unknownMessages: ResearchCount
  pendingLabels: ResearchCount
  earliestDate: string | null
  latestDate: string | null
}
export interface ResearchTheme {
  title: string
  kind: 'assumption' | 'topic'
  /** An assumption: the stories for it. A topic: the stories that bought, paid or are willing to pay (`paid` and `willing` together). */
  support: ResearchCount
  /**
   * A topic only: the stories where a purchase or a payment happened, and those that only state a willingness to pay. A purchase is the
   * stronger evidence of demand, so the two are shown apart. Absent in conclusions saved before they were counted apart.
   */
  paid?: ResearchCount
  willing?: ResearchCount
  counter: ResearchCount
  unclear: ResearchCount
  sample: ResearchSample
}
// How well the sample fits whom the study is about, and what the AI reads in the stories as a whole.
export const FIT_VALUES = ['fits', 'differs', 'unknown'] as const
export type FitValue = (typeof FIT_VALUES)[number]
/** One condition a single story can be checked against, taken from the audience and place of the study. */
export interface FitCriterion {
  id: string
  title: string
}
export interface SampleFit {
  /** Per condition: the stories that say it holds, that say otherwise, and that do not say. Together they are the checked stories. */
  criteria: (FitCriterion & Record<FitValue, Id[]>)[]
  /** Included stories not checked yet. */
  pending: Id[]
}
export interface ResearchObservation {
  /** A candidate assumption in one sentence. */
  title: string
  /** What in the stories suggests it. */
  text: string
  evidenceIds: Id[]
}
/**
 * What the program does about a gap when the research is continued (DEC-079): `search` looks for public discussions that tell it, `ask`
 * prepares a question to buyers, for what people rarely write about unprompted.
 */
export const GAP_ACTIONS = ['search', 'ask'] as const
export type GapAction = (typeof GAP_ACTIONS)[number]
export interface ResearchGap {
  /** What the stories do not tell. */
  title: string
  /** What to ask or look for to learn it. */
  text: string
  /** Absent in readings written before the program planned its next actions. */
  action?: GapAction
  /** What the program will do, in one short line ("Find local parent communities"). */
  next?: string
}

// ───────────── continuing a study (DEC-079) ─────────────

/** The same gap or line, whatever its letter case, spacing and closing punctuation. */
export function gapKey(title: string): string {
  return title.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').replace(/[\s.,;:!?…。]+$/u, '').trim()
}

/** The limits of one continued research, as the owner sets them beside the button. */
export const EXPANSION_LIMITS = {
  iterations: { min: 1, max: 5, default: 2 },
  requests: { min: 10, max: 500, default: 80 },
  /** The most pages one gap's search reads. */
  pages: 6
} as const

export type ExpansionStepStatus = 'waiting' | 'working' | 'found' | 'nothing_new' | 'failed' | 'skipped' | 'stopped' | 'proposed'
/** What one round did about one gap. */
export interface ExpansionStep {
  gap: string
  action: GapAction
  next: string
  status: ExpansionStepStatus
  /** The stories the step added to the study: the new ones only. */
  evidenceIds: Id[]
  /** Addresses the search gave that the study already had: not read again. */
  known: number
  /** In the application's words: why a step failed or was not done, or how far a search is. */
  detail?: string
  /** An "ask" step: the question proposed to publish. Nothing is posted. */
  question?: { title: string; text: string }
}
export interface ExpansionRound {
  iteration: number
  steps: ExpansionStep[]
}
/**
 * Why a run ended. `iterations`, `requests`: a limit was reached; `no_new`: a round found no new story; `nothing_to_search`: no gap is left
 * that a search can fill; `nothing_missing`: the reading names no gap; `stopped`: the owner stopped it or paused the study; `interrupted`:
 * the application closed while it ran; `failed`: see the detail.
 */
export type ExpansionOutcome = 'iterations' | 'requests' | 'no_new' | 'nothing_to_search' | 'nothing_missing' | 'stopped' | 'interrupted' | 'failed'
export interface ExpansionRun {
  id: Id
  questionVersion: number
  limits: { iterations: number; requests: number }
  /** AI requests made by the run. */
  used: number
  running: boolean
  outcome: ExpansionOutcome | null
  detail: string | null
  rounds: ExpansionRound[]
  startedAt: IsoTime
  finishedAt: IsoTime | null
}
export interface ExpansionView {
  /** The latest run of the current question version; null before the first. */
  last: ExpansionRun | null
  /** The latest step for each gap across the runs of the current question version: what the program last did about it. */
  latest: ExpansionStep[]
  /** The questions the runs of the current question version proposed to publish, newest first, each once. Nothing is posted. */
  proposals: { gap: string; title: string; text: string }[]
}
export interface ResearchInsights {
  createdAt: IsoTime
  /** Stories given to the AI, and the included stories there were. */
  storiesRead: number
  storiesTotal: number
  /** How buyers behave, in paragraphs. */
  summary: string[]
  contradictions: string[]
  recommendations: string[]
  observations: ResearchObservation[]
  gaps: ResearchGap[]
}
/** Bounds of what is kept from the AI's reading of a study. */
export const INSIGHT_LIMITS = { criteria: 5, criterion: 120, paragraphs: 6, paragraph: 1200, items: 6, item: 600, title: 240, stories: 150, fitBatch: 25 } as const

export interface AnalysisResult {
  questionVersion: number
  stories: AnalysisStory[]
  sample: ResearchSample
  themes: ResearchTheme[]
  assumptions: AssumptionSummary[]
  collectionIssues: { questionVersion: number; source: string; status: string }[]
  /** Absent in summaries saved before the sample was checked against the audience. */
  fit?: SampleFit
  /** The AI's reading of the stories; null until it was written. Absent in summaries saved before it existed. */
  insights?: ResearchInsights | null
}
export interface AnalysisSnapshot {
  id: Id
  createdAt: IsoTime
  result: AnalysisResult
  privacyRedaction?: ResearchPrivacyRedaction
}
export type DecisionStatus = 'decided' | 'insufficient' | 'open'
export interface ResearchDecision {
  id: Id
  snapshotId: Id | null
  questionVersion: number
  status: DecisionStatus
  decision: string
  nextTest: string
  conclusionCorrection: string
  createdAt: IsoTime
}
export interface AnalysisView {
  current: AnalysisResult
  labelIssue?: string
  /** Why the AI's reading of the stories is missing or older than the stories, in the application's words. */
  insightsIssue?: string
  snapshots: AnalysisSnapshot[]
  decisions: ResearchDecision[]
  metrics: { correctedLabels: number; labelCorrectionEvents: number; decisionCorrections: number; correctedConclusions: number }
}
export interface LabelReviewInput {
  /** A stance is identified by its assumption ID and question version, not by its displayed text. */
  label: StoryLabel | 'stance'
  assumptionId?: Id
  questionVersion?: number
  expectedValue: string
  /** Omitted confirms the displayed value, null reverts to AI, a string corrects it. */
  value?: string | null
}
