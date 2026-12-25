// What a read of a platform showed about the originals: a message is the product's own, or it was removed. Such an observation is kept for the
// whole product and applied to every study that already holds the message.

import type { StudyRef } from '../../shared/research'
import type { Id, IsoTime } from '../../shared/types'
import type { Core } from '../core'
import { tx } from '../db/database'
import { aliasGroup, retireReviews } from './evidence-grouping'
import type { EvidenceRecords } from './evidence-records'
import { canonicalAddress } from './intake'
import type { ResearchStudies } from './studies'

interface BuyerMessage { id: Id; url: string; studyId: Id; evidenceId: Id | null; linkedThreadId: Id }

/** A linked thread in which a removal was seen: of the whole thread, or of one comment of it (`comment` is its name on the platform). */
interface Removal { threadId: Id; studyId: Id; comment: string | null }

export class EvidenceObservations {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly records: EvidenceRecords
  ) {}

  // ───────────── the product's own messages ─────────────

  observeOwn(productId: Id, url: string): void {
    const address = canonicalAddress(url)
    if (!address) return
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      this.core.db.prepare("INSERT OR IGNORE INTO research_source_observations (product_id, address, kind) VALUES (?, ?, 'own')").run(productId, address)
      const messages = this.core.db.prepare(`SELECT m.id, m.url, m.study_id AS studyId, m.evidence_id AS evidenceId, m.linked_thread_id AS linkedThreadId
        FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id WHERE s.product_id = ? AND m.is_own = 0`)
        .all(productId) as BuyerMessage[]
      for (const message of messages) {
        if (canonicalAddress(message.url) === address) this.takeFromBuyers(productId, message, now)
      }
      this.markSourcesRemoved(productId, url, false)
    })
  }

  /** A message counted as a buyer's is the product's own: it leaves its story, the number of new replies and the reviewed clarifications. */
  private takeFromBuyers(productId: Id, message: BuyerMessage, now: IsoTime): void {
    this.core.db.prepare(`UPDATE research_thread_messages SET is_own = 1, author_key = 'own', story_key = NULL,
      evidence_id = NULL, extraction_pending = 0, excerpt = '', updated_at = ? WHERE id = ?`).run(now, message.id)
    this.uncountReplies(message.linkedThreadId, 1)
    this.core.db.prepare(`UPDATE research_clarification_reviews SET invalidated_at = ?
      WHERE invalidated_at IS NULL AND clarification_id IN (SELECT id FROM research_clarification_drafts WHERE target_message_id = ?)`).run(now, message.id)
    if (message.evidenceId) {
      this.records.setSourceState({ productId, studyId: message.studyId, evidenceId: message.evidenceId }, 'unverifiable')
      this.core.db.prepare("UPDATE research_thread_messages SET extraction_pending = 1 WHERE evidence_id = ? AND state = 'active'").run(message.evidenceId)
    }
    this.studies.evidenceChanged({ productId, studyId: message.studyId })
  }

  uncountReplies(linkedThreadId: Id, count: number): void {
    if (!(count > 0)) return
    const thread = this.core.db.prepare('SELECT study_id AS studyId, new_replies AS newReplies FROM research_linked_threads WHERE id = ?')
      .get(linkedThreadId) as { studyId: Id; newReplies: number } | undefined
    const taken = Math.min(count, thread?.newReplies ?? 0)
    if (!thread || taken <= 0) return
    this.core.db.prepare('UPDATE research_linked_threads SET new_replies = new_replies - ? WHERE id = ?').run(taken, linkedThreadId)
    this.core.db.prepare('UPDATE research_studies SET new_replies = MAX(0, new_replies - ?) WHERE id = ?').run(taken, thread.studyId)
  }

  // ───────────── removed originals ─────────────

  observeRemoval(productId: Id, address: string, commentExternalId?: string): void {
    const now = this.core.clock.now().toISOString()
    const canonical = canonicalAddress(address)
    if (!canonical) return
    tx(this.core.db, () => {
      const removedAddress = commentExternalId ? `${canonical}/_/${commentExternalId.replace(/^t1_/, '')}` : canonical
      this.core.db.prepare(`INSERT INTO research_source_observations (product_id, address, kind) VALUES (?, ?, 'removed')
        ON CONFLICT(product_id, address, kind) DO UPDATE SET revision = revision + 1`).run(productId, removedAddress)
      const links = this.core.db.prepare(`SELECT l.id, l.url, l.study_id AS studyId FROM research_linked_threads l
        JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ?`).all(productId) as { id: Id; url: string; studyId: Id }[]
      for (const link of links) {
        if (canonicalAddress(link.url) !== canonical) continue
        this.removeFromStudy(productId, { threadId: link.id, studyId: link.studyId, comment: commentExternalId ?? null }, now)
      }
      this.markSourcesRemoved(productId, removedAddress, !commentExternalId)
    })
    this.core.events.changed('research')
  }

  private removeFromStudy(productId: Id, removal: Removal, now: IsoTime): void {
    // Read before the messages are marked: afterwards nothing says which stories still stood on them.
    const stories = this.core.db.prepare(`SELECT DISTINCT evidence_id AS id FROM research_thread_messages WHERE linked_thread_id = ?
      AND is_own = 0 AND state = 'active' AND evidence_id IS NOT NULL AND (? IS NULL OR message_external_id = ?)`)
      .all(removal.threadId, removal.comment, removal.comment) as { id: Id }[]
    this.markRemoved(removal, now)
    for (const story of stories) {
      for (const id of aliasGroup(this.core, [story.id])) retireReviews(this.core, id, now)
      this.records.setSourceState({ productId, studyId: removal.studyId, evidenceId: story.id }, 'unverifiable')
      this.core.db.prepare('UPDATE research_thread_messages SET extraction_pending = 1 WHERE evidence_id = ? AND state = ?').run(story.id, 'active')
    }
    this.studies.evidenceChanged({ productId, studyId: removal.studyId })
  }

  private markRemoved({ threadId, comment }: Removal, now: IsoTime): void {
    this.core.db.prepare(`UPDATE research_thread_messages SET state = ?, excerpt = '', unavailable_at = ?, updated_at = ?
      WHERE linked_thread_id = ? AND (? IS NULL OR message_external_id = ?)`).run(comment ? 'deleted' : 'unavailable', now, now, threadId, comment, comment)
    if (!comment) this.core.db.prepare(`UPDATE research_linked_threads SET thread_state = 'removed', removed_at = ?, last_error_kind = 'removed', last_error = ? WHERE id = ?`)
      .run(now, 'The original thread was removed.', threadId)
  }

  removalRevision(ref: StudyRef, url: string): number {
    const address = canonicalAddress(url)
    if (!address) return 0
    const row = this.core.db.prepare(`SELECT COALESCE(SUM(revision), 0) AS revision FROM research_source_observations
      WHERE product_id = ? AND (address = ? OR address LIKE ?)`)
      .get(this.studies.require(ref).productId, address, `${address}/_/%`) as { revision: number }
    return row.revision
  }

  /** The records at an address can no longer be verified, unless a message that is still there stands behind them. */
  markSourcesRemoved(productId: Id, url: string, includeComments: boolean): void {
    const address = canonicalAddress(url)
    if (!address) return
    const matches = (candidate: string): boolean => candidate === address || (includeComments && candidate.startsWith(`${address}/_/`))
    const rows = this.core.db.prepare(`SELECT e.id, e.address, e.study_id AS studyId FROM research_evidence e
      JOIN research_studies s ON s.id = e.study_id WHERE s.product_id = ? AND e.source_state = 'verifiable'`).all(productId) as { id: Id; address: string; studyId: Id }[]
    for (const row of rows) {
      if (!matches(row.address)) continue
      const active = this.core.db.prepare(`SELECT 1 FROM research_thread_messages m JOIN research_linked_threads l ON l.id = m.linked_thread_id
        WHERE m.evidence_id = ? AND m.is_own = 0 AND m.state = 'active' AND l.thread_state = 'verifiable'`).get(row.id)
      if (!active) this.records.setSourceState({ productId, studyId: row.studyId, evidenceId: row.id }, 'unverifiable')
    }
  }
}
