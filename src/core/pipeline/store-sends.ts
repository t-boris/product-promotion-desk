// What goes out: the drafts of an opportunity, the approvals bound to them and the attempts to send them, with what the site showed under a sent post.

import type { PostNumbers } from '../../shared/post-numbers'
import { siteLinkFor } from '../../shared/post-format'
import type { PostType, QuickCard } from '../../shared/quick-post'
import type { Approval, Attachment, CommunityNotice, Draft, Id, InstagramPostForm, InstagramUserTag, PostMarkup, SendAction, VideoAs, VideoCover } from '../../shared/types'
import { newId, toJson } from '../db/database'
import { mapAction, mapApproval } from '../repos'
import { ChannelStore } from './store-channel'
import type { Row } from './store-records'

/** An attempt in one of these states blocks every other attempt for the same opportunity. */
export const OPEN_ACTION_STATES = ['sending', 'unknown', 'confirmed'] as const

export interface DraftContent {
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  /** Left out, the draft is `legacy`: the text is sent as it is written. */
  markup?: PostMarkup
  /** Left out, the draft is an `article` (DEC-046). */
  postType?: PostType
  /** The flair by name; left out or null: none. A replacing draft that leaves it out keeps the earlier draft's (`inheritFlair`). */
  flair?: string | null
  /** The topic of the post (Threads); left out or null: none. A replacing draft that leaves it out keeps the earlier draft's. */
  topicTag?: string | null
  /** `reel`: the one video goes out as a Reel; left out or null: the usual video post. A replacing draft that leaves it out keeps the earlier draft's. */
  videoAs?: VideoAs | null
  /** The cover of the post's one video; left out or null: none. A replacing draft that leaves it out keeps the earlier draft's while the video is the same. */
  videoCover?: VideoCover | null
  /** `story`: publish as a 24-hour Instagram Story; left out or null: feed post. */
  postForm?: InstagramPostForm | null
  /** Custom accessibility alt text for an Instagram API picture post; left out or null: none. */
  altText?: string | null
  /** People tagged on an Instagram API picture post; left out: inherit earlier draft's. */
  userTags?: InstagramUserTag[]
  /** The template card of a quick post; left out or null: the picture is not a card. */
  card?: QuickCard | null
}

export interface DraftMeta {
  knowledgeVersionId: Id | null
  usedClaimLineageIds: Id[]
  rationale: string
  author: 'ai' | 'user'
}

export class SendStore extends ChannelStore {
  // ───────────── drafts and approvals ─────────────

  /**
   * The first draft of a new post of the owner's ends with the product's site (DEC-044), unless it has a link already or the product keeps the
   * setting off. Only the first draft: a later one is the owner's edit (or the AI's rewrite of the words), and a link they took out stays out.
   * A reply never gets it, and neither does a platform with a link field (`siteLinkFor`).
   */
  private withSiteLink(opportunityId: Id, content: DraftContent): DraftContent {
    if (content.link && content.link.trim() !== '') return content
    if (this.db.prepare('SELECT 1 FROM drafts WHERE opportunity_id = ? LIMIT 1').get(opportunityId)) return content
    const opp = this.requireOpportunity(opportunityId)
    if (opp.kind !== 'standalone') return content
    const channel = this.requireChannel(opp.channelId)
    const link = siteLinkFor(channel.platform, this.core.repos.product(opp.productId), channel.target)
    return link ? { ...content, link } : content
  }

