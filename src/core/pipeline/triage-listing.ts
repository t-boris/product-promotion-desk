// Which posts a triage pass judges (triage.ts): the listing of the channel's posts and the cursor that says how far they were listed.

import type { Channel } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { MAX_LOOK_BACK_DAYS } from '../channels/settings'
import type { Core } from '../core'
import { TakeoverError, type Connector, type RemoteDiscussion } from '../ports'
import type { FindingStore } from './findings'
import type { Ingestor } from './ingest'
import type { FlowStore } from './store'
import { DAY_MS, LIST_MAX, guardedThread, type TriagePass } from './triage-pass'
import { errorMessage } from './util'

/** Posts of the last check are read again by this much, so one written while it ran is not missed. */
export const OVERLAP_MS = 60 * 60 * 1000

export class PostListing {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly findings: FindingStore,
    private readonly ingestor: Ingestor
  ) {}

  /**
   * Lists the posts of the look-back (the first pass) or of the time since the cursor and stores the new ones as `pending`. The cursor
   * (`listed_through`) moves only after a listing that was read whole, to the moment it STARTED: a listing that fails or is taken over changes nothing, so
   * the next pass lists the same window again, and a post written while a listing ran is listed again by the next one (the hour of overlap).
   * `looked_back_at` is only the mark that the first look was made.
   */
  async discover(pass: TriagePass): Promise<void> {
    const { channel } = pass
    const now = this.core.clock.now().getTime()
    const startedAt = new Date(now).toISOString()
    const cursor = this.findings.listedThrough(channel.id)
    const since = this.windowStart(channel, cursor, now)
    if (since === null) {
      // No look-back wanted: the channel starts from now, and the next checks list what is new.
      this.core.db.transaction(() => this.moveCursor(channel, startedAt))()
      return
    }
    const posts = await this.list(pass, since)
    if (posts === null) return

    const isOwn = this.ingestor.ownPostTest(channel, pass.account)
    const listed = posts.slice(0, LIST_MAX)
    const firstLook = cursor === null
    this.core.db.transaction(() => {
      for (const post of listed) {
        if (!post.externalId || !post.url || isOwn(post)) continue
        if (guardedThread(this.core, channel, post.externalId)) continue
        // The connector filters by time; a post it let through that is older than what was asked for is not judged.
        const written = writtenAt(post)
        if (Number.isFinite(written) && written < since) continue
        this.findings.addPending(channel.productId, channel.id, post, firstLook)
      }
      this.moveCursor(channel, startedAt)
    })()
    this.noteCut(pass, listed)
  }

  /** Where the listing starts (ms), or null when it is the first look at a channel that wants no look-back. */
  private windowStart(channel: Channel, cursor: string | null, now: number): number | null {
    if (cursor === null) {
      const days = Math.min(channel.settings.lookBackDays, MAX_LOOK_BACK_DAYS)
      return days > 0 ? now - days * DAY_MS : null
    }
    const last = Date.parse(cursor)
    // Never further back than the look-back can go, so a post whose finding was forgotten (60 days) cannot be found and judged again.
    return Math.max((Number.isFinite(last) ? last : now - DAY_MS) - OVERLAP_MS, now - MAX_LOOK_BACK_DAYS * DAY_MS)
  }

  /** The posts written since `since`, or null when they could not be listed (the log and the tally say so). The owner taking the browser is thrown on. */
  private async list(pass: TriagePass, since: number): Promise<RemoteDiscussion[] | null> {
    try {
      return await (pass.connector.listPosts as NonNullable<Connector['listPosts']>)(pass.ctx, { since: new Date(since).toISOString(), max: LIST_MAX })
    } catch (error) {
      if (error instanceof TakeoverError) throw error
      this.core.log.warn('triage', `The posts could not be listed: ${oneLine(errorMessage(error), 200)}`, pass.channel.id)
      pass.tally.listFailed = true
      return null
    }
  }

  /** Everything written before `startedAt` counts as listed. */
  private moveCursor(channel: Channel, startedAt: string): void {
    this.findings.setListedThrough(channel.id, startedAt)
    if (channel.lookedBackAt === null) this.store.updateChannel(channel.id, { lookedBackAt: startedAt })
  }

  /** A listing that came back full holds the NEWEST posts of the window and not the older ones: say how far back it really looked. */
  private noteCut({ channel, tally }: TriagePass, listed: readonly RemoteDiscussion[]): void {
    if (listed.length < LIST_MAX) return
    const times = listed.map(writtenAt).filter((time) => Number.isFinite(time))
    tally.cutAt = times.length > 0 ? new Date(Math.min(...times)).toISOString().slice(0, 10) : ''
    this.core.log.warn('triage', `The list of posts was cut at ${LIST_MAX}: the posts older than ${tally.cutAt || 'the oldest listed'} were not listed.`, channel.id)
  }
}

/** When a post was written (ms); NaN when the site does not say. */
const writtenAt = (post: RemoteDiscussion): number => (post.postedAt === null ? Number.NaN : Date.parse(post.postedAt))
