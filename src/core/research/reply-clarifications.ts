// Isolated original-author clarification drafts: bound to the account that wrote the linked thread, and never a part of opportunities, pipeline
// drafts, approvals or send actions.

import { ApiError } from '../../shared/api'
import type { ResearchDraftTarget, ResearchReplyMessageState, ResearchStudy, StudyRef } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { requireText } from '../channels/errors'
import { newId, tx } from '../db/database'
import { contentHash } from '../pipeline/hash'
import { authorMatchesCurrent } from './reply-author'
import { LINKED_THREAD_SELECT, MESSAGE_SELECT, type LinkedThreadRow, type MessageRow, type ReplyServices } from './reply-rows'
import { withoutPersonalData } from './scrub'

const MAX_CLARIFICATION_LENGTH = 10_000

function clarificationHash(draft: { text: string; targetUrl: string; author: ResearchDraftTarget }): string {
  return contentHash(
    { title: null, text: draft.text.trim(), link: null, attachments: [] },
    { id: draft.author.accountId, identity: draft.author.identity },
    draft.targetUrl,
    draft.author.platform
  )
}

function requireClarificationText(rawText: string): string {
  const text = requireText(rawText, 'The clarification text')
  if (text.length > MAX_CLARIFICATION_LENGTH) throw new ApiError('invalid_input', 'The clarification draft is too long.')
  if (withoutPersonalData(text) !== text) {
    throw new ApiError('invalid_input', 'Research drafts must not contain personal data. Remove names, contacts and exact birth dates before saving.')
  }
  return text
}

interface ReviewedDraft {
  id: Id
  linkedThreadId: Id
  targetMessageId: Id
  targetUrl: string
  authorJson: string
  text: string
  rejectedAt: IsoTime | null
  contentHash: string | null
  invalidatedAt: IsoTime | null
}

export class ReplyClarifications {
  constructor(private readonly services: ReplyServices) {}

