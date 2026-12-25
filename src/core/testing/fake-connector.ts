// A scripted, in-memory Connector for tests. It models a tiny platform: discussions with comments that tests
// can add to, edit, remove or lock, plus a publish script (confirm / fail / unknown / throw). It behaves like a
// real connector where it matters for the application's guarantees:
//  - it reads and writes through `ctx.session.withAgentControl`, so session serialization and takeover apply;
//  - write actions go through the page with the SendTicket, so a missing or foreign ticket is refused;
//  - a confirmed reply shows up in the thread as the account's own comment, like on a real platform.
// What the platform holds and the helpers that change it are in fake-platform.ts. Not imported by production code.

import type { PostNumbers } from '../../shared/post-numbers'
import type { Capability, MetricReading } from '../../shared/types'
import type {
  ActivityBatch,
  BrowserPage,
  Connector,
  ConnectorContext,
  LoginState,
  NormalizedTarget,
  PublishOutcome,
  PublishRequest,
  PublishedRef,
  RemoteDiscussion,
  ScheduledReading,
  SendTicket,
  PostForm,
  StandingReading
} from '../ports'
import { FakePlatform } from './fake-platform'

export type { PublishedItem } from './fake-platform'

export type PublishBehavior =
  | { kind: 'confirm' }
  /** The platform rejected the publication before anything was submitted. */
  | { kind: 'fail'; error: string }
  /** Submitted, but the result could not be confirmed. `visible` says whether the content is really on the platform. */
  | { kind: 'unknown'; error?: string; visible?: boolean }
  /** The connector crashes mid-send. `visible` says whether the content is really on the platform. */
  | { kind: 'throw'; error?: Error; visible?: boolean }

export interface FakeConnectorOptions {
  id?: string
  platform?: string
  /** The platform name the account is known by; used as the author of confirmed replies. */
  identity?: string
}

/** The ways a publication ends once it was submitted. */
type SubmittedBehavior = Exclude<PublishBehavior, { kind: 'fail' }>

/** Whether the content is really on the platform, whatever the connector learned of it. */
const reachesPlatform = (behavior: SubmittedBehavior): boolean => (behavior.kind === 'confirm' ? true : (behavior.visible ?? false))

/** How a submission whose answer was lost ends: it throws, or the result is unknown (`unsaid` when the script gives no words). Null when it was confirmed. */
function lostAnswer(behavior: SubmittedBehavior, unsaid: string): PublishOutcome | null {
  if (behavior.kind === 'throw') throw behavior.error ?? new Error('Connection lost while sending')
  if (behavior.kind === 'unknown') return { status: 'unknown', error: behavior.error ?? unsaid }
  return null
}

export class FakeConnector extends FakePlatform implements Connector {
  readonly id: string
  readonly platform: string
  readonly version = 'fake-1'
  login: LoginState
  metrics: MetricReading[] = []

  /**
   * Set by a test for a platform that keeps a post and publishes it at its time by itself (DEC-077); undefined, as on most platforms, unless set.
   * A request with `publishAt` then lands in `kept` instead of being published; the publish script decides how the hand-over ends
   * (`unknown`/`throw` with `visible: true`: the platform took it and the answer was lost).
   */
  ownSchedule?: { minAheadMs: number; maxAheadMs: number }
  /** The error `withdrawScheduled` and `readScheduled` throw; set to null to heal. */
  withdrawError: Error | null = null
  readScheduledError: Error | null = null

  async readScheduled(_ctx: ConnectorContext, externalId: string): Promise<ScheduledReading> {
    this.calls.push('readScheduled')
    if (this.readScheduledError) throw this.readScheduledError
    const out = this.keptPublished.get(externalId)
    if (out) return { state: 'published', url: out.url, externalId: out.externalId }
    return this.kept.has(externalId) ? { state: 'waiting' } : { state: 'gone' }
  }

  async withdrawScheduled(_ctx: ConnectorContext, externalId: string): Promise<'withdrawn' | 'published'> {
    this.calls.push('withdrawScheduled')
    if (this.withdrawError) throw this.withdrawError
    if (this.keptPublished.has(externalId)) return 'published'
    this.kept.delete(externalId)
    return 'withdrawn'
  }

  async findScheduled(_ctx: ConnectorContext, request: PublishRequest): Promise<string | null> {
    this.calls.push('findScheduled')
    if (this.readScheduledError) throw this.readScheduledError
    for (const [id, held] of this.kept) if (held.request.text === request.text && held.request.publishAt === request.publishAt) return id
    return null
  }

