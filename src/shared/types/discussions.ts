// Discussions, comments and the opportunities to answer or publish that come from them (REQ-003).

import type { Id, IsoTime } from './basics'

export interface Discussion {
  id: Id
  channelId: Id
  externalId: string
  url: string
  title: string
  author: string
  body: string
  /** When the post was written on the platform; null when the platform did not say (DEC-040). */
  postedAt: IsoTime | null
  /** Older discussion explicitly selected by the user for processing. */
  selectedForProcessing: boolean
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
}

export interface Comment {
  id: Id
  discussionId: Id
  channelId: Id
  externalId: string
  parentExternalId: string | null
  author: string
  body: string
  url: string
  postedAt: IsoTime | null
  /** Seen during the first observation cycle: never a trigger for automatic replies. */
  baseline: boolean
  /** Written by the account configured for this channel. */
  isOwn: boolean
  /** The account hid it from other readers on its platform (the owner's press here, or what the platform said when it was read). */
  hidden: boolean
  contentHash: string
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
}

export type CommentCategory =
  | 'product_question'
  | 'thanks'
  | 'purchase_interest'
  | 'complaint'
  | 'criticism'
  | 'irrelevant'
  | 'spam'

export type OpportunityKind = 'reply' | 'standalone'

/**
 * Where an opportunity came from (DEC-039). `comment`: a new comment in a discussion the channel reads. `new_post`: a new post by someone else that matches the
 * channel's topics (its reply is a top-level comment on the post, so it has no comment). `reply_to_me`, `mention`: found in the account's inbox. A standalone
 * publication is of no source in this sense and keeps the default, `comment`.
 */
export type OpportunitySource = 'comment' | 'new_post' | 'reply_to_me' | 'mention'

export type OpportunityState =
  | 'discovered'
  | 'analyzing'
  | 'draft'
  | 'awaiting_approval'
  | 'ready'
  | 'sending'
  | 'confirmed'
  | 'no_reply'
  | 'deferred'
  | 'cancelled'
  | 'needs_user'
  | 'error'
  | 'unknown_result'

export type OpportunityDecision = 'reply' | 'ask_user' | 'handoff' | 'ignore'

export interface Opportunity {
  id: Id
  channelId: Id
  productId: Id
  kind: OpportunityKind
  /** What made this opportunity (DEC-039). Rows from before the Feed are `comment`. */
  source: OpportunitySource
  state: OpportunityState
  commentId: Id | null
  discussionId: Id | null
  category: CommentCategory | null
  decision: OpportunityDecision | null
  /** Where the content will be published (thread/comment URL or channel URL). */
  destination: string
  /** Explanation of the current state (why no reply, what is needed, ...). */
  reason: string
  /** Planned send time for standalone publications. */
  scheduledAt: IsoTime | null
  /** The post group this is one version of (one post for several channels), or null. Nothing but the group view reads it. */
  groupId: Id | null
  /** The post of the Feed this reply was written under (the owner's own comment, sent with the Send button); null for every other opportunity. */
  findingId: Id | null
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** What hiding a comment takes with it: the comment alone, or the comment with every reply under it (Threads). */
export type CommentHiding = 'alone' | 'with_replies'
