// SQL access for the discussion → draft → approval → sending flow. Everything that touches the
// opportunity/draft/approval/action tables goes through here so the other flow modules stay free of SQL.
//
// `FlowStore` is the whole of it. It is written in layers of one subject each: the stored records (store-records.ts), the channel's own row (store-channel.ts),
// what goes out (store-sends.ts), and here the opportunities themselves: how one is opened, moved and kept to one voice in a discussion.

import type { Account, Channel, Comment, CommentCategory, Discussion, Finding, Id, Opportunity, OpportunityDecision, OpportunityKind, OpportunitySource, OpportunityState } from '../../shared/types'
import { newId } from '../db/database'
import { mapAccount, mapOpportunity } from '../repos'
import { commentBodyHash } from './hash'
import { changedColumns, type Row } from './store-records'
import { SendStore } from './store-sends'

export type { ChannelPatch } from './store-channel'
export type { OpportunityFilter } from './store-records'
export { OPEN_ACTION_STATES, type DraftContent, type DraftMeta } from './store-sends'

/** States in which the content is already out or in flight: it can no longer be edited, rejected or re-drafted. */
export const SEND_LOCKED_STATES: OpportunityState[] = ['sending', 'confirmed', 'unknown_result']

/**
 * States in which a login "speaks" in a discussion (DEC-010): it has a draft, an approved item or a message that
 * is out or in flight. Rejected, deferred, failed and not-yet-drafted items do not hold the discussion.
 */
export const SPEAKING_STATES: OpportunityState[] = ['draft', 'awaiting_approval', 'ready', 'sending', 'unknown_result', 'confirmed']

/** Shown wherever a second login of a product is stopped in a discussion another login already speaks in. */
export const OTHER_LOGIN_SPEAKS_REASON = 'Another login of this product already speaks in this discussion'

export interface OpportunityPatch {
  state?: OpportunityState
  reason?: string
  category?: CommentCategory | null
  decision?: OpportunityDecision | null
  destination?: string
  scheduledAt?: string | null
  groupId?: Id | null
  source?: OpportunitySource
}

export class FlowStore extends SendStore {
  // ───────────── the voices of a product in a discussion ─────────────

