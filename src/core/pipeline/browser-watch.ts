// Watching a channel the app cannot read itself, through the account's browser (DEC-042, DEC-045). The monitor calls this for a channel with
// `watchedInBrowser` (any platform or site: Instagram, a Reddit community whose list Reddit refuses, a forum); the AI agent service does the looking, the findings table keeps
// what it recorded, and this flow decides what the look was worth: a whole look moves the cursor and sets the first-look mark, anything else leaves
// them alone so the next look covers the same ground (a post is recorded once, so nothing is judged twice).
//
// What this never does: reply, measure, baseline, draft, approve or send anything. The channel keeps `reads = false`; what the AI records is a
// finding (a notice or a skip), and `reply` is only ever a notice that says so. There is no opportunity in this file.

import { ApiError } from '../../shared/api'
import type { Account, Channel, Finding, Id } from '../../shared/types'
import {
  OWN_POST_LABEL,
  OWN_POST_RECHECK_MS,
  OWN_POST_WATCH_DAYS,
  READ_POST_MAX_CALLS,
  canonicalWatchUrl,
  TO_READ_LABEL,
  WATCH_FIRST_LOOK_MAX_CALLS,
  WATCH_KNOWN_LIMIT,
  WATCH_MAX_CALLS,
  WATCH_MAX_POSTS,
  WATCH_OWN_POSTS_LIMIT,
  WATCH_UNREAD_LIMIT,
  type WatchBody,
  type WatchBrief,
  type WatchItem,
  type WatchMissionService,
  type WatchOutcome,
  type WatchStat,
  type WatchRecorded
} from '../browser-agent/watch'
import { MAX_LOOK_BACK_DAYS } from '../channels/settings'
import { webPlaces } from '../channels/web-places'
import { platformLabel } from '../../shared/post-format'
import type { Core } from '../core'
import type { FindingStore } from './findings'
import type { FindingPictures } from './finding-pictures'
import type { Ingestor } from './ingest'
import type { FlowStore } from './store'
import { ownPlace } from './own-place'
import { OVERLAP_MS } from './triage'
import { errorMessage } from './util'
import { cutShort, keptFromEnd, lastWords, needsOwner } from './watch-endings'

const DAY_MS = 24 * 60 * 60 * 1000

/** What a look at a channel came to, for the monitor to put into the channel's state. */
export type WatchResult =
  | { status: 'done'; summary: string }
  /** The AI could not go on without a person: a sign-in, a CAPTCHA, a check. `humanCheck`: the last page showed a human check. */
  | { status: 'needs_owner'; reason: string; humanCheck: boolean }
  | { status: 'failed'; reason: string }
  /** The look saved posts and then ran out of calls: what it saved stands, nothing failed, and it goes on soon. The cursor does not move. */
  | { status: 'partial'; summary: string }
  /** The look did not run: nothing failed. `soon`: it is tried again in a few minutes; otherwise at the channel's next regular check. */
  | { status: 'deferred'; reason: string; soon: boolean }

/** The ways a look cannot even start that are not the channel's fault: the account is busy or signed out, the engine is not ready or cannot work the browser. */
export const NOT_STARTED = new Set(['agent_running', 'not_ready', 'no_engine', 'engine_cannot_drive', 'engine_unavailable', 'no_agent_bridge', 'browser_busy'])

const deferred = (reason: string, soon = true): WatchResult => ({ status: 'deferred', reason, soon })

/** What the owner's "Check with AI" on one post came to: the card shows the message. `unavailable` and `stopped` are nobody's failure. */
export interface ReadResult {
  state: 'read' | 'unavailable' | 'failed' | 'stopped'
  message: string
}

/** How far back a post that was found and not read is still sent back to be read by a look (found in the last two days). */
const UNREAD_RECENT_MS = 2 * DAY_MS

/** What a look recorded, counted: worth the owner's eyes, judged not relevant, known before. */
interface LookTally {
  noted: number
  skipped: number
  known: number
}

/** What a look covers. `since` is in milliseconds. */
interface LookSpan {
  firstLook: boolean
  lookBackDays: number
  since: number
}

