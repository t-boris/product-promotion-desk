import { HttpNoAnswerError } from '../../core/net/http'
import type {
  ActivityBatch,
  ChannelGuide,
  Connector,
  ConnectorContext,
  HttpPort,
  KeptKey,
  KeyTimes,
  LoginState,
  NormalizedTarget,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteDiscussion,
  SendTicket
} from '../../core/ports'
import type { PublishingQuota } from '../../shared/api'
import { keyPlaceMismatch } from '../../shared/key-place'
import type { PostNumbers } from '../../shared/post-numbers'
import type { Capability, Channel, MetricReading } from '../../shared/types'
import { placeNamed, placePlan, PLACE_FIELDS, sentence } from '../place'
import { accountIdOf, askAccount, clientOf, InstagramAccounts, profileAddress, requireClient, type InstagramSession, type OwnProfile } from './accounts'
import type { InstagramAnswer, InstagramApi, InstagramInsights, InstagramList, InstagramMedia, InstagramPlace, InstagramProfile, InstagramPublishingLimit } from './api'
import { DEVELOPERS, INSTAGRAM_ACCESS } from './api-access'
import { allNeedUser, capabilitiesOf } from './capabilities'
import { askComments, askPosts, discussionOf, FEED_LIMIT, findSent, POST_FIELDS } from './conversations'
import { handleOf, parseExternalId } from './ids'
import { renewedKey } from './key-renewal'
import { fittingPost } from './post-form'
import { failed, sendPost, sendReply } from './publishing'
import { NO_SUCH_OBJECT, refusal, tokenRefused, unreadable } from './refusals'

export { commentIdOf, handleOf, parseExternalId, postIdOf } from './ids'

export const INSTAGRAM_API_CONNECTOR_ID = 'instagram-api'

/** Meta's page for the container names `location_id` for a picture, a reel and a carousel, and not for a Story. */
const STORY_TAKES_NO_PLACE = 'Instagram takes no place on a Story through its API.'

const NO_PLACE =
  'Instagram takes a picture or a video through its API only from an address on the internet, and no place for files is set up. Set one up in Settings (“A place for files”), or publish the post on Instagram yourself. Nothing was sent.'

/** What the sign-in check says of the account Instagram named. */
function signedInAs(profile: InstagramProfile): LoginState {
  const number = accountIdOf(profile)
  return {
    loggedIn: true,
    identity: profile.username ? `@${profile.username}` : (profile.name ?? number ?? 'Instagram account'),
    captcha: false,
    ...(number ? { identityId: number, ...(profile.username ? { identityUrl: `https://www.instagram.com/${profile.username}/` } : {}) } : {})
  }
}

/** Why the token's account is not the one the channel's address means; null when it is. */
function wrongProfile(profile: OwnProfile, name: string, address: string): string | null {
  const wanted = handleOf(address)
  if (wanted && profile.username && wanted === profile.username.toLowerCase()) return null
  return keyPlaceMismatch({ platformLabel: 'Instagram', noun: 'profile', name, own: profileAddress(profile), address })
}

const positive = (value: unknown, otherwise: number): number => (typeof value === 'number' && value > 0 ? value : otherwise)

/** A number Instagram counted; null for anything that is not one. */
const counted = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)

/** The numbers of one post; null when Instagram does not give the post. */
async function numbersOf(api: InstagramApi, mediaId: string): Promise<PostNumbers | null> {
  // Likes and comments stand on the post itself; views are counted apart, later, and only with the insights permission.
  const media = await api.get<InstagramMedia>(mediaId, { fields: 'like_count,comments_count' })
  if (!media.ok) {
    if (tokenRefused(media)) throw unreadable(media)
    return null
  }
  const insights = await api.get<InstagramInsights>(`${mediaId}/insights`, { metric: 'views' })
  const views = insights.ok ? counted((insights.result.data ?? []).find((entry) => entry.name === 'views')?.values?.[0]?.value) : null
  return { likes: counted(media.result.like_count), comments: counted(media.result.comments_count), views }
}

/**
 * An Instagram professional account worked through the Instagram API with the account's own access token (DEC-082): a post of one picture, one
 * video or several of them with its caption; the comments under the account's posts, read from Instagram each time; a reply under a comment
 * and a comment under the own post; likes, comments and views counted under a post. Every file of a post goes through the owner's place for
 * files (DEC-081): Instagram takes one only from an address on the internet. Nothing is kept here: Instagram holds the posts and gives them again.
 */
