// The study's own question to buyers: its drafts, their review and the threads linked to it.

import type { Id, IsoTime, ProfileKind } from '../types'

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

export type ResearchThreadState = 'verifiable' | 'removed'
