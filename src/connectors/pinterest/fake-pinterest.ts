// A Pinterest that lives in a test: one business account that owns one developer app, its boards and its pins, in the shapes of
// Pinterest's API v5 (the client-credentials token, the account, boards, pins, a pin's analytics).
import { HttpNoAnswerError } from '../../core/net/http'
import type { HttpFile, HttpPort, HttpRequest, HttpResponse } from '../../core/ports'

export const FAKE_PIN_APP_ID = '1234567'
export const FAKE_PIN_SECRET = 'fakePinterestAppSecretKey0123456789abcdef'

interface FakePicture {
  type: string
  bytes: number
}

interface PinMedia {
  /** The kind and the size of the picture that came with it: the pin's picture, or the cover of its video. */
  picture: FakePicture
  /** All pictures of a carousel pin (2–5 items), when sent via `multiple_image_base64`. */
  pictures?: FakePicture[]
  /** The name of the uploaded video file, for a video pin. */
  video?: string
}

interface FakePin extends PinMedia {
  id: string
  board_id: string
  title: string | null
  description: string | null
  link: string | null
  created_at: string
}

/** The picture, the pictures or the video of a new pin as they are sent. */
interface SentSource {
  source_type?: string
  content_type?: string
  data?: string
  media_id?: string
  cover_image_content_type?: string
  cover_image_data?: string
  index?: number
  items?: { content_type?: string; data?: string; title?: string; description?: string; link?: string }[]
}

interface SentPin {
  board_id?: string
  title?: string
  description?: string
  link?: string
  media_source?: SentSource
}

const UPLOAD_HOST = 'pinterest-media-upload.s3-accelerate.amazonaws.com'
/** The form fields Pinterest asks to send with an uploaded file. */
const UPLOAD_FIELDS = ['x-amz-date', 'x-amz-signature', 'x-amz-security-token', 'x-amz-algorithm', 'key', 'policy', 'x-amz-credential', 'Content-Type']

export class FakePinterest implements HttpPort {
  account = { id: '2783136121146311751', username: 'natalmystic', account_type: 'BUSINESS', business_name: 'Natal Mystic', follower_count: 10, monthly_views: 163 }
  boards = [
    { id: '549755885175', name: 'Natal Charts', privacy: 'PUBLIC' },
    { id: '549755885176', name: 'Moon & Stars!', privacy: 'PUBLIC' }
  ]
  /** The app's id and secret key Pinterest knows; changing the secret is what "the key was reset" looks like. */
  app = { id: FAKE_PIN_APP_ID, secret: FAKE_PIN_SECRET }
  /** False makes the token address refuse the way it does for an account without two-factor authentication. */
  twoFactor = true
  /** The user names of the people who follow the account. */
  followers: string[] = []
  /** How many boards one page of the list holds. */
  pageSize = 100
  /** The next request that creates a pin fails this way, once: an error answer, or no answer at all after Pinterest acted. */
  failNext: { status: number; code: number; message: string } | 'lost' | null = null
  /** False makes Pinterest answer a new pin with no id. */
  namesPins = true
  /** The numbers of each pin: of the asked days, and since it was made. */
  numbers: Record<string, { IMPRESSION?: number; TOTAL_COMMENTS?: number; TOTAL_REACTIONS?: number }> = {}
  now: () => Date = () => new Date()
  readonly tokens = new Set<string>()
  readonly calls: { method: string; path: string; body: unknown; auth: 'basic' | 'bearer' | null }[] = []
  readonly pins: FakePin[] = []
  /** The video uploads Pinterest was told about: the uploaded file's name, and how many more times its state is asked before it has succeeded. */
  readonly media = new Map<string, { file: string | null; looks: number }>()
  /** How many times a video's state reads "processing" before it has succeeded; `failsVideo` makes it fail instead. */
  videoLooks = 1
  failsVideo = false
  private next = 9000

  private json(status: number, body: unknown): HttpResponse {
    return { status, headers: {}, text: JSON.stringify(body) }
  }

  private error(status: number, code: number, message: string): HttpResponse {
    return this.json(status, { code, message })
  }

  /** Makes every token Pinterest gave stop working, as when it withdraws them. */
  withdrawTokens(): void {
    this.tokens.clear()
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url)
    if (url.host === UPLOAD_HOST) return this.takeUpload(req)
    if (!url.pathname.startsWith('/v5/')) return this.error(404, 1, 'Not found')
    const path = url.pathname.slice('/v5/'.length)
    const { basic, bearer } = authorizationOf(req)
    this.calls.push({ method: req.method, path: `${path}${url.search}`, body: shownBody(req), auth: basic ? 'basic' : bearer ? 'bearer' : null })

