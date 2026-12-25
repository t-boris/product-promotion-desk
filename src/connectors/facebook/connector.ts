import type { Capability, Channel, MetricReading } from '../../shared/types'
import { isVideoMime } from '../../shared/types'
import type { PostNumbers } from '../../shared/post-numbers'
import { placeNamed, PLACE_FIELDS, sentence } from '../place'
import { HttpNoAnswerError } from '../../core/net/http'
import type {
  ActivityBatch,
  ChannelGuide,
  Connector,
  ConnectorContext,
  LoginState,
  NormalizedTarget,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteDiscussion,
  ScheduledReading,
  SendTicket
} from '../../core/ports'
import { wordsWithLink } from '../text'
import { API, DEVELOPERS } from './access'
import { externalIdOf, FEED_LIMIT, PAGE_FIELDS, parseExternalId, POST_FIELDS, refusal, TOKEN_REFUSED, unreadable } from './answers'
import { GraphApi, type GraphAnswer, type GraphList, type GraphPage, type GraphPlace, type GraphPost } from './api'
import { foundAt, needsUser, pageDoubt, tryPage } from './capabilities'
import { discussion } from './discussions'
import { numbersOf } from './numbers'
import { HOST, pageAddress, pageOf, sameName } from './page-address'
import { sendPost, sendReply } from './publish'
import { findKept, findMade } from './published'
import { failed } from './sending'

export { externalIdOf, parseExternalId } from './answers'
export { pageOf } from './page-address'

export const FACEBOOK_PAGE_CONNECTOR_ID = 'facebook-page'

/** Facebook takes a post for a time "between 10 minutes and 30 days from the time of the API request"; the far end is kept an hour short of it. */
const OWN_SCHEDULE = { minAheadMs: 10 * 60_000, maxAheadMs: 30 * 24 * 3_600_000 - 3_600_000 }

/**
 * A Facebook Page worked through Meta's Graph API with the Page's own access token (DEC-076): posts with words, a link or photos; the comments
 * under the Page's posts, read from Facebook each time; replies under a comment or a post; reactions and comments counted under a post; a post
 * with a time far enough ahead is given to Facebook's own schedule (DEC-077); one video with the post's words (DEC-088). Nothing is kept here:
 * Facebook holds the posts and gives them again.
 */
export class FacebookPageConnector implements Connector {
  readonly id = FACEBOOK_PAGE_CONNECTOR_ID
  readonly platform = 'facebook'
  readonly version = '1'
  readonly label = 'Facebook'
  readonly api = API
  readonly postNumberKinds = ['likes', 'comments', 'views'] as const
  /**
   * A post with a video is not given to Facebook's schedule: Facebook answers a video with the video's number, and no page of its documentation
   * says that the post it will make shows among the posts it keeps, so the application could not tell a kept video from one it never took.
   */
  /** A video goes out as a Reel when the owner chose so on the post (DEC-092). */
  readonly reels = true
  readonly videoCover = true
  readonly ownSchedule = { ...OWN_SCHEDULE, takes: (request: PublishRequest): boolean => request.videoAs !== 'reel' && !request.attachments.some((file) => isVideoMime(file.mime)) }

  /** The Page each account's token belongs to, as Facebook named it at the last check. */
  private readonly pages = new Map<string, GraphPage>()

  matches(input: string): boolean {
    return pageOf(input) !== null
  }

