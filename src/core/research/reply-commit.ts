// Writes one read of a linked thread, all or nothing: evidence intake -> thread messages -> story verifiability -> thread status -> reply count.

import type { Assumption } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import { newId, tx, type Db } from '../db/database'
import { normalizeIdentity } from '../pipeline/util'
import { canonicalAddress, ResearchRead } from './intake'
import { differs, type IncomingMessage, type ThreadComparison } from './reply-comparison'
import type { StoryRecord } from './reply-extraction'
import type { MessageRow, ReplyServices, ThreadRead } from './reply-rows'
import type { GatheredStories } from './reply-stories'

/** What a read came to, ready to be written. */
export interface ThreadResult {
  comparison: ThreadComparison
  stories: GatheredStories
  records: StoryRecord[]
  extractionError: string | null
  assumptions: Assumption[]
}

export class ThreadCommit {
  private readonly db: Db
  private readonly evidenceByStory = new Map<string, Id>()
  private readonly pendingByStory = new Map<string, boolean>()
  /** Stories whose facts were replaced by what was read now. */
  private readonly replacedSupport = new Set<Id>()

  constructor(
    private readonly services: ReplyServices,
    private readonly read: ThreadRead,
    private readonly result: ThreadResult,
    private readonly now: IsoTime
  ) {
    this.db = services.core.db
  }

  save(): void {
    const { comparison, records } = this.result
    tx(this.db, () => {
      // Recheck pause/end/ownership at the write boundary after awaited extraction.
      this.services.studies.startJob(this.read.ref, (current) => current)
      const originalIsOwn = this.saveOriginalAuthor()
      for (const record of records) this.saveStory(record)
      // Upsert only message identity and source metadata. The one bounded quote
      // lives on the story, never on a second copy of an individual message.
      for (const message of comparison.incoming) this.saveMessage(message)
      for (const message of this.reclassified()) this.detachOwnMessage(message)
      this.shareEvidence()
      this.markGone()
      this.syncSourceStates()
      this.retireOrphans()
      this.waitForOtherThreads()
      this.observeSources(originalIsOwn)
      this.finishThread()
    })
  }

  private reclassified(): MessageRow[] {
    const { existingRows, reclassifiedOwn } = this.result.comparison
    return existingRows.filter((message) => reclassifiedOwn.has(message.messageExternalId))
  }

  private saveOriginalAuthor(): boolean {
    const { own, study, row, sealed } = this.read
    const discussion = ResearchRead.open(sealed)
    const isOwn = own.identities.has(normalizeIdentity(discussion.author)) || own.resultIds.has(discussion.externalId) ||
      this.services.evidence.knownOwn(study.productId, canonicalAddress(row.url) ?? row.url)
    this.db.prepare('UPDATE research_linked_threads SET original_is_own = ? WHERE id = ?')
      .run(Number(isOwn), row.id)
    return isOwn
  }

  private saveStory(record: StoryRecord): void {
    const { evidence } = this.services
    const { ref } = this.read
    const { bundle, pending, names } = record
    let evidenceId = bundle.existingEvidenceId
    if (evidenceId) evidence.mergeReplyAliases(ref, evidenceId, bundle.aliasIds.filter((id) => id !== evidenceId))
    evidenceId = this.takeIn(record) ?? evidenceId
    evidence.scrubRetainedAliases(ref, [...new Set([...bundle.aliasIds, ...(evidenceId ? [evidenceId] : [])])], names)
    if (evidenceId) this.evidenceByStory.set(bundle.storyKey, evidenceId)
    this.pendingByStory.set(bundle.storyKey, pending || !evidenceId)
  }

