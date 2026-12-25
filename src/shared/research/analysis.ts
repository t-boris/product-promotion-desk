// Analysis over the canonical evidence records. Each count carries its exact membership.

import type { Id, IsoTime } from '../types'
import { EVIDENCE_FIELDS, type Evidence, type EvidenceOrigin, type ResearchPrivacyRedaction } from './evidence'
import type { ResearchInsights, SampleFit } from './insights'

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