  normalizeTarget(input: string): NormalizedTarget {
    const page = pageOf(input)
    if (!page) throw new Error('Give the address of the Page itself, like https://www.facebook.com/yourpage: open the Page and copy its address. A share link, a group or a post is not one.')
    // A number typed as the whole path (the address Facebook's API gives a Page, facebook.com/<number>) stays in that form; a number taken from
    // profile.php, people/… or p/… is put back as profile.php, the form Facebook shows for it.
    const path = input.trim().replace(HOST, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
    const byNumber = /^\d+$/.test(page) && path !== page
    return { target: `facebook.com/${page}`, url: byNumber ? `https://www.facebook.com/profile.php?id=${page}` : `https://www.facebook.com/${page}` }
  }

  loginUrl(): string {
    return `${DEVELOPERS}/tools/explorer/`
  }

  channelGuide(): ChannelGuide {
    return { browseUrl: 'https://www.facebook.com/pages/', example: 'https://www.facebook.com/yourpage', hint: 'The address of the Page whose access token this account holds.' }
  }

  readsChannel(_channel: Channel): boolean {
    return true
  }

  private async client(ctx: ConnectorContext): Promise<GraphApi | null> {
    const token = await ctx.apiKey()
    return token ? new GraphApi(ctx.http, token) : null
  }

  private async requireClient(ctx: ConnectorContext): Promise<GraphApi> {
    const api = await this.client(ctx)
    if (!api) throw Object.assign(new Error('No Page access token is saved for this account. Save it on the account\'s page.'), { name: 'LoginRequiredError' })
    return api
  }

  /** Whose token it is: asked from Facebook, and remembered until the next sign-in check. */
  private async page(ctx: ConnectorContext, api: GraphApi): Promise<GraphPage> {
    const kept = this.pages.get(ctx.account.id)
    if (kept) return kept
    const me = await api.get<GraphPage>('me', { fields: PAGE_FIELDS })
    if (!me.ok) throw unreadable(me)
    this.pages.set(ctx.account.id, me.result)
    return me.result
  }

  /** A Page addressed by a number other than the token Page's own may still be it: a newer Page has two numbers (see assess). */
  mayBeKeyPlace(channelUrl: string, place: { id: string; url: string }): boolean {
    const wanted = pageOf(channelUrl)
    return wanted !== null && /^\d+$/.test(wanted) && wanted !== place.id
  }

  readonly keyPlaceNoun = 'Page'

  /** Another short name than the token Page's is another Page; a number never proves it (see `mayBeKeyPlace`), nor does a Page with no short name. */
  isAnotherPlace(channelUrl: string, place: { id: string; url: string }): boolean {
    const wanted = pageOf(channelUrl)
    const own = pageOf(place.url)
    if (!wanted || !own || /^\d+$/.test(wanted) || /^\d+$/.test(own)) return false
    return !sameName(wanted, own)
  }

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    this.pages.delete(ctx.account.id)
    const api = await this.client(ctx)
    if (!api) return { loggedIn: false, identity: null, captcha: false, signal: 'no Page access token is saved' }
    const me = await api.get<GraphPage>('me', { fields: PAGE_FIELDS })
    if (!me.ok) {
      // A token of a person has none of a Page's fields, and Facebook says so with its "wrong field" code.
      const signal =
        me.code === TOKEN_REFUSED
          ? 'Facebook does not accept the token (it ended or was withdrawn)'
          : me.code === 100
            ? `this is not the token of a Page (Facebook: ${me.message}). Ask for me/accounts in the Graph API Explorer and copy the access_token of your Page`
            : refusal(me)
      return { loggedIn: false, identity: null, captcha: false, signal }
    }
    this.pages.set(ctx.account.id, me.result)
    return { loggedIn: true, identity: me.result.name ?? me.result.id, captcha: false, identityId: me.result.id, identityUrl: pageAddress(me.result) }
  }