  /** Hands what the story says now to the study's evidence. Null when it stays as it is or was refused. */
  private takeIn({ bundle, input }: StoryRecord): Id | null {
    if (!input) return null
    const { ref, row } = this.read
    const result = this.services.evidence.intake(ref, [input], {
      questionVersion: row.questionVersion, assumptions: this.result.assumptions, replaceReplyFacts: bundle.supportRemoved
    })
    const taken = result.added[0] ?? result.updated[0] ?? result.unchanged[0] ?? null
    const evidenceId = taken ?? bundle.existingEvidenceId
    if (evidenceId && bundle.allObserved && !result.refused.length) this.replacedSupport.add(evidenceId)
    return taken
  }

  private saveMessage(message: IncomingMessage): void {
    const { existing, storyKey } = message
    // The product's own message belongs to no story.
    const evidenceId = storyKey ? this.evidenceByStory.get(storyKey) ?? existing?.evidenceId ?? null : null
    const pending = storyKey ? this.pendingByStory.get(storyKey) ?? Boolean(existing?.extractionPending) : false
    if (existing) this.updateMessage(existing, message, evidenceId, pending)
    else this.insertMessage(message, evidenceId, pending)
  }

  private insertMessage(m: IncomingMessage, evidenceId: Id | null, pending: boolean): void {
    const { study, row, channel } = this.read
    this.db.prepare(`
      INSERT INTO research_thread_messages (
        id, study_id, linked_thread_id, channel_id, thread_external_id, message_external_id,
        parent_external_id, author_key, story_key, evidence_id, is_own, url, posted_at,
        content_hash, excerpt, state, unavailable_at, first_seen_at, last_seen_at, updated_at,
        extraction_pending
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'active', NULL, ?, ?, ?, ?)
    `).run(
      newId(), study.id, row.id, channel.id, row.externalId, m.messageExternalId,
      m.parentExternalId, m.authorKey, m.storyKey, evidenceId, Number(m.isOwn), m.url, m.postedAt,
      m.contentHash, this.now, this.now, this.now, Number(pending)
    )
  }

  private updateMessage(existing: MessageRow, m: IncomingMessage, evidenceId: Id | null, pending: boolean): void {
    const changed = differs(existing, m) || existing.excerpt !== '' || existing.evidenceId !== evidenceId
    this.db.prepare(`
      UPDATE research_thread_messages
         SET parent_external_id = ?, author_key = ?, story_key = ?, evidence_id = ?, is_own = ?,
             url = ?, posted_at = COALESCE(?, posted_at), content_hash = ?, excerpt = '',
             state = 'active', unavailable_at = NULL, last_seen_at = ?, extraction_pending = ?,
             updated_at = CASE WHEN ? THEN ? ELSE updated_at END
       WHERE id = ?
    `).run(
      m.parentExternalId, m.authorKey, m.storyKey, evidenceId, Number(m.isOwn),
      m.url, m.postedAt, m.contentHash, this.now, Number(pending),
      Number(changed), this.now, existing.id
    )
  }

  /** A message kept as a buyer's is the product's own: it leaves its story, and a reviewed clarification to it is void. */
  private detachOwnMessage(message: MessageRow): void {
    if (!this.result.comparison.seenIds.has(message.messageExternalId)) {
      this.db.prepare(`
        UPDATE research_thread_messages SET is_own = 1, author_key = 'own', story_key = NULL,
          evidence_id = NULL, excerpt = '', extraction_pending = 0, updated_at = ?
         WHERE id = ?
      `).run(this.now, message.id)
    }
    this.db.prepare(`
      UPDATE research_clarification_reviews SET invalidated_at = ?
       WHERE invalidated_at IS NULL AND clarification_id IN (
         SELECT id FROM research_clarification_drafts WHERE target_message_id = ?
       )
    `).run(this.now, message.id)
  }

  /** Ensure all messages of each updated story share its evidence_id. */
  private shareEvidence(): void {
    for (const [storyKey, evidenceId] of this.evidenceByStory.entries()) {
      this.db.prepare('UPDATE research_thread_messages SET evidence_id = ?, extraction_pending = ? WHERE linked_thread_id = ? AND story_key = ? AND is_own = 0')
        .run(evidenceId, Number(this.pendingByStory.get(storyKey)), this.read.row.id, storyKey)
    }
  }

