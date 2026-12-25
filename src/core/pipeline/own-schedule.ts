// Posts a platform keeps and publishes at their time by itself (DEC-077): a Facebook Page takes a post up to 30 days ahead and puts it out with
// this Mac off. An approved post with a time the owner set is handed over ahead of time, through the same gate as any send; from then on the
// platform holds it, and this file keeps three promises:
//  - what the platform published is recorded as a sent post, with the address the platform gives it;
//  - what the owner no longer wants as it was handed over (edited, moved, taken back, deleted, automation paused) is taken back from the platform;
//  - nothing is sent by this application while the platform still holds the item: it is taken back first, or the send is refused in words.
// A kept post is not a send attempt: `send_actions` gets its row when the platform has published it.

import { samePlace } from '../../shared/post-location'
import type { Channel, Id } from '../../shared/types'
import { SendBlockedError } from './gate'
import { KeptPosts, keptNote, type Kept, type KeptPostsDeps } from './kept-posts'
import { PostHandOver, type HandOverDeps } from './post-hand-over'
import { PostPlaces } from './post-places'
import type { ReviewFlow } from './review'
import { errorMessage, isGone } from './util'

export { keptNote } from './kept-posts'
export { HAND_OVER_MARGIN_MS } from './post-hand-over'

/** A kept post still not published this long after its time is said to the owner. */
const LATE_MS = 15 * 60_000
/** The scheduler looks every few seconds; a platform is asked about one kept post no more often than this, and after a failed request this much later. */
const DUE_LOOK_MS = 60_000
const RETRY_MS = 5 * 60_000
/** A hand-over whose answer was lost is said to have made nothing only after the platform showed no such post for this long (as an unknown send). */
const LOST_ANSWER_WAIT_MS = 10 * 60_000

export const GONE_FROM_SCHEDULE_REASON =
  'The platform no longer has this post on its schedule, and no post with these words is on the page (it was deleted there, or refused at its time). Review it before sending again.'

export interface OwnScheduleDeps extends KeptPostsDeps, HandOverDeps {
  review: ReviewFlow
}

export class OwnSchedule {
  private readonly posts: KeptPosts
  private readonly handing: PostHandOver
  /** When a kept post is looked at again by the scheduler, by item. An owner's own send never waits for it. */
  private readonly quietUntil = new Map<Id, number>()

  constructor(private readonly deps: OwnScheduleDeps) {
    this.posts = new KeptPosts(deps)
    this.handing = new PostHandOver(deps, this.posts)
  }

  private get db() {
    return this.deps.core.db
  }

  /** What a platform holds for this item, if anything. */
  kept(opportunityId: Id): Kept | null {
    return this.posts.get(opportunityId)
  }

  private connector(channelId: Id) {
    return this.deps.core.connectorContext(channelId)
  }

  // ───────────── handing over ─────────────

  /**
   * Hands to their platforms the approved posts whose time is far enough ahead (`PostHandOver`). Returns how many were taken.
   */
  handOver(): Promise<number> {
    return this.handing.run()
  }

  // ───────────── looking at what is kept ─────────────

  /** Whether the item is still what was handed over: the same approved version, at the same time, waiting to go out, with automation running. */
  private stillWanted(kept: Kept): boolean {
    const { core, store } = this.deps
    if (core.settings.getRaw('automation.paused', false)) return false
    let opp
    try {
      opp = store.requireOpportunity(kept.opportunityId)
    } catch {
      return false
    }
    if (opp.state !== 'ready' || opp.scheduledAt !== kept.publishAt) return false
    // A channel the owner paused sends nothing, by whichever way.
    const channel = store.requireChannel(kept.channelId)
    if (channel.status === 'paused') return false
    if (this.placeChanged(kept, channel)) return false
    const draft = core.repos.latestDraft(kept.opportunityId)
    return draft !== null && draft.id === kept.draftId && core.repos.activeApproval(draft.id)?.id === kept.approvalId
  }

  /**
   * The place of the post is the one in effect when it is published (REQ-002): a place changed since the hand-over takes the post back, and it is
   * handed over again with the new one.
   */
  private placeChanged(kept: Kept, channel: Channel): boolean {
    const handed = kept.request.location?.name ?? null
    const now = new PostPlaces(this.deps.core).forSend(channel, kept.request.kind === 'post' ? 'post' : 'reply')?.name ?? null
    if (handed === null || now === null) return handed !== now
    return !samePlace(handed, now)
  }