export class InstagramApiConnector implements Connector {
  readonly id = INSTAGRAM_API_CONNECTOR_ID
  readonly platform = 'instagram'
  readonly version = '1'
  readonly label = 'Instagram'
  readonly api = INSTAGRAM_ACCESS
  readonly postNumberKinds = ['likes', 'comments', 'views'] as const
  readonly instagramMedia = true
  readonly videoCover = true

  private readonly accounts = new InstagramAccounts()

  matches(input: string): boolean {
    return handleOf(input) !== null
  }

  normalizeTarget(input: string): NormalizedTarget {
    const handle = handleOf(input)
    if (!handle) throw new Error('Give the address of the profile itself, like https://www.instagram.com/yourbrand/, or @yourbrand. A post is not one.')
    return { target: `instagram.com/${handle}`, url: `https://www.instagram.com/${handle}/` }
  }

  loginUrl(): string {
    return `${DEVELOPERS}/apps/`
  }

  channelGuide(): ChannelGuide {
    return { browseUrl: 'https://www.instagram.com/', example: 'https://www.instagram.com/yourbrand/', hint: 'The address of the profile whose access token this account holds.' }
  }

  readsChannel(_channel: Channel): boolean {
    return true
  }

  renewKey(http: HttpPort, key: string, now: Date, times: KeyTimes): Promise<KeptKey | null> {
    return renewedKey(http, key, now, times)
  }