  private markGone(): void {
    const { deleted, omitted, incomplete } = this.result.comparison
    const { now } = this
    const { row } = this.read
    // Mark explicitly deleted messages (clear excerpt so deleted third-party text is not retained).
    for (const externalId of deleted) {
      this.db.prepare(`
        UPDATE research_thread_messages
           SET state = 'deleted', excerpt = '', extraction_pending = 0, unavailable_at = COALESCE(unavailable_at, ?), updated_at = ?
         WHERE linked_thread_id = ? AND message_external_id = ?
      `).run(now, now, row.id, externalId)
    }

    // Mark omitted messages as unavailable ONLY when the read was complete (!incomplete).
    if (!incomplete) {
      for (const externalId of omitted) {
        this.db.prepare(`
          UPDATE research_thread_messages
             SET state = 'unavailable', excerpt = '', extraction_pending = 0, unavailable_at = COALESCE(unavailable_at, ?), updated_at = ?
           WHERE linked_thread_id = ? AND message_external_id = ?
        `).run(now, now, row.id, externalId)
      }
    }
  }

  /**
   * Synchronize each story's evidence source_state ('verifiable' vs 'unverifiable').
   * A story may also stand in another linked thread of the study: it stays verifiable while any message of it there can still be opened.
   */
  private syncSourceStates(): void {
    const { ref, row } = this.read
    const storyStates = this.db.prepare(`
      SELECT DISTINCT t.evidence_id AS evidenceId,
             (SELECT COUNT(*) FROM research_thread_messages m JOIN research_linked_threads l ON l.id = m.linked_thread_id
               WHERE m.study_id = t.study_id AND m.evidence_id = t.evidence_id AND m.is_own = 0 AND m.state = 'active'
                 AND (l.id = t.linked_thread_id OR l.thread_state = 'verifiable')) AS activeCount
        FROM research_thread_messages t
       WHERE t.linked_thread_id = ? AND t.is_own = 0 AND t.story_key IS NOT NULL AND t.evidence_id IS NOT NULL
    `).all(row.id) as { evidenceId: Id; activeCount: number }[]
    for (const st of storyStates) {
      const prior = this.result.stories.knownById.get(st.evidenceId)
      const stillSupported = prior?.sourceState !== 'unverifiable' || this.replacedSupport.has(st.evidenceId)
      this.services.evidence.setSourceState({ ...ref, evidenceId: st.evidenceId }, st.activeCount > 0 && stillSupported ? 'verifiable' : 'unverifiable')
    }
  }

  /** Reclassification may detach the only message of a previous buyer story. Reconcile those orphaned evidence IDs, too. */
  private retireOrphans(): void {
    const { ref, study } = this.read
    const priorIds = new Set(this.result.comparison.existingRows.flatMap((message) => message.evidenceId ? [message.evidenceId] : []))
    for (const evidenceId of priorIds) {
      const active = this.db.prepare(`
        SELECT 1 FROM research_thread_messages
         WHERE study_id = ? AND evidence_id = ? AND is_own = 0 AND state = 'active'
      `).get(study.id, evidenceId)
      if (!active) this.services.evidence.setSourceState({ ...ref, evidenceId }, 'unverifiable')
    }
  }

