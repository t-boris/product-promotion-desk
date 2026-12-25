import { noteProblem } from '../../shared/problems'
import { keyPlaceMismatch } from '../../shared/key-place'
import type { Capability, CapabilityKey, CapabilityStatus, Channel, MetricReading } from '../../shared/types'
import { isVideoMime } from '../../shared/types'
import { reelProblem } from '../../shared/video-as'
import { statSync } from 'node:fs'
import type { PostNumbers } from '../../shared/post-numbers'
import type { LocationOutcome } from '../../shared/post-location'
import { asSent, located, placeNamed, placePlan, PLACE_FIELDS, sentence, type PlacePlan } from '../place'
import { HttpNoAnswerError } from '../../core/net/http'
import type {
  ActivityBatch,
  ApiAccess,
  ChannelGuide,
  Connector,
  ConnectorContext,
  HttpFile,
  LoginState,
  NormalizedTarget,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteComment,
  RemoteDiscussion,
  ScheduledReading,
  SendTicket
} from '../../core/ports'
import { earliestCreation } from '../reconcile'
import { sameText, wordsWithLink } from '../text'
import {
  GraphApi,
  looksLikeAccessToken,
  type GraphAnswer,
  type GraphComment,
  type GraphCounts,
  type GraphFrom,
  type GraphInsights,
  type GraphList,
  type GraphPage,
  type GraphPlace,
  type GraphPost,
  type GraphVideoStatus
} from './api'

export const FACEBOOK_PAGE_CONNECTOR_ID = 'facebook-page'

/** How many posts of the Page one reading looks at, and how many comments of each. */
const FEED_LIMIT = 25
/** "The number of times your content was played or displayed", counted over the post's whole life: what Meta gives in place of impressions. */
const VIEWS_METRIC = 'post_media_view'
/** Facebook takes a post for a time "between 10 minutes and 30 days from the time of the API request"; the far end is kept an hour short of it. */
const OWN_SCHEDULE = { minAheadMs: 10 * 60_000, maxAheadMs: 30 * 24 * 3_600_000 - 3_600_000 }
const COMMENTS_LIMIT = 100
const PAGE_FIELDS = 'id,name,username,link,category'
const POST_FIELDS = 'id,message,created_time,permalink_url,from{id,name}'
const COMMENT_FIELDS = 'id,message,created_time,permalink_url,from{id,name},parent{id},is_hidden'
/** The Graph's own codes for "the token is not accepted" and for "try again, it is on our side". */
const TOKEN_REFUSED = 190
const ON_THEIR_SIDE = [1, 2]
const WAIT = [4, 17, 32, 613]

const HOST = /^(?:https?:\/\/)?(?:www\.|m\.|web\.)?(?:facebook|fb)\.com\//i
/** First words of an address that are Facebook's own sections, never the name of a Page. */
const NOT_A_PAGE = new Set(
  'groups share sharer pages watch events marketplace login login.php r.php photo photo.php photos story.php permalink.php reel reels hashtag search gaming help settings friends messages notifications stories videos business ads privacy policies home.php me'.split(' ')
)

/**
 * The Page an address names: its name ("natalmystic") or its number. Null for anything that is not the address of a Page itself: a group, a
 * share link, a post. A share link is refused because it does not say which Page it is, and the token is checked against the Page.
 */
export function pageOf(input: string): string | null {
  const typed = input.trim()
  if (!HOST.test(typed)) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  const first = (parts[0] ?? '').toLowerCase()
  const number = (value: string | null | undefined): string | null => (value && /^\d{5,}$/.test(value) ? value : null)
  if (first === 'profile.php') return number(url.searchParams.get('id'))
  // "people/Some-Name/1000…" and "p/Some-Name-1000…": the number at the end is the Page.
  if (first === 'people') return number(parts[2])
  if (first === 'p') return number(/(?:^|-)(\d+)$/.exec(parts[1] ?? '')?.[1])
  if (parts.length !== 1 || NOT_A_PAGE.has(first)) return null
  const numbered = /^[a-z0-9.-]+-(\d{8,})$/.exec(first)
  if (numbered) return numbered[1] as string
  return /^[a-z0-9.]{3,}$/.test(first) ? first : null
}

/** A post's or a comment's id as the application stores it. The Graph tells the two apart by itself. */
export const externalIdOf = (graphId: string): string => `fb:${graphId}`

export function parseExternalId(id: string | null): string | null {
  return /^fb:(\d+(?:_\d+)*)$/.exec(id ?? '')?.[1] ?? null
}

