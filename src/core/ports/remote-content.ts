// What is read from a platform: comments, discussions and the inbox.

import type { IsoTime } from '../../shared/types'

export interface RemoteComment {
  externalId: string
  parentExternalId: string | null
  author: string
  body: string
  url: string
  postedAt: IsoTime | null
  /** Whether the account hid this comment from other readers, where the platform says it. Left out where it does not say. */
  hidden?: boolean
}

export interface PostListOptions {
  since: IsoTime
  max: number
  onRemoved?: (externalId: string) => void
  /** Opt in to receiving posts from completed pages if a later page fails. Other callers require a complete listing. */
  onPartial?: (error: unknown) => void
}

/**
 * How a thread is read for a caller that must know whether it saw every message (research). Without these the thread is read as the ordinary
 * pipeline reads it, and nothing below applies.
 */
export interface ThreadReadOptions {
  /** A comment count above the comments delivered, an id the site left out of an answer, or anything else unaccounted for makes the read `incomplete`. */
  requireCompleteComments?: boolean
  /**
   * With `requireCompleteComments`: the comments the caller already knows. One that an incomplete read does not deliver is read directly, so it is
   * either among the comments or among `removedCommentIds`; it is absent from both only when that direct read told nothing of it.
   */
  knownCommentIds?: readonly string[]
}

export interface RemoteDiscussion {
  externalId: string
  url: string
  title: string
  author: string
  body: string
  postedAt: IsoTime | null
  comments: RemoteComment[]
  /** Thread no longer accepts replies (locked or archived); the SendGate refuses to send into it. */
  locked?: boolean
  archived?: boolean
  /**
   * The connector could not read the whole thread (e.g. unexpanded "load more" stubs). The SendGate must not
   * conclude "no reply by the account exists" from an incomplete snapshot.
   */
  incomplete?: boolean
  /** Comment external IDs explicitly marked deleted or removed in this thread read. Omitted when empty. */
  removedCommentIds?: string[]
}

export interface ActivityBatch {
  discussions: RemoteDiscussion[]
  /** Roots explicitly marked removed by the platform; inaccessible or omitted posts are absent. */
  removedDiscussionIds?: string[]
  fetchedAt: IsoTime
}

/**
 * One thing the platform put in the account's inbox (DEC-039): somebody replied to the account (`reply_to_me`) or named it (`mention`). The comment is the
 * one that was written to or about the account; the discussion is the thread it is in, as far as the inbox says (its post and its other comments are read
 * with `fetchThread`). `discussionExternalId` is the id `fetchThread` takes.
 */
export interface RemoteInboxItem {
  kind: 'reply_to_me' | 'mention'
  discussionExternalId: string
  discussionUrl: string
  discussionTitle: string
  comment: RemoteComment
}
