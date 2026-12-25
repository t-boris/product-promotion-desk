// Evidence (REQ-019, REQ-021, DEC-066): the stories of a study and the conclusions frozen from them.

import type { Id, IsoTime } from '../types'
import type { StudyRef } from './study'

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
