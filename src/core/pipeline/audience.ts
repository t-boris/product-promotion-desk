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
import { platformLabel } from '../../shared/post-format'
import { handleFromProfileUrl, handleKey, profileUrlOf, type AudienceChannelState, type AudienceReadStarted } from '../../shared/people'
import type { Account, Channel, Id, SendAction } from '../../shared/types'
import { ApiError } from '../../shared/api'
import { FOLLOWERS_LIST_LABEL, FOLLOWERS_PRESS_LABEL, FOLLOWERS_MAX, FOLLOWERS_MAX_CALLS, LIKES_LIST_LABEL, LIKERS_MAX_CALLS, LIKERS_MAX_PER_POST, LIKERS_MAX_POSTS, type PeopleBatch, type PeopleSetup, type PersonRead } from '../browser-agent/audience'
import { FOLLOWERS_NOT_OPENED, FOLLOWERS_OPENED_BY_PRESS, FOLLOWERS_PRESS_REASON, type FollowersPressOutcome } from '../browser-agent/followers-press'
import type { OwnPostBrief } from '../browser-agent/post-numbers'
import { canonicalWatchUrl, openProblem, type WatchBrief, type WatchOutcome } from '../browser-agent/watch'
import { webPlaces } from '../channels/web-places'
import type { Core } from '../core'
import { TakeoverError } from '../ports'
import { NOT_STARTED } from './browser-watch'
import { ownPlace } from './own-place'
import type { FlowStore } from './store'

/** Each list of a channel is read at most this often by itself: a reading is an AI working a browser (or a paged request), and a list changes slowly. */
export const AUDIENCE_GAP_MS = 24 * 3_600_000
/** Who liked is read for the posts sent in this many days: older posts gather few new likes. */
export const LIKERS_WINDOW_MS = 14 * 24 * 3_600_000

/**
 * What the AI can read on each platform with the reading tools alone (a look, a scroll, opening a LINK; the AI presses nothing). A list is readable
 * where the site gives a link to it: Instagram links the likes of a post (/p/<code>/liked_by/); Facebook links the followers of a Page and opens who
 * reacted only by a press; X links the followers (/<name>/followers) and shows who liked only after a press; Threads and Pinterest open both lists
 * only by a press. Instagram's followers are the one exception the owner allowed (2026-12-03): their list opens only by a press on the count of
 * followers of the profile (seen on the real site), and the APPLICATION makes that one press on the owner's own profile (`FOLLOWERS_OPENED_BY_PRESS`,
 * followers-press.ts); the AI then reads the open list with the same reading tools. The rest is from the sites' link structure as known when it was
 * written and is NOT proven live: a line here is changed when a real reading shows otherwise. A platform that is not here has no profile pages the
 * application knows.
 */
export const READ_IN_BROWSER: Readonly<Record<string, { followers: boolean; likers: boolean }>> = {
  instagram: { followers: true, likers: true },
  facebook: { followers: true, likers: false },
  x: { followers: true, likers: false },
  threads: { followers: false, likers: false },
  pinterest: { followers: false, likers: false }
}

export const AUDIENCE_OFF = 'Reading who follows and who liked by the AI is turned off in Settings.'
export const NOT_OWN_PAGE = 'This channel is not the own page of its account (it is a community, or somebody else\'s page), so there are no followers of yours to read here.'
/**
 * The address of the list of followers itself, where the application can build it from the profile's address; null where it cannot. A site may draw
 * the link to the list without an address, so the reading is given this address as a place to open and falls back to a link on the profile. Like
 * the table above this is from the sites' address structure and NOT proven live for every site. Instagram's address of this kind shows the profile
 * alone (seen on the real site), so its reading is not given it: the application opens that list by its one press (`FOLLOWERS_OPENED_BY_PRESS`).
 */
export function followersAddress(platform: string, profileUrl: string): string | null {
  const handle = handleFromProfileUrl(platform, profileUrl)
  if (handle === null) return null
  if (platform === 'instagram') return `https://www.instagram.com/${handle}/followers/`
  if (platform === 'x') return `https://x.com/${handle}/followers`
  // A Facebook profile with a short name; one known by a number (profile.php?id=) has no such address.
  if (platform === 'facebook' && !/^\d+$/.test(handle) && !/profile\.php/i.test(profileUrl)) return `https://www.facebook.com/${handle}/followers`
  return null
}