/** A look that did not get to its end: the browser was taken, the owner stopped it, its time ran out or it broke. Null when the AI ended it itself. */
function endedEarly(outcome: WatchOutcome): WatchResult | null {
  if (outcome.ended === 'busy') return deferred('The browser was in use (another task of the account, or you), so the look stopped. It is tried again soon.')
  if (outcome.ended === 'stopped') return deferred('You stopped the AI. The channel is looked at again at its next check.', false)
  const reason = cutShort(outcome)
  return reason === null ? null : { status: 'failed', reason }
}

/** A look that cannot go on without a person; null when nothing waits for one. */
function waitsForOwner(outcome: WatchOutcome): WatchResult | null {
  // The account check stopped the look before it began (DEC-105): its own words, which say what the owner does.
  if (outcome.account) return { status: 'needs_owner', reason: outcome.account.message, humanCheck: outcome.account.auth === 'captcha' }
  if (outcome.humanCheck) return { status: 'needs_owner', reason: `The site shows a human check (${outcome.humanCheck}): solve it in the account's browser.`, humanCheck: true }
  const reason = needsOwner(outcome)
  return reason === null ? null : { status: 'needs_owner', reason, humanCheck: false }
}

/** A look that used all its calls: a part of the channel when it saved or met any post, a failure when it did not. */
function ranOutOfCalls(outcome: WatchOutcome, tally: LookTally): WatchResult {
  if (tally.noted + tally.skipped + tally.known === 0) return { status: 'failed', reason: `The AI used all its tool calls without saving a single post${lastWords(outcome)}.` }
  return { status: 'partial', summary: `Looked at part of it and ran out of calls: ${tally.noted} noted, ${tally.skipped} judged not relevant, ${tally.known} already known. The next look goes on` }
}

/** Why the one post the owner asked about was not read, for its card. */
function whyNotRead(outcome: WatchOutcome): ReadResult {
  if (outcome.ended === 'busy') return { state: 'unavailable', message: 'The browser was in use (another task of the account, or you), so the post was not read. Try again in a moment.' }
  if (outcome.ended === 'stopped') return { state: 'stopped', message: 'You stopped the AI.' }
  const kept = keptFromEnd(outcome)
  if (kept !== null) return { state: 'failed', message: kept }
  if (outcome.reported?.status === 'failed') return { state: 'failed', message: `The AI could not read the post: ${outcome.reported.reason || 'it gave no reason.'}` }
  return { state: 'failed', message: `The AI did not save what it read${lastWords(outcome)}.` }
}

/** Where a look puts what it saw: the posts of the Feed, their pictures, and the item a post that needs an answer becomes. */
export interface WatchRecords {
  findings: FindingStore
  ingestor: Ingestor
  pictures: FindingPictures
}