  /**
   * A story that also stands in another linked thread lost messages here that are gone or are the product's own. What the stored story says
   * may come from them, and the messages in the other thread were not read now. With nothing left here the story supports nothing until that
   * thread is read; with messages left here it was extracted again from them, and the other thread adds its part when it is read next.
   */
  private waitForOtherThreads(): void {
    const { ref, study } = this.read
    for (const evidenceId of this.result.stories.leftHere) {
      if (!this.db.prepare('SELECT 1 FROM research_evidence WHERE id = ? AND study_id = ?').get(evidenceId, study.id)) continue
      this.services.evidence.setSourceState({ ...ref, evidenceId }, 'unverifiable')
      this.awaitOtherThread(evidenceId)
    }
    for (const { bundle } of this.result.records) {
      const evidenceId = this.evidenceByStory.get(bundle.storyKey)
      if (evidenceId && bundle.supportRemoved && bundle.elsewhere > 0) this.awaitOtherThread(evidenceId)
    }
  }

  private awaitOtherThread(evidenceId: Id): void {
    const { study, row } = this.read
    this.db.prepare(`UPDATE research_thread_messages SET extraction_pending = 1
      WHERE study_id = ? AND evidence_id = ? AND linked_thread_id <> ? AND is_own = 0 AND state = 'active'`).run(study.id, evidenceId, row.id)
  }

  /**
   * Explicit deletions are meaningful even for sources collected by
   * search before any reply message was attached. Own messages may
   * likewise have been previously rediscovered as public evidence.
   */
  private observeSources(originalIsOwn: boolean): void {
    const { evidence } = this.services
    const { ref, row, removedCommentIds } = this.read
    const { incoming, omitted } = this.result.comparison
    if (originalIsOwn) evidence.observeOwn(ref, row.url)
    for (const message of incoming) {
      if (message.isOwn) evidence.observeOwn(ref, message.url)
    }
    for (const message of this.reclassified()) evidence.observeOwn(ref, message.url)
    for (const id of new Set([...removedCommentIds, ...omitted])) {
      evidence.markMatchingSourceRemoved(ref,
        `https://reddit.com/comments/${row.externalId.replace(/^t3_/, '')}/_/${id.replace(/^t1_/, '')}`, false)
    }
  }

  /** The failure of an extraction that the thread still waits for, if any. */
  private remainingError(): string | null {
    const { row } = this.read
    const pending = this.db.prepare(`
      SELECT 1 FROM research_thread_messages
       WHERE linked_thread_id = ? AND state = 'active' AND is_own = 0 AND extraction_pending = 1
    `).get(row.id)
    // The read itself succeeded, so an access error of an earlier read is over. What may remain is an extraction that failed: the one tried
    // now, or an earlier one whose stories still wait (its text is kept only when it IS that failure, never an old access error).
    if (!pending) return null
    return this.result.extractionError ?? (row.lastErrorKind === 'failed' ? row.lastError : null)
  }

  /** Update linked thread monitoring status and the study's count of replies. */
  private finishThread(): void {
    const { evidence, studies } = this.services
    const { ref, row } = this.read
    const { addedBuyerMessages, incomplete, reclassifiedOwn } = this.result.comparison
    const lastError = this.remainingError()
    this.db.prepare(`
      UPDATE research_linked_threads
         SET last_run_at = ?, last_success_at = ?, last_error = ?, last_error_kind = ?,
             thread_state = 'verifiable', removed_at = NULL,
             incomplete_last_read = ?, new_replies = new_replies + ?
       WHERE id = ?
    `).run(this.now, this.now, lastError, lastError ? 'failed' : null, Number(incomplete), addedBuyerMessages, row.id)

    // A message counted as a new reply and now known to be the product's own is not a reply.
    evidence.uncountReplies(row.id, reclassifiedOwn.size)
    if (addedBuyerMessages > 0) studies.repliesAdded(ref, addedBuyerMessages)
    else if (this.isNews(lastError)) studies.evidenceChanged(ref)
  }

  /** Whether the study has something else to show than after the read before. */
  private isNews(lastError: string | null): boolean {
    const { row } = this.read
    const { anyChanged, incomplete } = this.result.comparison
    return anyChanged || Boolean(row.lastError) !== Boolean(lastError) || Boolean(row.incompleteLastRead) !== incomplete || !row.lastSuccessAt
  }
}