/** The address of the list of the people who liked a post, built from the post's own address; null where the application cannot build it. */
export function likersAddress(platform: string, postUrl: string): string | null {
  if (platform !== 'instagram') return null
  try {
    const url = new URL(postUrl)
    const match = /^\/(?:[^/]+\/)?(p|reel)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)
    return match ? `https://www.instagram.com/${match[1]}/${match[2]}/liked_by/` : null
  } catch {
    return null
  }
}

export const NO_FOLLOWERS_FOUND = 'No list of followers was found on the page.'
export const NO_LIKES_FOUND = 'No list of likes was found under the posts.'
export const NOT_KNOWN_OWN = 'The application cannot tell that this page is yours: who follows is read only where you publish.'
const ONLY_LOOKS = 'the AI only looks here: nothing is pressed.'
/** Why a platform's lists (or one of them) are not read, in the owner's words; '' when both are read. */
export function notReadNote(platform: string): string {
  const reads = READ_IN_BROWSER[platform]
  if (!reads || (reads.followers && reads.likers)) return ''
  const what = !reads.followers && !reads.likers ? 'who follows and who liked' : reads.followers ? 'who liked a post' : 'who follows'
  return `${platformLabel(platform)} shows ${what} only after a press, and ${ONLY_LOOKS}`
}
export const signInProblem = (platform: string): string => `Sign in to ${platformLabel(platform)} in this account's browser window to read who follows and who liked.`
export const tryLaterProblem = (platform: string): string => `${platformLabel(platform)} said to try again later. The next reading is tried in a day.`

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const nameOf = (channel: Channel): string => channel.name?.trim() || channel.target
const letters = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** How a channel's audience is read, or why it is not. */
export interface AudienceWay {
  way: 'api' | 'browser' | 'none'
  problem: string
  /** `browser`: the account's own profile and the domains the reading stays on. */
  profileUrl?: string
  hosts?: string[]
  /** `browser`: which of the two lists the platform lets the AI read, and the sentence about the one it does not ('' when both are read). */
  reads?: { followers: boolean; likers: boolean }
  note?: string
  /** `browser`: the owner turned the AI's reading off. */
  off?: boolean
}

interface Row {
  followers_read_at: string | null
  followers_tried_at: string | null
  followers_seen: number
  followers_complete: number
  likes_read_at: string | null
  likes_tried_at: string | null
  problem: string
}

const EMPTY: Row = { followers_read_at: null, followers_tried_at: null, followers_seen: 0, followers_complete: 0, likes_read_at: null, likes_tried_at: null, problem: '' }

/** What a mission came to, for the row of the channel. `tried` false: the reading did not happen and is for the next scan (the browser was busy). */
interface Verdict {
  tried: boolean
  problem: string
  /** The site itself stopped the reading (a sign-in, a human check, "try later"): it is not asked for the other list now. */
  blocks?: boolean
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

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {}

  // ───────────── the state kept ─────────────

  private row(channelId: Id): Row {
    return (this.core.db.prepare('SELECT * FROM audience_reads WHERE channel_id = ?').get(channelId) as Row | undefined) ?? EMPTY
  }

  private save(channelId: Id, patch: Partial<Row>): void {
    const next = { ...this.row(channelId), ...patch }
    this.core.db
      .prepare(
        `INSERT INTO audience_reads (channel_id, followers_read_at, followers_tried_at, followers_seen, followers_complete, likes_read_at, likes_tried_at, problem)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (channel_id) DO UPDATE SET followers_read_at = excluded.followers_read_at, followers_tried_at = excluded.followers_tried_at,
           followers_seen = excluded.followers_seen, followers_complete = excluded.followers_complete, likes_read_at = excluded.likes_read_at,
           likes_tried_at = excluded.likes_tried_at, problem = excluded.problem`
      )
      .run(channelId, next.followers_read_at, next.followers_tried_at, next.followers_seen, next.followers_complete, next.likes_read_at, next.likes_tried_at, next.problem)
    this.core.events.changed('people')
  }