  /** Script for the next publish calls (consumed in order; default is confirm). */
  readonly publishScript: PublishBehavior[] = []
  readonly calls: string[] = []
  /** Errors thrown by the corresponding method; set to null to heal. */
  fetchActivityError: Error | null = null
  fetchThreadError: Error | null = null
  /** The error `listPosts` throws; set to null to heal. */
  listPostsError: Error | null = null
  /** The requests `listPosts` received, to check what the triage asks the platform. */
  readonly listPostsRequests: { since: string; max: number }[] = []
  /** The error `readInbox` throws; set `readInbox` to undefined for a platform with no inbox. */
  inboxError: Error | null = null
  findPublishedError: Error | null = null
  checkLoginError: Error | null = null
  /** Runs while a thread is being read, to change the world "during" the read (races between the gate's checks). */
  onFetchThread: (() => void) | null = null
  /** The requests findPublished received, to check what reconciliation asks the platform. */
  readonly findPublishedRequests: PublishRequest[] = []
  /** Holds every publish call until the promise resolves (concurrency tests). */
  publishGate: Promise<void> | null = null
  /** When false, methods do not use the browser session at all. */
  useSession = true
  /** What `readsChannel` answers: false makes every channel of this connector one for the owner's own posts (DEC-034). */
  canRead = true
  /** What `findsOwnPosts` answers: true lets a send to a channel the connector does not read be looked for in the account's own posts. */
  ownPostsFindable = false

  constructor(options: FakeConnectorOptions = {}) {
    super(options.identity ?? 'brand_account')
    this.id = options.id ?? 'fake'
    this.platform = options.platform ?? 'fake'
    this.login = { loggedIn: true, identity: this.identity, captcha: false }
  }

  // ───────────── Connector ─────────────

  matches(input: string): boolean {
    return /fake\.test/.test(input) || /^r\//.test(input)
  }

  normalizeTarget(input: string): NormalizedTarget {
    const name = input.replace(/^https?:\/\/fake\.test\//, '').replace(/^r\//, '').replace(/\/+$/, '')
    return { target: `r/${name}`, url: `https://fake.test/r/${name}` }
  }

  loginUrl(): string {
    return 'https://fake.test/login'
  }

  /** Runs `work` with exclusive browser control like a real connector (page is null when sessions are disabled). */
  private async withBrowser<T>(ctx: ConnectorContext, owner: string, work: (page: BrowserPage | null) => Promise<T> | T): Promise<T> {
    if (!this.useSession) return work(null)
    return ctx.session.withAgentControl(owner, async (page) => work(page))
  }

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    this.calls.push('checkLogin')
    return this.withBrowser(ctx, 'fake-login', () => {
      if (this.checkLoginError) throw this.checkLoginError
      return this.login
    })
  }

  readsChannel(): boolean {
    return this.canRead
  }

  findsOwnPosts(): boolean {
    return this.ownPostsFindable
  }

  async assess(ctx: ConnectorContext): Promise<Capability[]> {
    this.calls.push('assess')
    return this.withBrowser(ctx, 'fake-assess', () => this.capabilities)
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    this.calls.push('fetchActivity')
    return this.withBrowser(ctx, 'fake-read', () => {
      if (this.fetchActivityError) throw this.fetchActivityError
      return {
        discussions: structuredClone(this.discussions.slice(0, options.limit)),
        fetchedAt: ctx.clock.now().toISOString()
      }
    })
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string): Promise<RemoteDiscussion | null> {
    this.calls.push(`fetchThread ${discussionExternalId}`)
    return this.withBrowser(ctx, 'fake-thread', () => {
      if (this.fetchThreadError) throw this.fetchThreadError
      this.onFetchThread?.()
      const found = this.discussions.find((d) => d.externalId === discussionExternalId) ?? this.postThreads.get(discussionExternalId)
      if (!found) return null
      const copy: RemoteDiscussion = structuredClone(found)
      if (this.lockedDiscussions.has(discussionExternalId)) copy.locked = true
      if (this.incompleteDiscussions.has(discussionExternalId)) copy.incomplete = true
      return copy
    })
  }

  /** Like the real connector: the posts written since `since` (a post with no time is kept), newest first, at most `max`, without comments. */
  listPosts: Connector['listPosts'] = async (ctx, options) => {
    this.calls.push('listPosts')
    this.listPostsRequests.push({ since: options.since, max: options.max })
    return this.withBrowser(ctx, 'fake-list', () => {
      if (this.listPostsError) throw this.listPostsError
      const since = Date.parse(options.since)
      return structuredClone(this.posts.filter((p) => p.postedAt === null || Date.parse(p.postedAt) >= since).slice(0, options.max))
    })
  }

