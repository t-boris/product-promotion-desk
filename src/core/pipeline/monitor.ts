// Discussion collection for one channel (I-4, REQ-003 criterion 1, REQ-005).
//
// `runChannel` never throws for platform problems: it returns an outcome and records the channel state, so one
// failing channel cannot stop the others. The connector acquires the browser itself through
// `ctx.session.withAgentControl` (the session is not re-entrant), so this service must not wrap the call.

import type { Account, AccountStatus, Channel } from '../../shared/types'
import { WATCH_PARTIAL_RETRY_MIN, WATCH_RETRY_MIN } from '../browser-agent/watch'
import { OWN_POSTS_DETAIL } from '../channels/reads'
import type { Core } from '../core'
import { TakeoverError, type Connector, type ConnectorContext, type RemoteDiscussion } from '../ports'
import type { MonitorOutcome, MonitorService } from '../services'
import type { BrowserWatchFlow, WatchResult } from './browser-watch'
import type { Ingestor } from './ingest'
import { collectInbox } from './inbox'
import type { LoginWatch } from './login-watch'
import { nextCheckFor } from './scheduler-timing'
import type { FlowStore } from './store'
import type { TriageFlow } from './triage'
import { errorMessage, minutesFrom } from './util'

/** How many recent discussions a cycle reads. */
const DISCUSSION_LIMIT = 25
/** After a failure the next try comes sooner than the regular interval, but never more often than this. */
const FAILURE_RETRY_MIN = 10

/** What stops the work on an account until the owner acts. */
type SessionProblem = 'takeover' | 'login' | 'captcha'
type Problem = SessionProblem | 'failed'

/** A channel the application reads itself, with what it is read through. */
interface ReadableChannel {
  channel: Channel
  account: Account
  connector: Connector
  ctx: ConnectorContext
}

/** What a whole check read and stored. */
interface CheckTotals {
  /** The first check of the channel: what is there already is stored and nothing is prepared for it. */
  baseline: boolean
  discussions: number
  newComments: number
  newOpportunities: number
  identityUnknown: boolean
  notes: string
}

function checkSummary(totals: CheckTotals): string {
  const { discussions, newComments, notes } = totals
  const summary = totals.baseline
    ? `Baseline stored: ${discussions} discussion(s), ${newComments} existing comment(s); no replies will be prepared for them`
    : totals.identityUnknown
      ? `${discussions} discussion(s) read, ${newComments} new comment(s) stored; nothing queued because the account identity is unknown`
      : `${discussions} discussion(s) read, ${newComments} new comment(s), ${totals.newOpportunities} new opportunity(ies)`
  return notes ? `${summary}; ${notes}` : summary
}

/** What a check hands its work to: what stores what was read, who watches the sign-in, the AI's triage, and the look in the browser. */
export interface MonitorParts {
  ingestor: Ingestor
  watch: LoginWatch
  triage: TriageFlow
  browserWatch: BrowserWatchFlow
}

