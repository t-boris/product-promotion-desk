// Read-only reply collection for verified existing threads attached to a study (REQ-021, I-5),
// manual verifiable links for channels without comment reading, and isolated original-author
// clarification drafts.
//
// Invariants enforced here:
//  - manual refresh and scheduled monitoring share one idempotent, minimized path (`syncThread`);
//  - stable (channel_id, thread_external_id, message_external_id) prevents duplicates; edits update
//    the stored message and its story's evidence (preserving owner inclusion and corrections);
//  - explicit deletions mark messages/evidence unverifiable (leaving earlier conclusion snapshots
//    untouched); omissions from an incomplete read NEVER imply deletion;
//  - failed reads preserve all accumulated replies, new-reply counts and last-success timestamps;
//  - product's own messages (any login of the product or confirmed send) are excluded from buyer
//    evidence and never counted as replies; all messages of one respondent in a study, in one
//    linked thread or in several, group into ONE story (not several customers);
//  - third-party text is stored only as bounded scrubbed summaries/excerpts (never full bodies,
//    never third-party handles, never prohibited PII);
//  - clarification drafts are strictly bound to the linked thread's original author account and
//    completely isolated from opportunities, pipeline drafts, approvals and send actions.

import { ApiError } from '../../shared/api'
import type { ManualReplyLinkInput, ResearchRepliesView, StudyRef } from '../../shared/research'
import type { Account, Channel, Id } from '../../shared/types'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { AiError, type Connector, type ConnectorContext, type RemoteDiscussion } from '../ports'
import type { ResearchEvidence } from './evidence'
import { canonicalAddress } from './intake'
import { ReplyClarifications } from './reply-clarifications'
import { MONITOR_ACCESS_ERRORS, recordThreadError } from './reply-errors'
import { ThreadReader, type ReadOptions, type ReadOutcome } from './reply-reader'
import { LINKED_THREAD_SELECT, takesNoWork, type LinkedThreadRow, type ReplyServices } from './reply-rows'
import { ReplyViews } from './reply-view'
import { publicAddress } from './search-reader'
import type { ResearchStudies } from './studies'

/** What a monitoring cycle says of the research threads of its channel. Empty when there is nothing to say. */
function monitorReport(added: number, errors: number): string {
  const parts: string[] = []
  if (added > 0) parts.push(`${added} new research ${added === 1 ? 'reply' : 'replies'}`)
  if (errors > 0) parts.push(`${errors} research thread read ${errors === 1 ? 'error' : 'errors'}`)
  return parts.join(', ')
}

/** A field of the link form that may be left out. */
const optionalText = (value: unknown): string => (typeof value === 'string' ? value : '')

