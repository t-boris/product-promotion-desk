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

// Search is a list of independent reads. The renderer can submit a plan or retry one saved step,
// never findings, status changes or arbitrary connector instructions.
export interface SearchPlan {
  web: boolean
  phrases: string[]
  language: string
  period: string
  channelIds: Id[]
  links: { url: string; channelId: Id | null }[]
}

export type SearchSource = { kind: 'web' } | { kind: 'community'; channelId: Id } | { kind: 'link'; url: string; channelId: Id | null }
export type SearchStatus = 'pending' | 'found' | 'empty' | 'unreachable' | 'login' | 'partial' | 'failed' | 'removed' | 'interrupted'
export interface SearchResult {
  status: SearchStatus
  issue?: 'login' | 'unreachable'
  found: number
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
  /** Fingerprint of the exact choice displayed to the owner. */
  key: string
}

export interface ResearchDraftInput {
  channelId: Id
  targetKey: string
  title: string
  text: string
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