  save(ref: StudyRef, linkedThreadId: Id, targetMessageId: Id, expectedDraftId: Id | null, rawText: string): void {
    const { core, studies } = this.services
    tx(core.db, () => {
      const study = studies.require(ref)
      const threadRow = this.requireLinkedThread(study.id, linkedThreadId)
      const author = this.requireOriginalAuthor(study, threadRow)
      const { msg, evidenceId } = this.requireReply(study.id, threadRow.id, targetMessageId)
      const text = requireClarificationText(rawText)

      const previous = core.db.prepare(`
        SELECT id, version, text, rejected_at AS rejectedAt
          FROM research_clarification_drafts
         WHERE target_message_id = ?
         ORDER BY version DESC LIMIT 1
      `).get(msg.id) as { id: Id; version: number; text: string; rejectedAt: IsoTime | null } | undefined

      if (expectedDraftId !== (previous?.id ?? null)) {
        throw new ApiError('conflict', 'The clarification draft changed. Reopen the latest version.')
      }
      if (previous && !previous.rejectedAt && previous.text === text) return

      core.db.prepare(`
        INSERT INTO research_clarification_drafts (
          id, study_id, linked_thread_id, evidence_id, target_message_id, target_url,
          version, channel_id, account_id, author_json, text, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        newId(), study.id, threadRow.id, evidenceId, msg.id, msg.url,
        (previous?.version ?? 0) + 1, author.channelId, author.accountId,
        JSON.stringify(author), text, core.clock.now().toISOString()
      )
    })
  }

  review(ref: StudyRef, clarificationId: Id): void {
    const { core, studies } = this.services
    tx(core.db, () => {
      const study = studies.require(ref)
      const draft = this.requireLatestDraft(study.id, clarificationId)

      const threadRow = this.requireLinkedThread(study.id, draft.linkedThreadId)
      this.requireOriginalAuthor(study, threadRow)

      const msg = core.db.prepare('SELECT state, is_own AS isOwn, url FROM research_thread_messages WHERE id = ?').get(draft.targetMessageId) as { state: ResearchReplyMessageState; isOwn: number; url: string } | undefined
      if (!msg || msg.isOwn || msg.state !== 'active') throw new ApiError('invalid_state', 'Cannot review a clarification for a deleted or unavailable reply.')

      const author = JSON.parse(draft.authorJson) as ResearchDraftTarget
      if (!authorMatchesCurrent(core, study, author)) {
        throw new ApiError('conflict', 'The original author account or community changed.')
      }

      const hash = clarificationHash({ text: draft.text, targetUrl: draft.targetUrl, author })
      if (draft.contentHash === hash && !draft.invalidatedAt) return

      const now = core.clock.now().toISOString()
      core.db.prepare('UPDATE research_clarification_reviews SET invalidated_at = ? WHERE clarification_id = ? AND invalidated_at IS NULL')
        .run(now, draft.id)
      core.db.prepare('INSERT INTO research_clarification_reviews (id, clarification_id, content_hash, reviewed_at) VALUES (?, ?, ?, ?)')
        .run(newId(), draft.id, hash, now)
    })
  }

  reject(ref: StudyRef, clarificationId: Id): void {
    const { core, studies } = this.services
    const study = studies.require(ref)
    const draft = core.db.prepare(`
      SELECT id, target_message_id AS targetMessageId, rejected_at AS rejectedAt
        FROM research_clarification_drafts
       WHERE id = ? AND study_id = ?
    `).get(requireText(clarificationId, 'The clarification draft'), study.id) as { id: Id; targetMessageId: Id; rejectedAt: IsoTime | null } | undefined
    if (!draft || draft.rejectedAt) throw new ApiError('invalid_state', 'Choose the latest unrejected clarification draft.')
    if (!this.isLatest(draft)) throw new ApiError('invalid_state', 'Choose the latest unrejected clarification draft.')
    core.db.prepare('UPDATE research_clarification_drafts SET rejected_at = ? WHERE id = ?')
      .run(core.clock.now().toISOString(), draft.id)
  }

  /** The draft the owner reviews: the last version for its reply, not rejected. */
  private requireLatestDraft(studyId: Id, clarificationId: Id): ReviewedDraft {
    const draft = this.services.core.db.prepare(`
      SELECT d.id, d.linked_thread_id AS linkedThreadId, d.target_message_id AS targetMessageId,
             d.target_url AS targetUrl, d.author_json AS authorJson, d.text, d.rejected_at AS rejectedAt,
             r.content_hash AS contentHash, r.invalidated_at AS invalidatedAt
        FROM research_clarification_drafts d
        LEFT JOIN research_clarification_reviews r ON r.id = (
          SELECT id FROM research_clarification_reviews WHERE clarification_id = d.id ORDER BY rowid DESC LIMIT 1
        )
       WHERE d.id = ? AND d.study_id = ?
    `).get(requireText(clarificationId, 'The clarification draft'), studyId) as ReviewedDraft | undefined
    if (!draft || draft.rejectedAt || !this.isLatest(draft)) throw new ApiError('invalid_state', 'Review the latest unrejected clarification draft.')
    return draft
  }

  private isLatest(draft: { id: Id; targetMessageId: Id }): boolean {
    const latest = this.services.core.db.prepare(
      'SELECT id FROM research_clarification_drafts WHERE target_message_id = ? ORDER BY version DESC LIMIT 1'
    ).get(draft.targetMessageId) as { id: Id } | undefined
    return latest?.id === draft.id
  }

  /** An active buyer's reply that belongs to a story. */
  private requireReply(studyId: Id, linkedThreadId: Id, targetMessageId: Id): { msg: MessageRow; evidenceId: Id } {
    const msg = this.services.core.db.prepare(`${MESSAGE_SELECT} WHERE id = ? AND study_id = ? AND linked_thread_id = ?`)
      .get(requireText(targetMessageId, 'The reply'), studyId, linkedThreadId) as MessageRow | undefined
    if (!msg || msg.isOwn || !msg.evidenceId) throw new ApiError('not_found', 'Reply not found in this linked thread.')
    if (msg.state !== 'active') throw new ApiError('invalid_state', 'Cannot prepare a clarification for a deleted or unavailable reply.')
    return { msg, evidenceId: msg.evidenceId }
  }

  private requireLinkedThread(studyId: Id, linkedThreadId: Id): LinkedThreadRow {
    const row = this.services.core.db.prepare(`${LINKED_THREAD_SELECT} WHERE study_id = ? AND id = ?`)
      .get(studyId, requireText(linkedThreadId, 'The thread')) as LinkedThreadRow | undefined
    if (!row) throw new ApiError('not_found', 'Linked thread not found in this study.')
    return row
  }

  private requireOriginalAuthor(study: ResearchStudy, row: LinkedThreadRow): ResearchDraftTarget {
    if (row.threadState !== 'verifiable') throw new ApiError('invalid_state', 'The original thread was deleted or removed.')
    if (!row.originalAuthorMatches) throw new ApiError('invalid_state', 'Clarification drafts require the same account that wrote the original thread.')
    const saved = JSON.parse(row.targetJson) as ResearchDraftTarget
    if (!authorMatchesCurrent(this.services.core, study, saved)) {
      throw new ApiError('conflict', 'The original author account or community changed.')
    }
    return saved
  }
}
