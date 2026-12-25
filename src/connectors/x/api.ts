// X's API v2 as this application uses it for the account that signed in through X's own window (OAuth 2.0 with a code and PKCE, a public
// client): one request, one answer in the API's own shape. A token travels in the Authorization header or in the form of the token address;
// neither a token nor a code is ever put into an error, a log line or a result.
import type { HttpFile, HttpPort, HttpResponse } from '../../core/ports'

/** The hosts of X's pages (read 2026-11-28). */
export const X_API = 'https://api.x.com/2'
export const X_AUTHORIZE = 'https://x.com/i/oauth2/authorize'
/** What the application asks to be allowed: to post, to upload a picture, to see the account and its posts, and to stay signed in. */
export const X_SCOPES = 'tweet.read tweet.write users.read media.write offline.access'

/** `status` is the HTTP status; `type` is the address X names the problem by ("…/usage-capped"), empty when it gave none. */
export type XAnswer<T> = { ok: true; result: T } | { ok: false; status: number; type: string; message: string }

export interface XToken {
  access_token?: string
  refresh_token?: string
  expires_in?: number
  scope?: string
}

export interface XUser {
  id: string
  name?: string
  username?: string
}

export interface XPost {
  id: string
  text?: string
  created_at?: string
  author_id?: string
  /** The id of the post a conversation started with: every reply in it carries the same one. */
  conversation_id?: string
  in_reply_to_user_id?: string
  /** What the post answers (`replied_to`), quotes or reposts. */
  referenced_tweets?: { type?: string; id?: string }[]
  public_metrics?: { like_count?: number; reply_count?: number; impression_count?: number }
}

/** A page of posts, the people who wrote them when they were asked for, and the word the next page is asked with. */
export interface XList {
  data?: XPost[]
  includes?: { users?: XUser[] }
  meta?: { next_token?: string }
}

/** A video on its way to a post: its id, and while X processes it, how far that is and when to ask again. */
export interface XUpload {
  data?: { id?: string; processing_info?: { state?: string; check_after_secs?: number } }
}

const words = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

const asObject = (value: unknown): Record<string, unknown> | null => (value && typeof value === 'object' ? (value as Record<string, unknown>) : null)

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What X said in a refusal. It comes as a problem (title, detail, type), as a list of errors, or, from the token address, as error and error_description. */
function problemIn(body: Record<string, unknown>): { type: string; message: string | null } {
  const first = (Array.isArray(body.errors) ? asObject(body.errors[0]) : null) ?? {}
  const said = [body.detail, body.error_description, first.message, first.detail, body.title, body.error]
  return { type: words(body.type) ?? words(first.type) ?? '', message: said.map((value) => words(value)).find((text) => text !== null) ?? null }
}

function read<T>(response: HttpResponse, hide: string[]): XAnswer<T> {
  const body = asObject(parsed(response.text))
  if (response.status >= 200 && response.status < 300 && body) return { ok: true, result: body as T }
  const problem = problemIn(body ?? {})
  let message = problem.message ?? `HTTP ${response.status}`
  for (const secret of hide) if (secret) message = message.replaceAll(secret, '[key]')
  return { ok: false, status: response.status, type: problem.type, message }
}

/** Asks the token address for a pair of tokens: for the code of a sign-in, or for a refresh token. It throws only when X gave no answer. */
export async function askToken(http: HttpPort, form: Record<string, string>): Promise<XAnswer<XToken>> {
  return read<XToken>(await http.request({ method: 'POST', url: `${X_API}/oauth2/token`, urlencoded: form }), [form.code ?? '', form.refresh_token ?? '', form.code_verifier ?? ''])
}

export class XApi {
  constructor(
    private readonly http: HttpPort,
    private readonly token: string
  ) {}

  private get auth(): Record<string, string> {
    return { authorization: `Bearer ${this.token}` }
  }

  /** Reads an object or a list. It throws only when X gave no answer (`HttpNoAnswerError`). */
  async get<T>(path: string, params: Record<string, string> = {}): Promise<XAnswer<T>> {
    const query = new URLSearchParams(params).toString()
    return read<T>(await this.http.request({ method: 'GET', url: `${X_API}/${path}${query ? `?${query}` : ''}`, headers: this.auth }), [this.token])
  }

  async post<T>(path: string, body: unknown): Promise<XAnswer<T>> {
    return read<T>(await this.http.request({ method: 'POST', url: `${X_API}/${path}`, headers: this.auth, json: body }), [this.token])
  }

  /**
   * A video goes up in parts, by X's guide to the chunked upload: the upload is started with the file's kind and size, the file is sent in
   * segments numbered from 0, the upload is closed, and X is asked about its processing until it has succeeded.
   */
  async startUpload(mime: string, bytes: number): Promise<XAnswer<XUpload>> {
    return this.post<XUpload>('media/upload/initialize', { media_type: mime, total_bytes: bytes, media_category: 'tweet_video' })
  }

  async appendUpload(id: string, index: number, segment: HttpFile): Promise<XAnswer<unknown>> {
    return read(await this.http.request({ method: 'POST', url: `${X_API}/media/upload/${id}/append`, headers: this.auth, form: { segment_index: String(index), media: segment }, timeoutMs: 10 * 60_000 }), [this.token])
  }

  async finishUpload(id: string): Promise<XAnswer<XUpload>> {
    return read<XUpload>(await this.http.request({ method: 'POST', url: `${X_API}/media/upload/${id}/finalize`, headers: this.auth }), [this.token])
  }

  async uploadState(id: string): Promise<XAnswer<XUpload>> {
    return this.get<XUpload>('media/upload', { command: 'STATUS', media_id: id })
  }

  /** Uploads one picture in one request; X answers with the id a post names it by. */
  async upload(file: HttpFile, category: 'tweet_image' | 'tweet_gif'): Promise<XAnswer<{ data?: { id?: string } }>> {
    return read(await this.http.request({ method: 'POST', url: `${X_API}/media/upload`, headers: this.auth, form: { media_category: category, media: file } }), [this.token])
  }
}

/** The id of an app's OAuth 2.0 client as X's Developer Console shows it: one word of letters, digits, hyphens and underscores. */
export const looksLikeClientId = (value: string): boolean => /^[A-Za-z0-9_-]{15,80}$/.test(value)