    if (req.method === 'POST' && path === 'oauth/token') return this.giveToken(req, basic)
    if (bearer === null || !this.tokens.has(bearer)) return this.error(401, 2, 'Authentication failed.')
    return this.answer(`${req.method} ${path}`, url.searchParams, req.json)
  }

  /** What Pinterest answers to a request with a token it knows. */
  private answer(asked: string, params: URLSearchParams, json: unknown): HttpResponse {
    switch (asked) {
      case 'GET user_account':
        return this.json(200, this.account)
      case 'GET boards':
        return this.listBoards(params)
      case 'GET user_account/followers':
        return this.listFollowers(params)
      case 'GET pins':
        return this.json(200, { items: this.pins, bookmark: null })
      case 'POST media':
        return this.registerVideo(json as { media_type?: string } | undefined)
      case 'POST pins':
        return this.createPin(json as SentPin)
    }
    const video = /^GET media\/(\d+)$/.exec(asked)
    if (video) return this.videoState(video[1] as string)
    const analytics = /^GET pins\/(\d+)\/analytics$/.exec(asked)
    return analytics ? this.pinNumbers(analytics[1] as string, params) : this.error(404, 1, 'Not found')
  }

  /** The storage Pinterest uploads to: no token, every field it was given, the file last. */
  private takeUpload(req: HttpRequest): HttpResponse {
    const form = req.form ?? {}
    const key = typeof form.key === 'string' ? form.key : ''
    const file = uploadedFile(form)
    this.calls.push({ method: req.method, path: 'upload', body: Object.keys(form), auth: req.headers?.authorization ? 'bearer' : null })
    const upload = this.media.get(key.split(':')[2] ?? '')
    if (req.method !== 'POST' || !upload || !file) return { status: 403, headers: {}, text: '<Error><Code>AccessDenied</Code></Error>' }
    upload.file = file.name
    return { status: 204, headers: {}, text: '' }
  }

  private giveToken(req: HttpRequest, basic: string | null): HttpResponse {
    const pair = basic ? Buffer.from(basic, 'base64').toString('utf8') : ''
    if (pair !== `${this.app.id}:${this.app.secret}`) return this.error(401, 2, 'Authentication failed.')
    if (req.urlencoded?.grant_type !== 'client_credentials' || !req.urlencoded.scope) return this.error(400, 1, 'Invalid request: grant_type')
    if (!this.twoFactor) return this.error(403, 29, 'Two-factor authentication is required for this grant type.')
    const token = `pinc_fakeTokenOfTheAppOwner_${this.next++}`
    this.tokens.add(token)
    return this.json(200, { access_token: token, response_type: 'client_credentials', token_type: 'bearer', expires_in: 2_592_000, scope: req.urlencoded.scope.replaceAll(',', ' ') })
  }

  private listBoards(params: URLSearchParams): HttpResponse {
    const from = Number(params.get('bookmark') ?? '0')
    const items = this.boards.slice(from, from + this.pageSize)
    return this.json(200, { items, bookmark: from + this.pageSize < this.boards.length ? String(from + this.pageSize) : null })
  }

  private listFollowers(params: URLSearchParams): HttpResponse {
    const from = Number(params.get('bookmark') ?? '0')
    const size = Math.min(250, Number(params.get('page_size') ?? '25'))
    const items = this.followers.slice(from, from + size).map((username) => ({ type: 'user', username }))
    return this.json(200, { items, bookmark: from + size < this.followers.length ? String(from + size) : null })
  }

  private registerVideo(sent: { media_type?: string } | undefined): HttpResponse {
    if (sent?.media_type !== 'video') return this.error(400, 1, 'Invalid request: media_type')
    const id = `52588${this.next++}`
    this.media.set(id, { file: null, looks: this.videoLooks })
    const fields = Object.fromEntries(UPLOAD_FIELDS.map((name) => [name, name === 'key' ? `uploads/17/4d/be/2:video:${id}:1` : name === 'Content-Type' ? 'multipart/form-data' : `fake-${name}`]))
    return this.json(201, { media_id: id, media_type: 'video', upload_url: `https://${UPLOAD_HOST}/`, upload_parameters: fields })
  }

  private videoState(id: string): HttpResponse {
    const media = this.media.get(id)
    if (!media) return this.error(404, 1, 'Media upload not found.')
    if (media.file === null) return this.json(200, { media_id: id, media_type: 'video', status: 'registered' })
    if (this.failsVideo) return this.json(200, { media_id: id, media_type: 'video', status: 'failed' })
    if (media.looks > 0) {
      media.looks -= 1
      return this.json(200, { media_id: id, media_type: 'video', status: 'processing' })
    }
    return this.json(200, { media_id: id, media_type: 'video', status: 'succeeded' })
  }

  private pinNumbers(id: string, params: URLSearchParams): HttpResponse {
    const pin = this.pins.find((p) => p.id === id)
    if (!pin) return this.error(404, 50, 'Pin not found.')
    if (!allowedDays(params, this.now().toISOString().slice(0, 10))) return this.error(400, 1, 'Invalid request: start_date or end_date')
    if (params.get('metric_types') !== 'IMPRESSION,TOTAL_COMMENTS,TOTAL_REACTIONS') return this.error(400, 1, 'Invalid request: metric_types')
    const { IMPRESSION = 0, TOTAL_COMMENTS = 0, TOTAL_REACTIONS = 0 } = this.numbers[pin.id] ?? {}
    const lifetime = params.get('pin_metrics') === 'true' ? { lifetime_metrics: { TOTAL_COMMENTS, TOTAL_REACTIONS } } : {}
    return this.json(200, { all: { daily_metrics: [], ...lifetime, summary_metrics: { IMPRESSION } } })
  }

  /** The error answer asked of the next pin, given once. */
  private fails(): HttpResponse | null {
    const fail = this.failNext
    if (!fail || fail === 'lost') return null
    this.failNext = null
    return this.error(fail.status, fail.code, fail.message)
  }

  private createPin(body: SentPin): HttpResponse {
    const refused = this.fails()
    if (refused) return refused
    const { board_id, title = null, description = null, link = null } = body
    if (!this.boards.some((board) => board.id === board_id)) return this.error(404, 40, 'Board not found.')
    const media = this.pinMedia(body.media_source)
    if ('wrong' in media) return this.error(400, 1, `Invalid request: ${media.wrong}`)
    if (tooLong(title, description)) return this.error(400, 1, 'Invalid request: title or description is too long')
    const pin: FakePin = {
      id: `81346${this.next++}`,
      board_id: board_id as string,
      title,
      description,
      link,
      created_at: this.now().toISOString(),
      ...media
    }
    this.pins.unshift(pin)
    if (this.failNext === 'lost') {
      this.failNext = null
      throw new HttpNoAnswerError('the connection failed')
    }
    return this.json(201, this.namesPins ? pin : {})
  }

  /** What a pin shows: one picture, 2–5 of a carousel, or an upload that has succeeded with its cover; otherwise what is wrong with it. */
  private pinMedia(sent: SentSource | undefined): PinMedia | { wrong: string } {
    if (sent?.source_type === 'multiple_image_base64') return carouselOf(sent)
    if (sent?.source_type === 'video_id') return this.videoMedia(sent)
    const picture = sent?.source_type === 'image_base64' ? pictureOf(sent.content_type, sent.data) : null
    return picture ? { picture } : { wrong: 'media_source' }
  }

  private videoMedia(sent: SentSource): PinMedia | { wrong: string } {
    const uploaded = this.media.get(sent.media_id ?? '')
    if (!uploaded || uploaded.file === null || uploaded.looks > 0 || this.failsVideo) return { wrong: 'the video is not ready' }
    const cover = pictureOf(sent.cover_image_content_type, sent.cover_image_data)
    return cover ? { picture: cover, video: uploaded.file } : { wrong: 'media_source' }
  }
}

