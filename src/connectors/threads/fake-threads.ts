// A Threads API that lives in a test: one profile with its posts and their replies, the tokens that speak for it, and the app's secret.
import type { HttpPort, HttpRequest, HttpResponse } from '../../core/ports'
import { HttpNoAnswerError } from '../../core/net/http'

export const FAKE_LONG_TOKEN = 'THfakeLongTokenForTests0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJ'
export const FAKE_SHORT_TOKEN = 'THfakeShortTokenForTests0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHI'
export const FAKE_APP_SECRET = 'fake-threads-app-secret-0123456789'
export const PROFILE_ID = '17841400000000001'

const HOUR = 3_600_000
const DAY = 24 * HOUR

interface FakeMedia {
  id: string
  text: string
  created: number
  username: string | null
  own: boolean
  /** Null for a post of the profile; the post or the reply it answers otherwise. */
  repliedTo: string | null
  rootId: string | null
  topic: string | null
  likes: number
  views: number
  repost: boolean
  /** The addresses of the pictures and videos of the post, in their order, as Threads read them. */
  files: { kind: 'IMAGE' | 'VIDEO'; url: string }[]
  /** A reply the profile hid from other readers. */
  hidden?: boolean
}

interface FakeContainer {
  id: string
  form: Record<string, string>
  status: string
}

type Params = Record<string, string>

/** A time the way Threads writes it. */
const timeOf = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+0000')

const fieldsOf = (params: Params): string[] => (params.fields ?? 'id').split(',')

const childrenOf = (form: Params): string[] => (form.children ?? '').split(',').filter(Boolean)

/** The files a container holds, in their order; those of a carousel are in the containers it names. */
function filesOf({ form }: FakeContainer, containers: FakeContainer[]): FakeMedia['files'] {
  switch (form.media_type) {
    case 'IMAGE':
      return [{ kind: 'IMAGE', url: form.image_url as string }]
    case 'VIDEO':
      return [{ kind: 'VIDEO', url: form.video_url as string }]
    case 'CAROUSEL':
      return childrenOf(form).flatMap((id) => filesOf(containers.find((c) => c.id === id) as FakeContainer, containers))
    default:
      return []
  }
}

function problemOfFile(parameter: 'image_url' | 'video_url', form: Params, reads: (url: string) => boolean): string | null {
  const url = form[parameter]
  if (!url) return `The parameter ${parameter} is required`
  return reads(url) ? null : 'The media could not be fetched from this URI'
}

function problemOfCarousel(children: string[], containers: FakeContainer[]): string | null {
  if (children.length < 2 || children.length > 20) return 'A carousel takes 2 to 20 children'
  const allItems = children.every((id) => containers.find((c) => c.id === id)?.form.is_carousel_item === 'true')
  return allItems ? null : 'A child is not a carousel item'
}

export class FakeThreads implements HttpPort {
  profile = { id: PROFILE_ID, username: 'natalmystic', name: 'Natal Mystic' }
  /** Every token Threads knows: when it was made and when it ends. */
  readonly tokens = new Map<string, { issuedAt: number; expiresAt: number }>()
  /** The next request that makes something fails this way, once: an error answer, or no answer at all after Threads acted. */
  failNext: { status?: number; code: number; message: string } | 'lost' | null = null
  /** False makes Threads refuse to say anything about a token. */
  tellsTokenFacts = true
  /** What a new container says of itself the first times it is asked. */
  containerStates: string[] = []
  /** What a container still being prepared says of itself besides its state (Threads' `error_message`), when anything. */
  containerMessage: string | null = null
  /** Whether Threads can read a file from this address at the moment it is given: an address nobody serves is refused, as the real one's fetch would fail. */
  reads: (url: string) => boolean = () => true
  followers = 120
  quotaUsage = 3
  quotaTotal = 250
  replyQuotaUsage = 1
  replyQuotaTotal = 1000
  readonly calls: { method: string; path: string; params: Record<string, string> }[] = []
  readonly media: FakeMedia[] = []
  readonly containers: FakeContainer[] = []
  private next = 9000
  private minted = 0
  nowMs = Date.parse('2026-12-01T10:00:00.000Z')

  constructor() {
    this.tokens.set(FAKE_LONG_TOKEN, { issuedAt: this.nowMs - 2 * DAY, expiresAt: this.nowMs + 58 * DAY })
    this.tokens.set(FAKE_SHORT_TOKEN, { issuedAt: this.nowMs, expiresAt: this.nowMs + HOUR })
  }

