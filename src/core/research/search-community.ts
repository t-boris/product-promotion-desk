// Reading a connected community or a thread of it: the posts a buyer wrote, without the product's own messages. Only the connector says
// what is removed or closed; the AI gets the posts afterwards.
import { authIssueOf } from '../../connectors/errors'
import { parseSubreddit } from '../../connectors/reddit/target'
import type { SearchResult } from '../../shared/research'
import type { Channel, Id } from '../../shared/types'
import type { Core } from '../core'
import { FlowStore } from '../pipeline/store'
import { normalizeIdentity } from '../pipeline/util'
import type { RemoteDiscussion } from '../ports'
import { canonicalAddress, ResearchRead } from './intake'
import { childNames, scrubText } from './scrub'
import { outcome, periodStart, workRefused, type Candidate, type ReadIssue, type ReadSource, type SearchJob, type SearchServices } from './search-job'

/** Shown on the search step; the same words the reply reader uses. */
const OWN_IDENTITY_UNKNOWN = 'Account identity is unknown; sign in so your own messages can be excluded from buyer evidence.'

export function redditThread(url: string, target?: string): string | null {
  const sub = parseSubreddit(url)
  if (target && sub && target.toLowerCase() !== `r/${sub.toLowerCase()}`) return null
  const id = /^https:\/\/reddit\.com\/comments\/([a-z0-9]{1,12})$/.exec(canonicalAddress(url) ?? '')?.[1]
  return id ? `t3_${id}` : null
}

/** What a connected source gave for the AI to read. */
export interface CommunityPosts {
  channel: Channel
  posts: Candidate[]
  issue: ReadIssue | undefined
  /** A part of the comments could not be read. */
  incomplete: boolean
}

type Connection = ReturnType<Core['connectorContext']>
/** Whether the product itself wrote a post or a comment. */
type IsOwn = (message: Pick<RemoteDiscussion, 'author' | 'externalId'>) => boolean

const readable = (channel: Channel): boolean =>
  channel.platform === 'reddit' && channel.connectorId === 'reddit' && channel.reads && channel.status !== 'paused'

function accountTrouble({ connector, ctx }: Connection, channel: Channel): SearchResult | null {
  if (ctx.account.status === 'login_required') return outcome('login')
  if (ctx.account.status !== 'ready' || connector.readsChannel?.(channel) === false) return outcome('unreachable')
  return null
}

/** The logins of the product on the platform of the channel. */
function ownLogins(flow: FlowStore, productId: Id, channel: Channel): Set<string> {
  const accounts = flow.productAccounts(productId, channel.accountId).filter((account) => account.platform === channel.platform)
  const own = new Set(accounts.map((account) => normalizeIdentity(account.identity)))
  own.delete('')
  return own
}

/** A thread as the AI reads it: scrubbed, without the product's own comments. Null when nothing is left of it. */
function candidateOf(thread: RemoteDiscussion, isOwn: IsOwn): Candidate | null {
  const parts = [thread.title, thread.body, ...thread.comments.filter((c) => !isOwn(c)).slice(0, 12).map((c) => c.body)]
  const names = parts.flatMap(childNames)
  const text = parts.map((part) => scrubText(part, 2000, { names })).filter(Boolean).join('\n').slice(0, 5000)
  return text ? { url: canonicalAddress(thread.url)!, postedAt: thread.postedAt, text: ResearchRead.seal(text), names } : null
}

export class CommunityReading {
  private issue: ReadIssue | undefined
  private incomplete = false
  private readonly removed = new Set<string>()
  private readonly removedComments = new Set<string>()

  constructor(
    private readonly services: SearchServices,
    private readonly job: SearchJob,
    private readonly source: ReadSource,
    private readonly channelId: Id
  ) {}

  /** The posts to read, or how the reading ended when there are none. */
  async read(): Promise<CommunityPosts | SearchResult> {
    try {
      return await this.readPosts()
    } catch (error) {
      if (workRefused(error)) return outcome('interrupted')
      return outcome(authIssueOf(error) === 'login' ? 'login' : 'unreachable')
    }
  }

