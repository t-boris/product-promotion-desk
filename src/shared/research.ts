import type { Id, IsoTime, OpportunityState } from './types'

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
  /** Null when the source does not say. */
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
export type EvidenceRef = StudyRef & { evidenceId: Id }

/** A conclusion as it was made: its text and the records it stood on then. Never rewritten afterwards. */
export interface ConclusionSnapshot {
  id: Id
  studyId: Id
  questionVersion: number
  text: string
  evidence: { evidenceId: Id; url: string; origin: EvidenceOrigin; channel: string; summary: string; quote: string }[]
  createdAt: IsoTime
}

export interface EvidenceView {
  items: Evidence[]
  conclusions: ConclusionSnapshot[]
}