export class ResearchReplies {
  /** Serializes concurrent manual and scheduled reads on the same linked thread so counts and records stay idempotent. */
  private readonly inflight = new Map<Id, Promise<void>>()
  private readonly services: ReplyServices
  private readonly views: ReplyViews
  private readonly reader: ThreadReader
  private readonly clarifications: ReplyClarifications

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly evidence: ResearchEvidence
  ) {
    this.services = { core, studies, evidence }
    this.views = new ReplyViews(this.services)
    this.reader = new ThreadReader(this.services)
    this.clarifications = new ReplyClarifications(this.services)
  }

  view(ref: StudyRef): ResearchRepliesView {
    return this.views.view(ref)
  }

  // ───────────── manual refresh & scheduled monitoring ─────────────

  /** Manual refresh of one linked thread or all linked threads of the study. Respects study pause and active-computer gate. */
  async refresh(ref: StudyRef, linkedThreadId?: Id): Promise<ResearchRepliesView> {
    this.studies.startJob(ref, (current) => current)
    const rows = linkedThreadId
      ? (this.core.db.prepare(`${LINKED_THREAD_SELECT} WHERE study_id = ? AND id = ?`).all(ref.studyId, requireText(linkedThreadId, 'The thread')) as LinkedThreadRow[])
      : (this.core.db.prepare(`${LINKED_THREAD_SELECT} WHERE study_id = ? ORDER BY rowid DESC`).all(ref.studyId) as LinkedThreadRow[])
    if (linkedThreadId && !rows.length) throw new ApiError('not_found', 'Linked thread not found in this study.')
    for (const row of rows) {
      await this.syncThread(ref, row, { scheduled: false })
    }
    return this.view(ref)
  }

  /**
   * Called by MonitorFlow during a channel's standard ~3h monitoring cycle. Shares the exact same idempotent minimized
   * path as manual refresh. Never throws and never fails the channel's monitoring cycle.
   */
  async monitorChannel(
    channel: Channel,
    _account: Account,
    connector: Connector,
    ctx: ConnectorContext,
    _prefetched: RemoteDiscussion[] = []
  ): Promise<string> {
    const rows = this.core.db.prepare(`
      ${LINKED_THREAD_SELECT}
      WHERE study_id IN (SELECT id FROM research_studies WHERE product_id = ?)
        AND json_extract(target_json, '$.channelId') = ?
      ORDER BY rowid ASC
    `).all(channel.productId, channel.id) as LinkedThreadRow[]
    if (!rows.length) return ''

    let added = 0
    let errors = 0
    for (const row of rows) {
      const ref: StudyRef = { productId: channel.productId, studyId: row.studyId }
      try {
        const study = this.studies.require(ref)
        // Paused or ended studies stop all new scheduled reply reads without altering stored state.
        if (takesNoWork(this.core, study)) continue
        // The ordinary monitoring snapshot may be older than a manual refresh
        // that finished while monitoring processed inbox/triage. Read within
        // the same serialization queue as manual refresh; never reuse it.
        const outcome = await this.syncThread(ref, row, { scheduled: true, connector, ctx })
        added += outcome.added
        if (outcome.failed) errors += 1
      } catch (error) {
        // The study was paused or ended, or this computer stopped taking work, while the read ran: nothing failed, the read is skipped.
        if (this.stoppedByOwner(ref, error)) continue
        errors += 1
        this.evidence.log('warn', `Research thread refresh failed: ${this.evidence.failure(error, [row.url])}`, [row.url], channel.id)
      }
    }
    return monitorReport(added, errors)
  }

  /** True when work on a study ended because the study no longer takes new work (paused, ended, the computer went passive) or the AI run was cancelled. */
  private stoppedByOwner(ref: StudyRef, error: unknown): boolean {
    if (error instanceof AiError && error.kind === 'cancelled') return true
    if (!(error instanceof ApiError) || error.code !== 'invalid_state') return false
    try {
      return takesNoWork(this.core, this.studies.require(ref))
    } catch {
      return false
    }
  }

  /**
   * Called by MonitorFlow when a channel cycle fails or suspends before reading (login expired, CAPTCHA, takeover, network error).
   * Records the access error on linked threads of active (non-paused, non-ended) studies without resetting accumulated replies.
   */
  noteChannelAccessError(channelId: Id, reason: 'login' | 'captcha' | 'takeover' | 'unreachable'): void {
    const channel = this.core.db.prepare('SELECT product_id FROM channels WHERE id = ?').get(channelId) as { product_id: Id } | undefined
    if (!channel) return
    const rows = this.core.db.prepare(`
      SELECT l.id, l.url
        FROM research_linked_threads l
        JOIN research_studies s ON s.id = l.study_id
       WHERE s.product_id = ? AND s.paused = 0 AND s.stage <> 'ended'
         AND json_extract(l.target_json, '$.channelId') = ?
    `).all(channel.product_id, channelId) as { id: Id; url: string }[]
    if (!rows.length) return
    const detail = MONITOR_ACCESS_ERRORS[reason]
    const kind = reason === 'captcha' ? 'login' : reason
    const now = this.core.clock.now().toISOString()
    for (const row of rows) {
      recordThreadError(this.services, row.id, now, detail, kind)
    }
    this.core.events.changed('research')
  }

  private async syncThread(
    ref: StudyRef,
    row: LinkedThreadRow,
    options: ReadOptions
  ): Promise<ReadOutcome> {
    const previous = this.inflight.get(row.id) ?? Promise.resolve()
    let outcome = { added: 0, failed: false }
    const next = previous.catch(() => undefined).then(async () => {
      outcome = await this.reader.read(ref, row, options)
    })
    this.inflight.set(row.id, next)
    try {
      await next
    } finally {
      if (this.inflight.get(row.id) === next) this.inflight.delete(row.id)
    }
    return outcome
  }

  // ───────────── manual verifiable links (channels without comment reading) ─────────────

  attachManualLink(ref: StudyRef, input: ManualReplyLinkInput): ResearchRepliesView {
    this.studies.startJob(ref, (current) => current)
    if (!input || typeof input !== 'object') throw new ApiError('invalid_input', 'The link details are missing.')
    const url = publicAddress(input.url)
    if (!url) throw new ApiError('invalid_input', 'Use a public thread link without personal data or credentials.')
    const summary = requireText(input.summary, 'The summary')
    this.requireNewAddress(ref, url)

    const result = this.evidence.intake(ref, [{
      url,
      origin: 'owner_link',
      ...this.manualPlace(ref, input, url),
      publishedAt: optionalText(input.publishedAt).trim() || null,
      region: optionalText(input.region),
      summary,
      relevance: 'Manually attached verifiable link.',
      quote: optionalText(input.quote)
    }])
    if (result.refused.length > 0) throw new ApiError('invalid_input', result.refused[0]!)
    return this.view(ref)
  }

  /** A link that already stands in the study as a reply or a found story is not attached again. */
  private requireNewAddress(ref: StudyRef, url: string): void {
    const address = canonicalAddress(url)
    if (address && this.evidence.messageAlias(ref.studyId, address)) {
      throw new ApiError('invalid_state', 'This link already belongs to a grouped reply. Correct or restore that story in Answers.')
    }
    // The owner's words must not replace a found story without a word (BUG-071). A link the owner added earlier is updated as before.
    if (this.evidence.list(ref).some((item) => item.origin !== 'owner_link' && canonicalAddress(item.url) === address)) {
      throw new ApiError('invalid_state', 'This address is already in the study as a found story. Correct or restore that story in Answers.')
    }
  }

  /** Where the linked story was published: a channel of the product, the place the owner typed, or the site itself. */
  private manualPlace(ref: StudyRef, input: ManualReplyLinkInput, url: string): { channelId: Id | null; channel: string } {
    if (input.channelId === null || input.channelId === undefined || input.channelId === '') {
      return { channelId: null, channel: optionalText(input.channel).trim() || new URL(url).hostname.replace(/^www\./, '') }
    }
    const channel = this.studies.requireChannel(ref, input.channelId)
    // A known product channel's label is source metadata, while a contact
    // offered by a third party must still be scrubbed from every text field.
    return { channelId: channel.id, channel: channel.target.startsWith('@') ? `${channel.platform} channel (${channel.target.slice(1)})` : channel.target }
  }

  // ───────────── isolated original-author clarification drafts ─────────────

  private touched(ref: StudyRef): ResearchRepliesView {
    this.core.db.prepare('UPDATE research_studies SET updated_at = ? WHERE id = ? AND product_id = ?')
      .run(this.core.clock.now().toISOString(), ref.studyId, ref.productId)
    this.core.events.changed('research')
    return this.view(ref)
  }

  saveClarification(ref: StudyRef, linkedThreadId: Id, targetMessageId: Id, expectedDraftId: Id | null, rawText: string): ResearchRepliesView {
    this.clarifications.save(ref, linkedThreadId, targetMessageId, expectedDraftId, rawText)
    return this.touched(ref)
  }

  reviewClarification(ref: StudyRef, clarificationId: Id): ResearchRepliesView {
    this.clarifications.review(ref, clarificationId)
    return this.touched(ref)
  }

  rejectClarification(ref: StudyRef, clarificationId: Id): ResearchRepliesView {
    this.clarifications.reject(ref, clarificationId)
    return this.touched(ref)
  }
}
