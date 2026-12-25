// Turns what a connector read into stored discussions, comments and opportunities (I-4, REQ-003 criterion 1).
//
// Rules enforced here:
//  - discussions and comments are upserted by (channel_id, external_id); a rediscovered comment only updates its row;
//  - the first cycle of a channel (baseline) stores everything with baseline = 1 and creates no opportunities;
//  - a comment written by ANY login of the product (known identity, or the result of a confirmed send) is marked
//    is_own and never creates an opportunity, so neither the app nor a second login of the product can start a
//    reply chain with the product's own voices (DEC-010);
//  - a comment in a discussion where another login of the product already speaks gets no reply opportunity;
//  - a comment that changes after an opportunity exists sends that opportunity back to review (unless already sent);
//  - a post seen for the first time, by someone else, that names one of the channel's topics becomes an opportunity of its own (source `new_post`), never at
//    the baseline and never for a post of the product's own logins (DEC-039); an edited post sends its pending opportunity back to review;
//  - what the account's inbox lists (replies to it, mentions of it) is stored and queued by the same rules, once per comment (`ingestInbox`);
//  - a post the AI triage found worth a reply (DEC-040) is stored with its comments as BASELINE (nothing in them is ever queued) and becomes the same
//    `new_post` opportunity, under the same guards (`ingestTriagedPost`); every discussion keeps the time the post was written (`posted_at`).
//  - a thread that belongs to a research study (DEC-066) omits third parties' titles and texts on
//    every write; its ids, authors, addresses, times and edit marks are kept as for any thread, our own messages are kept whole, and a comment's
//    edit is still told by the hash of the text as it was read. Nothing sealed as a research read is accepted here at all. Any other thread is
//    stored exactly as it was read.

import type { Account, Channel, Comment, Discussion, Id, Opportunity, OpportunityState } from '../../shared/types'
import type { RemoteComment, RemoteDiscussion, RemoteInboxItem } from '../ports'
import type { Core } from '../core'
import { oneLine } from '../assist/kit'
import { refuseResearchRead } from '../research/intake'
import { ResearchThreads, isOurs, ownWordsOnly, type OwnMarks } from './research-threads'
import type { ReviewFlow } from './review'
import { OTHER_LOGIN_SPEAKS_REASON, type FlowStore } from './store'
import { ThreadRows, type CommentPlace, type KeepText } from './thread-rows'
import { matchedTerm } from './topic-match'
import { normalizeIdentity } from './util'

export interface IngestResult {
  discussions: number
  comments: number
  newComments: number
  newOpportunities: number
  changedComments: number
  /** True when the account has no known identity, so own comments cannot be told apart and nothing was queued. */
  identityUnknown: boolean
}

export const COMMENT_EDITED_REASON = 'The comment was edited after the draft was prepared; review it again.'
export const POST_EDITED_REASON = 'The post was edited after the draft was prepared; review it again.'

export interface InboxIngestResult {
  /** Comments of the inbox stored for the first time. */
  stored: number
  newOpportunities: number
  /** Items of the inbox that a discussion read had already queued as plain comments, now named for what they are. */
  relabelled: number
}

/** What became of a post the AI triage found worth a reply (DEC-040). */
export interface TriagedPostResult {
  /** The `new_post` opportunity the post has now: the one this call opened, or the one it had already. Null when none could be opened. */
  opportunity: Opportunity | null
  /** True only when this call opened it. */
  opened: boolean
  /** Why no opportunity was opened, in words for the owner; null when there is one. */
  blocked: string | null
}

export const IDENTITY_UNKNOWN_REASON = 'The account identity is unknown, so nothing is queued: sign in so your own comments can be recognised.'
export const OWN_POST_REASON = 'The post was written by one of your own logins'
export const LOCKED_POST_REASON = 'The post is locked or archived, so it cannot be answered'
export const POST_SET_ASIDE_REASON = 'A reply to this post was set aside before'
/** Starts the reason of an opportunity the AI triage opened, so the owner sees where it came from. */
export const AI_FOUND_PREFIX = 'AI found it relevant: '

/** Opportunities that have not been sent and can still be withdrawn when the comment turns out to be our own. */
const WITHDRAWABLE: OpportunityState[] = ['discovered', 'analyzing', 'needs_user', 'no_reply', 'draft', 'awaiting_approval', 'ready', 'deferred', 'error']

