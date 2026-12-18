import type { PostNumbers } from '../../shared/post-numbers'
import type {
  ActivityBatch,
  BrowserPage,
  ChannelGuide,
  Connector,
  ConnectorContext,
  LoginState,
  Membership,
  NormalizedTarget,
  PostForm,
  PostListOptions,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteComment,
  RemoteDiscussion,
  RemoteInboxItem,
  SendTicket,
  StandingReading,
  ThreadReadOptions
} from '../../core/ports'
import type { Capability, Channel, MetricReading } from '../../shared/types'
import { LoginRequiredError } from '../errors'
import { gateProbeScript, type GateProbe } from '../page-scripts'
import { ensureRedditOrigin, RedditApi } from './api'
import { refusalError } from './auth'
import { assessSubreddit } from './assess'
import { membershipOf, toDiscussion, REDDIT_ORIGIN, type MappedComments, type RedditPost } from './mapping'
import { collectMetrics } from './metrics'
import { DEFAULT_RUNTIME, findOwnPublication, publishToReddit, type RedditRuntime } from './publish'
import { OWN_POSTS_READ, standingOfPost } from './standing'
import { isRedditAddress, normalizeRedditTarget, parseSubreddit } from './target'

export const REDDIT_CONNECTOR_VERSION = '1'

/** Pause between consecutive thread reads, to stay well below Reddit's request limits. */
const DEFAULT_PACING_MS = 400

/** Posts asked for in one page of `listPosts` (Reddit's own maximum), and the most pages it reads whatever `max` and `since` say: 1000 posts. */
const LIST_PAGE_SIZE = 100
const LIST_MAX_PAGES = 10

export interface RedditConnectorOptions extends Partial<RedditRuntime> {
  /** Pause between thread reads while collecting activity, and between the pages of a post list. */
  pacingMs?: number
}

/**
 * Prepared connector for Reddit. Reading uses the site's JSON endpoints from inside the account's logged-in
 * page; writing drives the real forms. All network access goes through the controlled browser session.
 */
/** Reddit hands out at most this many of an account's own posts in one reading. */
const OWN_POSTS_NUMBERS = 100

export class RedditConnector implements Connector {
  readonly id = 'reddit'
  readonly platform = 'reddit'
  readonly version = REDDIT_CONNECTOR_VERSION
  readonly label = 'Reddit'

  private readonly runtime: RedditRuntime
  private readonly pacingMs: number

  constructor(options: RedditConnectorOptions = {}) {
    const { pacingMs, ...runtime } = options
    this.runtime = { ...DEFAULT_RUNTIME, ...runtime }
    this.pacingMs = pacingMs ?? DEFAULT_PACING_MS
  }

  matches(input: string): boolean {
    return isRedditAddress(input)
  }

  normalizeTarget(input: string): NormalizedTarget {
    return normalizeRedditTarget(input)
  }

  loginUrl(): string {
    return `${REDDIT_ORIGIN}/login/`
  }

  signupUrl(): string {
    return `${REDDIT_ORIGIN}/register/`
  }

  /** DEC-028: the page where communities are found, and what to give as the address (the community, not the site). */
  channelGuide(): ChannelGuide {
    return {
      browseUrl: `${REDDIT_ORIGIN}/subreddits/`,
      example: 'r/yourcommunity',
      hint: 'The community, not the whole site: r/astrology or https://www.reddit.com/r/astrology/. Feeds such as r/all or r/popular and user pages (u/…) are not accepted.'
    }
  }

  /**
   * DEC-045: Reddit refuses the post list of a community to a client that is not its own application (HTTP 403 with a page instead of data), while the
   * community's own page and numbers are still given. When the assessment found the list refused, the app cannot read the community itself, and the AI
   * watches it in the account's browser like a person. A list that was never tried, or failed in a way that may pass (a limit, a network error), does
   * not change what the app does: the community stays read through Reddit until an assessment says it cannot be.
   */
  readsChannel(channel: Channel): boolean {
    const posts = channel.capabilities.find((c) => c.key === 'read_posts')
    return !(posts && (posts.status === 'unavailable' || posts.status === 'restricted'))
  }

