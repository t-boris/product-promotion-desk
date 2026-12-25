import type { PublishingQuota } from '../../shared/api'
import { keyPlaceMismatch } from '../../shared/key-place'
import type { Attachment, Capability, Channel, MetricReading } from '../../shared/types'
import { isVideoMime } from '../../shared/types'
import type { PostNumbers } from '../../shared/post-numbers'
import { HttpNoAnswerError } from '../../core/net/http'
import type {
  ActivityBatch,
  ChannelGuide,
  Connector,
  ConnectorContext,
  HttpPort,
  KeptKey,
  LoginState,
  NormalizedTarget,
  PublicFiles,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteDiscussion,
  SendTicket
} from '../../core/ports'
import { earliestCreation } from '../reconcile'
import { errorMessage, sameText, wordsWithLink } from '../text'
import { externalIdOf, handleOf, nameOf, parseExternalId, profileUrl } from './address'
import { POST_FIELDS, PROFILE_FIELDS, ThreadsApi, iso, type ThreadsAnswer, type ThreadsInsights, type ThreadsList, type ThreadsMedia, type ThreadsProfile, type ThreadsPublishingLimit } from './api'
import { assessProfile, capabilityAt, sameForAll } from './assessment'
import { API, DEVELOPERS } from './connection'
import { readDiscussion } from './discussions'
import { followersIn, postNumbersIn, quotaIn } from './numbers'
import { failed, preparePost, publishContainer, unfitToSend, whereItGoes, type Sending, type StandingFile } from './publishing'
import { refusal, tokenRefused, unreadable } from './refusal'
import { renewedToken, tokenToKeep } from './tokens'

export { externalIdOf, handleOf, parseExternalId } from './address'

export const THREADS_API_CONNECTOR_ID = 'threads-api'

/** How many posts of the profile one reading looks at. */
const FEED_LIMIT = 25
/** The Graph's own code for "no such object, or you may not see it". */
const NO_SUCH_OBJECT = 100

const NO_PLACE =
  'Threads takes a picture or a video through its API only from an address on the internet, and no place for files is set up. Set one up in Settings (“A place for files”), or take it off the post, or publish the post on Threads yourself. Nothing was sent.'

/**
 * A Threads profile worked through the Threads API with the profile's own access token (DEC-080): posts of words with a link and a topic; the
 * replies under the profile's posts, read from Threads each time; replies under a post or a reply; likes, replies and views counted under a
 * post. Nothing is kept here: Threads holds the posts and gives them again. A picture or a video goes through the owner's place for files
 * (DEC-081): Threads takes one only from an address on the internet, so the file stands there for the minutes of the send.
 */
export class ThreadsApiConnector implements Connector {
  readonly id = THREADS_API_CONNECTOR_ID
  readonly platform = 'threads'
  readonly version = '1'
  readonly label = 'Threads'
  readonly api = API
  readonly postNumberKinds = ['likes', 'comments', 'views'] as const
  /** Threads hides a reply to the post itself, with every reply under it; a reply to a reply cannot be hidden alone. */
  readonly hidesTopLevelOnly = true

  /** The profile each account's token belongs to, as Threads named it at the last check. */
  private readonly profiles = new Map<string, ThreadsProfile>()

  matches(input: string): boolean {
    return handleOf(input) !== null
  }

  normalizeTarget(input: string): NormalizedTarget {
    const handle = handleOf(input)
    if (!handle) throw new Error('Give the address of the profile itself, like https://www.threads.net/@yourbrand, or @yourbrand. A post is not one.')
    return { target: `threads.net/@${handle}`, url: `https://www.threads.net/@${handle}` }
  }

  loginUrl(): string {
    return `${DEVELOPERS}/tools/explorer/`
  }

  channelGuide(): ChannelGuide {
    return { browseUrl: 'https://www.threads.net/', example: 'https://www.threads.net/@yourbrand', hint: 'The address of the profile whose access token this account holds.' }
  }

  readsChannel(_channel: Channel): boolean {
    return true
  }

  /**
   * What the vault keeps for a pasted token. Threads is asked how long the token lasts: one that lasts is kept as it is; a short one is
   * exchanged for a token of 60 days with the secret of the Threads app, and refused without it.
   */
  async keyToKeep(http: HttpPort, pasted: { key: string; secret: string | null }, now: Date): Promise<KeptKey> {
    return tokenToKeep(http, pasted, now)
  }

  /** Makes a token of 60 days last 60 days again once less than 45 of them are left. Threads renews only a token that is at least a day old. */
  async renewKey(http: HttpPort, key: string, now: Date): Promise<KeptKey | null> {
    return renewedToken(http, key, now)
  }

  private async client(ctx: ConnectorContext): Promise<ThreadsApi | null> {
    const token = await ctx.apiKey()
    return token ? new ThreadsApi(ctx.http, token) : null
  }