  readInbox: Connector['readInbox'] = async (ctx, options) => {
    this.calls.push('readInbox')
    return this.withBrowser(ctx, 'fake-inbox', () => {
      if (this.inboxError) throw this.inboxError
      return structuredClone(this.inbox.slice(0, options?.limit ?? this.inbox.length))
    })
  }

  async fetchMetrics(): Promise<MetricReading[]> {
    this.calls.push('fetchMetrics')
    return this.metrics
  }

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    this.calls.push('publish')
    // A real connector can only act with a ticket issued for exactly this account and destination.
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    return this.withBrowser(ctx, 'fake-send', async (page) => {
      if (this.publishGate) await this.publishGate
      const behavior = this.publishScript.shift() ?? { kind: 'confirm' as const }
      if (behavior.kind === 'fail') return { status: 'failed' as const, error: behavior.error }
      if (request.publishAt !== undefined) return this.keepForItsTime(request, ticket, behavior)

      // Typing into the page is a write action: it needs the ticket, enforced by the session guard.
      if (page) {
        await page.fill('#fake-text', request.text, ticket)
        await page.click('#fake-submit', ticket)
      }

      const item = this.record(request, ticket, reachesPlatform(behavior), ctx.clock.now().toISOString())
      const lost = lostAnswer(behavior, 'The page did not show a result')
      if (lost) return lost
      this.showAsOwnComment(request, item.ref)
      return { status: 'confirmed' as const, url: item.ref.url, externalId: item.ref.externalId }
    })
  }

  /** Kept for its time, not published: nothing is typed and nothing shows on the platform yet. */
  private keepForItsTime(request: PublishRequest, ticket: SendTicket, behavior: SubmittedBehavior): PublishOutcome {
    const externalId = this.keepPost(request, ticket, reachesPlatform(behavior))
    return lostAnswer(behavior, 'The platform did not answer') ?? { status: 'scheduled', externalId }
  }

  /** What the platform shows under the account's posts, by their platform id. A post not listed is not found. */
  readonly postNumbers = new Map<string, PostNumbers>()
  numbersError: Error | null = null
  /** The posts each `readPostNumbers` call asked about. */
  readonly numbersRequests: string[][] = []

  async readPostNumbers(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>> {
    this.calls.push('readPostNumbers')
    this.numbersRequests.push(posts.map((p) => p.externalId))
    return this.withBrowser(ctx, 'fake-numbers', () => {
      if (this.numbersError) throw this.numbersError
      return Object.fromEntries(posts.filter((p) => this.postNumbers.has(p.externalId)).map((p) => [p.externalId, this.postNumbers.get(p.externalId) as PostNumbers]))
    })
  }

  /** What the platform says about the confirmed posts, by their platform id: still up, removed, or null (cannot tell). A post not listed cannot be told. */
  readonly standings = new Map<string, StandingReading | null>()
  /** The error `readStanding` throws; set to null to heal. */
  standingError: Error | null = null
  /** The posts `readStanding` was asked about, in order. */
  readonly standingRequests: string[] = []

  async readStanding(ctx: ConnectorContext, ref: { externalId: string; url: string | null }): Promise<StandingReading | null> {
    this.calls.push('readStanding')
    this.standingRequests.push(ref.externalId)
    return this.withBrowser(ctx, 'fake-standing', () => {
      if (this.standingError) throw this.standingError
      return this.standings.get(ref.externalId) ?? null
    })
  }

  /** What the platform says a post in the community can carry (flairs, whether one is required); null: the platform did not say. */
  postForm: PostForm | null = { flairs: [], flairRequired: false }
  /** The error `readPostForm` throws; set to null to heal. */
  postFormError: Error | null = null
  /** How many times the form was read from the platform (a reading kept by the application is not one). */
  postFormReads = 0

  async readPostForm(ctx: ConnectorContext): Promise<PostForm | null> {
    this.calls.push('readPostForm')
    this.postFormReads += 1
    return this.withBrowser(ctx, 'fake-form', () => {
      if (this.postFormError) throw this.postFormError
      return this.postForm
    })
  }

  async findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    this.calls.push('findPublished')
    this.findPublishedRequests.push(request)
    return this.withBrowser(ctx, 'fake-find', () => {
      if (this.findPublishedError) throw this.findPublishedError
      // Like a real connector, only match what was created at or after the attempt being reconciled.
      const since = request.attemptedAt ? Date.parse(request.attemptedAt) : null
      const match = this.published.find(
        (p) => p.visible && p.request.destination === request.destination && p.request.text === request.text && (since === null || !p.createdAt || Date.parse(p.createdAt) >= since)
      )
      return match ? match.ref : null
    })
  }
}