/** The pair of an app or the token a request carries in its Authorization header. */
function authorizationOf(req: HttpRequest): { basic: string | null; bearer: string | null } {
  const said = Object.entries(req.headers ?? {}).findLast(([name]) => name.toLowerCase() === 'authorization')?.[1] ?? ''
  return { basic: /^Basic (.+)$/.exec(said)?.[1] ?? null, bearer: /^Bearer (.+)$/.exec(said)?.[1] ?? null }
}

/** The file of an upload form that holds every field Pinterest asked for and the file last; null when it does not. */
function uploadedFile(form: NonNullable<HttpRequest['form']>): HttpFile | null {
  const complete = UPLOAD_FIELDS.every((name) => typeof form[name] === 'string') && Object.keys(form).at(-1) === 'file'
  return complete && form.file && typeof form.file !== 'string' ? form.file : null
}

const tooLong = (title: string | null, description: string | null): boolean => [...(title ?? '')].length > 100 || [...(description ?? '')].length > 800

/** Whether Pinterest counts a pin's numbers for these days: at most 90 of them, none after today or more than 90 days back. */
function allowedDays(params: URLSearchParams, today: string): boolean {
  const start = params.get('start_date') ?? ''
  const end = params.get('end_date') ?? ''
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000
  return /^\d{4}-\d{2}-\d{2}$/.test(start) && !(end > today || days < 0 || days > 89 || (Date.parse(today) - Date.parse(start)) / 86_400_000 > 90)
}

/** The body of a request as the list of calls keeps it. A picture's bytes are not kept: only that one came. */
function shownBody(req: HttpRequest): unknown {
  if (req.json && typeof req.json === 'object' && 'media_source' in req.json) return { ...req.json, media_source: '[picture]' }
  return req.json ?? req.urlencoded ?? null
}

/** A sent picture's kind and size; null when it is no JPEG or PNG in base64. */
function pictureOf(type: string | undefined, data: string | undefined): FakePicture | null {
  if (!type || !['image/jpeg', 'image/png'].includes(type) || !data || !/^[a-zA-Z0-9+/=]+$/.test(data)) return null
  return { type, bytes: Buffer.from(data, 'base64').length }
}

function carouselOf({ items, index }: SentSource): PinMedia | { wrong: string } {
  if (!Array.isArray(items) || items.length < 2 || items.length > 5) return { wrong: 'multiple_image_base64 needs 2 to 5 items' }
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= items.length)) return { wrong: 'index' }
  const pictures: FakePicture[] = []
  for (const item of items) {
    const picture = pictureOf(item.content_type, item.data)
    if (!picture) return { wrong: 'media_source item' }
    pictures.push(picture)
  }
  return { picture: pictures[0] as FakePicture, pictures }
}