  /** Moves Threads' clock, and the two prepared tokens with it. */
  startAt(ms: number): void {
    this.nowMs = ms
    this.tokens.set(FAKE_LONG_TOKEN, { issuedAt: ms - 2 * DAY, expiresAt: ms + 58 * DAY })
    this.tokens.set(FAKE_SHORT_TOKEN, { issuedAt: ms, expiresAt: ms + HOUR })
  }

  private add(text: string, extra: Partial<FakeMedia> = {}): FakeMedia {
    const item: FakeMedia = { id: String(this.next++), text, created: this.nowMs, username: this.profile.username, own: true, repliedTo: null, rootId: null, topic: null, likes: 0, views: 0, repost: false, files: [], ...extra }
    this.media.unshift(item)
    return item
  }

  /** The owner writes a post on Threads by hand. */
  ownerPosts(text: string): FakeMedia {
    return this.add(text)
  }

  /** The profile reposts somebody else's post. */
  reposts(text: string): FakeMedia {
    return this.add(text, { repost: true, username: 'someoneelse', own: false })
  }

  /** Somebody answers a post or a reply. A private profile has no name Threads would give. */
  reply(toId: string, text: string, username: string | null): FakeMedia {
    const parent = this.media.find((m) => m.id === toId)
    return this.add(text, { username, own: false, repliedTo: toId, rootId: parent?.rootId ?? toId })
  }

  get posts(): FakeMedia[] {
    return this.media.filter((m) => m.repliedTo === null)
  }

  private json(item: FakeMedia, fields: string[]): Record<string, unknown> {
    const whole: Record<string, unknown> = {
      id: item.id,
      text: item.text,
      timestamp: timeOf(item.created),
      media_type: item.repost ? 'REPOST_FACADE' : 'TEXT_POST',
      has_replies: this.media.some((m) => m.repliedTo === item.id),
      is_reply_owned_by_me: item.own && item.repliedTo !== null,
      hide_status: item.hidden ? 'HIDDEN' : 'NOT_HUSHED',
      ...(item.username ? { username: item.username, permalink: `https://www.threads.com/@${item.username}/post/p${item.id}` } : {}),
      ...(item.repliedTo ? { replied_to: { id: item.repliedTo }, root_post: { id: item.rootId } } : {}),
      ...(item.topic ? { topic_tag: item.topic } : {})
    }
    return Object.fromEntries(Object.entries(whole).filter(([name]) => name === 'id' || fields.includes(name)))
  }

  private ok(body: unknown): HttpResponse {
    return { status: 200, headers: {}, text: JSON.stringify(body) }
  }

  private error(status: number, code: number, message: string): HttpResponse {
    return { status, headers: {}, text: JSON.stringify({ error: { message, type: 'OAuthException', code } }) }
  }

  private alive(token: string | undefined): boolean {
    const known = token ? this.tokens.get(token) : undefined
    return known !== undefined && known.expiresAt > this.nowMs
  }