  insertDraft(opportunityId: Id, draftContent: DraftContent, meta: DraftMeta): Draft {
    const content = this.withSiteLink(opportunityId, draftContent)
    const id = newId()
    this.db
      .prepare(
        `INSERT INTO drafts (id, opportunity_id, title, text, link, attachments_json, markup, post_type, card_json, knowledge_version_id, used_claims_json, rationale, author, created_at, flair, topic_tag, video_as, post_form, alt_text, user_tags_json, video_cover_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        opportunityId,
        content.title,
        content.text,
        content.link,
        toJson(content.attachments),
        content.markup ?? 'legacy',
        content.postType === 'quick' ? 'quick' : 'article',
        content.postType === 'quick' && content.card ? toJson(content.card) : null,
        meta.knowledgeVersionId,
        toJson(meta.usedClaimLineageIds),
        meta.rationale,
        meta.author,
        this.now(),
        content.flair ? content.flair : null,
        content.topicTag ? content.topicTag : null,
        content.videoAs === 'reel' ? 'reel' : null,
        content.postForm === 'story' ? 'story' : null,
        content.altText ? content.altText : null,
        toJson(content.userTags ?? []),
        content.videoCover ? toJson(content.videoCover) : null
      )
    return this.core.repos.draft(id)
  }

  /** `identity` is who was signed in to the account when the hash was computed; it is part of what the hash binds. */
  insertApproval(p: {
    draftId: Id
    contentHash: string
    accountId: Id
    identity: string | null
    destination: string
    approvedBy: Approval['approvedBy']
    ruleId: string | null
  }): Approval {
    const id = newId()
    this.db
      .prepare(
        `INSERT INTO approvals (id, draft_id, content_hash, account_id, signed_in_identity, destination, approved_by, rule_id, approved_at, invalidated_at, invalid_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
      )
      .run(id, p.draftId, p.contentHash, p.accountId, p.identity, p.destination, p.approvedBy, p.ruleId, this.now())
    const row = this.db.prepare('SELECT * FROM approvals WHERE id = ?').get(id) as Row
    return mapApproval(row)
  }

  /** The identity the approval was given under (null when none was known). The shared Approval type does not carry it. */
  approvalIdentity(approvalId: Id): string | null {
    const row = this.db.prepare('SELECT signed_in_identity AS identity FROM approvals WHERE id = ?').get(approvalId) as { identity: string | null } | undefined
    return row?.identity ?? null
  }

  /** Whether another confirmed send of this account already recorded that platform object as its result. */
  externalIdUsed(externalId: string, accountId: Id, exceptActionId: Id): boolean {
    return (
      this.db.prepare("SELECT 1 FROM send_actions WHERE state = 'confirmed' AND result_external_id = ? AND account_id = ? AND id != ? LIMIT 1").get(externalId, accountId, exceptActionId) !== undefined
    )
  }

  /** Invalidates every still-valid approval of any draft of the opportunity. Returns how many were invalidated. */
  invalidateApprovals(opportunityId: Id, reason: string): number {
    return this.db
      .prepare(
        `UPDATE approvals SET invalidated_at = ?, invalid_reason = ?
         WHERE invalidated_at IS NULL AND draft_id IN (SELECT id FROM drafts WHERE opportunity_id = ?)`
      )
      .run(this.now(), reason, opportunityId).changes
  }

  // ───────────── send actions ─────────────

  /** Platform ids of replies this application published and confirmed for the account. */
  confirmedExternalIds(accountId: Id): Set<string> {
    const rows = this.db
      .prepare("SELECT result_external_id AS id FROM send_actions WHERE account_id = ? AND state = 'confirmed' AND result_external_id IS NOT NULL")
      .all(accountId) as { id: string }[]
    return new Set(rows.map((r) => r.id))
  }

  openAction(opportunityId: Id): SendAction | null {
    const row = this.db
      .prepare(`SELECT * FROM send_actions WHERE opportunity_id = ? AND state IN (${OPEN_ACTION_STATES.map(() => '?').join(', ')}) ORDER BY attempted_at DESC, rowid DESC LIMIT 1`)
      .get(opportunityId, ...OPEN_ACTION_STATES) as Row | undefined
    return row ? mapAction(row) : null
  }

  /**
   * Attempts of the account (all its channels together) that count against its limits since `sinceIso`. `exceptActionId` leaves out the
   * attempt that is asking: a send in progress must not be counted against itself when its ticket is renewed.
   */
  countActions(accountId: Id, sinceIso: string, exceptActionId?: Id): { count: number; oldest: string | null } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS c, MIN(attempted_at) AS oldest FROM send_actions
         WHERE account_id = ? AND state IN (${OPEN_ACTION_STATES.map(() => '?').join(', ')}) AND attempted_at > ? AND id != ?`
      )
      .get(accountId, ...OPEN_ACTION_STATES, sinceIso, exceptActionId ?? '') as { c: number; oldest: string | null }
    return { count: row.c, oldest: row.oldest }
  }

  /** How many posts the account's platform holds to publish by itself at a time inside the window (DEC-077): they count against the account's limits like sends. */
  countKept(accountId: Id, afterIso: string, untilIso: string, exceptOpportunityId: Id): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM platform_schedules WHERE account_id = ? AND publish_at > ? AND publish_at <= ? AND opportunity_id != ?')
      .get(accountId, afterIso, untilIso, exceptOpportunityId) as { n: number }
    return row.n
  }

  unknownActions(): SendAction[] {
    return (this.db.prepare("SELECT * FROM send_actions WHERE state = 'unknown' ORDER BY attempted_at, rowid").all() as Row[]).map(mapAction)
  }

  /** Confirmed sends that carry the platform's own id and were completed at or after `sinceIso`: the posts that may still be looked at again. */
  standingCandidates(sinceIso: string): SendAction[] {
    return (this.db.prepare("SELECT * FROM send_actions WHERE state = 'confirmed' AND result_external_id IS NOT NULL AND completed_at >= ? ORDER BY completed_at, rowid").all(sinceIso) as Row[]).map(mapAction)
  }

  /** Every confirmed send completed at or after `sinceIso`, with or without the platform's own id: a post made in the browser has none (DEC-075). */
  confirmedSince(sinceIso: string): SendAction[] {
    return (this.db.prepare("SELECT * FROM send_actions WHERE state = 'confirmed' AND completed_at >= ? ORDER BY completed_at, rowid").all(sinceIso) as Row[]).map(mapAction)
  }

  /** The address of a sent post, learned after it went out (the AI found the post and the application saw its text there). Never replaces one that is known. */
  setResultUrl(actionId: Id, url: string): void {
    this.db.prepare('UPDATE send_actions SET result_url = ? WHERE id = ? AND result_url IS NULL').run(url, actionId)
  }

  /**
   * What the platform said when the post was looked at again, and when, with the community's own words under a removed post. A look that could not
   * tell keeps the standing it had and moves only the time.
   */
  saveStanding(actionId: Id, standing: SendAction['standing'], note: string | null, notice: CommunityNotice | null, checkedAt: string): void {
    this.db
      .prepare('UPDATE send_actions SET standing = ?, standing_note = ?, standing_notice = ?, standing_notice_by = ?, standing_checked_at = ? WHERE id = ?')
      .run(standing, note, notice?.text ?? null, notice?.by ?? null, checkedAt, actionId)
  }

  /** What the site showed under a sent post at one reading: kept on the send (the latest) and in the history. A reading that found no number at all is not kept. */
  saveNumbers(actionId: Id, numbers: PostNumbers, readAt: string): void {
    this.db.prepare('UPDATE send_actions SET likes = ?, comments = ?, views = ?, numbers_read_at = ? WHERE id = ?').run(numbers.likes, numbers.comments, numbers.views, readAt, actionId)
    this.db.prepare('INSERT OR REPLACE INTO post_number_readings (action_id, read_at, likes, comments, views) VALUES (?, ?, ?, ?, ?)').run(actionId, readAt, numbers.likes, numbers.comments, numbers.views)
  }

  /** The readings of one sent post, oldest first. */
  numberReadings(actionId: Id): { readAt: string; likes: number | null; comments: number | null; views: number | null }[] {
    return this.db.prepare('SELECT read_at AS readAt, likes, comments, views FROM post_number_readings WHERE action_id = ? ORDER BY read_at').all(actionId) as { readAt: string; likes: number | null; comments: number | null; views: number | null }[]
  }

  /** The confirmed sends of a channel completed at or after `sinceIso`, newest first: those that carry the platform's own id, or all of them (`anyId`, a channel worked in the browser). */
  sentPostsOfChannel(channelId: Id, sinceIso: string, anyId = false): SendAction[] {
    return (
      this.db
        .prepare("SELECT a.* FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.channel_id = ? AND o.kind = 'standalone' AND a.state = 'confirmed' AND (a.result_external_id IS NOT NULL OR ?) AND a.completed_at >= ? ORDER BY a.completed_at DESC, a.rowid DESC")
        .all(channelId, anyId ? 1 : 0, sinceIso) as Row[]
    ).map(mapAction)
  }

  sendingActions(): SendAction[] {
    return (this.db.prepare("SELECT * FROM send_actions WHERE state = 'sending' ORDER BY attempted_at, rowid").all() as Row[]).map(mapAction)
  }
}
