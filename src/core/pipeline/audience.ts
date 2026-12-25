// Who follows a channel's account, and who liked its recent posts: read by the application and handed to the people of the product (`PeopleBook`).
//
// Where the platform's own API gives the list of followers (Pinterest), the connector reads it (`readFollowers`). Where no API gives it (Instagram,
// Facebook, Threads, X without its paid API), the AI reads the list on the account's own profile, in the account's browser, the way it reads the
// numbers under posts (DEC-075): a watch mission that only reads. Who liked a post is read the same way, from the post's own page. An account
// worked through an API on such a platform is read in its own browser too, at the address its key names (`identityUrl`).
//
// Rules kept here:
//  - a channel that is not the account's own page (a community, somebody else's page) has no followers of the owner's: nothing is read there;
//  - each list is read at most once in 24 hours per channel by itself, and the times are kept in the database, so a restart reads nothing again;
//  - nothing is read in a browser that is not signed in: no mission is started, and the state says where to sign in;
//  - nobody is ever taken for having stopped following from a list that was not read to its end: `complete` is true only when the application
//    itself saw the end of the list (the toolbox's end rule) and the reading stayed under its limit;
//  - the owner can turn the AI's reading off (the `audienceReads` setting); a list an API gives is still read.
import type { AudienceChannelState, AudienceReadStarted } from '../../shared/people'
import type { Account, Channel, Id, SendAction } from '../../shared/types'
import { ApiError } from '../../shared/api'
import { LIKERS_MAX_POSTS } from '../browser-agent/audience'
import { openProblem } from '../browser-agent/watch'
import type { Core } from '../core'
import { TakeoverError } from '../ports'
import { readFollowersInBrowser } from './audience-followers'
import { readLikersInBrowser } from './audience-likers'
import type { BrowserReading } from './audience-mission'
import { AudienceRows } from './audience-rows'
import { audienceWay, channelNameOf, signInProblem, type AudienceWay } from './audience-ways'
import type { FlowStore } from './store'
import { errorMessage } from './util'

export { isPageOf } from './audience-likers'
export { NO_FOLLOWERS_FOUND, NO_LIKES_FOUND } from './audience-mission'
export { AUDIENCE_OFF, NOT_KNOWN_OWN, NOT_OWN_PAGE, READ_IN_BROWSER, followersAddress, likersAddress, notReadNote, signInProblem, tryLaterProblem, type AudienceWay } from './audience-ways'

/** Each list of a channel is read at most this often by itself: a reading is an AI working a browser (or a paged request), and a list changes slowly. */
export const AUDIENCE_GAP_MS = 24 * 3_600_000
/** Who liked is read for the posts sent in this many days: older posts gather few new likes. */
export const LIKERS_WINDOW_MS = 14 * 24 * 3_600_000

/** Which of the two lists of a channel are read now. */
interface DueLists {
  followers: boolean
  /** The posts whose likes are read; none when that list is not. */
  posts: SendAction[]
}

export class AudienceReads {
  /** The channels waiting for their reading or being read now. */
  private readonly reading = new Set<Id>()
  /** One reading at a time: a reading is an AI in a browser, and two of them would only crowd each other. */
  private queue: Promise<void> = Promise.resolve()
  /**
   * Whether the browser of an account worked through an API is signed in to the site (its key says nothing about its browser). A seam for tests; the
   * application asks the account's own read-only check.
   */
  browserSignedIn: (account: Account) => Promise<boolean> = async (account) => (await this.core.router.call('accounts.checkBrowserLogin', { accountId: account.id })).loggedIn

  private readonly rows: AudienceRows

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {
    this.rows = new AudienceRows(core)
  }

  private due(triedAt: string | null, nowMs: number): boolean {
    const tried = Date.parse(triedAt ?? '')
    return !Number.isFinite(tried) || nowMs - tried >= AUDIENCE_GAP_MS || tried > nowMs
  }

  /** How a channel's audience is read, or why it is not. */
  way(channel: Channel): AudienceWay {
    return audienceWay(this.core, channel)
  }