  async assess(ctx: ConnectorContext): Promise<Capability[]> {
    const say = foundAt(ctx.clock.now().toISOString())
    const api = await this.client(ctx)
    if (!api) return needsUser(say, 'Save the Page access token on the account\'s page first.')
    this.pages.delete(ctx.account.id)
    let page: GraphPage
    try {
      page = await this.page(ctx, api)
    } catch (error) {
      return needsUser(say, error instanceof Error ? error.message : String(error))
    }
    const doubt = pageDoubt(ctx.channel.url, page)
    return doubt ? needsUser(say, doubt) : tryPage(api, page, say)
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const api = await this.requireClient(ctx)
    const page = await this.page(ctx, api)
    const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: String(Math.max(1, Math.min(options.limit, FEED_LIMIT))) })
    if (!feed.ok) throw unreadable(feed)
    const discussions: RemoteDiscussion[] = []
    for (const post of feed.result.data ?? []) discussions.push(await discussion(ctx, api, page, post))
    return { discussions, fetchedAt: ctx.clock.now().toISOString() }
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string): Promise<RemoteDiscussion | null> {
    const api = await this.requireClient(ctx)
    const id = parseExternalId(discussionExternalId)
    if (!id) return null
    const page = await this.page(ctx, api)
    const post = await api.get<GraphPost>(id, { fields: POST_FIELDS })
    if (!post.ok) {
      // "No such object, or you may not see it": the post is gone.
      if (post.code === 100) return null
      throw unreadable(post)
    }
    return discussion(ctx, api, page, post.result)
  }

  async fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]> {
    const api = await this.requireClient(ctx)
    const page = await this.page(ctx, api)
    const count = await api.get<{ followers_count?: number }>(page.id, { fields: 'followers_count' })
    const value = count.ok && typeof count.result.followers_count === 'number' ? count.result.followers_count : null
    return [{ key: 'followers', label: 'Followers', value, available: value !== null }]
  }

  async readPostNumbers(ctx: ConnectorContext, posts: { externalId: string; url: string | null }[]): Promise<Record<string, PostNumbers>> {
    const api = await this.requireClient(ctx)
    return numbersOf(api, posts)
  }

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    const api = await this.client(ctx)
    if (!api) return failed('No Page access token is saved for this account. Nothing was sent.')
    const words = wordsWithLink(request)
    try {
      if (request.kind === 'reply') return await sendReply(api, request, words)
      return await sendPost({ ctx, api, page: await this.page(ctx, api), request, words, find: (attempt) => this.findPublished(ctx, attempt) })
    } catch (error) {
      // Only the request that publishes can leave a doubt, and it is asked through `lastStep`: anything that fails here failed before it.
      if (error instanceof HttpNoAnswerError) return failed(`Facebook did not answer (${error.message}) before anything was published. Nothing was sent.`)
      return failed(error instanceof Error ? error.message : String(error))
    }
  }

  /** What became of a post Facebook was given for a time: it is out, it still waits, or Facebook has it no more. */
  async readScheduled(ctx: ConnectorContext, externalId: string): Promise<ScheduledReading> {
    const api = await this.requireClient(ctx)
    const id = parseExternalId(externalId)
    if (!id) return { state: 'gone' }
    const post = await api.get<GraphPost>(id, { fields: 'id,is_published,permalink_url' })
    if (!post.ok) {
      if (post.code === 100) return { state: 'gone' }
      throw unreadable(post)
    }
    if (post.result.is_published !== true) return { state: 'waiting' }
    return { state: 'published', url: post.result.permalink_url ?? `https://www.facebook.com/${post.result.id}`, externalId: externalIdOf(post.result.id) }
  }

  /** Deletes a post Facebook keeps for a time, unless it went out already. */
  async withdrawScheduled(ctx: ConnectorContext, externalId: string): Promise<'withdrawn' | 'published'> {
    const reading = await this.readScheduled(ctx, externalId)
    if (reading.state === 'published') return 'published'
    if (reading.state === 'gone') return 'withdrawn'
    const api = await this.requireClient(ctx)
    const gone = await api.delete<{ success?: boolean }>(parseExternalId(externalId) as string)
    if (!gone.ok && gone.code !== 100) throw new Error(refusal(gone))
    return 'withdrawn'
  }

  /** The post Facebook keeps for the request's time with the request's words, when the answer to handing it over was lost. */
  async findScheduled(ctx: ConnectorContext, request: PublishRequest): Promise<string | null> {
    const api = await this.requireClient(ctx)
    const page = await this.page(ctx, api)
    return findKept(api, page, request)
  }

  /**
   * The Facebook place of a name (DEC-004), by Pages Search with the Page's token: the Page of the same place that Facebook gives a location.
   * Reads only. Meta may refuse the search (it needs its "Page Public Metadata Access", given after App Review): then its own words say why.
   */
  async findPlace(ctx: ConnectorContext, name: string): Promise<{ id: string; name: string } | { problem: string }> {
    const api = await this.client(ctx)
    if (!api) return { problem: 'No Page access token is saved for this account, so Facebook was not asked.' }
    let found: GraphAnswer<GraphList<GraphPlace>>
    try {
      found = await api.get<GraphList<GraphPlace>>('pages/search', { q: name, fields: PLACE_FIELDS })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return { problem: `Facebook did not answer (${error.message}), so the place was not looked up.` }
      throw error
    }
    if (!found.ok) return { problem: found.code === TOKEN_REFUSED ? refusal(found) : `Facebook refused to look the place up: ${sentence(found.message)}` }
    const place = placeNamed(found.result.data ?? [], name)
    return place ? { id: place.id, name: place.name as string } : { problem: `Facebook has no place named "${name}".` }
  }

  /** Hides a comment under a Page post from other readers, or shows it again (DEC-096). */
  async hideComment(ctx: ConnectorContext, externalId: string, hidden: boolean): Promise<void> {
    const api = await this.requireClient(ctx)
    const id = parseExternalId(externalId)
    if (!id) throw new Error('This comment was not read through the Page\'s API, so it cannot be hidden through it.')
    let answer: GraphAnswer<{ success?: boolean }>
    try {
      answer = await api.post<{ success?: boolean }>(id, { is_hidden: String(hidden) })
    } catch (error) {
      if (error instanceof HttpNoAnswerError) throw new Error(`Facebook did not answer (${error.message}).`, { cause: error })
      throw error
    }
    if (!answer.ok) throw new Error(refusal(answer))
    if (answer.result.success !== true) throw new Error('Facebook did not say that it was done.')
  }

  /** Looks in the Page's posts, or under the answered comment, for what a send with a lost answer may have made: the Page's own, with the same words, not older than the attempt. */
  async findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    const api = await this.requireClient(ctx)
    const page = await this.page(ctx, api)
    return findMade(api, page, request)
  }
}