  private async session(ctx: ConnectorContext): Promise<InstagramSession> {
    const api = await requireClient(ctx)
    return { ctx, api, profile: await this.accounts.profile(ctx, api) }
  }

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    this.accounts.forget(ctx)
    const api = await clientOf(ctx)
    if (!api) return { loggedIn: false, identity: null, captcha: false, signal: 'no Instagram access token is saved' }
    const me = await askAccount(api, ctx.account.identity?.replace(/^@/, '') ?? null)
    if (!me.ok) return { loggedIn: false, identity: null, captcha: false, signal: tokenRefused(me) ? 'Instagram does not accept the token (it ended or was withdrawn)' : refusal(me) }
    this.accounts.remember(ctx, me.result)
    return signedInAs(me.result)
  }

  async assess(ctx: ConnectorContext): Promise<Capability[]> {
    const checkedAt = ctx.clock.now().toISOString()
    const api = await clientOf(ctx)
    if (!api) return allNeedUser(checkedAt, 'Save the Instagram access token on the account\'s page first.')
    this.accounts.forget(ctx)
    let profile: OwnProfile
    try {
      profile = await this.accounts.profile(ctx, api)
    } catch (error) {
      return allNeedUser(checkedAt, error instanceof Error ? error.message : String(error))
    }
    const name = profile.username ? `@${profile.username}` : (profile.name ?? profile.accountId)
    // The channel's address says which profile was meant.
    const mismatch = wrongProfile(profile, name, ctx.channel.url)
    if (mismatch !== null) return allNeedUser(checkedAt, mismatch)
    const feed = await askPosts(api, profile)
    const newest = feed.ok ? feed.result.data?.[0] : undefined
    const talk = newest ? await askComments(api, newest.id) : null
    return capabilitiesOf(checkedAt, { name, unified: api.unified, feed, talk })
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const session = await this.session(ctx)
    const feed = await askPosts(session.api, session.profile)
    if (!feed.ok) throw unreadable(feed)
    const discussions: RemoteDiscussion[] = []
    for (const post of (feed.result.data ?? []).slice(0, Math.max(1, Math.min(options.limit, FEED_LIMIT)))) discussions.push(await discussionOf(session, post))
    return { discussions, fetchedAt: ctx.clock.now().toISOString() }
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string): Promise<RemoteDiscussion | null> {
    const api = await requireClient(ctx)
    const id = parseExternalId(discussionExternalId)
    if (!id || id.kind !== 'post') return null
    const profile = await this.accounts.profile(ctx, api)
    const post = await api.get<InstagramMedia>(id.id, { fields: POST_FIELDS })
    if (!post.ok) {
      if (post.code === NO_SUCH_OBJECT || post.status === 404) return null
      throw unreadable(post)
    }
    return discussionOf({ ctx, api, profile }, post.result)
  }

  async fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]> {
    const api = await requireClient(ctx)
    // Asked anew: the number kept from the last sign-in check may be days old.
    const me = await askAccount(api, handleOf(ctx.channel.url))
    if (!me.ok && tokenRefused(me)) throw unreadable(me)
    const value = me.ok ? counted(me.result.followers_count) : null
    return [{ key: 'followers', label: 'Followers', value, available: value !== null }]
  }

  /** Reads the account's remaining 24-hour publishing allowance from Instagram (DEC-096). */
  async readPublishingQuota(ctx: ConnectorContext): Promise<PublishingQuota | null> {
    const { api, profile } = await this.session(ctx)
    const answer = await api.get<InstagramPublishingLimit>(`${profile.accountId}/content_publishing_limit`, { fields: 'quota_usage,config' })
    if (!answer.ok) throw unreadable(answer)
    const entry = answer.result.data?.[0]
    if (!entry || typeof entry.quota_usage !== 'number') return null
    const limit = positive(entry.config?.quota_total, 100)
    const duration = positive(entry.config?.quota_duration, 86_400)
    return { used: Math.max(0, entry.quota_usage), limit, windowHours: Math.max(1, Math.round(duration / 3600)), readAt: ctx.clock.now().toISOString() }
  }

  /**
   * The Facebook place of a name (DEC-004), by Pages Search on graph.facebook.com: the Page of the same place that Facebook gives a location. Reads
   * only. Only a token of Facebook Login (EAA…) talks to that host; an Instagram Login token talks to Instagram alone. Meta may refuse the search (it
   * needs its "Page Public Metadata Access", given after App Review): then its own words say why.
   */
  async findPlace(ctx: ConnectorContext, name: string): Promise<{ id: string; name: string } | { problem: string }> {
    const api = await clientOf(ctx)
    if (!api) return { problem: 'No Instagram access token is saved for this account, so Facebook was not asked.' }
    if (!api.unified) return { problem: 'The access token of this account is an Instagram Login token, which talks to Instagram only and cannot look up Facebook places.' }
    let found: InstagramAnswer<InstagramList<InstagramPlace>>
    try {
      found = await api.get<InstagramList<InstagramPlace>>('pages/search', { q: name, fields: PLACE_FIELDS })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return { problem: `Facebook did not answer (${error.message}), so the place was not looked up.` }
      throw error
    }
    if (!found.ok) return { problem: tokenRefused(found) ? refusal(found) : `Facebook refused to look the place up: ${sentence(found.message)}` }
    const place = placeNamed(found.result.data ?? [], name)
    return place ? { id: place.id, name: place.name as string } : { problem: `Facebook has no place named "${name}".` }
  }

  async readPostNumbers(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>> {
    const api = await requireClient(ctx)
    const found: Record<string, PostNumbers> = {}
    for (const post of posts) {
      const id = parseExternalId(post.externalId)
      if (!id || id.kind !== 'post') continue
      const numbers = await numbersOf(api, id.id)
      if (numbers) found[post.externalId] = numbers
    }
    return found
  }

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    const api = await clientOf(ctx)
    if (!api) return failed('No Instagram access token is saved for this account. Nothing was sent.')
    const words = request.text.trim()
    if (request.kind === 'reply') return sendReply(api, request, words)
    const post = fittingPost(request, words)
    if ('problem' in post) return failed(post.problem)
    const store = await ctx.publicFiles()
    if (!store) return failed(NO_PLACE)
    const plan = placePlan(request, post.story ? STORY_TAKES_NO_PLACE : undefined)
    return sendPost({ ctx, api, profile: () => this.accounts.profile(ctx, api), store, plan }, post)
  }

  /** Hides a comment under the account's post from other readers, or shows it again (DEC-089). */
  async hideComment(ctx: ConnectorContext, externalId: string, hidden: boolean): Promise<void> {
    const api = await requireClient(ctx)
    const comment = parseExternalId(externalId)
    if (!comment || comment.kind !== 'comment') throw new Error('This comment was not read through the Instagram API, so it cannot be hidden through it.')
    let answer: InstagramAnswer<{ success?: boolean }>
    try {
      answer = await api.post<{ success?: boolean }>(comment.id, { hide: hidden })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) throw new Error(`Instagram did not answer (${error.message}).`, { cause: error })
      throw error
    }
    if (!answer.ok) throw new Error(refusal(answer))
    if (answer.result.success !== true) throw new Error('Instagram did not say that it was done.')
  }

  /** What a send with a lost answer may have made on Instagram, when it is found there. */
  async findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    return findSent(await this.session(ctx), request)
  }
}