  /** The account's own posts and comments are read from its own profile, whether or not the community's list is given to the app (DEC-045). */
  findsOwnPosts(): boolean {
    return true
  }

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    return ctx.session.withAgentControl(`login:${ctx.account.id}`, async (page) => {
      await page.goto(`${REDDIT_ORIGIN}/`, { timeoutMs: 30_000 })
      const gate = await page.read<GateProbe>(gateProbeScript())
      if (gate.captcha) return { loggedIn: false, identity: null, captcha: true, signal: gate.signal }
      const identity = await new RedditApi(page).me()
      return { loggedIn: identity !== null, identity, captcha: false }
    })
  }

  assess(ctx: ConnectorContext): Promise<Capability[]> {
    return assessSubreddit(ctx)
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const sub = this.subreddit(ctx)
    return ctx.session.withAgentControl(`monitor:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const listing = await api.listing(sub, options.limit)
      if (!listing.ok) throw await refusalError(page, api, listing, `Could not read the r/${sub} listing: ${listing.reason}`)

      const discussions: RemoteDiscussion[] = []
      const removedDiscussionIds = listing.value.filter((post) => post.removed).map((post) => post.fullname)
      for (const post of listing.value.filter((p) => !p.removed).slice(0, options.limit)) {
        // Partial results would make a later cycle look like "new" activity for old comments (REQ-003),
        // so any failure to read a thread fails the whole batch instead of dropping it silently.
        const read = await this.readComments(page, api, sub, post, discussions.length > 0)
        if (read.post.removed) removedDiscussionIds.push(read.post.fullname)
        else discussions.push(toDiscussion(read.post, read.comments, read.incomplete, read.removedIds))
      }
      return { discussions, fetchedAt: ctx.clock.now().toISOString(), ...(removedDiscussionIds.length ? { removedDiscussionIds } : {}) }
    })
  }

  /**
   * DEC-040: the posts of the community written since `since`, newest first, at most `max` (and never more than LIST_MAX_PAGES pages of
   * LIST_PAGE_SIZE), each WITHOUT its comments. Read-only, through the account's signed-in page; no thread is ever opened.
   *
   * Not probed against live Reddit: that `/new.json` pages with `after=<fullname of the last post>` as written here, that the listing is strictly
   * newest first, and how Reddit rates a month of such reads are all unproven until the owner runs it on a real account.
   *
   * It stops at the first of: a post older than `since` (compared by `created_utc`; a post with no time is never older and is kept; the listing is
   * taken as newest first, so one out-of-order post ends the read there and the posts after it are not read), `max` posts collected, no next page,
   * the page ceiling. Removed posts are left out, as `fetchActivity` leaves them out.
   *
   * Only callers that explicitly handle a partial read (research) can take the posts from the completed pages on failure.
   * Triage needs the entire window before advancing its cursor, so the default is still all or nothing.
   */
  async listPosts(ctx: ConnectorContext, options: PostListOptions): Promise<RemoteDiscussion[]> {
    const sub = this.subreddit(ctx)
    if (!(options.max >= 1)) return []
    const sinceMs = Date.parse(options.since)
    return ctx.session.withAgentControl(`triage:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const posts: RemoteDiscussion[] = []
      const seen = new Set<string>()
      let after: string | null = null
      for (let number = 1; number <= LIST_MAX_PAGES; number += 1) {
        if (number > 1 && this.pacingMs > 0) await this.runtime.sleep(this.pacingMs)
        let read
        try {
          read = await api.listingPage(sub, LIST_PAGE_SIZE, after)
          if (!read.ok) throw await refusalError(page, api, read, `Could not read page ${number} of the posts of r/${sub}: ${read.reason}`)
        } catch (error) {
          if (!posts.length || !options.onPartial) throw error
          options.onPartial(error)
          return posts
        }
        if (read.value.incomplete && options.onPartial) {
          const error = new Error('The community listing contains unreadable posts.')
          if (read.value.posts.length === 0 && posts.length === 0) throw error
          options.onPartial(error)
        }
        for (const post of read.value.posts) {
          if (post.createdAt !== null && Date.parse(post.createdAt) < sinceMs) return posts
          if (post.removed) {
            options.onRemoved?.(post.fullname)
            continue
          }
          if (seen.has(post.fullname)) continue
          seen.add(post.fullname)
          posts.push(toDiscussion(post, [], false))
          if (posts.length >= options.max) return posts
        }
        // A page with no post cannot lead anywhere: stop, whatever token it carries.
        if (read.value.after === null || read.value.posts.length === 0 || (read.value.incomplete && options.onPartial)) break
        after = read.value.after
      }
      return posts
    })
  }

  /** The comments of a post and whether the read is partial (stubs left unexpanded, nesting cut off, a call failed). */
  private async readComments(page: BrowserPage, api: RedditApi, sub: string, post: RedditPost, paced: boolean): Promise<{ post: RedditPost; comments: RemoteComment[]; incomplete: boolean; removedIds: string[] }> {
    if (post.numComments === 0) return { post, comments: [], incomplete: false, removedIds: [] }
    if (paced && this.pacingMs > 0) await this.runtime.sleep(this.pacingMs)
    const thread = await api.thread(sub, post.fullname)
    if (!thread.ok) throw await refusalError(page, api, thread, `Could not read comments of ${post.fullname}: ${thread.reason}`)
    if (thread.value.post.fullname !== post.fullname) throw new Error('The returned post did not match the requested thread.')
    return { post: thread.value.post, ...await this.expandComments(api, thread.value.post, thread.value.mapped) }
  }

  /**
   * The comments of a thread read whole: its stubs expanded, and whether anything was left unread.
   *
   * Without `research` this is the ordinary read, unchanged: every stub id is asked for once, a comment delivered twice is kept as it came first,
   * and only what could not be expanded makes the read incomplete. `research` is for the reader that must know whether it saw every message: ids a
   * successful answer leaves out are asked for again, a comment count above what was delivered makes the read incomplete, and the messages the
   * caller already knows (`knownCommentIds`) that an incomplete read did not deliver are read directly, so that each of them is either delivered or
   * named as removed instead of staying unknown for as long as the thread cannot be read whole.
   */
  private async expandComments(api: RedditApi, post: RedditPost, mapped: MappedComments, research?: { knownCommentIds?: readonly string[] }): Promise<{ comments: RemoteComment[]; incomplete: boolean; removedIds: string[] }> {
    const comments = [...mapped.comments]
    const removedIds = [...mapped.removedIds]
    const removedSet = new Set(removedIds)
    let incomplete = mapped.incomplete
    const put = (comment: RemoteComment): void => {
      const prior = comments.findIndex((item) => item.externalId === comment.externalId)
      if (prior < 0) comments.push(comment)
      else if (research) comments[prior] = comment
    }
    const remove = (id: string): void => {
      if (removedSet.has(id)) return
      removedSet.add(id)
      removedIds.push(id)
    }
    const alreadyRead = new Set([...comments.map((comment) => comment.externalId), ...removedIds].map((id) => id.replace(/^t1_/, '')))
    const pendingIds = research ? mapped.moreIds.filter((id) => !alreadyRead.has(id)) : mapped.moreIds
    if (pendingIds.length > 0) {
      const more = await api.expandMore(post.fullname, pendingIds, post.permalink, 3, Boolean(research))
      more.comments.forEach(put)
      more.removedIds.forEach(remove)
      incomplete = incomplete || more.incomplete
    }
    if (!research) return { comments, incomplete, removedIds }
    // A syntactically valid listing can still be truncated. A reported count
    // exceeding the unique delivered comments and explicit removal markers
    // does not establish that omitted comments have disappeared.
    const delivered = new Set([...comments.map((comment) => comment.externalId), ...removedIds])
    incomplete ||= post.numComments !== null && post.numComments > delivered.size
    if (incomplete) {
      // Up to three direct reads of 100 known messages each; a failed one leaves its messages unknown, as before.
      const unknown = [...new Set(research.knownCommentIds ?? [])].filter((id) => !delivered.has(id)).slice(0, 300)
      for (let start = 0; start < unknown.length; start += 100) {
        const direct = await api.commentsById(post.fullname, unknown.slice(start, start + 100), post.permalink)
        if (!direct.ok) break
        direct.value.comments.forEach(put)
        direct.value.removedIds.forEach(remove)
      }
    }
    return { comments: comments.filter((comment) => !removedSet.has(comment.externalId)), incomplete, removedIds }
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string, onRemoved?: (externalId: string) => void, options?: ThreadReadOptions): Promise<RemoteDiscussion | null> {
    const sub = this.subreddit(ctx)
    return ctx.session.withAgentControl(`thread:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const research = options?.requireCompleteComments ? { knownCommentIds: options.knownCommentIds } : undefined
      const thread = await api.thread(sub, discussionExternalId, Boolean(research))
      if (!thread.ok) {
        if (thread.status === 404) return null
        throw await refusalError(page, api, thread, `Could not read the thread ${discussionExternalId}: ${thread.reason}`)
      }
      const { post } = thread.value
      if (post.removed) {
        if (post.fullname === discussionExternalId) onRemoved?.(post.fullname)
        return null
      }
      // Reuse the comments already returned with this post. A second GET could lose a successful read.
      const read = await this.expandComments(api, post, thread.value.mapped, research)
      for (const id of read.removedIds) onRemoved?.(id)
      return toDiscussion(post, read.comments, read.incomplete, read.removedIds)
    })
  }

  /**
   * Replies to the account and mentions of it that belong to the channel's community (DEC-039). Two read-only listings through the signed-in page: the
   * inbox, then the mentions list (paced, a second call). A refused mentions list does not lose the inbox's items: mentions are listed in the inbox too.
   * Nothing is marked as read and nothing is written.
   */
  async readInbox(ctx: ConnectorContext, options: { limit: number } = { limit: 25 }): Promise<RemoteInboxItem[]> {
    const sub = this.subreddit(ctx).toLowerCase()
    return ctx.session.withAgentControl(`inbox:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const inbox = await api.inbox('inbox', options.limit)
      if (!inbox.ok) throw await refusalError(page, api, inbox, `Could not read the inbox: ${inbox.reason}`)
      if (this.pacingMs > 0) await this.runtime.sleep(this.pacingMs)
      const mentions = await api.inbox('mentions', options.limit)

      const byId = new Map<string, RemoteInboxItem>()
      for (const entry of [...inbox.value, ...(mentions.ok ? mentions.value : [])]) {
        if (entry.subreddit.toLowerCase() !== sub) continue
        const known = byId.get(entry.item.comment.externalId)
        // Seen in both lists: it is a mention (the mentions list is the one that says so).
        if (!known || entry.item.kind === 'mention') byId.set(entry.item.comment.externalId, entry.item)
      }
      return [...byId.values()].slice(0, options.limit)
    })
  }

  async fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]> {
    const sub = this.subreddit(ctx)
    return ctx.session.withAgentControl(`metrics:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      return collectMetrics(new RedditApi(page), sub, ctx.account.identity)
    })
  }

  /** Whether the account has joined the community, read from the community's own page with the account's cookies; nothing is changed (DEC-029). */
  async membership(ctx: ConnectorContext): Promise<Membership> {
    const sub = this.subreddit(ctx)
    return ctx.session.withAgentControl(`membership:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const about = await api.about(sub)
      if (!about.ok) throw await refusalError(page, api, about, `Could not read r/${sub}: ${about.reason}`)
      return membershipOf(about.value)
    })
  }

  publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    return publishToReddit(ctx, ticket, request, this.runtime)
  }

  findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    return findOwnPublication(ctx, request)
  }

  /** Whether a post the account published is still up: read from the account's own posts, with its own session; nothing is changed. */
  readStanding(ctx: ConnectorContext, ref: { externalId: string; url: string | null }): Promise<StandingReading | null> {
    return ctx.session.withAgentControl(`standing:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const identity = ctx.account.identity ?? (await api.me())
      if (!identity) throw new LoginRequiredError('the account is not signed in, so its own posts cannot be read.')
      const own = await api.ownSubmitted(identity, OWN_POSTS_READ)
      if (!own.ok) throw await refusalError(page, api, own, `Own posts could not be read: ${own.reason}`)
      const reading = standingOfPost(own.value, ref.externalId)
      if (reading?.state !== 'removed') return reading
      // A removed post: what the community wrote under it says why, often that it waits for a moderator. Not being able to read it changes nothing.
      const post = own.value.find((p) => p.fullname.toLowerCase() === ref.externalId.toLowerCase())
      const notice = post ? await api.notice(post.subreddit, ref.externalId) : null
      return { ...reading, notice: notice?.ok ? notice.value : null }
    })
  }

  /** Points and comments of the account's own posts, from its own list of posts (one reading serves every post asked for). Reddit shows no views there. */
  readonly postNumberKinds = ['likes', 'comments'] as const

  readPostNumbers(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>> {
    return ctx.session.withAgentControl(`numbers:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const identity = ctx.account.identity ?? (await api.me())
      if (!identity) throw new LoginRequiredError('the account is not signed in, so its own posts cannot be read.')
      const own = await api.ownSubmitted(identity, OWN_POSTS_NUMBERS)
      if (!own.ok) throw await refusalError(page, api, own, `Own posts could not be read: ${own.reason}`)
      const wanted = new Set(posts.map((p) => p.externalId.toLowerCase()))
      const found: Record<string, PostNumbers> = {}
      for (const post of own.value) {
        const asked = posts.find((p) => p.externalId.toLowerCase() === post.fullname.toLowerCase())
        if (asked && wanted.has(post.fullname.toLowerCase())) found[asked.externalId] = { likes: post.score, comments: post.numComments, views: null }
      }
      return found
    })
  }

  /** The flairs the community offers and whether it requires one, read with the account's own session; nothing is changed. */
  readPostForm(ctx: ConnectorContext): Promise<PostForm | null> {
    const sub = this.subreddit(ctx)
    return ctx.session.withAgentControl(`form:${ctx.channel.id}`, async (page) => {
      await ensureRedditOrigin(page, ctx.channel.url)
      const api = new RedditApi(page)
      const form = await api.postForm(sub)
      if (!form.ok) throw await refusalError(page, api, form, `The flairs of r/${sub} could not be read: ${form.reason}`)
      return form.value
    })
  }

  private subreddit(ctx: ConnectorContext): string {
    const sub = parseSubreddit(ctx.channel.target)
    if (!sub) throw new Error(`Channel target is not a subreddit: ${ctx.channel.target}`)
    return sub
  }
}