  private async readPosts(): Promise<CommunityPosts | SearchResult> {
    const { core, studies } = this.services
    const channel = studies.requireChannel(this.job.ref, this.channelId)
    if (!readable(channel)) return outcome('unreachable')
    const connection = core.connectorContext(channel.id)
    const trouble = accountTrouble(connection, channel)
    if (trouble) return trouble
    // Nothing is read when the product's own messages could not be told from a buyer's: with no known login of the product for this
    // platform, an own post would be kept as a buyer story. The reply reader and ordinary monitoring fail closed in the same way.
    const flow = new FlowStore(core)
    const logins = ownLogins(flow, this.job.study.productId, channel)
    if (!logins.size) return { ...outcome('login'), detail: OWN_IDENTITY_UNKNOWN }
    const read = this.source.kind === 'link' ? await this.readThread(connection, channel, this.source.url) : await this.readNewest(connection)
    if (!(read instanceof ResearchRead)) return read
    this.reportRemovedPosts()
    if (this.removed.size && this.source.kind === 'link') return outcome('removed')
    const ownIds = new Set([...flow.confirmedExternalIds(channel.accountId), ...flow.productConfirmedExternalIds(channel)])
    const posts = this.candidates(ResearchRead.open(read), channel, ({ author, externalId }) => logins.has(normalizeIdentity(author)) || ownIds.has(externalId))
    return posts.length ? { channel, posts, issue: this.issue, incomplete: this.incomplete } : this.nothingToRead()
  }

  private nothingToRead(): SearchResult {
    return outcome(this.issue ?? (this.incomplete ? 'partial' : 'empty'))
  }

  private readonly onRemoved = (id: string): void => {
    if (/^t3_[a-z0-9]{1,12}$/.test(id)) this.removed.add(id)
    if (/^t1_[a-z0-9]{1,12}$/.test(id)) this.removedComments.add(id)
  }

  /** The thread the owner attached, with all its comments. */
  private async readThread({ connector, ctx }: Connection, channel: Channel, url: string): Promise<ResearchRead<RemoteDiscussion[]> | SearchResult> {
    const { evidence } = this.services
    const { ref, dispatch } = this.job
    const externalId = redditThread(url, channel.target)
    if (!externalId) return outcome('failed')
    const thread = await evidence.checkThread(ref, { channelId: channel.id, externalId, url }, async () => {
      const post = await connector.fetchThread(ctx, externalId, this.onRemoved, { requireCompleteComments: true })
      dispatch(() => {})
      return post && post.externalId === externalId && redditThread(post.url, ctx.channel.target) === externalId ? post : null
    })
    if (!thread && !this.removed.has(externalId)) return outcome('unreachable')
    this.incomplete = Boolean(thread?.incomplete)
    for (const id of thread?.removedCommentIds ?? []) this.removedComments.add(id)
    for (const id of this.removedComments) dispatch(() => evidence.observeRemoval(ref, url, id))
    return ResearchRead.seal(thread ? [thread] : [])
  }

  /** A bounded sample of the newest posts. Free-form periods are applied by the same extractor as web search. */
  private async readNewest({ connector, ctx }: Connection): Promise<ResearchRead<RemoteDiscussion[]> | SearchResult> {
    if (!connector.listPosts) return outcome('unreachable')
    const since = new Date(periodStart(this.job.plan) ?? 0).toISOString()
    return ResearchRead.seal(await connector.listPosts(ctx, {
      since, max: 25, onRemoved: this.onRemoved,
      onPartial: (error) => { this.issue = authIssueOf(error) === 'login' ? 'login' : 'unreachable' }
    }))
  }

  private reportRemovedPosts(): void {
    const { ref, dispatch } = this.job
    for (const id of this.removed) dispatch(() => this.services.evidence.observeRemoval(ref, `https://reddit.com/comments/${id.slice(3)}`))
  }

  private candidates(threads: RemoteDiscussion[], channel: Channel, isOwn: IsOwn): Candidate[] {
    const { ref, dispatch } = this.job
    const posts: Candidate[] = []
    for (const thread of threads) {
      if (redditThread(thread.url, channel.target) !== thread.externalId) {
        this.issue = 'unreachable'
        continue
      }
      this.incomplete ||= Boolean(thread.incomplete)
      this.reportComments(thread, isOwn)
      if (isOwn(thread)) {
        dispatch(() => this.services.evidence.observeOwn(ref, thread.url))
        continue
      }
      const candidate = candidateOf(thread, isOwn)
      if (candidate) posts.push(candidate)
    }
    return posts
  }

  /** Comments of the thread that are gone, and those the product wrote itself: neither may stay in the study as a buyer's words. */
  private reportComments(thread: RemoteDiscussion, isOwn: IsOwn): void {
    const { evidence } = this.services
    const { ref, dispatch } = this.job
    for (const id of thread.removedCommentIds ?? []) dispatch(() => evidence.observeRemoval(ref, thread.url, id))
    for (const comment of thread.comments.filter(isOwn)) {
      dispatch(() => evidence.observeOwn(ref, `${canonicalAddress(thread.url)}/_/${comment.externalId.replace(/^t1_/, '')}`))
    }
  }
}