  private due(triedAt: string | null, nowMs: number): boolean {
    const tried = Date.parse(triedAt ?? '')
    return !Number.isFinite(tried) || nowMs - tried >= AUDIENCE_GAP_MS || tried > nowMs
  }

  private enabled(): boolean {
    return this.core.settings.app().audienceReads !== false
  }

  // ───────────── how a channel is read ─────────────

  way(channel: Channel): AudienceWay {
    const none = (problem: string): AudienceWay => ({ way: 'none', problem })
    const account = this.core.repos.findAccount(channel.accountId)
    if (!account) return none('The account of this channel is gone.')
    if (typeof this.core.connectors.get(channel.connectorId)?.readFollowers === 'function') {
      // The followers are the account's, whichever of its channels they are read through: one channel reads them, so nobody is counted twice.
      const first = this.core.repos
        .listChannels()
        .filter((other) => other.productId === channel.productId && other.accountId === channel.accountId && other.connectorId === channel.connectorId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0]
      if (first && first.id !== channel.id) return none(`The followers of this account are read through ${nameOf(first)}.`)
      return { way: 'api', problem: '' }
    }
    const reads = READ_IN_BROWSER[channel.platform]
    // An API account is read at the address its key names; a key that named none leaves the profile of the account's own handle.
    const address = account.access === 'api' ? account.identityUrl?.trim() || profileUrlOf(channel.platform, account.identity ?? '') : channel.url
    if (!reads || !address || !/^https?:\/\//i.test(address)) {
      // Reddit and the like: the channel is a community. A platform the application knows no profile pages of has nothing it could read.
      return none(channel.platform === 'reddit' ? NOT_OWN_PAGE : `The application has no way to read who follows on ${platformLabel(channel.platform)}.`)
    }
    const hosts = webPlaces({ platform: channel.platform, url: address }).hosts
    const handle = handleFromProfileUrl(channel.platform, address)
    if (handle === null || hosts.length === 0 || openProblem(address, hosts) !== null) return none(NOT_OWN_PAGE)
    // A channel of a browser account can be anybody's page (one that is only watched): it is the owner's own when the account is named as the page
    // is, or when the owner publishes there. Otherwise a stranger's followers would be taken for the owner's.
    // The rule is `ownPlace`, which the Overview asks too.
    if (!ownPlace(this.core, channel)) return none(NOT_KNOWN_OWN)
    // A list that opens only by a press is not asked of the AI: a mission that is known to fail is not started.
    const note = notReadNote(channel.platform)
    if (!reads.followers && !reads.likers) return none(note)
    if (!this.core.services.watchMissions) return none('The AI browser is not available in this version.')
    if (!this.enabled()) return { way: 'browser', problem: AUDIENCE_OFF, profileUrl: address, hosts, reads, note, off: true }
    return { way: 'browser', problem: '', profileUrl: address, hosts, reads, note }
  }

