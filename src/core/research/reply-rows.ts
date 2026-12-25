// The reply collection as it is stored: linked threads, their messages and clarification drafts, and how a respondent is keyed (REQ-021).

import type { ResearchDraftTarget, ResearchReplyMessageState, ResearchStudy, ResearchThreadErrorKind, ResearchThreadState, StudyRef } from '../../shared/research'
import type { Channel, Id, IsoTime } from '../../shared/types'
import type { Core } from '../core'
import { sha256 } from '../pipeline/util'
import type { RemoteDiscussion } from '../ports'
import type { ResearchEvidence } from './evidence'
import type { ResearchRead } from './intake'
import type { ResearchStudies } from './studies'

/** The services the parts of the reply collection work with. */
export interface ReplyServices {
  core: Core
  studies: ResearchStudies
  evidence: ResearchEvidence
}

export interface LinkedThreadRow {
  id: Id
  studyId: Id
  questionVersion: number
  targetJson: string
  externalId: string
  url: string
  provenance: 'owner_link'
  originalAuthorMatches: number
  verifiedAt: IsoTime
  lastRunAt: IsoTime | null
  lastSuccessAt: IsoTime | null
  lastError: string | null
  lastErrorKind: ResearchThreadErrorKind | null
  threadState: ResearchThreadState
  removedAt: IsoTime | null
  newReplies: number
  incompleteLastRead: number
}

export interface MessageRow {
  id: Id
  studyId: Id
  linkedThreadId: Id
  channelId: Id
  threadExternalId: string
  messageExternalId: string
  parentExternalId: string | null
  authorKey: string
  storyKey: string | null
  evidenceId: Id | null
  isOwn: number
  url: string
  postedAt: IsoTime | null
  contentHash: string
  excerpt: string
  state: ResearchReplyMessageState
  unavailableAt: IsoTime | null
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
  updatedAt: IsoTime
  extractionPending: number
}

export interface ClarificationRow {
  id: Id
  linkedThreadId: Id
  evidenceId: Id
  targetMessageId: Id
  targetUrl: string
  version: number
  channelId: Id
  accountId: Id
  authorJson: string
  text: string
  createdAt: IsoTime
  rejectedAt: IsoTime | null
  contentHash: string | null
  reviewedAt: IsoTime | null
  invalidatedAt: IsoTime | null
}

/** A linked thread of a study that is being read. */
export interface ThreadJob {
  ref: StudyRef
  study: ResearchStudy
  row: LinkedThreadRow
  target: ResearchDraftTarget
  /** When the read began. */
  now: IsoTime
}

/** By what the product's own messages are known: the logins of the product and the messages it is known to have sent. */
export interface OwnMessages {
  identities: ReadonlySet<string>
  resultIds: ReadonlySet<string>
}

/** One linked thread as it was read and verified, before it is compared with what is stored. */
export interface ThreadRead extends ThreadJob {
  channel: Channel
  sealed: ResearchRead<RemoteDiscussion>
  own: OwnMessages
  removedCommentIds: ReadonlySet<string>
  /** The removals known when the read was accepted: a newer one makes the read void. */
  revision: number
}

/** Paused or ended studies, and a computer that is not the active one, take no new work. */
export const takesNoWork = (core: Core, study: ResearchStudy): boolean => study.paused || study.stage === 'ended' || !core.acceptsNewWork()

/**
 * Who a buyer message belongs to: one respondent per study, whatever linked thread of the study the message stands in. A hash, never the handle.
 */
export const respondentKey = (studyId: Id, identity: string): string => sha256(`${studyId}:${identity}`).slice(0, 32)
/** The key written before a respondent was known across the threads of a study: one per thread. Rows that carry it are re-keyed when read. */
export const threadRespondentKey = (studyId: Id, threadExternalId: string, identity: string): string => sha256(`${studyId}:${threadExternalId}:${identity}`).slice(0, 32)
/** A message whose author the site no longer names belongs to nobody else: it is keyed by itself. */
export const unknownAuthor = (identity: string): boolean => !identity || /^\[(?:removed|deleted)\]$/i.test(identity)

export const LINKED_THREAD_SELECT = `
  SELECT id, study_id AS studyId, question_version AS questionVersion, target_json AS targetJson,
    external_id AS externalId, url, provenance, original_author_matches AS originalAuthorMatches,
    verified_at AS verifiedAt, last_run_at AS lastRunAt, last_success_at AS lastSuccessAt,
    last_error AS lastError, last_error_kind AS lastErrorKind, thread_state AS threadState,
    removed_at AS removedAt, new_replies AS newReplies, incomplete_last_read AS incompleteLastRead
  FROM research_linked_threads`

export const MESSAGE_SELECT = `
  SELECT id, study_id AS studyId, linked_thread_id AS linkedThreadId, channel_id AS channelId,
    thread_external_id AS threadExternalId, message_external_id AS messageExternalId,
    parent_external_id AS parentExternalId, author_key AS authorKey, story_key AS storyKey,
    evidence_id AS evidenceId, is_own AS isOwn, url, posted_at AS postedAt,
    content_hash AS contentHash, excerpt, state, unavailable_at AS unavailableAt,
    first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt, updated_at AS updatedAt,
    extraction_pending AS extractionPending
  FROM research_thread_messages`