  private async requireClient(ctx: ConnectorContext): Promise<ThreadsApi> {
    const api = await this.client(ctx)
    if (!api) throw Object.assign(new Error('No Threads access token is saved for this account. Save it on the account\'s page.'), { name: 'LoginRequiredError' })
    return api
  }

  /** Whose token it is: asked from Threads, and remembered until the next sign-in check. */
  private async profile(ctx: ConnectorContext, api: ThreadsApi): Promise<ThreadsProfile> {
    const kept = this.profiles.get(ctx.account.id)
    if (kept) return kept
    const me = await api.get<ThreadsProfile>('me', { fields: PROFILE_FIELDS })
    if (!me.ok) throw unreadable(me)
    this.profiles.set(ctx.account.id, me.result)
    return me.result
  }

  readonly keyPlaceNoun = 'profile'

  /** Another handle than the token profile's is another profile. */
  isAnotherPlace(channelUrl: string, place: { id: string; url: string }): boolean {
    const wanted = handleOf(channelUrl)
    const own = handleOf(place.url)
    return wanted !== null && own !== null && wanted !== own
  }

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    this.profiles.delete(ctx.account.id)
    const api = await this.client(ctx)
    if (!api) return { loggedIn: false, identity: null, captcha: false, signal: 'no Threads access token is saved' }
    const me = await api.get<ThreadsProfile>('me', { fields: PROFILE_FIELDS })
    if (!me.ok) return { loggedIn: false, identity: null, captcha: false, signal: tokenRefused(me) ? 'Threads does not accept the token (it ended or was withdrawn)' : refusal(me) }
    this.profiles.set(ctx.account.id, me.result)
    return {
      loggedIn: true,
      identity: nameOf(me.result),
      captcha: false,
      identityId: me.result.id,
      ...(me.result.username ? { identityUrl: `https://www.threads.net/@${me.result.username}` } : {})
    }
  }

  async assess(ctx: ConnectorContext): Promise<Capability[]> {
    const cap = capabilityAt(ctx.clock.now().toISOString())
    const api = await this.client(ctx)
    if (!api) return sameForAll(cap, 'needs_user', 'Save the Threads access token on the account\'s page first.')
    this.profiles.delete(ctx.account.id)
    let profile: ThreadsProfile
    try {
      profile = await this.profile(ctx, api)
    } catch (error) {
      return sameForAll(cap, 'needs_user', errorMessage(error))
    }
    // The channel's address says which profile was meant.
    const wanted = handleOf(ctx.channel.url)
    if (!wanted || !profile.username || wanted !== profile.username.toLowerCase()) {
      return sameForAll(cap, 'needs_user', keyPlaceMismatch({ platformLabel: 'Threads', noun: 'profile', name: nameOf(profile), own: profileUrl(profile), address: ctx.channel.url }))
    }
    return assessProfile(api, profile, cap)
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const api = await this.requireClient(ctx)
    const profile = await this.profile(ctx, api)
    const feed = await api.get<ThreadsList<ThreadsMedia>>(`${profile.id}/threads`, { fields: POST_FIELDS, limit: String(Math.max(1, Math.min(options.limit, FEED_LIMIT))) })
    if (!feed.ok) throw unreadable(feed)
    const discussions: RemoteDiscussion[] = []
    // A repost is somebody else's post shown on the profile: not the profile's own, and nothing to answer under it here.
    for (const post of (feed.result.data ?? []).filter((item) => item.media_type !== 'REPOST_FACADE')) discussions.push(await readDiscussion(ctx, api, profile, post))
    return { discussions, fetchedAt: ctx.clock.now().toISOString() }
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string): Promise<RemoteDiscussion | null> {
    const api = await this.requireClient(ctx)
    const id = parseExternalId(discussionExternalId)
    if (!id) return null
    const profile = await this.profile(ctx, api)
    const post = await api.get<ThreadsMedia>(id, { fields: POST_FIELDS })
    if (!post.ok) {
      if (post.code === NO_SUCH_OBJECT || post.status === 404) return null
      throw unreadable(post)
    }
    return readDiscussion(ctx, api, profile, post.result)
  }

  async fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]> {
    const api = await this.requireClient(ctx)
    const profile = await this.profile(ctx, api)
    const count = await api.get<ThreadsInsights>(`${profile.id}/threads_insights`, { metric: 'followers_count' })
    const value = count.ok ? followersIn(count.result) : null
    return [{ key: 'followers', label: 'Followers', value, available: value !== null }]
  }

  /** Reads the profile's remaining 24-hour publishing allowance (posts and replies) from Threads (DEC-096). */
  async readPublishingQuota(ctx: ConnectorContext): Promise<PublishingQuota | null> {
    const api = await this.requireClient(ctx)
    const profile = await this.profile(ctx, api)
    const answer = await api.get<ThreadsPublishingLimit>(`${profile.id}/threads_publishing_limit`, { fields: 'quota_usage,config,reply_quota_usage,reply_config' })
    if (!answer.ok) throw unreadable(answer)
    const entry = answer.result.data?.[0]
    if (!entry || typeof entry.quota_usage !== 'number') return null
    return quotaIn(entry, entry.quota_usage, ctx.clock.now().toISOString())
  }

  async readPostNumbers(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>> {
    const api = await this.requireClient(ctx)
    const found: Record<string, PostNumbers> = {}
    for (const post of posts) {
      const id = parseExternalId(post.externalId)
      if (!id) continue
      const insights = await api.get<ThreadsInsights>(`${id}/insights`, { metric: 'views,likes,replies' })
      if (!insights.ok) {
        if (tokenRefused(insights)) throw unreadable(insights)
        continue
      }
      found[post.externalId] = postNumbersIn(insights.result)
    }
    return found
  }

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    const api = await this.client(ctx)
    if (!api) return failed('No Threads access token is saved for this account. Nothing was sent.')
    const words = wordsWithLink(request)
    const unfit = unfitToSend(request, words)
    if (unfit) return failed(unfit)
    const where = whereItGoes(request)
    if (!where) return failed('The post or the reply this answers was not read through the Threads API, so it cannot be answered there. Nothing was sent.')
    const hasFiles = request.attachments.length > 0
    const place = hasFiles ? await ctx.publicFiles() : null
    if (hasFiles && !place) return failed(NO_PLACE)
    return this.send(ctx, api, { files: request.attachments, place, rest: { ...(words ? { text: words } : {}), ...where } })
  }

  /** Sends what was found fit to be sent. `place` is given whenever there are files; `rest` is the words and where they go. */
  private async send(ctx: ConnectorContext, api: ThreadsApi, post: { files: Attachment[]; place: PublicFiles | null; rest: Record<string, string> }): Promise<PublishOutcome> {
    // Every file put on its public address for this send; each is deleted when the send ends, whatever its end.
    const standing: StandingFile[] = []
    try {
      const sending: Sending = { ctx, api, profile: await this.profile(ctx, api) }
      for (const file of post.files) {
        const at = await (post.place as PublicFiles).put({ path: file.path, name: file.name, mime: file.mime })
        standing.push({ at, video: isVideoMime(file.mime) })
      }
      const container = await preparePost(sending, standing, post.rest)
      if ('error' in container) return failed(container.error)
      return await publishContainer(sending, container.id)
    } catch (error) {
      // Only the request that publishes can leave a doubt, and `publishContainer` answers for it: anything that fails here failed before it.
      if (error instanceof HttpNoAnswerError) return failed(`No answer came (${error.message}) before anything was published. Nothing was sent.`)
      return failed(`${errorMessage(error)} Nothing was sent.`)
    } finally {
      for (const file of standing) await file.at.remove()
    }
  }

  /** Hides a reply to the account's post from other readers, with the replies under it, or shows it again (DEC-089). */
  async hideComment(ctx: ConnectorContext, externalId: string, hidden: boolean): Promise<void> {
    const api = await this.requireClient(ctx)
    const id = parseExternalId(externalId)
    if (!id) throw new Error('This reply was not read through the Threads API, so it cannot be hidden through it.')
    let answer: ThreadsAnswer<{ success?: boolean }>
    try {
      answer = await api.post<{ success?: boolean }>(`${id}/manage_reply`, { hide: String(hidden) })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) throw new Error(`Threads did not answer (${error.message}).`, { cause: error })
      throw error
    }
    if (!answer.ok) throw new Error(refusal(answer))
    if (answer.result.success !== true) throw new Error('Threads did not say that it was done.')
  }

  /** Looks in the profile's posts, or in its replies, for what a send with a lost answer may have made: the same words, not older than the attempt. */
  async findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    const api = await this.requireClient(ctx)
    const profile = await this.profile(ctx, api)
    const floor = earliestCreation(request)
    const words = wordsWithLink(request)
    const made = (item: ThreadsMedia): boolean => sameText(item.text ?? '', words) && Date.parse(iso(item.timestamp) ?? '') >= floor
    const ref = (item: ThreadsMedia): PublishedRef => ({ url: item.permalink ?? profileUrl(profile), externalId: externalIdOf(item.id) })
    if (request.kind === 'post') {
      const feed = await api.get<ThreadsList<ThreadsMedia>>(`${profile.id}/threads`, { fields: POST_FIELDS, limit: String(FEED_LIMIT) })
      if (!feed.ok) throw unreadable(feed)
      const hit = (feed.result.data ?? []).find(made)
      return hit ? ref(hit) : null
    }
    const parent = parseExternalId(request.parentExternalId)
    if (!parent) throw new Error('The post this reply answers was not read through the Threads API, so the reply cannot be looked for. Look at Threads and say whether it is there.')
    const list = await api.get<ThreadsList<ThreadsMedia>>(`${profile.id}/replies`, { fields: 'id,text,timestamp,permalink,replied_to', limit: String(FEED_LIMIT) })
    if (!list.ok) throw unreadable(list)
    const hit = (list.result.data ?? []).find((item) => made(item) && item.replied_to?.id === parent)
    return hit ? ref(hit) : null
  }
}