  /** The state of every channel of the product, for the People screen. */
  state(args: { productId: Id }): AudienceChannelState[] {
    return this.core.repos
      .listChannels()
      .filter((channel) => channel.productId === args.productId)
      .map((channel) => {
        const how = this.way(channel)
        const row = this.row(channel.id)
        return {
          channelId: channel.id,
          channelName: nameOf(channel),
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
        this.core.log.warn('people', `The reading of who follows and who liked stopped unexpectedly: ${errorText(error)}`, channel.id)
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
        result.skipped.push({ channelName: nameOf(channel), reason })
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
      const row = this.row(channel.id)
      const followers = how.reads?.followers !== false && this.due(row.followers_tried_at, nowMs)
      const likes = how.way === 'browser' && how.reads?.likers === true && this.due(row.likes_tried_at, nowMs) && this.likedPosts(channel, how).length > 0
      if (followers || likes) jobs.push(this.enqueue(channel, false, stop))
    }
    // The scan is over when its readings are: the scheduler starts no second scan meanwhile.
    await Promise.all(jobs)
    return jobs.length
  }

  // ───────────── one channel ─────────────

  private async readChannel(channelId: Id, byOwner: boolean): Promise<void> {
    const channel = this.core.repos.channel(channelId)
    const how = this.way(channel)
    if (how.way === 'none' || how.off || channel.status !== 'active') return
    const nowMs = this.core.clock.now().getTime()
    const row = this.row(channel.id)
    const followers = how.reads?.followers !== false && (byOwner || this.due(row.followers_tried_at, nowMs))
    if (how.way === 'api') {
      if (followers) await this.followersByApi(channel)
      return
    }
    const posts = how.reads?.likers && (byOwner || this.due(row.likes_tried_at, nowMs)) ? this.likedPosts(channel, how) : []
    if (!followers && posts.length === 0) return
    const account = this.core.repos.account(channel.accountId)
    const at = this.core.clock.now().toISOString()
    // Nothing is read in a browser that is not signed in, and no mission is started to find that out.
    if (account.access !== 'api' && account.status !== 'ready') return this.save(channel.id, { problem: signInProblem(channel.platform) })
    if (this.core.services.agent?.working(account.id)) return
    if (account.access === 'api') {
      let signedIn: boolean
      try {
        signedIn = await this.browserSignedIn(account)
      } catch (error) {
        // The owner has the browser, or it is busy: the reading is for the next scan.
        if (error instanceof TakeoverError || (error instanceof ApiError && error.code === 'browser_busy')) return
        return this.save(channel.id, { problem: `The sign-in in this account's browser could not be checked: ${errorText(error)}`, followers_tried_at: at, likes_tried_at: at })
      }
      // The check of an API account's browser opens a page, so it is not made again at every scan: the next try is in a day, or on the owner's press.
      if (!signedIn) return this.save(channel.id, { problem: signInProblem(channel.platform), followers_tried_at: at, likes_tried_at: at })
    }
    // What the readings that ran say: what stopped them or left them without a result, in words for the owner; '' when they read their lists. Null
    // while none ran (the browser was busy), which leaves what was said before.
    let problem: string | null = null
    let blocked = false
    if (followers) {
      const verdict = await this.followersInBrowser(channel, account, how, !byOwner)
      if (!verdict.tried) return
      problem = verdict.problem
      blocked = verdict.blocks === true
    }
    if (posts.length > 0) {
      // A site that stopped the first reading (a sign-in, "try later") is not asked for the second one.
      if (blocked) this.save(channel.id, { likes_tried_at: at })
      else {
        const verdict = await this.likersInBrowser(channel, account, how, posts, !byOwner)
        if (verdict.tried) problem = problem || verdict.problem
      }
    }
    if (problem !== null) this.save(channel.id, { problem })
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
      this.save(channel.id, { followers_read_at: at, followers_tried_at: at, followers_seen: read.people.length, followers_complete: read.complete ? 1 : 0, problem: '' })
      this.core.log.info('people', `Read ${read.people.length} follower(s) of ${nameOf(channel)}${read.complete ? '' : ' (not the whole list)'}.`, channel.id)
    } catch (error) {
      this.save(channel.id, { followers_tried_at: at, problem: `The list of followers could not be read: ${errorText(error)}` })
    }
  }

  private brief(channel: Channel, account: Account, mode: 'followers' | 'likers', places: { label: string; url: string }[], posts: OwnPostBrief[], maxCalls: number): WatchBrief {
    const product = this.core.repos.product(channel.productId)
    return {
      platform: platformLabel(channel.platform),
      channelTarget: nameOf(channel),
      channelUrl: channel.url,
      accountLabel: account.label,
      accountIdentity: account.identity,
      product: { name: product.name, websiteUrl: product.websiteUrl, description: null },
      goals: [],
      topics: [],
      queries: [],
      languages: channel.settings.languages,
      places,
      mode,
      ownPosts: posts,
      firstLook: false,
      lookBackDays: 0,
      since: this.core.clock.now().toISOString(),
      known: [],
      maxPosts: posts.length,
      maxCalls
    }
  }

  /** Starts one mission; null when it could not start for a reason that is nobody's failure (the account is busy), which leaves the reading for later. */
  private async mission(channel: Channel, account: Account, how: AudienceWay, brief: WatchBrief, people: Omit<PeopleSetup, 'platform'>, scheduled: boolean): Promise<WatchOutcome | Verdict> {
    const missions = this.core.services.watchMissions
    if (!missions) return { tried: false, problem: '' }
    try {
      // Followers and likers are read on the owner's own place, so the account check comes first (DEC-105). `way` gives a browser reading only to a
      // channel `ownPlace` calls the owner's own, so `true` here never checks a stranger's page.
      return await missions.watch({ accountId: account.id, channelId: channel.id, hosts: how.hosts ?? [], brief, record: () => ({ stored: 0, known: 0 }), people: { ...people, platform: channel.platform }, checkAccount: true, scheduled })
    } catch (error) {
      if (error instanceof ApiError && error.code === 'not_ready') return { tried: false, problem: signInProblem(channel.platform) }
      if (error instanceof ApiError && NOT_STARTED.has(error.code)) return { tried: false, problem: '' }
      return { tried: true, problem: `The reading stopped because of an error: ${errorText(error)}` }
    }
  }

  /**
   * What a mission that ran says, in words for the owner: what stopped it, or why it ended with nobody read. '' only when it read somebody (`read`
   * is how many people it recorded): a reading without a result always says why.
   */
  private verdict(channel: Channel, outcome: WatchOutcome, read: number, kind: 'followers' | 'likers'): Verdict {
    const { reported } = outcome
    if (outcome.ended === 'busy') return { tried: false, problem: '' }
    const platform = platformLabel(channel.platform)
    if (outcome.ended !== 'stopped') {
      if (outcome.humanCheck) return { tried: true, blocks: true, problem: `${platform} shows a human check (${outcome.humanCheck}): solve it in this account's browser window. The next reading is tried in a day.` }
      if (outcome.warning || (reported?.status === 'failed' && /try again|later|too (?:fast|many|often)|slow down|temporar/i.test(reported.reason))) return { tried: true, blocks: true, problem: tryLaterProblem(channel.platform) }
      // A look asks the owner for one thing only: the site wants the account signed in (a human check was told apart above).
      if (reported?.status === 'needs_owner') return { tried: true, blocks: true, problem: signInProblem(channel.platform) }
    }
    if (read > 0) return { tried: true, problem: '' }
    if (outcome.ended === 'stopped') return { tried: true, problem: 'The reading was stopped before anybody was read.' }
    if (outcome.ended === 'error') return { tried: true, problem: `The reading stopped because of an error: ${outcome.error ?? 'unknown error'}` }
    if (reported?.status === 'failed') return { tried: true, problem: `The AI could not read the list: ${reported.reason || 'it gave no reason.'}` }
    if (outcome.ended === 'timeout') return { tried: true, problem: 'The AI did not get to the list in the time of one reading.' }
    // The AI said it was done and recorded nobody: its own sentence says why, when it gave one.
    const reason = reported?.reason.trim() ?? ''
    return { tried: true, problem: reason ? `Nobody was read: ${reason}` : kind === 'followers' ? NO_FOLLOWERS_FOUND : NO_LIKES_FOUND }
  }

  private async followersInBrowser(channel: Channel, account: Account, how: AudienceWay, scheduled: boolean): Promise<Verdict> {
    const book = this.core.services.people?.book
    if (!book) return { tried: false, problem: '' }
    const at = this.core.clock.now().toISOString()
    const seen = new Map<string, PersonRead>()
    let end = false
    let over = false
    const release = book.hold()
    try {
      const record = (batch: PeopleBatch): { stored: number; refused?: string[] } => {
        const fresh: PersonRead[] = []
        for (const person of batch.people) {
          const key = handleKey(person.handle)
          if (seen.has(key)) continue
          if (seen.size >= FOLLOWERS_MAX) {
            over = true
            break
          }
          seen.set(key, person)
          fresh.push(person)
        }
        // Kept as they come, so a reading that is cut short keeps what it read. Nobody is taken for gone here: that needs the whole list.
        if (fresh.length > 0) book.followers(channel, fresh, at, false)
        if (batch.end) end = true
        return { stored: fresh.length, ...(over ? { refused: [`This reading keeps at most ${FOLLOWERS_MAX} people and has them. Call report_result now.`] } : {}) }
      }
      const profileUrl = how.profileUrl as string
      // Where the list opens only by a press (Instagram), the one place is the account's own profile, and the application presses the count of
      // followers there itself, once: the profile is the page the own-page rule took for the owner's, and its handle is what the address must be.
      const handle = FOLLOWERS_OPENED_BY_PRESS.has(channel.platform) ? handleFromProfileUrl(channel.platform, profileUrl) : null
      let pressed: FollowersPressOutcome | null = null
      const listPress =
        handle === null
          ? undefined
          : {
              place: 1,
              handle,
              done: (result: FollowersPressOutcome): void => {
                pressed = result
                if (result.opened) this.core.log.info('people', `Opened the followers list on ${platformLabel(channel.platform)} for ${nameOf(channel)}.`, channel.id)
                else this.core.log.warn('people', `The followers list did not open on ${platformLabel(channel.platform)} for ${nameOf(channel)}: ${FOLLOWERS_PRESS_REASON[result.reason]}.`, channel.id)
              }
            }
      // Elsewhere: the list's own address first, where the application knows it; the profile after it, for the link that leads to the list.
      const direct = listPress ? null : followersAddress(channel.platform, profileUrl)
      const places = listPress
        ? [{ label: `${FOLLOWERS_PRESS_LABEL}, ${nameOf(channel)}`, url: profileUrl }]
        : [...(direct && openProblem(direct, how.hosts ?? []) === null ? [{ label: FOLLOWERS_LIST_LABEL, url: direct }] : []), { label: `The account's own profile, ${nameOf(channel)}`, url: profileUrl }]
      const brief = this.brief(channel, account, 'followers', places, [], FOLLOWERS_MAX_CALLS)
      const outcome = await this.mission(channel, account, how, brief, { kind: 'followers', posts: 0, record, ...(listPress ? { listPress } : {}) }, scheduled)
      if ('tried' in outcome) {
        // A mission that broke at its start was a try: the next one waits its day. One that could not start (a busy account) leaves the time alone.
        if (outcome.problem) this.save(channel.id, { problem: outcome.problem, ...(outcome.tried ? { followers_tried_at: at } : {}) })
        return outcome
      }
      const said = this.verdict(channel, outcome, seen.size, 'followers')
      if (!said.tried) return said
      // The application's press did not open the list and nobody was read: that is said in the application's own words, whatever the AI reported.
      // What the site itself stopped the reading with (a sign-in, a human check, "try later") is said first, as ever.
      const notOpened = (pressed as FollowersPressOutcome | null)?.opened === false && seen.size === 0 && said.blocks !== true
      const verdict: Verdict = notOpened ? { tried: true, problem: FOLLOWERS_NOT_OPENED } : said
      // The whole list, and only then: somebody was read, the application saw the list's end, and the reading stayed under its limit. A reading in
      // which nobody was recorded is never the whole list: an empty one would take everybody for gone.
      const complete = seen.size > 0 && end && !over
      if (complete) book.followers(channel, [...seen.values()], at, true)
      const read = seen.size > 0
      this.save(channel.id, { followers_tried_at: at, ...(read ? { followers_read_at: at, followers_seen: seen.size, followers_complete: complete ? 1 : 0 } : { followers_complete: 0 }) })
      if (read) this.core.log.info('people', `The AI read ${seen.size} follower(s) of ${nameOf(channel)}${complete ? '' : ' (not the whole list)'}.`, channel.id)
      return verdict
    } finally {
      release()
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

  private async likersInBrowser(channel: Channel, account: Account, how: AudienceWay, actions: SendAction[], scheduled: boolean): Promise<Verdict> {
    const book = this.core.services.people?.book
    if (!book) return { tried: false, problem: '' }
    const at = this.core.clock.now().toISOString()
    const hosts = how.hosts ?? []
    const posts = actions.map((action, index) => {
      const draft = this.core.repos.draft(action.draftId)
      const words = (draft.title?.trim() || draft.text.trim().split('\n')[0] || '').trim()
      return { n: index + 1, action, url: action.resultUrl as string, sent: draft.text, title: words.length > 90 ? `${words.slice(0, 89)}…` : words, text: [draft.title?.trim(), draft.text.trim()].filter(Boolean).join(' / ').slice(0, 260) }
    })
    const kept = posts.map(() => new Set<string>())
    let total = 0
    const release = book.hold()
    try {
      const record = (batch: PeopleBatch): { stored: number; refused?: string[] } => {
        const post = batch.post === null ? undefined : posts[batch.post - 1]
        if (!post) return { stored: 0, refused: ['post must be the number of a post of your brief.'] }
        if (!isPageOf(post, batch.pages, hosts)) {
          return { stored: 0, refused: [`Post ${post.n}: the application did not see that post on the page you are on, nor on the page you opened this one from, so these likes were not kept. Open the post with watch_open and its place number, open its list of likes from there, and record again.`] }
        }
        const have = kept[post.n - 1] as Set<string>
        const fresh: PersonRead[] = []
        let over = false
        for (const person of batch.people) {
          const key = handleKey(person.handle)
          if (have.has(key)) continue
          if (have.size >= LIKERS_MAX_PER_POST) {
            over = true
            break
          }
          have.add(key)
          fresh.push(person)
        }
        if (fresh.length > 0) book.liked(channel, { url: post.url, title: post.title }, fresh, at)
        total += fresh.length
        return { stored: fresh.length, ...(over ? { refused: [`Post ${post.n}: at most ${LIKERS_MAX_PER_POST} people are kept for one post, and they are. Go to the next post, or call report_result.`] } : {}) }
      }
      // Each post's own page, then the address of its list of likes where the application can build it.
      const places = [
        ...posts.map((post) => ({ label: `Post ${post.n}`, url: post.url })),
        ...posts.flatMap((post) => {
          const list = likersAddress(channel.platform, post.url)
          return list && openProblem(list, hosts) === null ? [{ label: `${LIKES_LIST_LABEL} ${post.n}`, url: list }] : []
        })
      ]
      const brief = this.brief(channel, account, 'likers', places, posts.map((post) => ({ n: post.n, sentAt: post.action.completedAt as string, text: post.text, url: post.url })), LIKERS_MAX_CALLS)
      const outcome = await this.mission(channel, account, how, brief, { kind: 'likers', posts: posts.length, record }, scheduled)
      if ('tried' in outcome) {
        if (outcome.problem) this.save(channel.id, { problem: outcome.problem, ...(outcome.tried ? { likes_tried_at: at } : {}) })
        return outcome
      }
      const verdict = this.verdict(channel, outcome, total, 'likers')
      if (!verdict.tried) return verdict
      this.save(channel.id, { likes_tried_at: at, ...(total > 0 ? { likes_read_at: at } : {}) })
      if (total > 0) this.core.log.info('people', `The AI read ${total} like(s) under ${kept.filter((set) => set.size > 0).length} post(s) of ${nameOf(channel)}.`, channel.id)
      return verdict
    } finally {
      release()
    }
  }
}

/**
 * Whether one of the pages the application saw is the post: its address is the post's own (or a page under it, as a list of likes is), or the text
 * the application read there holds the first words of what was sent. An address that names its post in a query, and a sent text too short to tell
 * by, prove nothing.
 */
export function isPageOf(post: { url: string; sent: string }, pages: readonly { url: string; body: string | null }[], hosts: string[]): boolean {
  const own = canonicalWatchUrl(post.url, hosts)
  const named = own !== null && !/\.php$/i.test(own) && new URL(own).pathname.split('/').filter(Boolean).length >= 2
  const probe = letters(post.sent).slice(0, 24)
  return pages.some((page) => (named && (page.url === own || page.url.startsWith(`${own}/`))) || (probe.length >= 12 && page.body !== null && letters(page.body).includes(probe)))
}