  /** The state of every channel of the product, for the People screen. */
  state(args: { productId: Id }): AudienceChannelState[] {
    return this.core.repos
      .listChannels()
      .filter((channel) => channel.productId === args.productId)
      .map((channel) => {
        const how = this.way(channel)
        const row = this.rows.of(channel.id)
        return {
          channelId: channel.id,
          channelName: channelNameOf(channel),
          platform: channel.platform,
          way: how.way,
          followersReadAt: row.followers_read_at,
          followersSeen: row.followers_seen,
          // A reading in which nobody was read is never the whole list, whatever an earlier version stored.
          followersComplete: row.followers_complete === 1 && row.followers_seen > 0,
          likesReadAt: row.likes_read_at,
          reading: this.reading.has(channel.id),
          // One sentence at a time: what stopped a reading first, else the list this platform does not let the AI read.
          problem: how.problem || row.problem || how.note || ''
        }
      })
  }

  // ───────────── starting ─────────────

  /** Why a channel is not read now, in words; null when it can be. */
  private notNow(channel: Channel, how: AudienceWay): string | null {
    if (how.way === 'none' || how.off) return how.problem
    if (channel.status === 'paused') return 'This channel is paused.'
    if (channel.status !== 'active') return 'This channel is not active yet.'
    if (this.reading.has(channel.id)) return 'It is being read now.'
    return null
  }

  private enqueue(channel: Channel, byOwner: boolean, stop?: () => boolean): Promise<void> {
    this.reading.add(channel.id)
    this.core.events.changed('people')
    const job = this.queue.then(async () => {
      try {
        // A scan that was told to end (automation paused, the application closing) starts no more of its readings.
        if (!stop?.()) await this.readChannel(channel.id, byOwner)
      } catch (error) {
        this.core.log.warn('people', `The reading of who follows and who liked stopped unexpectedly: ${errorMessage(error)}`, channel.id)
      } finally {
        this.reading.delete(channel.id)
        this.core.events.changed('people')
      }
    })
    this.queue = job
    return job
  }

  /** The owner's press: every channel of the product that can be read is read now, one after another in the background, due or not. */
  readNow(args: { productId: Id }): AudienceReadStarted {
    const result: AudienceReadStarted = { started: 0, skipped: [] }
    for (const channel of this.core.repos.listChannels().filter((c) => c.productId === args.productId)) {
      const reason = this.notNow(channel, this.way(channel))
      if (reason !== null) {
        result.skipped.push({ channelName: channelNameOf(channel), reason })
        continue
      }
      void this.enqueue(channel, true)
      result.started += 1
    }
    return result
  }

  /** The scheduler's scan: the active channels whose lists are due are read, one after another. Returns how many channels were read. */
  async readDue(stop?: () => boolean): Promise<number> {
    const nowMs = this.core.clock.now().getTime()
    const jobs: Promise<void>[] = []
    for (const channel of this.core.repos.listChannels()) {
      const how = this.way(channel)
      if (this.notNow(channel, how) !== null) continue
      const { followers, posts } = this.dueLists(channel, how, nowMs, false)
      if (followers || posts.length > 0) jobs.push(this.enqueue(channel, false, stop))
    }
    // The scan is over when its readings are: the scheduler starts no second scan meanwhile.
    await Promise.all(jobs)
    return jobs.length
  }

  // ───────────── one channel ─────────────

  /** Which of the two lists are to be read now: those whose time has come, or all that can be read on the owner's press. */
  private dueLists(channel: Channel, how: AudienceWay, nowMs: number, byOwner: boolean): DueLists {
    const row = this.rows.of(channel.id)
    const followers = how.reads?.followers !== false && (byOwner || this.due(row.followers_tried_at, nowMs))
    const likers = how.reads?.likers === true && (byOwner || this.due(row.likes_tried_at, nowMs))
    return { followers, posts: likers ? this.likedPosts(channel, how) : [] }
  }

  private async readChannel(channelId: Id, byOwner: boolean): Promise<void> {
    const channel = this.core.repos.channel(channelId)
    const how = this.way(channel)
    if (how.way === 'none' || how.off || channel.status !== 'active') return
    const lists = this.dueLists(channel, how, this.core.clock.now().getTime(), byOwner)
    if (how.way === 'api') {
      if (lists.followers) await this.followersByApi(channel)
      return
    }
    if (lists.followers || lists.posts.length > 0) await this.readWhenSignedIn(channel, how, lists, byOwner)
  }

