// Replies collected from linked threads, and the drafts that ask for a clarification (REQ-021, I-5).

import type { Id, IsoTime } from '../types'
import type { Evidence } from './evidence'
import type { ResearchDraftTarget, ResearchLinkedThread, ResearchThreadState } from './questions'

export type ResearchThreadErrorKind = 'login' | 'unreachable' | 'takeover' | 'removed' | 'failed'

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