export class BrowserWatchFlow {
  private readonly findings: FindingStore
  private readonly ingestor: Ingestor
  private readonly pictures: FindingPictures
  /** The posts being read now for the owner: a second press on the same post is answered, not started. */
  private readonly reading = new Set<Id>()

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    records: WatchRecords,
    /** Told after a look that recorded posts, or a post read: the analysis of the whole Feed may be made again. */
    private readonly afterNew: (productId: Id) => void = () => undefined
  ) {
    this.findings = records.findings
    this.ingestor = records.ingestor
    this.pictures = records.pictures
  }

  /**
   * One look at the channel. Never throws for what it can name: the monitor turns the result into the channel's state. A look the schedule started
   * (`scheduled`) runs alone on its account and gives way to the owner's own tasks there; it is deferred, not failed, when it cannot run.
   */
  async run(channel: Channel, account: Account, options: { scheduled?: boolean } = {}): Promise<WatchResult> {
    const scheduled = options.scheduled === true
    const missions = this.core.services.watchMissions
    if (!missions) return deferred('The AI browser is not available in this build, so this channel is not watched.')
    const startedAt = this.core.clock.now()
    const span = this.span(channel, startedAt.getTime())
    if (span.firstLook && !(span.lookBackDays > 0)) {
      // No look-back wanted: the channel starts from now, and the next checks look at what is new.
      this.finish(channel, startedAt.toISOString())
      return { status: 'done', summary: 'Watching starts now: no look-back was asked for' }
    }

    const ready = await missions.watchReady(account.id, { scheduled })
    if (!ready.ready) return deferred(`The channel was not looked at: ${ready.reason ?? 'the AI cannot work in this account now'}`)

    // B4 (DEC-099): register any confirmed standalone posts published on this channel so the AI checks comments under them first.
    const siteHosts = webPlaces(channel).hosts
    const syncedOwn = this.findings.syncOwnPublished(channel, account, siteHosts)

    const tally: LookTally = { noted: 0, skipped: 0, known: 0 }
    const record = this.recorder(channel, account, span.firstLook, tally)
    // The numbers a page shows for the posts on it (comments, score) refresh those of the posts known already.
    const recordStats = (stats: WatchStat[]): void => void this.findings.applyStats(channel.id, stats)
    // The text of a post a page of that post showed: kept for the post it belongs to, when the application knows that post.
    const recordBody = (body: WatchBody): void => void this.findings.applyBody(channel.id, body.url, body.text)

    let outcome: WatchOutcome
    try {
      // The account check comes first only on the owner's own place (DEC-105). A stranger's page the product only watches is read as any visitor reads
      // it: the browser is not expected to act as that page, and a check that expected it stopped the watch of @catchmyparty (2026-12-04).
      outcome = await missions.watch({ accountId: account.id, channelId: channel.id, hosts: siteHosts, brief: this.brief(channel, account, { ...span, withUnread: true }), record, recordStats, recordBody, checkAccount: ownPlace(this.core, channel), scheduled })
    } catch (error) {
      if (error instanceof ApiError && NOT_STARTED.has(error.code)) return deferred(`The channel was not looked at: ${error.message}`)
      this.core.log.error('monitor', `The look at the channel stopped unexpectedly: ${errorMessage(error)}`, channel.id)
      return { status: 'failed', reason: `The look at the channel stopped unexpectedly: ${errorMessage(error)}` }
    }
    this.showRecorded(channel, tally, syncedOwn)
    return this.result(channel, outcome, startedAt.toISOString(), tally)
  }

  /** What a look covers: whether it is the channel's first one, and from when. */
  private span(channel: Channel, now: number): LookSpan {
    const cursor = this.findings.listedThrough(channel.id)
    const lookBackDays = Math.min(channel.settings.lookBackDays, MAX_LOOK_BACK_DAYS)
    if (cursor === null) return { firstLook: true, lookBackDays, since: now - lookBackDays * DAY_MS }
    const last = Date.parse(cursor)
    // Never further back than the look-back can go, so a post whose finding was forgotten (60 days) is not found and judged again.
    return { firstLook: false, lookBackDays, since: Math.max((Number.isFinite(last) ? last : now - DAY_MS) - OVERLAP_MS, now - MAX_LOOK_BACK_DAYS * DAY_MS) }
  }

  /** Keeps the posts the AI records in a look at the channel, and counts them in `tally`. */
  private recorder(channel: Channel, account: Account, firstLook: boolean, tally: LookTally): (items: WatchItem[]) => WatchRecorded {
    const isOwn = this.ingestor.ownPostTest(channel, account)
    /** Whether the post was new: one that has a finding already is not stored twice. */
    const keep = (found: WatchItem): boolean => {
      // The account's own posts are recorded too, marked: the owner answers the comments under them before anything else.
      const item = isOwn({ author: found.author, externalId: found.url }) ? { ...found, own: true } : found
      if (!this.findings.addWatched(channel.productId, channel.id, item, firstLook)) return false
      if (item.label === 'skip') tally.skipped += 1
      else tally.noted += 1
      return true
    }
    return (items) => {
      let stored = 0
      this.core.db.transaction(() => {
        for (const found of items) if (keep(found)) stored += 1
      })()
      const known = items.length - stored
      tally.known += known
      return { stored, known }
    }
  }

  /** Whatever the look came to, what it recorded stands and the Feed shows it. The pictures it named are fetched in the background and show up when they are here. */
  private showRecorded(channel: Channel, tally: LookTally, syncedOwn: number): void {
    this.findings.pruneSkipped()
    if (tally.noted + tally.skipped + syncedOwn > 0) this.findings.notify()
    void this.pictures.fetchWaiting()
    if (tally.noted > 0) this.afterNew(channel.productId)
  }

  /**
   * The owner pressed "Check with AI" on a post: the AI opens it in the channel's account, reads it in full (the post, the comments, the pictures) and what it
   * read is kept on the post. Nothing else changes: the verdict stays (a post the AI now calls worth a reply is one, and starts starred), nothing is replied
   * to, sent or approved. Never throws for what it can name: the card shows the message.
   */
  async readPost(finding: Finding): Promise<ReadResult> {
    const missions = this.core.services.watchMissions
    if (!missions) return { state: 'unavailable', message: 'The AI browser is not available in this version.' }
    if (this.reading.has(finding.id)) return { state: 'unavailable', message: 'The AI is reading this post already.' }
    const channel = this.core.repos.channel(finding.channelId)
    if (channel.status === 'paused') return { state: 'unavailable', message: 'This channel is paused. Resume it to let the AI read its posts.' }
    const account = this.core.repos.account(channel.accountId)
    if (!/^https?:\/\//i.test(finding.url)) return { state: 'unavailable', message: 'This post has no address the AI can open.' }
    this.reading.add(finding.id)
    try {
      return await this.openPost(missions, finding, channel, account)
    } finally {
      this.reading.delete(finding.id)
    }
  }

  /** Sends the AI to one post and says what came of it. */
  private async openPost(missions: WatchMissionService, finding: Finding, channel: Channel, account: Account): Promise<ReadResult> {
    const ready = await missions.watchReady(account.id)
    if (!ready.ready) return { state: 'unavailable', message: ready.reason ?? 'The AI cannot work in this account now.' }
    const { hosts } = webPlaces(channel)
    const reading = this.onePostRecorder(finding, this.ingestor.ownPostTest(channel, account))
    const ownAddress = canonicalWatchUrl(finding.url, hosts)
    const recordBody = (body: WatchBody): void => {
      // Only the page of this very post gives its text (a page the AI passed through on the way gives the text of another one).
      if (body.url === ownAddress) this.findings.applyBody(channel.id, finding.url, body.text)
    }
    const base = this.brief(channel, account, { firstLook: false, lookBackDays: 1, since: this.core.clock.now().getTime(), withUnread: false })
    const brief: WatchBrief = { ...base, mode: 'read', places: [{ label: `The post to read: ${finding.title}`, url: finding.url }], known: [], maxPosts: 1, maxCalls: READ_POST_MAX_CALLS }
    let outcome: WatchOutcome
    try {
      outcome = await missions.watch({ accountId: account.id, channelId: channel.id, hosts, brief, record: reading.record, recordStats: (stats) => void this.findings.applyStats(channel.id, stats), recordBody })
    } catch (error) {
      if (error instanceof ApiError && NOT_STARTED.has(error.code)) return { state: 'unavailable', message: error.message }
      this.core.log.error('monitor', `The reading of a post stopped unexpectedly: ${errorMessage(error)}`, channel.id)
      return { state: 'failed', message: `The reading stopped unexpectedly: ${errorMessage(error)}` }
    }
    if (!reading.isRead()) return whyNotRead(outcome)
    await this.pictures.fetchWaiting()
    this.findings.notify()
    this.afterNew(channel.productId)
    return { state: 'read', message: 'The AI read the post: the thread, the analysis, the topics and the pictures are on the card.' }
  }

  /** Keeps what the AI read of one post, once; anything else it records is refused with the reason. */
  private onePostRecorder(finding: Finding, isOwn: ReturnType<Ingestor['ownPostTest']>): { record: (items: WatchItem[]) => WatchRecorded; isRead: () => boolean } {
    let applied = 0
    const record = (items: WatchItem[]): WatchRecorded => {
      const refused: string[] = []
      for (const found of items) {
        if (applied > 0) {
          refused.push('This check is about one post and it is recorded: call report_result.')
          break
        }
        if (found.about === '') {
          refused.push('Read the post first, then record it again with about, thread, analysis, topics, images and comments.')
          continue
        }
        const item = finding.own || isOwn({ author: finding.author, externalId: finding.externalId }) ? { ...found, own: true } : found
        if (this.findings.applyRead(finding.id, item)) applied += 1
      }
      return { stored: applied, known: 0, refused }
    }
    return { record, isRead: () => applied > 0 }
  }

  private result(channel: Channel, outcome: WatchOutcome, startedAt: string, tally: LookTally): WatchResult {
    const { reported } = outcome
    const early = endedEarly(outcome) ?? waitsForOwner(outcome)
    if (early) return early
    // Out of calls: what the AI said about how it went does not make the look whole, however it put it. What it saved stands and the next look goes on.
    if (outcome.outOfCalls) return ranOutOfCalls(outcome, tally)
    if (!reported) return { status: 'failed', reason: `The AI ended without saying how it went${lastWords(outcome)}, so the look does not count.` }
    if (reported.status === 'failed') return { status: 'failed', reason: `The AI could not look at the channel: ${reported.reason || 'it gave no reason.'}` }
    // Only a look that was whole moves the cursor, and to the moment it STARTED: a post written while it ran is looked at again next time.
    this.finish(channel, startedAt)
    return { status: 'done', summary: `Watched in the browser: ${tally.noted} noted, ${tally.skipped} judged not relevant, ${tally.known} already known` }
  }

  /** The look was whole: the cursor moves to where it started, and the first look is marked as made (once). */
  private finish(channel: Channel, startedAt: string): void {
    this.core.db.transaction(() => {
      this.findings.setListedThrough(channel.id, startedAt)
      if (channel.lookedBackAt === null) this.store.updateChannel(channel.id, { lookedBackAt: startedAt })
    })()
  }

  /** What the AI is told: the owner's product and goals, the channel's newest posts (or its own page), how far back, and what was judged. */
  private brief(channel: Channel, account: Account, look: LookSpan & { withUnread: boolean }): WatchBrief {
    const { firstLook, lookBackDays, since, withUnread } = look
    const product = this.core.repos.product(channel.productId)
    const site = webPlaces(channel)
    // The owner asked for one thing: what was posted in the channel since the last look (30 days the first time). So the AI goes through the channel itself,
    // the newest posts first where the site has such a page (a Reddit community's own page shows its best posts, not what was written since the last look),
    // and never searches: the channel's queries only tell it what the owner follows, and "Look around" is where the owner asks for a search.
    // After them, the posts the AI called worth a reply before it read threads: it is sent to read them, a few at a time (see `FindingStore.unreadReplies`).
    const nowMs = this.core.clock.now().getTime()
    const recent = new Date(nowMs - UNREAD_RECENT_MS).toISOString()
    // B4 (DEC-099): check comments under the account's own posts FIRST, before browsing the rest of the channel.
    const ownSince = new Date(nowMs - OWN_POST_WATCH_DAYS * DAY_MS).toISOString()
    const ownRecheckBefore = new Date(nowMs - OWN_POST_RECHECK_MS).toISOString()
    const ownPosts = withUnread ? this.findings.ownPostsToWatch(channel.id, WATCH_OWN_POSTS_LIMIT, ownSince, ownRecheckBefore) : []
    const ownUrls = new Set(ownPosts.map((post) => post.url))
    const ownPlaces = ownPosts.map((post) => ({ label: `${OWN_POST_LABEL}: ${post.title}`, url: post.url }))
    const unread = withUnread ? this.findings.unreadPosts(channel.id, WATCH_UNREAD_LIMIT, recent).filter((post) => !ownUrls.has(post.url)) : []
    this.findings.markOffered(channel.id, unread.map((post) => post.url))
    const toRead = unread.map((post) => ({ label: `${TO_READ_LABEL}: ${post.title}`, url: post.url }))
    const places = [...ownPlaces, ...(site.newest ? [{ label: `The newest posts of ${channel.target}`, url: site.newest }] : []), { label: `The channel's own page, ${channel.target}`, url: channel.url }, ...toRead]
    const queries = channel.settings.queries.filter((q) => q.trim() !== '')
    return {
      platform: platformLabel(channel.platform),
      channelTarget: channel.target,
      channelUrl: channel.url,
      accountLabel: account.label,
      accountIdentity: account.identity,
      product: { name: product.name, websiteUrl: product.websiteUrl, description: product.description },
      goals: product.goals.map((g) => ({ targetAction: g.targetAction, successMetrics: g.successMetrics })),
      topics: channel.settings.topics,
      queries,
      languages: channel.settings.languages,
      places,
      firstLook,
      lookBackDays,
      since: new Date(since).toISOString(),
      known: this.findings.recentUrls(channel.id, WATCH_KNOWN_LIMIT, recent, ownUrls),
      maxPosts: WATCH_MAX_POSTS,
      maxCalls: firstLook ? WATCH_FIRST_LOOK_MAX_CALLS : WATCH_MAX_CALLS
    }
  }
}