  private mint(days: number): string {
    this.minted += 1
    const token = `THfakeMintedToken${String(this.minted).padStart(3, '0')}ForTests0123456789abcdefghijklmnopqrstuvwxyzAB`
    this.tokens.set(token, { issuedAt: this.nowMs, expiresAt: this.nowMs + days * DAY })
    return token
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url)
    if (url.host !== 'graph.threads.com') throw new Error(`Not a Threads API address: ${url.origin}${url.pathname}`)
    const params: Params = Object.fromEntries(url.searchParams)
    for (const [name, value] of Object.entries(req.form ?? {})) if (typeof value === 'string') params[name] = value
    const token = params.access_token
    delete params.access_token
    const versioned = /^\/v1\.0\/(.+)$/.exec(url.pathname)
    const path = versioned ? (versioned[1] as string) : url.pathname.slice(1)
    this.calls.push({ method: req.method, path, params: { ...params, ...(params.client_secret ? { client_secret: '[secret]' } : {}) } })
    const answer = versioned ? this.answer(req.method, path, params, token) : this.tokenCall(path, params, token)
    if (!answer) throw new Error(`The fake Threads has no ${req.method} ${path}`)
    return answer
  }

  /** The token calls have no version in their address. Null for a call Threads does not have, here and below. */
  private tokenCall(path: string, params: Params, token: string | undefined): HttpResponse | null {
    if (path === 'access_token' && params.grant_type === 'th_exchange_token') return this.exchange(params, token)
    if (path === 'refresh_access_token' && params.grant_type === 'th_refresh_token') return this.refresh(token)
    return null
  }

  private exchange(params: Params, token: string | undefined): HttpResponse {
    if (params.client_secret !== FAKE_APP_SECRET) return { status: 400, headers: {}, text: JSON.stringify({ error_type: 'OAuthException', code: 400, error_message: 'Invalid client secret' }) }
    if (!this.alive(token)) return this.error(400, 190, 'Session has expired')
    return this.ok({ access_token: this.mint(60), token_type: 'bearer', expires_in: 60 * 86_400 })
  }

  private refresh(token: string | undefined): HttpResponse {
    const known = token ? this.tokens.get(token) : undefined
    if (!known || known.expiresAt <= this.nowMs) return this.error(400, 190, 'Session has expired')
    if (this.nowMs - known.issuedAt < DAY) return this.error(400, 100, 'The token is less than 24 hours old')
    // Threads' pages do not say whether the renewed token is another word: here it is.
    this.tokens.delete(token as string)
    return this.ok({ access_token: this.mint(60), token_type: 'bearer', expires_in: 60 * 86_400 })
  }

  private answer(method: string, path: string, params: Params, token: string | undefined): HttpResponse | null {
    if (!this.alive(token)) return this.error(400, 190, 'Error validating access token: Session has expired')
    const [first, second] = path.split('/') as [string, string | undefined]
    if (method === 'GET') return path === 'debug_token' ? this.tokenFacts(params) : this.read(first, second, params)
    if (method === 'POST') return this.make(first, second, params)
    return null
  }

  private tokenFacts(params: Params): HttpResponse {
    if (!this.tellsTokenFacts) return this.error(400, 100, 'Unsupported get request')
    const known = this.tokens.get(params.input_token ?? '')
    if (!known) return this.ok({ data: { is_valid: false } })
    return this.ok({ data: { type: 'USER', is_valid: known.expiresAt > this.nowMs, issued_at: Math.floor(known.issuedAt / 1000), expires_at: Math.floor(known.expiresAt / 1000), scopes: ['threads_basic'], user_id: this.profile.id } })
  }

  private mine(id: string): boolean {
    return id === 'me' || id === this.profile.id
  }

  private list(items: FakeMedia[], params: Params, limit = 100): HttpResponse {
    return this.ok({ data: items.slice(0, limit).map((m) => this.json(m, fieldsOf(params))), paging: { cursors: { before: 'b', after: 'a' } } })
  }

  private read(id: string, part: string | undefined, params: Params): HttpResponse | null {
    const ofProfile = this.mine(id) ? this.readProfile(part, params) : null
    if (ofProfile) return ofProfile
    const container = this.containers.find((c) => c.id === id)
    if (container && part === undefined) return this.containerState(container)
    const item = this.media.find((m) => m.id === id)
    if (!item) return this.error(400, 100, `Unsupported get request. Object with ID '${id}' does not exist`)
    return this.readMedia(item, part, params)
  }

  private readProfile(part: string | undefined, params: Params): HttpResponse | null {
    const limit = Number(params.limit ?? '25')
    switch (part) {
      case undefined:
        return this.ok(Object.fromEntries(Object.entries(this.profile).filter(([name]) => name === 'id' || fieldsOf(params).includes(name))))
      case 'threads':
        return this.list(this.posts, params, limit)
      case 'replies':
        return this.list(this.media.filter((m) => m.own && m.repliedTo !== null), params, limit)
      case 'threads_insights':
        return this.followersCount()
      case 'threads_publishing_limit':
        return this.publishingLimit()
      default:
        return null
    }
  }

  private followersCount(): HttpResponse {
    return this.ok({ data: [{ name: 'followers_count', period: 'day', total_value: { value: this.followers } }] })
  }

  private publishingLimit(): HttpResponse {
    const allowance = {
      quota_usage: this.quotaUsage,
      config: { quota_total: this.quotaTotal, quota_duration: 86_400 },
      reply_quota_usage: this.replyQuotaUsage,
      reply_config: { quota_total: this.replyQuotaTotal, quota_duration: 86_400 }
    }
    return this.ok({ data: [allowance] })
  }

  private containerState(container: FakeContainer): HttpResponse {
    const said = this.containerStates.shift() ?? container.status
    const message = said === 'ERROR' ? 'UNKNOWN' : said === 'IN_PROGRESS' ? this.containerMessage : null
    return this.ok({ id: container.id, status: said, ...(message ? { error_message: message } : {}) })
  }

  private readMedia(item: FakeMedia, part: string | undefined, params: Params): HttpResponse | null {
    if (part === undefined) return this.ok(this.json(item, fieldsOf(params)))
    if (part === 'conversation') {
      const under = this.media.filter((m) => m.rootId === item.id).sort((a, b) => a.created - b.created || Number(a.id) - Number(b.id))
      return this.list(params.reverse === 'false' ? under : under.reverse(), params)
    }
    if (part === 'insights') return this.insightsOf(item, (params.metric ?? '').split(','))
    return null
  }

  private insightsOf(item: FakeMedia, metrics: string[]): HttpResponse {
    const replies = this.media.filter((m) => m.repliedTo === item.id).length
    const numbers: Record<string, number> = { views: item.views, likes: item.likes, replies }
    return this.ok({ data: metrics.filter((name) => name in numbers).map((name) => ({ name, period: 'lifetime', values: [{ value: numbers[name] }] })) })
  }

  private make(id: string, part: string | undefined, params: Params): HttpResponse | null {
    if (part === 'manage_reply') return this.manageReply(id, params)
    if (!this.mine(id)) return null
    if (part === 'threads') return this.makeContainer(params)
    if (part === 'threads_publish') return this.publishContainer(params)
    return null
  }

  private makeContainer(params: Params): HttpResponse {
    if (this.failNext && this.failNext !== 'lost' && this.failNext.status === undefined) {
      const failure = this.failNext
      this.failNext = null
      return this.error(400, failure.code, failure.message)
    }
    const problem = this.problemOf(params)
    if (problem) return this.error(400, 100, problem)
    if (params.reply_to_id && !this.media.some((m) => m.id === params.reply_to_id)) return this.error(400, 100, 'The post to reply to does not exist')
    const container: FakeContainer = { id: String(this.next++), form: params, status: 'FINISHED' }
    this.containers.push(container)
    return this.ok({ id: container.id })
  }

  /** What Threads has against the words or the files of a new container; null when it takes them. */
  private problemOf(form: Params): string | null {
    switch (form.media_type) {
      case 'TEXT':
        return form.text ? null : 'The parameter text is required'
      case 'IMAGE':
        return problemOfFile('image_url', form, this.reads)
      case 'VIDEO':
        return problemOfFile('video_url', form, this.reads)
      case 'CAROUSEL':
        return problemOfCarousel(childrenOf(form), this.containers)
      default:
        return 'The parameter media_type is required'
    }
  }

  /** The failure set for this request, taken once. */
  private takeFailure(): FakeThreads['failNext'] {
    const failure = this.failNext
    this.failNext = null
    return failure
  }

  private manageReply(id: string, params: Params): HttpResponse {
    const reply = this.media.find((m) => m.id === id)
    if (!reply) return this.error(400, 100, 'The reply does not exist')
    // Only a reply to one of the profile's own posts, and only one that answers the post itself.
    const root = this.media.find((m) => m.id === reply.rootId)
    if (!root?.own || reply.repliedTo !== reply.rootId) return this.error(400, 100, 'Only a top-level reply to your own post can be hidden')
    if (params.hide !== 'true' && params.hide !== 'false') return this.error(400, 100, 'The parameter hide is required')
    const failure = this.takeFailure()
    if (failure && failure !== 'lost') return this.error(failure.status ?? 400, failure.code, failure.message)
    reply.hidden = params.hide === 'true'
    return this.ok({ success: true })
  }

  private publishContainer(params: Params): HttpResponse {
    const container = this.containers.find((c) => c.id === params.creation_id)
    if (!container) return this.error(400, 100, 'The container does not exist')
    const failure = this.takeFailure()
    if (failure && failure !== 'lost') return this.error(failure.status ?? 400, failure.code, failure.message)
    if (container.form.is_carousel_item === 'true') return this.error(400, 100, 'A carousel item is not published by itself')
    const made = this.add(container.form.text ?? '', { files: filesOf(container, this.containers), ...this.placeOf(container.form) })
    container.status = 'PUBLISHED'
    if (failure === 'lost') throw new HttpNoAnswerError('the connection was lost')
    return this.ok({ id: made.id })
  }

  /** Where a published container stands: under what it answers, or among the posts under its topic. */
  private placeOf(form: Params): Partial<FakeMedia> {
    const parent = form.reply_to_id ? this.media.find((m) => m.id === form.reply_to_id) : undefined
    return parent ? { repliedTo: parent.id, rootId: parent.rootId ?? parent.id } : { topic: form.topic_tag ?? null }
  }
}