/** Facebook ignores the case and the dots of a Page's name. */
const sameName = (a: string, b: string): boolean => a.toLowerCase().replaceAll('.', '') === b.toLowerCase().replaceAll('.', '')

/** The Page's own address as Facebook gives it; made from its short name or its number when Facebook leaves the link out. */
const pageAddress = (page: GraphPage): string => page.link ?? (page.username ? `https://www.facebook.com/${page.username}` : `https://www.facebook.com/${page.id}`)

/** The Graph writes a time as "2026-12-01T10:00:00+0000". */
function iso(time: string | undefined): string | null {
  if (!time) return null
  const ms = Date.parse(time.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

type Refusal = Extract<GraphAnswer<unknown>, { ok: false }>

/** What Facebook refused, in words. */
function refusal(answer: Refusal): string {
  if (answer.code === TOKEN_REFUSED) return 'Facebook does not accept the Page access token: it ended or was withdrawn. Make a new one (the steps on the account\'s page) and save it there.'
  if (WAIT.includes(answer.code)) return `Facebook asks to wait before the next request (${answer.message}).`
  if (answer.code === 10 || (answer.code >= 200 && answer.code <= 299)) return `Facebook says the token has no permission for this (${answer.message}). Add the permission in your app and make the token again.`
  return `Facebook refused it: ${answer.message}`
}

/** A refusal while reading. The name of a refused token makes the monitor read it as a sign-in problem of the account, which it is. */
function unreadable(answer: Refusal): Error {
  const error = new Error(refusal(answer))
  return answer.code === TOKEN_REFUSED ? Object.assign(error, { name: 'LoginRequiredError' }) : error
}

const failed = (error: string): PublishOutcome => ({ status: 'failed', error })

/** Meta's page for a video on a Page (`POST /{page-id}/videos`) names no place among its parameters; its Reels guide does name one. */
const VIDEO_TAKES_NO_PLACE = 'Facebook takes no place with a video through its API.'

/**
 * A refusal the place may have caused: an error answer that made nothing. Not one that would refuse anything (the token, a request to wait), and
 * not one that may follow a made post (an error of Facebook's own side).
 */
const mayBeThePlace = (answer: Refusal): boolean => answer.status < 500 && !ON_THEIR_SIDE.includes(answer.code) && answer.code !== TOKEN_REFUSED && !WAIT.includes(answer.code)

/** What came back from the request that publishes: Facebook's answer, or none at all, and then nobody knows whether Facebook acted. */
type Sent<T> = { answer: GraphAnswer<T> } | { lost: string }

/**
 * The request that publishes, with the post's place when its id is known (`place`, DEC-004). Refused with the place, the same request goes once
 * more without it, and the place is said not attached in Facebook's words (DEC-001): a post is never held back by its place. Nothing is sent again
 * after an answer that may follow a made post.
 */
async function withPlace<T>(send: (place: Record<string, string>) => Promise<GraphAnswer<T>>, plan: PlacePlan | null): Promise<{ sent: Sent<T>; location: LocationOutcome | undefined }> {
  const once = async (place: Record<string, string>): Promise<Sent<T>> => {
    try {
      return { answer: await send(place) }
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return { lost: error.message }
      throw error
    }
  }
  if (plan === null || plan.id === null) return { sent: await once({}), location: asSent(plan) }
  const first = await once({ place: plan.id })
  if ('lost' in first || first.answer.ok || !mayBeThePlace(first.answer)) return { sent: first, location: asSent(plan) }
  return { sent: await once({}), location: { attached: false, place: plan.place, reason: `Facebook refused the post with this place: ${sentence(first.answer.message)}` } }
}

const DEVELOPERS = 'https://developers.facebook.com'

const API: ApiAccess = {
  accountKind: 'Page',
  keyLabel: 'Page access token',
  steps: [
    {
      text: 'A Facebook Page has no separate email or password — you create and manage it from your own personal Facebook account (one personal account can manage Pages for all your products). If you do not have a Page for this product yet, create it here first.',
      url: 'https://www.facebook.com/pages/create',
      link: 'Open “Create a Page”'
    },
    {
      text: 'This API works for a Facebook Page only: a personal profile and a group have no API. Sign in to Facebook as the person who manages the Page and register as a developer. It is free.',
      url: `${DEVELOPERS}/async/registration`,
      link: 'Open Meta for Developers'
    },
    {
      text: 'Create an app: any name, and as its use case choose “Manage everything on your Page”. When it asks about a business portfolio, choose “I don’t want to connect a business portfolio yet”.',
      url: `${DEVELOPERS}/apps/creation/`,
      link: 'Open “Create an app”'
    },
    {
      text: 'In the app open “Use cases”, press “Customize” beside “Manage everything on your Page” and add six permissions: pages_show_list, pages_manage_posts, pages_read_engagement, pages_manage_engagement, pages_read_user_content and read_insights (pages_show_list lets me/accounts list your Pages; read_insights is for post views).',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    {
      text: 'In the Graph API Explorer choose your app, add the same six permissions (including pages_show_list) and also business_management, then get a token for yourself (“User Token”). Without business_management a Page that is inside a business portfolio is missing from me/accounts, and Facebook does not ask about Pages again later. Facebook asks which Pages to allow: choose yours. Copy the token it shows.',
      url: `${DEVELOPERS}/tools/explorer/`,
      link: 'Open the Graph API Explorer'
    },
    {
      text: 'Make it last: paste that token into the Access Token Debugger, press “Debug”, then “Extend Access Token”, and copy the long token. A token that was not extended stops working within hours.',
      url: `${DEVELOPERS}/tools/debug/accesstoken/`,
      link: 'Open the Access Token Debugger'
    },
    {
      text: 'Back in the Graph API Explorer paste the long token into “Access Token”, type me/accounts as the request and press “Submit”. The answer lists your Pages: copy the access_token of the Page this account is for, the one whose “name” is that Page (that token does not end). If your Page is not in the list, make sure it is a Facebook Page (personal profiles never appear there) and that the User Token has business_management.',
      url: `${DEVELOPERS}/tools/explorer/`,
      link: 'Open the Graph API Explorer'
    },
    {
      text: 'For everybody to see what the app posts, publish the app: “Publish”, then “Go live”. Facebook asks first for an app icon, a privacy policy address and a data deletion address. Until then only you and the other people of the app see those posts.',
      url: `${DEVELOPERS}/apps/`,
      link: 'Open your apps'
    },
    { text: 'Paste the Page access token below. It is kept in the vault of this Mac and is never shown again. Another Page needs a token of its own: each Page is an account of its own.' }
  ],
  keyLooksValid: looksLikeAccessToken
}

/** How long the request that carries a video may take, and how the post Facebook makes of it is then looked for: every few seconds, for three minutes. */
const VIDEO_TIMEOUT_MS = 30 * 60_000
const VIDEO_LOOK_MS = 5_000
const VIDEO_LOOKS = 36
/** A Reel is asked about every five seconds for five minutes after Facebook was told to publish it. */
const REEL_LOOKS = 60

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
    const checkedAt = ctx.clock.now().toISOString()
    const cap = (key: CapabilityKey, status: CapabilityStatus, detail: string): Capability => ({ key, status, detail, checkedAt })
    const all = (status: CapabilityStatus, detail: string): Capability[] =>
      (['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics'] as CapabilityKey[]).map((key) => cap(key, status, detail)).concat(notOffered(cap))
    const api = await this.client(ctx)
    if (!api) return all('needs_user', 'Save the Page access token on the account\'s page first.')
    this.pages.delete(ctx.account.id)
    let page: GraphPage
    try {
      page = await this.page(ctx, api)
    } catch (error) {
      return all('needs_user', error instanceof Error ? error.message : String(error))
    }
    const name = page.name ?? page.id
    // The channel's address says which Page was meant (its short name is the platform's own form of it, "@name").
    const wanted = pageOf(ctx.channel.url) ?? ''
    const byNumber = /^\d+$/.test(wanted)
    const same = byNumber ? wanted === page.id : page.username !== undefined && sameName(wanted, page.username)
    if (!same) {
      const own = pageAddress(page)
      // A newer Page has two numbers: the one in its address (profile.php?id=…) and the one Facebook's API knows it by, and the API cannot look up
      // the first. A different number is therefore no proof of another Page; only the owner can say, by taking the Page's own address.
      if (byNumber) {
        return all(
          'needs_user',
          `Facebook names the Page of this token “${name}” (${own}) and cannot say whether ${ctx.channel.url} is the same Page: a newer Page has two numbers, and Facebook gives only one of them. If it is the same Page, press “Use the account's address” beside the channel's address.`
        )
      }
      return all('needs_user', keyPlaceMismatch({ platformLabel: 'Facebook', noun: 'Page', name: `“${name}”`, own, address: ctx.channel.url }))
    }
    const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: '1' })
    const newest = feed.ok ? feed.result.data?.[0] : undefined
    const comments = newest ? await api.get<GraphList<GraphComment>>(`${newest.id}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', limit: '1' }) : null
    const reads: [CapabilityStatus, string] = !feed.ok
      ? ['needs_user', refusal(feed)]
      : ['verified', `The posts of the Page “${name}” are read from Facebook.`]
    const talks: [CapabilityStatus, string] = !feed.ok
      ? ['needs_user', refusal(feed)]
      : !comments
        ? ['needs_check', 'The Page has no post yet, so reading comments was not tried.']
        : comments.ok
          ? ['verified', 'Comments under the Page\'s posts are read from Facebook. The name of a commenter needs the permission pages_read_user_content.']
          : ['needs_user', refusal(comments)]
    return [
      cap('read_posts', ...reads),
      cap('read_comments', ...talks),
      cap('detect_changes', ...reads),
      cap('publish_post', 'verified', `Posts go out as the Page “${name}”: words, a link, photos, or one video (Facebook publishes a video once it has processed it, which can take minutes; a post with a video and a time goes out from this application at that time, with this Mac on; the video goes out as a Reel when you choose “Reel” on the post). A post with a time a quarter of an hour or more ahead is given to Facebook, which publishes it at that time even with this Mac off. It needs the permission pages_manage_posts. Until the app is published (“Go live”), only the people of the app see them.`),
      cap('publish_reply', 'verified', 'A reply goes under the comment or the post, as the Page. It needs the permission pages_manage_engagement.'),
      cap('verify_send', 'verified', 'Facebook returns the post or the comment it made.'),
      cap('metrics', 'verified', 'The number of followers; under each post, reactions, comments and views. Facebook gives views only with the permission read_insights, and only for a Page with 100 or more likes.'),
      ...notOffered(cap)
    ]
  }

  private author(ctx: ConnectorContext, page: GraphPage, from: GraphFrom | undefined): string {
    // What the Page itself wrote is the account's own, whoever of its people typed it: nobody to answer.
    if (from?.id === page.id) return ctx.account.identity ?? page.name ?? page.id
    return from?.name ?? 'Somebody on Facebook'
  }

  private async discussion(ctx: ConnectorContext, api: GraphApi, page: GraphPage, post: GraphPost): Promise<RemoteDiscussion> {
    const url = post.permalink_url ?? `https://www.facebook.com/${post.id}`
    const list = await api.get<GraphList<GraphComment>>(`${post.id}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', order: 'chronological', limit: String(COMMENTS_LIMIT) })
    if (!list.ok) throw unreadable(list)
    const postId = externalIdOf(post.id)
    const comments: RemoteComment[] = (list.result.data ?? []).map((c) => ({
      externalId: externalIdOf(c.id),
      parentExternalId: c.parent?.id ? externalIdOf(c.parent.id) : postId,
      author: this.author(ctx, page, c.from),
      body: c.message ?? '',
      url: c.permalink_url ?? url,
      postedAt: iso(c.created_time),
      ...(c.is_hidden === undefined ? {} : { hidden: c.is_hidden })
    }))
    const body = post.message ?? ''
    const firstLine = body.split('\n')[0] ?? ''
    return {
      externalId: postId,
      url,
      title: firstLine.length > 100 ? `${firstLine.slice(0, 99)}…` : firstLine,
      // A post with no author named is the Page's own: Facebook names the author of a visitor's post.
      author: this.author(ctx, page, post.from ?? { id: page.id }),
      body,
      postedAt: iso(post.created_time),
      comments,
      ...(list.result.paging?.next ? { incomplete: true } : {})
    }
  }

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const api = await this.requireClient(ctx)
    const page = await this.page(ctx, api)
    const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: String(Math.max(1, Math.min(options.limit, FEED_LIMIT))) })
    if (!feed.ok) throw unreadable(feed)
    const discussions: RemoteDiscussion[] = []
    for (const post of feed.result.data ?? []) discussions.push(await this.discussion(ctx, api, page, post))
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
    return this.discussion(ctx, api, page, post.result)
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
    const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)
    const found: Record<string, PostNumbers> = {}
    // Views come from the Page's insights, which Facebook gives only with the permission read_insights and to a Page with enough followers.
    // Refused once, they are not asked for again in this reading: the other two numbers do not depend on them.
    let viewsGiven = true
    for (const post of posts) {
      const id = parseExternalId(post.externalId)
      if (!id) continue
      const counts = await api.get<GraphCounts>(id, { fields: 'reactions.summary(total_count).limit(0),comments.filter(stream).summary(total_count).limit(0)' })
      if (!counts.ok) {
        if (counts.code === TOKEN_REFUSED) throw unreadable(counts)
        continue
      }
      let views: number | null = null
      if (viewsGiven) {
        const insights = await api.get<GraphInsights>(`${id}/insights`, { metric: VIEWS_METRIC })
        if (insights.ok) views = whole((insights.result.data ?? []).find((entry) => entry.name === VIEWS_METRIC)?.values?.[0]?.value)
        else if (insights.code === TOKEN_REFUSED) throw unreadable(insights)
        else viewsGiven = false
      }
      found[post.externalId] = { likes: whole(counts.result.reactions?.summary?.total_count), comments: whole(counts.result.comments?.summary?.total_count), views }
    }
    return found
  }

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    const api = await this.client(ctx)
    if (!api) return failed('No Page access token is saved for this account. Nothing was sent.')
    const words = wordsWithLink(request)
    try {
      return request.kind === 'reply' ? await this.reply(api, request, words) : await this.post(ctx, api, await this.page(ctx, api), request, words)
    } catch (error) {
      // Only the request that publishes can leave a doubt, and it is asked through `lastStep`: anything that fails here failed before it.
      if (error instanceof HttpNoAnswerError) return failed(`Facebook did not answer (${error.message}) before anything was published. Nothing was sent.`)
      return failed(error instanceof Error ? error.message : String(error))
    }
  }

  /**
   * The request that publishes, or that gives the post to Facebook's schedule (`kept`), with the post's place (`plan`) when it has one. No answer
   * to it, or an error of Facebook's own side, leaves it unknown whether Facebook made it.
   */
  private async lastStep(api: GraphApi, send: (place: Record<string, string>) => Promise<GraphAnswer<{ id?: string; post_id?: string }>>, kept = false, plan: PlacePlan | null = null): Promise<PublishOutcome> {
    const { sent, location } = await withPlace(send, plan)
    return located(await this.answered(api, sent, kept), location)
  }

  private async answered(api: GraphApi, sent: Sent<{ id?: string; post_id?: string }>, kept: boolean): Promise<PublishOutcome> {
    if ('lost' in sent) return { status: 'unknown', error: `Facebook did not answer (${sent.lost}), so it is not known whether it was published.` }
    const answer = sent.answer
    if (!answer.ok) {
      if (answer.status >= 500 || ON_THEIR_SIDE.includes(answer.code)) return { status: 'unknown', error: `Facebook answered with an error of its own (${answer.message}), so it is not known whether it was published.` }
      return failed(`${refusal(answer)} Nothing was sent.`)
    }
    const id = answer.result.post_id ?? answer.result.id
    if (!id) return { status: 'unknown', error: 'Facebook accepted it and returned no id, so it is not known whether it was published.' }
    if (kept) return { status: 'scheduled', externalId: externalIdOf(id) }
    return { status: 'confirmed', url: await this.addressOf(api, id), externalId: externalIdOf(id) }
  }

  /** The address Facebook gives the post or the comment; its plain address by id when Facebook does not say. */
  private async addressOf(api: GraphApi, id: string): Promise<string> {
    try {
      const made = await api.get<{ permalink_url?: string }>(id, { fields: 'permalink_url' })
      // Facebook writes the address of a video from the site's root.
      if (made.ok && made.result.permalink_url) return made.result.permalink_url.startsWith('/') ? `https://www.facebook.com${made.result.permalink_url}` : made.result.permalink_url
    } catch (error) {
      // Published all the same: the address by id opens it.
      noteProblem('facebook', 'The address of a published post could not be read', error)
    }
    return `https://www.facebook.com/${id}`
  }

  private async post(ctx: ConnectorContext, api: GraphApi, page: GraphPage, request: PublishRequest, words: string): Promise<PublishOutcome> {
    const files = request.attachments
    const video = files.find((file) => isVideoMime(file.mime))
    const part = (file: (typeof files)[number]): HttpFile => ({ path: file.path, name: file.name, mime: file.mime })
    // A post for Facebook's own schedule is made unpublished, with its time in seconds; Facebook publishes it then by itself.
    const kept = request.publishAt !== undefined
    const later: Record<string, string> = kept ? { published: 'false', scheduled_publish_time: String(Math.floor(Date.parse(request.publishAt as string) / 1000)) } : {}
    if ((video || request.videoAs === 'reel') && kept) return failed('A post with a video is not given to Facebook\'s own schedule. Nothing was sent.')
    // The post's place (DEC-004) goes on the request that publishes: the post itself, the one photo, the Reel's last step.
    const plan = placePlan(request)
    if (request.videoAs === 'reel') {
      const notReel = reelProblem(files)
      if (notReel || !video) return failed(`${notReel ?? 'A Reel is one video.'} Nothing was sent.`)
      return this.reel(ctx, api, page, video, words, request.videoCover?.picture ?? null, plan)
    }
    if (video && files.length > 1) return failed('A post to a Page through its API holds photos or one video, not both and not two videos. Nothing was sent.')
    if (files.length === 0 && !words) return failed('The post is empty. Nothing was sent.')
    // The cover the owner chose goes with the video as its picture (`thumb`); with none, Facebook chooses a frame itself. A video goes without a place.
    if (video) {
      const sent = await this.video(ctx, api, page, request, { source: part(video), ...(request.videoCover ? { thumb: part(request.videoCover.picture) } : {}), ...(words ? { description: words } : {}) })
      return located(sent, asSent(placePlan(request, VIDEO_TAKES_NO_PLACE)))
    }
    if (files.length === 0) return this.lastStep(api, (place) => api.post(`${page.id}/feed`, { message: words, ...(request.link ? { link: request.link } : {}), ...later, ...place }), kept, plan)
    if (files.length === 1 && !kept) return this.lastStep(api, (place) => api.post(`${page.id}/photos`, { source: part(files[0] as (typeof files)[number]), ...(words ? { caption: words } : {}), ...place }), false, plan)
    // Several photos, or any photo of a kept post: each is uploaded unpublished, then one post names them all. A photo that fails leaves nothing published.
    const form: Record<string, string> = { ...(words ? { message: words } : {}), ...later }
    for (const [index, file] of files.entries()) {
      // A photo of a post that goes out later is marked so that Facebook keeps it until then.
      const photo = await api.post<{ id?: string }>(`${page.id}/photos`, { source: part(file), published: 'false', ...(kept ? { temporary: 'true' } : {}) })
      if (!photo.ok) return failed(`${refusal(photo)} Nothing was published.`)
      if (!photo.result.id) return failed('Facebook took a photo and returned no id for it. Nothing was published.')
      form[`attached_media[${index}]`] = JSON.stringify({ media_fbid: photo.result.id })
    }
    if (kept) form.unpublished_content_type = 'SCHEDULED'
    return this.lastStep(api, (place) => api.post(`${page.id}/feed`, { ...form, ...place }), kept, plan)
  }

  /**
   * One video with the post's words, in one request. Facebook answers with the number of the video, not of the post: it makes the post once it
   * has processed the video, and none of its pages says how the one number leads to the other. So the post is looked for where the application
   * looks for any post whose answer was lost: among the Page's posts, by its words and its time. A post that
   * has not appeared within three minutes is left as "not known", and is looked for again like every such send.
   */
  private async video(ctx: ConnectorContext, api: GraphApi, page: GraphPage, request: PublishRequest, form: Record<string, string | HttpFile>): Promise<PublishOutcome> {
    const attempt: PublishRequest = { ...request, attemptedAt: request.attemptedAt ?? ctx.clock.now().toISOString() }
    let answer: GraphAnswer<{ id?: string }>
    try {
      answer = await api.post<{ id?: string }>(`${page.id}/videos`, form, VIDEO_TIMEOUT_MS)
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return { status: 'unknown', error: `Facebook did not answer (${error.message}), so it is not known whether it took the video.` }
      throw error
    }
    if (!answer.ok) {
      if (answer.status >= 500 || ON_THEIR_SIDE.includes(answer.code)) return { status: 'unknown', error: `Facebook answered with an error of its own (${answer.message}), so it is not known whether it took the video.` }
      return failed(`${refusal(answer)} Nothing was sent.`)
    }
    if (!answer.result.id) return { status: 'unknown', error: 'Facebook accepted the video and returned no id, so it is not known whether it will be published.' }
    for (let look = 0; look < VIDEO_LOOKS; look += 1) {
      await ctx.pause(VIDEO_LOOK_MS)
      try {
        const made = await this.findPublished(ctx, attempt)
        if (made) return { status: 'confirmed', url: made.url, externalId: made.externalId }
      } catch (error) {
        // A look that failed is followed by the next one: the video is with Facebook either way.
        noteProblem('facebook', 'A look at the video failed and is repeated', error)
      }
    }
    return { status: 'unknown', error: 'Facebook took the video, and the post is not on the Page yet: it publishes a video once it has processed it. The application looks for it again; you can also look at the Page and say whether it is there.' }
  }

  /**
   * One video as a Reel, by Facebook's guide "Reels Publishing API": the upload is started on the Page, the file goes whole to Facebook's upload
   * host under the number Facebook gave, and the last request tells Facebook to publish it with the post's words as its description. Facebook
   * publishes a Reel once it has processed it, so its state is asked until it is published or Facebook names what is wrong with the video.
   * Whatever stops before the last request publishes nothing. The post's place goes with the last request, as the guide's "Tag a location" says.
   */
  private async reel(
    ctx: ConnectorContext,
    api: GraphApi,
    page: GraphPage,
    video: { name: string; path: string; mime: string },
    words: string,
    cover: { name: string; path: string; mime: string } | null,
    plan: PlacePlan | null
  ): Promise<PublishOutcome> {
    let bytes: number
    try {
      bytes = statSync(video.path).size
    } catch {
      return failed(`The video “${video.name}” could not be read from this Mac. Nothing was sent.`)
    }
    if (bytes === 0) return failed(`The video “${video.name}” is empty. Nothing was sent.`)
    let videoId: string
    try {
      const started = await api.post<{ video_id?: string }>(`${page.id}/video_reels`, { upload_phase: 'start' })
      if (!started.ok) return failed(`${refusal(started)} Nothing was sent.`)
      if (!started.result.video_id || !/^\d+$/.test(started.result.video_id)) return failed('Facebook started the upload of the Reel and returned no number for it. Nothing was sent.')
      videoId = started.result.video_id
      const sent = await api.uploadReel(videoId, { path: video.path, name: video.name, mime: video.mime }, bytes, VIDEO_TIMEOUT_MS)
      if (!sent.ok) return failed(`${refusal(sent)} The video “${video.name}” was not taken. Nothing was sent.`)
      if (sent.result.success !== true) return failed(`Facebook did not say it took the video “${video.name}”. Nothing was sent.`)
    } catch (error) {
      if (error instanceof HttpNoAnswerError) return failed(`No answer came from Facebook (${error.message}) before the Reel was published. Nothing was sent.`)
      throw error
    }
    const { sent, location } = await withPlace(
      (place) => api.post<{ success?: boolean }>(`${page.id}/video_reels`, { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', ...(words ? { description: words } : {}), ...place }),
      plan
    )
    if ('lost' in sent) return located({ status: 'unknown', error: `Facebook did not answer (${sent.lost}), so it is not known whether the Reel is published.` }, location)
    const done = sent.answer
    if (!done.ok) {
      if (done.status >= 500 || ON_THEIR_SIDE.includes(done.code)) return located({ status: 'unknown', error: `Facebook answered with an error of its own (${done.message}), so it is not known whether the Reel is published.` }, location)
      return failed(`${refusal(done)} Nothing was sent.`)
    }
    if (done.result.success === false) return failed('Facebook did not accept the Reel for publishing. Nothing was sent.')
    for (let look = 0; look < REEL_LOOKS; look += 1) {
      await ctx.pause(VIDEO_LOOK_MS)
      try {
        const state = await api.get<GraphVideoStatus>(videoId, { fields: 'status' })
        if (!state.ok) continue
        const status = state.result.status
        const publishing = status?.publishing_phase
        const wrong = [status?.processing_phase, publishing, status?.uploading_phase].map((phase) => phase?.error?.message ?? phase?.errors?.[0]?.message).find((message) => typeof message === 'string' && message !== '')
        const failedPhase = [status?.processing_phase, publishing, status?.uploading_phase].some((phase) => phase?.status === 'error')
        if (wrong || failedPhase || publishing?.publish_status === 'error' || status?.video_status === 'error') {
          const detail = wrong ?? 'it gave no reason'
          const end = /[.!?]$/.test(detail) ? '' : '.'
          return failed(`Facebook did not publish the Reel: ${detail}${end} Nothing was published.`)
        }
        if (publishing?.publish_status === 'published' || ((publishing?.status === 'complete' || publishing?.status === 'completed') && publishing.publish_status !== 'draft')) {
          await this.coverOfReel(api, videoId, cover)
          return located({ status: 'confirmed', url: await this.addressOf(api, videoId), externalId: externalIdOf(videoId) }, location)
        }
      } catch (error) {
        // A look that failed is followed by the next one: the video is with Facebook either way.
        noteProblem('facebook', 'A look at the video failed and is repeated', error)
      }
    }
    return located(
      { status: 'unknown', error: 'Facebook took the Reel and has not published it yet: it publishes a Reel once it has processed it. The application looks for it again; you can also look at the Page and say whether it is there.' },
      location
    )
  }

  /**
   * The cover of a Reel: its publishing takes none, so the owner's frame is added to the video's pictures as the preferred one once the Reel is
   * out (the `thumbnails` edge of the video). A Reel is out whether or not Facebook takes the picture: a refusal changes nothing of the send.
   */
  private async coverOfReel(api: GraphApi, videoId: string, cover: { name: string; path: string; mime: string } | null): Promise<void> {
    if (!cover) return
    try {
      await api.post(`${videoId}/thumbnails`, { source: { path: cover.path, name: cover.name, mime: cover.mime }, is_preferred: 'true' })
    } catch (error) {
      // The Reel is published; without the picture Facebook keeps the frame it chose itself.
      noteProblem('facebook', 'The Reel was published without the chosen cover', error)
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
    const list = await api.get<GraphList<GraphPost>>(`${page.id}/scheduled_posts`, { fields: 'id,message,scheduled_publish_time', limit: '100' })
    if (!list.ok) throw unreadable(list)
    const at = Math.floor(Date.parse(request.publishAt ?? '') / 1000)
    const seconds = (time: number | string | undefined): number => (typeof time === 'number' ? time : Math.floor(Date.parse(iso(time) ?? '') / 1000))
    const words = wordsWithLink(request)
    const hit = (list.result.data ?? []).find((post) => seconds(post.scheduled_publish_time) === at && sameText(post.message ?? '', words))
    return hit ? externalIdOf(hit.id) : null
  }

  private async reply(api: GraphApi, request: PublishRequest, words: string): Promise<PublishOutcome> {
    if (request.videoAs === 'reel') return failed('A reply is not a Reel: only a post is. Nothing was sent.')
    if (request.attachments.length > 0) return failed('A reply through the Page\'s API carries words only. Take the picture off, or answer on Facebook yourself. Nothing was sent.')
    if (!words) return failed('The reply is empty. Nothing was sent.')
    const parent = parseExternalId(request.parentExternalId)
    if (!parent) return failed('The comment or the post this reply answers was not read through the Page\'s API, so it cannot be answered there. Nothing was sent.')
    // A reply never carries a place, whatever the request says.
    return this.lastStep(api, () => api.post(`${parent}/comments`, { message: words }))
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
    const floor = earliestCreation(request)
    const words = wordsWithLink(request)
    const made = (item: { message?: string; created_time?: string; from?: GraphFrom }): boolean =>
      (item.from === undefined || item.from.id === page.id) && sameText(item.message ?? '', words) && Date.parse(iso(item.created_time) ?? '') >= floor
    if (request.kind === 'post' && request.videoAs === 'reel') {
      // A Reel is looked for among the Page's Reels (the guide's "Get a List of Reels"): by its description and its time, which Facebook writes in seconds.
      const reels = await api.get<GraphList<{ id: string; description?: string; updated_time?: string | number; created_time?: string | number }>>(`${page.id}/video_reels`)
      if (!reels.ok) throw unreadable(reels)
      const at = (time: string | number | undefined): number => (/^\d+$/.test(String(time ?? '')) ? Number(time) * 1000 : Date.parse(iso(String(time ?? '')) ?? ''))
      const hit = (reels.result.data ?? []).find((item) => sameText(item.description ?? '', words) && at(item.updated_time ?? item.created_time) >= floor)
      return hit ? { url: await this.addressOf(api, hit.id), externalId: externalIdOf(hit.id) } : null
    }
    if (request.kind === 'post') {
      const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: String(FEED_LIMIT) })
      if (!feed.ok) throw unreadable(feed)
      const hit = (feed.result.data ?? []).find(made)
      return hit ? { url: hit.permalink_url ?? `https://www.facebook.com/${hit.id}`, externalId: externalIdOf(hit.id) } : null
    }
    const parent = parseExternalId(request.parentExternalId)
    if (!parent) throw new Error('The comment this reply answers was not read through the Page\'s API, so the reply cannot be looked for. Look at Facebook and say whether it is there.')
    const list = await api.get<GraphList<GraphComment>>(`${parent}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', order: 'reverse_chronological', limit: String(COMMENTS_LIMIT) })
    if (!list.ok) throw unreadable(list)
    const hit = (list.result.data ?? []).find(made)
    return hit ? { url: hit.permalink_url ?? `https://www.facebook.com/${hit.id}`, externalId: externalIdOf(hit.id) } : null
  }
}

/** What a Page's API has no place for: said, not left out, so the channel's card shows it. */
function notOffered(cap: (key: CapabilityKey, status: CapabilityStatus, detail: string) => Capability): Capability[] {
  return [cap('membership', 'unavailable', 'A Page is not joined: the token is its own.'), cap('read_inbox', 'unavailable', 'Comments arrive as comments of the Page\'s posts.')]
}