  /** Reads the lists in the account's browser, when that browser is free and signed in. */
  private async readWhenSignedIn(channel: Channel, how: AudienceWay, lists: DueLists, byOwner: boolean): Promise<void> {
    const account = this.core.repos.account(channel.accountId)
    const at = this.core.clock.now().toISOString()
    // Nothing is read in a browser that is not signed in, and no mission is started to find that out.
    if (account.access !== 'api' && account.status !== 'ready') return this.rows.save(channel.id, { problem: signInProblem(channel.platform) })
    if (this.core.services.agent?.working(account.id)) return
    if (account.access === 'api' && !(await this.signedInByCheck(channel, account, at))) return
    await this.readInBrowser({ core: this.core, rows: this.rows, channel, account, how, scheduled: !byOwner }, lists, at)
  }

  /** Whether the browser of an account worked through an API is signed in; what stands in the way is kept for the owner. */
  private async signedInByCheck(channel: Channel, account: Account, at: string): Promise<boolean> {
    let signedIn: boolean
    try {
      signedIn = await this.browserSignedIn(account)
    } catch (error) {
      // The owner has the browser, or it is busy: the reading is for the next scan.
      if (error instanceof TakeoverError || (error instanceof ApiError && error.code === 'browser_busy')) return false
      this.rows.save(channel.id, { problem: `The sign-in in this account's browser could not be checked: ${errorMessage(error)}`, followers_tried_at: at, likes_tried_at: at })
      return false
    }
    // The check of an API account's browser opens a page, so it is not made again at every scan: the next try is in a day, or on the owner's press.
    if (!signedIn) this.rows.save(channel.id, { problem: signInProblem(channel.platform), followers_tried_at: at, likes_tried_at: at })
    return signedIn
  }

  /** The followers first, then who liked the posts, one mission each. */
  private async readInBrowser(reading: BrowserReading, { followers, posts }: DueLists, at: string): Promise<void> {
    const { channel } = reading
    // What the readings that ran say: what stopped them or left them without a result, in words for the owner; '' when they read their lists. Null
    // while none ran (the browser was busy), which leaves what was said before.
    let problem: string | null = null
    let blocked = false
    if (followers) {
      const verdict = await readFollowersInBrowser(reading)
      if (!verdict.tried) return
      problem = verdict.problem
      blocked = verdict.blocks === true
    }
    if (posts.length > 0) {
      // A site that stopped the first reading (a sign-in, "try later") is not asked for the second one.
      if (blocked) this.rows.save(channel.id, { likes_tried_at: at })
      else {
        const verdict = await readLikersInBrowser(reading, posts)
        if (verdict.tried) problem = problem || verdict.problem
      }
    }
    if (problem !== null) this.rows.save(channel.id, { problem })
  }

  private async followersByApi(channel: Channel): Promise<void> {
    const at = this.core.clock.now().toISOString()
    const book = this.core.services.people?.book
    if (!book) return
    try {
      const { connector, ctx } = this.core.connectorContext(channel.id)
      if (!connector.readFollowers) return
      const read = await connector.readFollowers(ctx)
      const release = book.hold()
      try {
        book.followers(channel, read.people, at, read.complete)
      } finally {
        release()
      }
      this.rows.save(channel.id, { followers_read_at: at, followers_tried_at: at, followers_seen: read.people.length, followers_complete: read.complete ? 1 : 0, problem: '' })
      this.core.log.info('people', `Read ${read.people.length} follower(s) of ${channelNameOf(channel)}${read.complete ? '' : ' (not the whole list)'}.`, channel.id)
    } catch (error) {
      this.rows.save(channel.id, { followers_tried_at: at, problem: `The list of followers could not be read: ${errorMessage(error)}` })
    }
  }

  /** The newest posts sent through the application in the last days whose own address is known and on the channel's site. */
  private likedPosts(channel: Channel, how: AudienceWay): SendAction[] {
    const since = new Date(this.core.clock.now().getTime() - LIKERS_WINDOW_MS).toISOString()
    return this.store
      .sentPostsOfChannel(channel.id, since, true)
      .filter((action) => action.standing !== 'removed' && action.resultUrl !== null && openProblem(action.resultUrl, how.hosts ?? []) === null)
      .slice(0, LIKERS_MAX_POSTS)
  }
}
