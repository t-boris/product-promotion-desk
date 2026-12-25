// The Instagram API with Instagram Login as this application uses it for one professional account: one request, one answer in the API's own
// shape. The access token travels as a parameter of a read and in the Authorization header of a write, as Meta's pages show them, and is never
// put into an error, a log line or a result.
import type { HttpPort, HttpResponse } from '../../core/ports'

/** Hosts used by Meta's Instagram API: legacy Instagram Login uses graph.instagram.com; Unified Login (EAA tokens) uses graph.facebook.com. */
export const INSTAGRAM = 'https://graph.instagram.com'
export const FACEBOOK_GRAPH = 'https://graph.facebook.com'
export const VERSION = 'v27.0'

/** Unified Login / Facebook Login for Business tokens begin with "EAA" and talk to graph.facebook.com. */
export const isUnifiedInstagramToken = (token: string): boolean => token.startsWith('EAA')

/**
 * `status` is the HTTP status; `code` is the API's own number, 0 when it gave none. Meta's Instagram pages show one whole refusal, in the
 * Graph's shape (`error.message`, `error.code`, `error.error_user_msg`); the flat shape of the sign-in calls (`error_type`, `error_message`)
 * is read as well. Neither was seen from a real request.
 */
export type InstagramAnswer<T> = { ok: true; result: T } | { ok: false; status: number; code: number; message: string }

/** `user_id` is the id of the professional account, which the publishing pages use in their addresses; `id` is the id inside the app. */
export interface InstagramProfile {
  id?: string
  user_id?: string
  username?: string
  name?: string
  account_type?: string
  followers_count?: number
}

export interface InstagramMedia {
  id: string
  caption?: string
  media_type?: string
  permalink?: string
  /** ISO 8601, written like "2026-11-20T10:00:00+0000". */
  timestamp?: string
  username?: string
  comments_count?: number
  like_count?: number
}

export interface InstagramComment {
  id: string
  text?: string
  username?: string
  timestamp?: string
  from?: { id?: string; username?: string }
  parent_id?: string
  /** Whether the account hid the comment from other readers. */
  hidden?: boolean
  replies?: { data?: InstagramComment[] }
}

export interface InstagramList<T> {
  data?: T[]
  paging?: { cursors?: { before?: string; after?: string }; next?: string }
}

/** A container before it is published: `FINISHED` may be published, `IN_PROGRESS` is waited for, `ERROR` and `EXPIRED` never will be. */
export interface InstagramContainer {
  id: string
  status_code?: string
  /** When `status_code` is `ERROR`, what went wrong, as Instagram words it. */
  status?: string
}

/**
 * A Facebook Page as Pages Search gives it (`GET pages/search?fields=id,name,location`, on graph.facebook.com only). A post's place (`location_id`)
 * must be a Page with location data: Meta's page for the container says one without it fails.
 */
export interface InstagramPlace {
  id: string
  name?: string
  location?: { city?: string; state?: string; country?: string; latitude?: number; longitude?: number }
}

export interface InstagramInsights {
  data?: { name?: string; values?: { value?: unknown }[] }[]
}

export interface InstagramToken {
  access_token?: string
  expires_in?: number
}

/** Daily publishing allowance from `GET /{user-id}/content_publishing_limit` (DEC-096). */
export interface InstagramPublishingLimit {
  data?: {
    quota_usage?: number
    config?: { quota_total?: number; quota_duration?: number }
  }[]
}

type JsonObject = Record<string, unknown>

const objectOf = (value: unknown): JsonObject | null => (value !== null && typeof value === 'object' ? (value as JsonObject) : null)
const wordsOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

/** The object an answer holds; null when it is not JSON, or not an object. */
function bodyOf(response: HttpResponse): JsonObject | null {
  try {
    return objectOf(JSON.parse(response.text))
  } catch {
    return null
  }
}

/** The refusal in a body, in either of its two shapes; null when the body holds none. */
function failureIn(body: JsonObject | null): { code: unknown; said: unknown } | null {
  const nested = objectOf(body?.error)
  // The words Instagram wrote for a person come first: its `message` is often one word ("Fatal").
  if (nested) return { code: nested.code, said: wordsOf(nested.error_user_msg) ?? nested.message }
  return typeof body?.error_type === 'string' ? { code: body.code, said: body.error_message } : null
}

function read<T>(response: HttpResponse, token: string): InstagramAnswer<T> {
  const body = bodyOf(response)
  const failure = failureIn(body)
  if (response.status >= 200 && response.status < 300 && body && !failure) return { ok: true, result: body as T }
  const message = (wordsOf(failure?.said) ?? `HTTP ${response.status}`).replaceAll(token, '[token]')
  return { ok: false, status: response.status, code: typeof failure?.code === 'number' ? failure.code : 0, message }
}

export class InstagramApi {
  readonly unified: boolean
  private readonly host: string

  constructor(
    private readonly http: HttpPort,
    private readonly token: string
  ) {
    this.unified = isUnifiedInstagramToken(token)
    this.host = this.unified ? FACEBOOK_GRAPH : INSTAGRAM
  }

  /** Reads an object or a list. It throws only when Instagram gave no answer (`HttpNoAnswerError`). */
  async get<T>(path: string, params: Record<string, string> = {}): Promise<InstagramAnswer<T>> {
    const query = new URLSearchParams({ ...params, access_token: this.token })
    return read<T>(await this.http.request({ method: 'GET', url: `${this.host}/${VERSION}/${path}?${query.toString()}` }), this.token)
  }

  /** Makes something: a JSON body, the token in the Authorization header. */
  async post<T>(path: string, body: Record<string, unknown>): Promise<InstagramAnswer<T>> {
    return read<T>(await this.http.request({ method: 'POST', url: `${this.host}/${VERSION}/${path}`, headers: { authorization: `Bearer ${this.token}` }, json: body }), this.token)
  }

  /** Makes a 60-day Instagram Login token last 60 days from now. Only applies to non-unified (graph.instagram.com) tokens. */
  async refresh(): Promise<InstagramAnswer<InstagramToken>> {
    const query = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: this.token })
    return read<InstagramToken>(await this.http.request({ method: 'GET', url: `${INSTAGRAM}/refresh_access_token?${query.toString()}` }), this.token)
  }
}

/** An Instagram access token as Meta shows it: one long word. Whose it is is asked from Instagram when it is saved. */
export const looksLikeInstagramToken = (key: string): boolean => /^[A-Za-z0-9_|.-]{50,}$/.test(key)