/** What one read of a channel is stored with. */
interface ReadPass {
  channel: Channel
  own: OwnMarks
  /** Without it our own comments cannot be recognised and nothing is queued. */
  identityKnown: boolean
  baseline: boolean
  now: string
}

export class Ingestor {
  private readonly rows: ThreadRows
  private readonly research: ResearchThreads

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly review: ReviewFlow
  ) {
    this.rows = new ThreadRows(core)
    this.research = new ResearchThreads(core)
  }

  /** Stores one connector batch atomically. The first batch of a channel becomes its baseline. */
  ingest(channel: Channel, account: Account, discussions: RemoteDiscussion[]): IngestResult {
    refuseResearchRead(discussions)
    const baseline = channel.baselineDoneAt === null
    const result = this.core.db.transaction(() => {
      const result = this.apply(channel, account, discussions, baseline)
      if (baseline) this.store.updateChannel(channel.id, { baselineDoneAt: this.store.now() })
      return result
    })()
    this.store.notify()
    return result
  }

  /** Applies a freshly read thread (used when the SendGate finds the thread changed) with normal, non-baseline rules. */
  refreshThread(channel: Channel, account: Account, discussion: RemoteDiscussion): IngestResult {
    refuseResearchRead(discussion)
    // A thread read again for the gate is not a new post, even for a discussion this channel did not store before.
    const result = this.core.db.transaction(() => this.apply(channel, account, [discussion], false, false))()
    this.store.notify()
    return result
  }

  /** Every login of the product writes as the product, and so does every confirmed send of it: what they wrote is our own, whichever login wrote it (DEC-010). */
  private ownMarks(channel: Channel, account: Account): OwnMarks {
    const identities = new Set(this.store.productAccounts(channel.productId, account.id).filter((a) => a.id === account.id || a.platform === channel.platform).map((a) => normalizeIdentity(a.identity)))
    identities.delete('')
    return { identities, resultIds: new Set([...this.store.confirmedExternalIds(account.id), ...this.store.productConfirmedExternalIds(channel)]) }
  }

  private readPass(channel: Channel, account: Account, baseline: boolean): ReadPass {
    return { now: this.store.now(), identityKnown: normalizeIdentity(account.identity) !== '', own: this.ownMarks(channel, account), channel, baseline }
  }

  private apply(channel: Channel, account: Account, discussions: RemoteDiscussion[], baseline: boolean, newPosts = true): IngestResult {
    const pass = this.readPass(channel, account, baseline)
    const result: IngestResult = {
      discussions: 0,
      comments: 0,
      newComments: 0,
      newOpportunities: 0,
      changedComments: 0,
      identityUnknown: !pass.identityKnown
    }
    for (const remote of discussions) this.applyDiscussion(pass, remote, newPosts, result)
    return result
  }

  /** Stores one thread as read and queues what is new in it, counting into `result`. `newPosts`: the post itself may be queued too. */
  private applyDiscussion(pass: ReadPass, remote: RemoteDiscussion, newPosts: boolean, result: IngestResult): void {
    const { channel, own, baseline, now } = pass
    const guarded = this.research.observe(channel, remote, own)
    if (this.research.isLinked(channel.id, remote.externalId)) return
    const keep = guarded ? ownWordsOnly : this.research.keeper(channel.id, remote.externalId)
    const ownPost = isOurs(own, remote)
    const seen = this.rows.upsertDiscussion(channel.id, { ...remote, title: keep(remote.title, ownPost), body: keep(remote.body, ownPost) }, now)
    result.discussions++
    if (seen.created) {
      // A post first seen after the baseline, by someone else, that names a topic of the channel (never when our own comments cannot be told apart).
      if (newPosts && this.mayQueue(pass, ownPost) && this.queueNewPost(channel, seen.id, remote)) result.newOpportunities++
    } else if (seen.changed) {
      this.reactToPostChange(seen.id, remote.url)
    }
    const place: CommentPlace = { channelId: channel.id, discussionId: seen.id, baseline, now, keep }
    for (const c of remote.comments) this.applyComment(pass, place, c, guarded, result)
  }

  private applyComment(pass: ReadPass, place: CommentPlace, c: RemoteComment, guarded: boolean, result: IngestResult): void {
    const { channel, own } = pass
    result.comments++
    const isOwn = isOurs(own, c) || (guarded && this.research.knowsAsOurs(channel.productId, c))
    const existing = this.store.commentByExternalId(channel.id, c.externalId)
    if (existing) {
      // In a thread of a study only what this read tells makes a comment ours; elsewhere a comment once known as ours stays ours.
      const owned = isOwn || (!guarded && existing.isOwn)
      const changed = this.rows.updateComment(existing, c, owned, place)
      this.reactToReread(existing, c, isOwn, changed)
      if (changed) result.changedComments++
      return
    }
    const stored = this.rows.insertComment(c, isOwn, place)
    result.newComments++
    if (this.mayQueue(pass, isOwn) && this.queueReply(channel, stored)) result.newOpportunities++
  }

  /** Never queue work when we cannot recognise our own comments: a reply chain with ourselves would be possible. Nor at the baseline, nor for our own words. */
  private mayQueue(pass: ReadPass, isOwn: boolean): boolean {
    return !pass.baseline && !isOwn && pass.identityKnown
  }

  /** Queues the reply to a comment stored just now. Returns whether a reply opportunity was opened. */
  private queueReply(channel: Channel, stored: Comment, source?: RemoteInboxItem['kind']): boolean {
    return !this.store.opportunityForComment(stored.id) && !this.store.openReplyOpportunity(channel, stored, source).blocked
  }

  /** Queues the reply to a new post that is still open to answers when it is about one of the channel's topics or queries. Returns whether a reply opportunity was opened. */
  private queueNewPost(channel: Channel, discussionId: Id, remote: RemoteDiscussion): boolean {
    if (remote.locked === true || remote.archived === true) return false
    const term = matchedTerm({ title: remote.title, body: remote.body }, { topics: channel.settings.topics, queries: channel.settings.queries })
    if (term === null || this.store.opportunityForPost(discussionId)) return false
    const post = this.core.repos.discussion(discussionId)
    return !this.store.openPostOpportunity(channel, post, `New post that matches "${term}"`).blocked
  }

  /** The post changed after its reply was prepared: pending work goes back to review, as it does for an edited comment. */
  private reactToPostChange(discussionId: Id, newUrl: string): void {
    const opp = this.store.opportunityForPost(discussionId)
    if (opp) this.reactToChange(opp, newUrl, POST_EDITED_REASON)
  }

  /** Stores the comments that stand around a post or an inbox item, as baseline: nothing in them is ever queued. One that is stored already is left as it is. */
  private storeSurroundings(comments: RemoteComment[], own: OwnMarks, place: Omit<CommentPlace, 'baseline'>): void {
    for (const c of comments) {
      if (this.store.commentByExternalId(place.channelId, c.externalId)) continue
      this.rows.insertComment(c, isOurs(own, c), { ...place, baseline: true })
    }
  }

  /** What a comment read again means for the opportunity it has: withdrawn when it turned out to be ours, back to review when it changed. */
  private reactToReread(existing: Comment, c: RemoteComment, isOwn: boolean, changed: boolean): void {
    const opp = this.store.opportunityForComment(existing.id)
    if (!opp) return
    if (!existing.isOwn && isOwn) this.withdrawOwn(opp)
    else if (changed) this.reactToChange(opp, c.url)
  }

  /** The comment turned out to be written by our own account (identity learned late): it must not get a reply. */
  private withdrawOwn(opp: Opportunity): void {
    if (!WITHDRAWABLE.includes(opp.state)) return
    this.store.invalidateApprovals(opp.id, 'The comment was written by your own account')
    this.store.updateOpportunity(opp.id, { state: 'cancelled', reason: 'The comment was written by your own account' })
  }

  /** Thread changes before sending must be honored: pending work goes back to review with an explanation. */
  private reactToChange(opp: Opportunity, newUrl: string, why = COMMENT_EDITED_REASON): void {
    if (opp.destination !== newUrl) this.store.updateOpportunity(opp.id, { destination: newUrl })
    switch (opp.state) {
      case 'draft':
      case 'awaiting_approval':
      case 'ready':
      case 'deferred':
      case 'needs_user':
      case 'no_reply':
      case 'error':
        this.review.returnToReview(opp.id, why)
        break
      default:
        // discovered/analyzing: the context is read when drafting; cancelled/sending/unknown/confirmed: leave as is.
        break
    }
  }

  // ───────────── the account's inbox (DEC-039) ─────────────

  /**
   * Stores what the account's inbox listed and queues it, once per comment: a reply to the account becomes an opportunity of source `reply_to_me`, a mention
   * `mention`. The same rules as for any comment: the first read of the inbox (`baseline`) stores and queues nothing; what any login of the product wrote is
   * our own and queues nothing; a discussion where another login of the product already speaks gets none (DEC-010); a comment read again changes nothing.
   *
   * `threads` holds the whole discussion of an item when the monitor could read it: it gives the AI the post and the comments around the item. Its comments
   * are stored as baseline, so nothing in them is queued but the item itself. The discussion of an item that is already stored is never overwritten.
   */
  ingestInbox(channel: Channel, account: Account, items: RemoteInboxItem[], options: { baseline: boolean; threads?: Map<string, RemoteDiscussion> }): InboxIngestResult {
    refuseResearchRead(items, [...(options.threads?.values() ?? [])])
    const result = this.core.db.transaction(() => {
      const out = this.applyInbox(channel, account, items, options.baseline, options.threads ?? new Map())
      if (options.baseline) this.store.markInboxBaselineDone(channel.id)
      return out
    })()
    this.store.notify()
    return result
  }

  private applyInbox(channel: Channel, account: Account, items: RemoteInboxItem[], baseline: boolean, threads: Map<string, RemoteDiscussion>): InboxIngestResult {
    const pass = this.readPass(channel, account, baseline)
    const result: InboxIngestResult = { stored: 0, newOpportunities: 0, relabelled: 0 }
    for (const item of items) this.applyInboxItem(pass, item, threads.get(item.discussionExternalId), result)
    return result
  }

  private applyInboxItem(pass: ReadPass, item: RemoteInboxItem, thread: RemoteDiscussion | undefined, result: InboxIngestResult): void {
    const { channel, own, baseline, now } = pass
    const c = item.comment
    if (thread) this.research.observe(channel, thread, own)
    this.research.observeInboxComment(channel, item.discussionExternalId, c, own)
    if (this.research.isLinked(channel.id, item.discussionExternalId)) return

    const existing = this.store.commentByExternalId(channel.id, c.externalId)
    if (existing) {
      // Read again: nothing is stored twice.
      if (this.relabel(existing, item.kind)) result.relabelled++
      return
    }
    const isOwn = isOurs(own, c)
    const keep = this.research.keeper(channel.id, item.discussionExternalId)
    const discussionId = this.inboxDiscussion(pass, item, thread, keep)
    const stored = this.rows.insertComment(c, isOwn, { channelId: channel.id, discussionId, baseline, now, keep })
    result.stored++
    if (this.mayQueue(pass, isOwn) && this.queueReply(channel, stored, item.kind)) result.newOpportunities++
  }

  /** A comment that the discussion read queued as a plain comment is named for what the inbox says it is. Returns whether it was. */
  private relabel(existing: Comment, kind: RemoteInboxItem['kind']): boolean {
    const opp = existing.isOwn ? null : this.store.opportunityForComment(existing.id)
    if (!opp || opp.kind !== 'reply' || opp.source !== 'comment') return false
    this.store.updateOpportunity(opp.id, { source: kind })
    return true
  }

  /** The stored discussion of an inbox item: the one already stored, else the thread as read, else a bare one made from what the item says. */
  private inboxDiscussion({ channel, own, now }: ReadPass, item: RemoteInboxItem, thread: RemoteDiscussion | undefined, keep: KeepText): Id {
    const known = this.store.discussionByExternalId(channel.id, item.discussionExternalId)
    if (known) return known.id
    // Whose post it is cannot be told from an inbox item alone, so its title is treated as a third party's.
    if (!thread) return this.rows.insertDiscussion(channel.id, { externalId: item.discussionExternalId, url: item.discussionUrl, title: keep(item.discussionTitle, false), author: '', body: '', postedAt: null }, now)
    const ownPost = isOurs(own, thread)
    const id = this.rows.insertDiscussion(channel.id, { externalId: item.discussionExternalId, url: thread.url || item.discussionUrl, title: keep(thread.title || item.discussionTitle, ownPost), author: thread.author, body: keep(thread.body, ownPost), postedAt: thread.postedAt }, now)
    this.storeSurroundings(thread.comments.filter((other) => other.externalId !== item.comment.externalId), own, { channelId: channel.id, discussionId: id, now, keep })
    return id
  }

  // ───────────── a post the AI triage found worth a reply (DEC-040) ─────────────

  /**
   * Says whether a post was written by any login of the product or is one the app itself published. The triage never judges what is ours. Built once for
   * a whole listing: it reads the logins and the confirmed sends a single time.
   */
  ownPostTest(channel: Channel, account: Account): (post: Pick<RemoteDiscussion, 'author' | 'externalId'>) => boolean {
    const own = this.ownMarks(channel, account)
    return (post) => isOurs(own, post)
  }

  /**
   * Opens the ordinary `new_post` opportunity (DEC-039) for a post the AI read and found worth a reply, and stores the post for it. Everything that guards
   * a new post found by topic holds here too, and none of it is the AI's to decide:
   *  - the account identity must be known (without it our own posts cannot be told apart);
   *  - never a post of any login of the product, never a locked or archived one;
   *  - one voice per discussion (DEC-010): when another login of the product speaks there, the opportunity is recorded as cancelled and the post is `blocked`;
   *  - one `new_post` opportunity per discussion: when the monitor already queued the post by topic, that one is returned, no second one is made, and one the
   *    owner had set aside is not opened again;
   *  - the comments under the post are stored as BASELINE, so nothing in them is queued and no reply is ever prepared for an old comment.
   * The opportunity is only `discovered`: the draft, the owner's Approve and the send gate all still stand between it and the platform (automatic mode
   * never answers a new post, DEC-039). A post already stored keeps its row as it is.
   */
  ingestTriagedPost(channel: Channel, account: Account, post: RemoteDiscussion, relation: string): TriagedPostResult {
    refuseResearchRead(post)
    const result = this.core.db.transaction(() => this.applyTriagedPost(channel, account, post, relation))()
    this.store.notify()
    return result
  }

  private applyTriagedPost(channel: Channel, account: Account, post: RemoteDiscussion, relation: string): TriagedPostResult {
    const blocked = (reason: string): TriagedPostResult => ({ opportunity: null, opened: false, blocked: reason })
    const own = this.ownMarks(channel, account)
    this.research.observe(channel, post, own)
    const refusal = this.triagedPostRefusal(channel, account, post, own)
    if (refusal !== null) return blocked(refusal)

    // Never our own post here (refused above), so in a study's thread the post and what the AI said of it are a third party's words.
    const keep = this.research.keeper(channel.id, post.externalId)
    const discussion = this.store.discussionByExternalId(channel.id, post.externalId) ?? this.storeTriagedPost(channel, post, own, keep)

    const existing = this.store.opportunityForPost(discussion.id)
    if (existing) return existing.state === 'cancelled' ? blocked(existing.reason || POST_SET_ASIDE_REASON) : { opportunity: existing, opened: false, blocked: null }

    const opened = this.store.openPostOpportunity(channel, discussion, `${AI_FOUND_PREFIX}${oneLine(keep(relation, false), 200)}`)
    return opened.blocked ? blocked(OTHER_LOGIN_SPEAKS_REASON) : { opportunity: opened.opportunity, opened: true, blocked: null }
  }

  /** Why this post is never answered, whatever the AI found, in words for the owner; null when it may be. */
  private triagedPostRefusal(channel: Channel, account: Account, post: RemoteDiscussion, own: OwnMarks): string | null {
    if (this.research.isLinked(channel.id, post.externalId)) return 'This thread belongs to a research study; automatic replies are disabled.'
    if (normalizeIdentity(account.identity) === '') return IDENTITY_UNKNOWN_REASON
    if (isOurs(own, post)) return OWN_POST_REASON
    return post.locked === true || post.archived === true ? LOCKED_POST_REASON : null
  }

  private storeTriagedPost(channel: Channel, post: RemoteDiscussion, own: OwnMarks, keep: KeepText): Discussion {
    const now = this.store.now()
    const id = this.rows.insertDiscussion(channel.id, { ...post, title: keep(post.title, false), body: keep(post.body, false) }, now)
    this.storeSurroundings(post.comments, own, { channelId: channel.id, discussionId: id, now, keep })
    return this.core.repos.discussion(id)
  }
}