export class MonitorFlow implements MonitorService {
  private readonly ingestor: Ingestor
  private readonly watch: LoginWatch
  private readonly triage: TriageFlow
  private readonly browserWatch: BrowserWatchFlow
  private readonly running = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    parts: MonitorParts
  ) {
    this.ingestor = parts.ingestor
    this.watch = parts.watch
    this.triage = parts.triage
    this.browserWatch = parts.browserWatch
  }

  async runChannel(channelId: string, options: { scheduled?: boolean } = {}): Promise<MonitorOutcome> {
    if (this.running.has(channelId)) return { status: 'skipped', summary: 'A check of this channel is already running', newOpportunities: 0 }
    this.running.add(channelId)
    try {
      const outcome = await this.cycle(channelId, options.scheduled === true)
      // Whoever wrote the comments this check stored, or the AI read in the browser, is among the people now. Whatever the check came to: a look that
      // ran out of time keeps what it recorded. It never fails the check (`syncProduct` logs and returns).
      this.syncPeople(channelId)
      return outcome
    } catch (error) {
      // Last line of defence: an unexpected bug in one channel must never escape into the scheduler.
      this.core.log.error('monitor', `Unexpected error: ${errorMessage(error)}`, channelId)
      return { status: 'failed', summary: `Unexpected error: ${errorMessage(error)}`, newOpportunities: 0 }
    } finally {
      this.running.delete(channelId)
    }
  }

  /** The end of every check, of a channel the application reads itself or one looked at in the browser: the one place the people are filled from while it runs. */
  private syncPeople(channelId: string): void {
    try {
      this.core.services.people?.sync.syncProduct(this.core.repos.channel(channelId).productId)
    } catch (error) {
      this.core.log.warn('monitor', `The people could not be filled after the check: ${errorMessage(error)}`, channelId)
    }
  }

  private async cycle(channelId: string, scheduled: boolean): Promise<MonitorOutcome> {
    let channel: Channel
    let account: Account
    try {
      channel = this.core.repos.channel(channelId)
      account = this.core.repos.account(channel.accountId)
    } catch (error) {
      return { status: 'failed', summary: errorMessage(error), newOpportunities: 0 }
    }
    if (channel.status === 'paused') return { status: 'skipped', summary: 'Channel is paused', newOpportunities: 0 }
    // A channel the app cannot read itself is looked at in the account's browser (DEC-042, DEC-045), below, once the account is known to be signed in.

    if (account.status !== 'ready') return this.accountUnavailable(channel, account)
    if (channel.watchedInBrowser) return this.watched(channel, account, scheduled)

    let connector: Connector
    let ctx: ConnectorContext
    try {
      ;({ connector, ctx } = this.core.connectorContext(channelId))
    } catch (error) {
      return this.fail(channel, errorMessage(error))
    }

    const readable: ReadableChannel = { channel, account, connector, ctx }
    const problem = await this.loginProblem(readable)
    if (problem !== null) return this.stopReading(channel, account, problem)

    let discussions: RemoteDiscussion[]
    try {
      discussions = await this.readDiscussions(readable)
    } catch (error) {
      return this.handleReadError(readable, error)
    }
    return this.storeRead(readable, discussions)
  }

  /** The account state is already recorded by whoever set it; only the channel is suspended here. */
  private accountUnavailable(channel: Channel, account: Account): MonitorOutcome {
    const detail = account.status === 'captcha' ? `Account "${account.label}" is waiting for a CAPTCHA to be solved` : `Account "${account.label}" is not available (${account.status}); sign in again to resume`
    this.core.services.researchReplies?.noteChannelAccessError(channel.id, account.status === 'captcha' ? 'captcha' : account.status === 'login_required' ? 'login' : 'unreachable')
    return this.suspend(channel, detail)
  }

  /**
   * Reading works without a login, so an expired session would only show up when a reply is about to go out.
   * Channels that can send therefore check the login now and then (throttled per account). Null when nothing stops the check.
   */
  private async loginProblem({ channel, account, connector, ctx }: ReadableChannel): Promise<SessionProblem | null> {
    if (channel.mode !== 'approval' && channel.mode !== 'auto') return null
    const verdict = await this.watch.checkIfDue(connector, ctx, account.id)
    return verdict === 'ok' || verdict === 'unchecked' ? null : verdict
  }

  /** The recent discussions of the channel. A research thread the site says was removed is noted on the way. */
  private async readDiscussions({ channel, connector, ctx }: ReadableChannel): Promise<RemoteDiscussion[]> {
    const batch = await connector.fetchActivity(ctx, { limit: DISCUSSION_LIMIT })
    const research = this.core.services.researchEvidence
    if (channel.platform !== 'reddit' || !research) return batch.discussions
    for (const id of batch.removedDiscussionIds ?? []) {
      if (/^t3_[a-z0-9]+$/i.test(id) && research.guardsThread(channel.id, id)) {
        research.observeRemovalForProduct(channel.productId, `https://reddit.com/comments/${id.slice(3)}`)
      }
    }
    return batch.discussions
  }

  /** Stores what was read, then does the rest of the check: the inbox, the triage, the research threads. */
  private async storeRead({ channel, account, connector, ctx }: ReadableChannel, discussions: RemoteDiscussion[]): Promise<MonitorOutcome> {
    try {
      const baseline = channel.baselineDoneAt === null
      const result = this.ingestor.ingest(channel, account, discussions)
      // The account's inbox after the discussion read (DEC-039); it never throws and never fails the cycle.
      const inbox = await collectInbox({ core: this.core, store: this.store, ingestor: this.ingestor, channel, account, connector, ctx })
      // The AI triage of the channel's posts (DEC-040), last: it can take minutes, and it never throws and never fails the cycle.
      const triage = await this.triage.run(channel, account, connector, ctx)
      // Linked research threads on this channel reuse the standard monitoring cadence and minimized path (REQ-021); never throws.
      const researchNote = (await this.core.services.researchReplies?.monitorChannel(channel, account, connector, ctx, discussions)) ?? ''
      return this.succeed(channel, {
        baseline,
        discussions: result.discussions,
        newComments: result.newComments,
        newOpportunities: result.newOpportunities + inbox.newOpportunities + triage.newOpportunities,
        identityUnknown: result.identityUnknown,
        notes: [inbox.note, triage.note, researchNote].filter((note) => note !== '').join('; ')
      })
    } catch (error) {
      return this.fail(channel, `Could not store the collected data: ${errorMessage(error)}`)
    }
  }

  // ───────────── a channel looked at in the browser (DEC-042) ─────────────

  /** One look at a channel the app has no connector for. The result becomes the channel's state through the same paths as a read channel's: success, failure, suspension. */
  private async watched(channel: Channel, account: Account, scheduled: boolean): Promise<MonitorOutcome> {
    const result = await this.browserWatch.run(channel, account, { scheduled })
    switch (result.status) {
      case 'done':
        return this.succeedWatched(channel, result.summary)
      case 'failed':
        return this.fail(channel, result.reason)
      case 'partial':
        return this.partial(channel, result.summary)
      case 'deferred':
        return this.defer(channel, result)
      case 'needs_owner':
        return this.needsOwner(channel, account, result)
    }
  }

  private succeedWatched(channel: Channel, summary: string): MonitorOutcome {
    const now = this.core.clock.now()
    const wasTroubled = channel.status === 'needs_user' || channel.status === 'error'
    this.store.updateChannel(channel.id, {
      lastRunAt: now.toISOString(),
      lastSuccessAt: now.toISOString(),
      nextCheckAt: nextCheckFor(channel, now.getTime(), this.core.scheduleJitter),
      // A channel stored before it was watched says it is for own posts only (DEC-034): once it is looked at, it does not.
      ...(wasTroubled ? { status: 'active' as const, statusDetail: '' } : channel.statusDetail === OWN_POSTS_DETAIL ? { statusDetail: '' } : {})
    })
    this.core.events.changed('channels', 'attention')
    return { status: 'ok', summary, newOpportunities: 0 }
  }

  /** The look saved posts and ran out of calls: not a failure and not a whole look. The channel is not troubled, and it is looked at again in a few minutes. */
  private partial(channel: Channel, summary: string): MonitorOutcome {
    const now = this.core.clock.now()
    const wasTroubled = channel.status === 'needs_user' || channel.status === 'error'
    const retryAt = minutesFrom(now, WATCH_PARTIAL_RETRY_MIN)
    this.store.updateChannel(channel.id, { lastRunAt: now.toISOString(), nextCheckAt: retryAt, ...(wasTroubled ? { status: 'active' as const, statusDetail: '' } : {}) })
    this.core.events.changed('channels', 'attention')
    return { status: 'ok', summary, newOpportunities: 0, retryAt }
  }

  /** The look did not run, and nothing failed: no failure is counted and nothing is suspended; it is tried again in a few minutes, or at the next regular check. */
  private defer(channel: Channel, result: Extract<WatchResult, { status: 'deferred' }>): MonitorOutcome {
    const now = this.core.clock.now()
    const retryAt = result.soon ? minutesFrom(now, WATCH_RETRY_MIN) : nextCheckFor(channel, now.getTime(), this.core.scheduleJitter)
    this.store.updateChannel(channel.id, { nextCheckAt: retryAt })
    return { status: 'skipped', summary: result.reason, newOpportunities: 0, retryAt }
  }

  /** The AI stopped for a person. A human check or a signed-out account is told apart by the site's own answer, as for a failed read; anything else waits for the owner. */
  private async needsOwner(channel: Channel, account: Account, result: Extract<WatchResult, { status: 'needs_owner' }>): Promise<MonitorOutcome> {
    let problem: Problem = result.humanCheck ? 'captcha' : 'failed'
    if (!result.humanCheck) {
      try {
        const { connector, ctx } = this.core.connectorContext(channel.id)
        problem = await this.classify(connector, ctx, null)
      } catch (error) {
        this.core.log.warn('monitor', `Could not tell why the AI needs you: ${errorMessage(error)}`, channel.id)
      }
    }
    return problem === 'failed' ? this.suspend(channel, result.reason) : this.suspendFor(channel, account, problem)
  }

  // ───────────── outcomes ─────────────

  private succeed(channel: Channel, totals: CheckTotals): MonitorOutcome {
    const now = this.core.clock.now()
    const wasTroubled = channel.status === 'needs_user' || channel.status === 'error'
    this.store.updateChannel(channel.id, {
      lastRunAt: now.toISOString(),
      lastSuccessAt: now.toISOString(),
      nextCheckAt: nextCheckFor(channel, now.getTime(), this.core.scheduleJitter),
      ...(wasTroubled ? { status: 'active' as const, statusDetail: '' } : {}),
      ...(totals.identityUnknown ? { statusDetail: 'The account identity is unknown, so nothing is queued: sign in so your own comments can be recognised.' } : {})
    })
    this.core.events.changed('channels', 'attention')
    return { status: 'ok', summary: checkSummary(totals), newOpportunities: totals.newOpportunities }
  }

  private fail(channel: Channel, detail: string): MonitorOutcome {
    const now = this.core.clock.now()
    this.core.log.warn('monitor', `Check failed: ${detail}`, channel.id)
    this.store.updateChannel(channel.id, {
      status: channel.status === 'setup' ? 'setup' : 'error',
      statusDetail: detail,
      lastRunAt: now.toISOString(),
      nextCheckAt: minutesFrom(now, Math.min(channel.settings.checkIntervalMin, FAILURE_RETRY_MIN))
    })
    this.core.events.changed('attention')
    return { status: 'failed', summary: detail, newOpportunities: 0 }
  }

  /** Login expired, CAPTCHA or the user took the browser: affected work is suspended until the user acts (REQ-005). */
  private suspend(channel: Channel, detail: string, accountStatus?: AccountStatus): MonitorOutcome {
    const now = this.core.clock.now()
    this.core.log.warn('monitor', `Suspended: ${detail}`, channel.id)
    this.store.updateChannel(channel.id, {
      status: channel.status === 'setup' ? 'setup' : 'needs_user',
      statusDetail: detail,
      lastRunAt: now.toISOString(),
      nextCheckAt: nextCheckFor(channel, now.getTime(), this.core.scheduleJitter)
    })
    if (accountStatus) this.watch.setAccountStatus(channel.accountId, accountStatus)
    this.core.events.changed('attention')
    return { status: 'suspended', summary: detail, newOpportunities: 0 }
  }

  /** Suspends the channel for what the session of its account ran into, in the words the owner acts on. */
  private suspendFor(channel: Channel, account: Account, problem: SessionProblem): MonitorOutcome {
    switch (problem) {
      case 'takeover':
        return this.suspend(channel, 'You are controlling the browser; the check resumes when you hand it back')
      case 'login':
        return this.suspend(channel, `Account "${account.label}" is signed out: sign in again to resume`, 'login_required')
      case 'captcha':
        return this.suspend(channel, `The site asks for a CAPTCHA on account "${account.label}": solve it to resume`, 'captcha')
    }
  }

  /** The same for a channel the application reads itself: its research threads are told why they cannot be read. */
  private stopReading(channel: Channel, account: Account, problem: SessionProblem): MonitorOutcome {
    this.core.services.researchReplies?.noteChannelAccessError(channel.id, problem)
    return this.suspendFor(channel, account, problem)
  }

  // ───────────── error classification ─────────────

  private async handleReadError({ channel, account, connector, ctx }: ReadableChannel, error: unknown): Promise<MonitorOutcome> {
    const problem = await this.classify(connector, ctx, error)
    if (problem !== 'failed') return this.stopReading(channel, account, problem)
    const detail = `Reading the channel failed: ${errorMessage(error)}`
    this.core.services.researchReplies?.noteChannelAccessError(channel.id, 'unreachable')
    return this.fail(channel, detail)
  }

  /**
   * Connectors report session trouble in different ways, so the error is classified by type, then by the
   * conventional error names, and finally by asking the connector for the current login state.
   */
  private async classify(connector: Connector, ctx: ConnectorContext, error: unknown): Promise<Problem> {
    if (error instanceof TakeoverError) return 'takeover'
    const name = error instanceof Error ? error.name : ''
    if (/captcha/i.test(name)) return 'captcha'
    if (/login|auth|session/i.test(name)) return 'login'
    try {
      const state = await connector.checkLogin(ctx)
      if (state.captcha) return 'captcha'
      if (!state.loggedIn) return 'login'
    } catch (diagnosis) {
      if (diagnosis instanceof TakeoverError) return 'takeover'
    }
    return 'failed'
  }
}
