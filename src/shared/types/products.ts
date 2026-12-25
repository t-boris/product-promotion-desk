// Products, their goals and sources, and the passport with its claims (REQ-001).

import type { Id, IsoTime } from './basics'

export type SourceKind = 'url' | 'text' | 'document' | 'image' | 'code_folder'

export interface SourceScope {
  /** Code folder: extra glob-like path prefixes to include. Empty = whole folder minus default exclusions. */
  include: string[]
  /** Code folder: extra path prefixes to exclude on top of the default exclusions. */
  exclude: string[]
}

export interface ProductSource {
  id: Id
  productId: Id
  kind: SourceKind
  /** URL, absolute path, or the text itself for kind 'text'. */
  ref: string
  label: string
  scope: SourceScope | null
  addedAt: IsoTime
}

/** One promotion goal of a product; a product may have several (REQ-006, DEC-012). */
export interface PromotionGoal {
  id: Id
  targetAction: string
  successMetrics: string[]
  notes: string
}

/** A goal as the owner edits it: no id yet while it is new. */
export type PromotionGoalInput = Omit<PromotionGoal, 'id'> & { id?: Id }

/** One goal the AI proposes. Nothing is stored: the owner turns it into a goal by pressing "Use this" and "Add goal". */
export interface GoalIdea {
  targetAction: string
  successMetrics: string[]
  /** One plain sentence on why this goal fits the product. */
  reason: string
}

export type AnalysisStatus = 'idle' | 'running' | 'paused' | 'failed' | 'complete'

export interface Product {
  id: Id
  name: string
  websiteUrl: string | null
  /** The site's address ends every new post where a link works in the text, and on Instagram "Link in bio" does (DEC-044). On unless the owner switched it off. */
  addSiteLink: boolean
  /** The site's address in a post names the platform and the channel (utm tags), so the site's analytics can tell where a visit came from. Off unless the owner turned it on. */
  tagSiteLink: boolean
  /** The place the product's posts are published with when a channel has none of its own (DEC-002); null: the application's (Settings). */
  location: string | null
  description: string | null
  goals: PromotionGoal[]
  /** Currently approved passport version (null until the first approval). */
  activePassportVersionId: Id | null
  analysisStatus: AnalysisStatus
  createdAt: IsoTime
  updatedAt: IsoTime
}

export type PassportSection =
  | 'identity'
  | 'offer'
  | 'audience'
  | 'terms'
  | 'geo_languages'
  | 'communication'
  | 'materials'
  | 'goals'

export const PASSPORT_SECTIONS: PassportSection[] = [
  'identity',
  'offer',
  'audience',
  'terms',
  'geo_languages',
  'communication',
  'materials',
  'goals'
]

export type ClaimKind = 'fact' | 'assumption' | 'unknown' | 'contradiction'
export type ClaimStatus = 'proposed' | 'approved' | 'rejected' | 'prohibited'

export interface ClaimSourceRef {
  sourceId: Id | null
  /** Human-readable pointer (URL, file path, quote location). */
  ref: string
  verifiedAt: IsoTime
}

export interface Claim {
  id: Id
  /** Stable across passport versions: a claim copied into a new version keeps its lineage. */
  lineageId: Id
  passportVersionId: Id
  section: PassportSection
  text: string
  kind: ClaimKind
  status: ClaimStatus
  sources: ClaimSourceRef[]
  /** Latest verification date over the sources; null for assumptions/unknowns. */
  verifiedAt: IsoTime | null
  /** Capability found only in source code: availability to users is unconfirmed. */
  unconfirmedAvailability: boolean
  /** Other claims this one contradicts (never resolved silently). */
  conflictsWith: Id[]
  createdAt: IsoTime
  updatedAt: IsoTime
}

export type PassportStatus = 'draft' | 'approved' | 'superseded'

export interface PassportVersion {
  id: Id
  productId: Id
  version: number
  status: PassportStatus
  createdAt: IsoTime
  approvedAt: IsoTime | null
}

export type AnalysisStageName =
  | 'read_site'
  | 'analyze_documents'
  | 'scan_code'
  | 'synthesize'
  | 'find_contradictions'

export type AnalysisStageStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface AnalysisStage {
  productId: Id
  name: AnalysisStageName
  status: AnalysisStageStatus
  detail: string
  updatedAt: IsoTime
}

export interface PassportView {
  product: Product
  /** Draft being edited if any, otherwise the approved version. */
  version: PassportVersion | null
  claims: Claim[]
  sources: ProductSource[]
  stages: AnalysisStage[]
}