  /**
   * One look at every post a platform holds: a post whose time has come is asked about and recorded when it went out; a post the owner no
   * longer wants as handed over is taken back. Runs with automation paused too: the pause takes the kept posts back.
   */
  async look(): Promise<void> {
    const rows = this.db.prepare('SELECT opportunity_id AS id, account_id AS account FROM platform_schedules ORDER BY publish_at').all() as { id: string; account: string }[]
    for (const row of rows) {
      try {
        await this.deps.locks.run(row.account, () => this.lookOne(row.id))
      } catch (error) {
        this.deps.core.log.error('send', `Looking at a post kept by its platform failed: ${errorMessage(error)}`)
      }
    }
  }

  private async lookOne(opportunityId: Id): Promise<void> {
    const kept = this.kept(opportunityId)
    if (!kept) {
      this.quietUntil.delete(opportunityId)
      return
    }
    const nowMs = this.deps.core.clock.now().getTime()
    if (nowMs < (this.quietUntil.get(opportunityId) ?? 0)) return
    const settled = await this.identify(kept)
    if (!settled) {
      if (this.kept(opportunityId)) this.quietUntil.set(opportunityId, nowMs + RETRY_MS)
      return
    }
    if (Date.parse(settled.publishAt) <= nowMs) return this.lookAtDue(settled, nowMs)
    if (!this.stillWanted(settled) && !(await this.takeBack(settled))) this.quietUntil.set(opportunityId, nowMs + RETRY_MS)
  }

  /** A kept post whose time has come. One its platform still holds after that is asked about again later, and later still when asking failed. */
  private async lookAtDue(kept: Kept & { externalId: string }, nowMs: number): Promise<void> {
    await this.collect(kept)
    const left = this.kept(kept.opportunityId)
    if (left) this.quietUntil.set(kept.opportunityId, nowMs + (left.problem === null ? DUE_LOOK_MS : RETRY_MS))
  }

  /** A hand-over whose answer was lost: the platform is asked what it holds. Null when that is still not known, or when it holds nothing (the row is gone). */
  private async identify(kept: Kept): Promise<(Kept & { externalId: string }) | null> {
    if (kept.externalId !== null) return kept as Kept & { externalId: string }
    const label = this.posts.label(kept.channelId)
    try {
      const pair = this.connector(kept.channelId)
      if (!pair.connector.findScheduled) throw new Error('this platform cannot be asked')
      const found = await pair.connector.findScheduled(pair.ctx, kept.request)
      if (found === null) {
        // The platform may list a post a little after it took it: too early to say it took nothing, and to offer the post again.
        if (this.deps.core.clock.now().getTime() - Date.parse(kept.handedAt) < LOST_ANSWER_WAIT_MS) return null
        this.posts.forget(kept.opportunityId)
        this.deps.core.log.info('send', `${label} holds no post from the hand-over whose answer was lost: it goes out at its time from this application.`, kept.channelId)
        this.deps.store.notify()
        return null
      }
      this.db.prepare('UPDATE platform_schedules SET external_id = ?, problem = NULL WHERE opportunity_id = ?').run(found, kept.opportunityId)
      if (this.stillWanted(kept)) this.deps.store.updateOpportunity(kept.opportunityId, { reason: keptNote(this.deps.store.requireChannel(kept.channelId).platform) })
      return { ...kept, externalId: found, problem: null }
    } catch (error) {
      this.posts.note(kept, `It is still not known whether ${label} took a post on its schedule for ${kept.publishAt}: ${errorMessage(error)}. Look at ${label}'s scheduled posts.`)
      return null
    }
  }

  /** The time of a kept post has come: what the platform did with it. */
  private async collect(kept: Kept & { externalId: string }): Promise<void> {
    const { core, store } = this.deps
    const label = this.posts.label(kept.channelId)
    let reading
    try {
      const pair = this.connector(kept.channelId)
      if (!pair.connector.readScheduled) throw new Error('this platform cannot be asked')
      reading = await pair.connector.readScheduled(pair.ctx, kept.externalId)
    } catch (error) {
      this.posts.note(kept, `${label} could not be asked whether it published the post kept for ${kept.publishAt}: ${errorMessage(error)}`)
      return
    }
    if (reading.state === 'published') return this.posts.recordPublished(kept, reading.url, reading.externalId)
    if (reading.state === 'waiting') {
      // The platform publishes a little after the minute; a post that changed meanwhile is taken back before it does.
      if (!this.stillWanted(kept)) {
        await this.takeBack(kept)
        return
      }
      if (core.clock.now().getTime() - Date.parse(kept.publishAt) > LATE_MS) this.posts.note(kept, `${label} still keeps a post whose time (${kept.publishAt}) has passed and has not published it. Look at ${label}'s scheduled posts.`)
      return
    }
    // The platform does not know the kept post any more. It may have given the published post another id: the page is looked through for a
    // post with the same words made since the hand-over before anything is said to be unpublished.
    try {
      const pair = this.connector(kept.channelId)
      const found = await pair.connector.findPublished(pair.ctx, { ...kept.request, publishAt: undefined, attemptedAt: kept.handedAt })
      if (found) return this.posts.recordPublished(kept, found.url, found.externalId)
    } catch (error) {
      this.posts.note(kept, `${label} no longer shows the post it kept for ${kept.publishAt}, and its page could not be looked through for it: ${errorMessage(error)}`)
      return
    }
    this.posts.forget(kept.opportunityId)
    core.log.warn('send', `${label} no longer has the post it kept for ${kept.publishAt}, and no post with its words is on the page.`, kept.channelId)
    if (this.stillWanted(kept)) this.deps.review.returnToReview(kept.opportunityId, GONE_FROM_SCHEDULE_REASON)
    store.notify()
  }