  /**
   * Every login the product writes with: the accounts it owns (DEC-009), the accounts its channels use (a login
   * reused on purpose is still one of its voices), the accounts it sent with (a channel moved to another login
   * keeps the old login's words as its own) and `alsoAccountId`. Used to recognise the product's own comments
   * whichever login wrote them (DEC-010).
   */
  productAccounts(productId: Id, alsoAccountId: Id): Account[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM accounts WHERE product_id = ? OR id = ? OR id IN (SELECT account_id FROM channels WHERE product_id = ?)
            OR id IN (SELECT a.account_id FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.product_id = ? AND a.state = 'confirmed')`
      )
      .all(productId, alsoAccountId, productId, productId) as Row[]
    return rows.map(mapAccount)
  }

  /** Platform ids of confirmed sends by any login of the product in the community (platform + target) of `channel`. */
  productConfirmedExternalIds(channel: Channel): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT a.result_external_id AS id
           FROM send_actions a
           JOIN opportunities o ON o.id = a.opportunity_id
           JOIN channels c ON c.id = o.channel_id
          WHERE a.state = 'confirmed' AND a.result_external_id IS NOT NULL
            AND o.product_id = ? AND c.platform = ? AND c.target = ?`
      )
      .all(channel.productId, channel.platform, channel.target) as { id: string }[]
    return new Set(rows.map((r) => r.id))
  }

  /**
   * An opportunity of the same product, on the same platform and in the same discussion (compared by the
   * platform's own discussion id, across channels), written with a DIFFERENT login and in a speaking state.
   * Returns null when nobody else speaks there. Standalone posts are their own discussion and never conflict.
   * The login of a reply that went out (or may have) is the one its send went out with: a channel moved to another
   * account since (`channels.setAccount`) does not make the old login's words the new one's. A failed attempt said
   * nothing, so its reply is the channel's current login's. At most one such send exists (idx_actions_one_open).
   */
  otherLoginSpeaking(q: { productId: Id; platform: string; discussionExternalId: string; accountId: Id; exceptOpportunityId?: Id }): Opportunity | null {
    const row = this.db
      .prepare(
        `SELECT o.* FROM opportunities o
           JOIN channels c ON c.id = o.channel_id
           JOIN discussions d ON d.id = o.discussion_id
          WHERE o.kind = 'reply' AND o.product_id = ? AND c.platform = ? AND d.external_id = ?
            AND COALESCE((SELECT a.account_id FROM send_actions a WHERE a.opportunity_id = o.id AND a.state IN ('sending', 'unknown', 'confirmed')), c.account_id) != ?
            AND o.id != ? AND o.state IN (${SPEAKING_STATES.map(() => '?').join(', ')})
          ORDER BY o.updated_at, o.rowid LIMIT 1`
      )
      .get(q.productId, q.platform, q.discussionExternalId, q.accountId, q.exceptOpportunityId ?? '', ...SPEAKING_STATES) as Row | undefined
    return row ? mapOpportunity(row) : null
  }

  /** The same question for an existing opportunity: does another login of its product already speak in its discussion? */
  otherLoginSpeakingFor(opp: Opportunity): Opportunity | null {
    if (opp.kind !== 'reply' || !opp.discussionId) return null
    const channel = this.requireChannel(opp.channelId)
    const discussion = this.db.prepare('SELECT external_id FROM discussions WHERE id = ?').get(opp.discussionId) as { external_id: string } | undefined
    if (!discussion) return null
    return this.otherLoginSpeaking({
      productId: opp.productId,
      platform: channel.platform,
      discussionExternalId: discussion.external_id,
      accountId: channel.accountId,
      exceptOpportunityId: opp.id
    })
  }

  // ───────────── opportunities ─────────────

  /**
   * Opens the reply opportunity of a comment, unless another login of the product already speaks in its discussion
   * (DEC-010). In that case the opportunity is recorded as cancelled with the reason, so the owner can see why the
   * comment was not worked on and the comment is never picked up again; the log says it too.
   */
  openReplyOpportunity(channel: Channel, comment: Comment, source: OpportunitySource = 'comment'): { opportunity: Opportunity; blocked: boolean } {
    const discussion = this.db.prepare('SELECT external_id FROM discussions WHERE id = ?').get(comment.discussionId) as { external_id: string } | undefined
    const other = discussion
      ? this.otherLoginSpeaking({ productId: channel.productId, platform: channel.platform, discussionExternalId: discussion.external_id, accountId: channel.accountId })
      : null
    if (!other) return { opportunity: this.createReplyOpportunity(channel, comment, 'discovered', '', source), blocked: false }
    this.core.log.info('guard', `${OTHER_LOGIN_SPEAKS_REASON}; no reply opportunity for comment ${comment.externalId} on ${channel.target}`, channel.id)
    return { opportunity: this.createReplyOpportunity(channel, comment, 'cancelled', OTHER_LOGIN_SPEAKS_REASON, source), blocked: true }
  }

  /**
   * Opens the reply opportunity of a new post (source `new_post`), under the same rule as a comment's (DEC-010): when another login of the product already speaks
   * in the discussion, it is recorded as cancelled with the reason, and the post is never picked up again. `why` says what made the post worth a look.
   */
  openPostOpportunity(channel: Channel, post: Discussion, why: string): { opportunity: Opportunity; blocked: boolean } {
    const other = this.otherLoginSpeaking({ productId: channel.productId, platform: channel.platform, discussionExternalId: post.externalId, accountId: channel.accountId })
    if (!other) return { opportunity: this.createPostOpportunity(channel, post, 'discovered', why), blocked: false }
    this.core.log.info('guard', `${OTHER_LOGIN_SPEAKS_REASON}; no reply opportunity for the new post ${post.externalId} on ${channel.target}`, channel.id)
    return { opportunity: this.createPostOpportunity(channel, post, 'cancelled', OTHER_LOGIN_SPEAKS_REASON), blocked: true }
  }

  private createPostOpportunity(channel: Channel, post: Discussion, state: OpportunityState, reason: string): Opportunity {
    return this.insertOpportunity({
      channelId: channel.id,
      productId: channel.productId,
      kind: 'reply',
      source: 'new_post',
      state,
      commentId: null,
      discussionId: post.id,
      destination: post.url,
      reason,
      scheduledAt: null
    })
  }

  createReplyOpportunity(channel: Channel, comment: Comment, state: OpportunityState = 'discovered', reason = '', source: OpportunitySource = 'comment'): Opportunity {
    return this.insertOpportunity({
      channelId: channel.id,
      productId: channel.productId,
      kind: 'reply',
      source,
      state,
      commentId: comment.id,
      discussionId: comment.discussionId,
      destination: comment.url,
      reason,
      scheduledAt: null
    })
  }

  // ───────────── the owner's reply from a post of the Feed ─────────────

  /**
   * The stored record of the post of a finding the owner answers: the gate, the approval and the mission read the post and its comments from these tables, so
   * the owner's own comment goes through exactly the path every reply has. One per finding, made at the first answer; the post's summary is its text.
   */
  findingDiscussion(finding: Finding): Discussion {
    const existing = this.discussionByExternalId(finding.channelId, finding.externalId)
    if (existing) return existing
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, selected, first_seen_at, last_seen_at, posted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .run(newId(), finding.channelId, finding.externalId, finding.url, finding.title, finding.author, finding.about, now, now, finding.postedAt)
    return this.discussionByExternalId(finding.channelId, finding.externalId) as Discussion
  }

  /**
   * The stored record of one comment of a finding's thread. The thread of a finding is read again and again and its positions move, so the place is the
   * comment itself (its author and text, `fingerprint`), not its position. Not a baseline comment: nothing is ever made of it but the owner's answer.
   */
  findingComment(finding: Finding, discussion: Discussion, comment: { author: string; text: string; url: string }, fingerprint: string): Comment {
    const externalId = `${finding.externalId}#c:${fingerprint}`
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO comments (id, discussion_id, channel_id, external_id, parent_external_id, author, body, url, posted_at, baseline, is_own, content_hash, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, NULL, ?, ?, ?, NULL, 0, 0, ?, ?, ?)
         ON CONFLICT (channel_id, external_id) DO UPDATE SET url = CASE WHEN excluded.url <> '' THEN excluded.url ELSE comments.url END, last_seen_at = excluded.last_seen_at`
      )
      .run(newId(), discussion.id, finding.channelId, externalId, comment.author, comment.text, comment.url, commentBodyHash(comment.text), now, now)
    return this.commentByExternalId(finding.channelId, externalId) as Comment
  }

  /** The opportunity of an answer the owner sends from a post of the Feed: to the post (`comment` null) or under one comment of its thread. It starts as a draft. */
  createFindingReply(channel: Channel, finding: Finding, discussion: Discussion, comment: Comment | null, destination: string): Opportunity {
    return this.insertOpportunity({
      channelId: channel.id,
      productId: channel.productId,
      kind: 'reply',
      source: comment ? 'comment' : 'new_post',
      state: 'draft',
      commentId: comment?.id ?? null,
      discussionId: discussion.id,
      destination,
      reason: '',
      scheduledAt: null,
      findingId: finding.id
    })
  }

  /** `groupId`: the post group this is one version of (DEC-032); a post of one channel has none. */
  createStandalone(channel: Channel, state: OpportunityState, reason: string, groupId: Id | null = null): Opportunity {
    return this.insertOpportunity({
      channelId: channel.id,
      productId: channel.productId,
      kind: 'standalone',
      state,
      commentId: null,
      discussionId: null,
      destination: channel.url,
      reason,
      scheduledAt: null,
      groupId
    })
  }

  private insertOpportunity(p: {
    channelId: Id
    productId: Id
    kind: OpportunityKind
    source?: OpportunitySource
    state: OpportunityState
    commentId: Id | null
    discussionId: Id | null
    destination: string
    reason: string
    scheduledAt: string | null
    groupId?: Id | null
    findingId?: Id | null
  }): Opportunity {
    const id = newId()
    const now = this.now()
    this.db
      .prepare(
        `INSERT INTO opportunities (id, channel_id, product_id, kind, source, state, comment_id, discussion_id, category, decision, destination, reason, scheduled_at, group_id, finding_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, p.channelId, p.productId, p.kind, p.source ?? 'comment', p.state, p.commentId, p.discussionId, p.destination, p.reason, p.scheduledAt, p.groupId ?? null, p.findingId ?? null, now, now)
    return this.requireOpportunity(id)
  }

  updateOpportunity(id: Id, patch: OpportunityPatch): void {
    const { sets, values } = changedColumns([
      ['updated_at', this.now()],
      ['state', patch.state],
      ['reason', patch.reason],
      ['category', patch.category],
      ['decision', patch.decision],
      ['destination', patch.destination],
      ['scheduled_at', patch.scheduledAt],
      ['group_id', patch.groupId],
      ['source', patch.source]
    ])
    this.db.prepare(`UPDATE opportunities SET ${sets.join(', ')} WHERE id = ?`).run(...values, id)
  }

  /**
   * Moves an opportunity from one of `from` to `to` in a single statement; returns false when another caller
   * already changed it. This is how two concurrent processors avoid working on the same opportunity.
   */
  transition(id: Id, from: OpportunityState[], to: OpportunityState, reason = ''): boolean {
    const info = this.db
      .prepare(`UPDATE opportunities SET state = ?, reason = ?, updated_at = ? WHERE id = ? AND state IN (${from.map(() => '?').join(', ')})`)
      .run(to, reason, this.now(), id, ...from)
    return info.changes === 1
  }

  /** The state a changed or failed item returns to so the owner looks at it again. */
  reviewState(opp: Opportunity, channel: Channel): OpportunityState {
    if (opp.kind === 'standalone') return 'draft'
    return channel.mode === 'draft' ? 'draft' : 'awaiting_approval'
  }
}