  /** Takes a kept post back from its platform. True when the platform no longer holds it to publish; false when that could not be done (said in the log and on the item). */
  private async takeBack(kept: Kept & { externalId: string }): Promise<boolean> {
    const { core, store } = this.deps
    const label = this.posts.label(kept.channelId)
    let answer: 'withdrawn' | 'published'
    try {
      const pair = this.connector(kept.channelId)
      if (!pair.connector.withdrawScheduled) throw new Error('this platform cannot be asked')
      answer = await pair.connector.withdrawScheduled(pair.ctx, kept.externalId)
    } catch (error) {
      const problem = `${label} still keeps an earlier version of a post for ${kept.publishAt} and it could not be taken back: ${errorMessage(error)}. Delete it among ${label}'s scheduled posts.`
      this.posts.note(kept, problem)
      return false
    }
    if (answer === 'published') {
      // Too late: it went out as it was handed over, and that is recorded as what happened.
      const url = await this.publishedAddress(kept, label)
      this.posts.recordPublished(kept, url, kept.externalId, `${label} had already published this post as it was approved for ${kept.publishAt}; what was changed after that was not published.`)
      return true
    }
    const said = this.kept(kept.opportunityId)?.problem ?? null
    this.posts.forget(kept.opportunityId)
    this.clearWords(kept, said)
    core.log.info('send', `The post ${label} kept for ${kept.publishAt} was taken back: it is no longer what was approved for that time.`, kept.channelId)
    store.notify()
    return true
  }

  /** The address of a post its platform published before it could be taken back; empty when it cannot be read. */
  private async publishedAddress(kept: Kept & { externalId: string }, label: string): Promise<string> {
    try {
      const pair = this.connector(kept.channelId)
      const reading = await pair.connector.readScheduled?.(pair.ctx, kept.externalId)
      return reading?.state === 'published' ? reading.url : ''
    } catch (error) {
      // Published all the same: it is recorded without its address.
      this.deps.core.log.warn('send', `The address of a post ${label} published could not be read: ${errorMessage(error)}`, kept.channelId)
      return ''
    }
  }

  /** The words said on the item while the platform held it (`said`: the last problem) are no longer true; the owner's own reason (an edit, a deferral) stays. */
  private clearWords(kept: Kept, said: string | null): void {
    const { core, store } = this.deps
    try {
      const opp = store.requireOpportunity(kept.opportunityId)
      if (opp.reason === keptNote(store.requireChannel(kept.channelId).platform) || opp.reason === said) store.updateOpportunity(kept.opportunityId, { reason: '' })
    } catch (error) {
      // Deleted item: nothing to clear.
      if (!isGone(error)) core.log.warn('send', `The old words on the post were not cleared: ${errorMessage(error)}`, kept.channelId)
    }
  }

  // ───────────── before a send by this application ─────────────

  /**
   * Called under the account's lock before any send of the item by this application: a post the platform holds is taken back first. It throws
   * (the send does not start) when the platform already published it, or when it cannot be taken back or asked.
   */
  async release(opportunityId: Id): Promise<void> {
    const kept = this.kept(opportunityId)
    if (!kept) return
    const label = this.posts.label(kept.channelId)
    const refuse = (reason: string): never => {
      throw new SendBlockedError({ allowed: false, effect: 'hold', code: 'kept_by_platform', reasons: [reason] })
    }
    const settled = await this.identify(kept)
    if (!settled) {
      if (this.kept(opportunityId)) refuse(`It is not known whether ${label} took this post on its schedule. Look at ${label}'s scheduled posts; nothing was sent.`)
      return
    }
    const gone = await this.takeBack(settled)
    if (!gone) refuse(`${label} still keeps this post for ${kept.publishAt} and it could not be taken back, so sending it now could publish it twice. Delete it among ${label}'s scheduled posts, then send. Nothing was sent.`)
    if (this.deps.store.requireOpportunity(opportunityId).state === 'confirmed') refuse(`${label} had already published this post at its time.`)
  }
}
