// The application's way to the cloud copy (cloud/README.md): Neon Auth over plain HTTP, the desk functions of the Data API, and the `sync`
// function that signs addresses in the owner's folder of the bucket. No library: fetch, with the three public addresses of cloud-config.
//
// Nothing here logs, and no error repeats an address, a cookie or a token: a signed address carries its signature, and the auth calls carry
// the session. Errors are CloudError with a code the desk acts on and a message in plain words.

import { createHash } from 'node:crypto'
import { createWriteStream, openAsBlob } from 'node:fs'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import type { CloudConfig } from '../../shared/cloud-config'
import { CLOUD_WORDS, authRefused, cloudRefused, transferFailed } from './words'

export type CloudFetch = (url: string, init: RequestInit) => Promise<Response>

/**
 * offline: no answer. signed_out: the token was refused (fetch a new one once). session_ended: the session cookie is gone or refused (sign in
 * again). refused: the cloud said no to a sign-in or a request. not_holder / stale: desk_save's refusals. failed: anything else.
 */
export type CloudErrorCode = 'offline' | 'signed_out' | 'session_ended' | 'refused' | 'not_holder' | 'stale' | 'aborted' | 'failed'

export class CloudError extends Error {
  constructor(
    readonly code: CloudErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'CloudError'
  }
}

/** The owner's desk as the functions return it (schema.sql, private.row_json). */
export interface Desk {
  holderId: string | null
  holderName: string | null
  generation: number
  snapshotKey: string | null
  savedAt: string | null
  checkedAt: string | null
  requestId: string | null
  requestName: string | null
  requestedAt: string | null
  vaultSalt: string | null
  now: string | null
}

export type DeskFunction = 'desk_state' | 'desk_claim' | 'desk_check' | 'desk_save' | 'desk_request' | 'desk_release' | 'desk_vault_salt'

const ORIGIN = 'http://localhost'
export const SESSION_COOKIE = '__Secure-neon-auth.session_token'
const CALL_TIMEOUT_MS = 30_000
/** A big video on a slow line. */
const TRANSFER_TIMEOUT_MS = 60 * 60_000
const MAX_KEYS_PER_SIGN = 200

const trimSlash = (address: string): string => address.replace(/\/+$/, '')

/** One call; a call that gets no answer is `offline`, one stopped by the caller is `aborted`. The address is never repeated. */
async function call(fetchImpl: CloudFetch, url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal): Promise<Response> {
  const signals = [AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]
  try {
    return await fetchImpl(url, { ...init, signal: AbortSignal.any(signals), redirect: 'error' })
  } catch {
    if (signal?.aborted) throw new CloudError('aborted', CLOUD_WORDS.offline)
    throw new CloudError('offline', CLOUD_WORDS.offline)
  }
}

async function jsonOf(answer: Response): Promise<unknown> {
  try {
    const text = await answer.text()
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}

/** The `name=value` of the session cookie among the cookies an answer sets, or null. */
export function sessionCookieOf(headers: Headers): string | null {
  const lines = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? '']
  for (const line of lines) {
    const first = (line.split(';')[0] ?? '').trim()
    if (first.startsWith(`${SESSION_COOKIE}=`) && first.length > SESSION_COOKIE.length + 1) return first
  }
  return null
}

/** The expiry of a token (its `exp`, in ms), or null when it cannot be read. */
export function tokenExpiry(jwt: string): number | null {
  const body = jwt.split('.')[1]
  if (!body) return null
  try {
    const claims = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { exp?: unknown }
    return typeof claims.exp === 'number' ? claims.exp * 1000 : null
  } catch {
    return null
  }
}

/** Better Auth's refusal codes in plain words; anything else says the status. */
function authRefusal(status: number, body: unknown): CloudError {
  const code = body && typeof body === 'object' ? String((body as { code?: unknown }).code ?? '') : ''
  const words: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: CLOUD_WORDS.wrongLogin,
    USER_ALREADY_EXISTS: CLOUD_WORDS.accountExists,
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: CLOUD_WORDS.accountExists,
    PASSWORD_TOO_SHORT: CLOUD_WORDS.passwordShort,
    INVALID_EMAIL: CLOUD_WORDS.badEmail,
    EMAIL_PASSWORD_SIGN_UP_DISABLED: CLOUD_WORDS.signUpClosed,
    SIGN_UP_DISABLED: CLOUD_WORDS.signUpClosed
  }
  return new CloudError('refused', words[code] ?? (status === 401 ? CLOUD_WORDS.wrongLogin : authRefused(status)))
}

/** Neon Auth (Managed Better Auth) over plain HTTP: the session is a cookie the application keeps, the token comes from get-session. */
export class NeonAuth {
  private readonly base: string

  constructor(
    config: CloudConfig,
    private readonly fetchImpl: CloudFetch
  ) {
    this.base = trimSlash(config.auth)
  }

  signUp(email: string, password: string): Promise<string> {
    return this.enter('sign-up/email', { email, password, name: email.split('@')[0] ?? email })
  }

  signIn(email: string, password: string): Promise<string> {
    return this.enter('sign-in/email', { email, password })
  }

  private async enter(path: string, body: Record<string, string>): Promise<string> {
    const answer = await call(this.fetchImpl, `${this.base}/${path}`, { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify(body) }, CALL_TIMEOUT_MS)
    if (!answer.ok) throw authRefusal(answer.status, await jsonOf(answer))
    const cookie = sessionCookieOf(answer.headers)
    if (!cookie) throw new CloudError('failed', CLOUD_WORDS.noSession)
    return cookie
  }

  /** A fresh token for the session, and the session cookie (renewed when the cloud renewed it); null when the session is gone. */
  async session(cookie: string): Promise<{ jwt: string; cookie: string } | null> {
    const answer = await call(this.fetchImpl, `${this.base}/get-session`, { method: 'GET', headers: { origin: ORIGIN, cookie } }, CALL_TIMEOUT_MS)
    if (answer.status === 401 || answer.status === 403) return null
    if (!answer.ok) throw new CloudError('failed', cloudRefused(answer.status))
    const jwt = answer.headers.get('set-auth-jwt')
    if (!jwt) return null
    return { jwt, cookie: sessionCookieOf(answer.headers) ?? cookie }
  }

  async signOut(cookie: string): Promise<void> {
    await call(this.fetchImpl, `${this.base}/sign-out`, { method: 'POST', headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' }, body: '{}' }, CALL_TIMEOUT_MS)
  }
}

/** Where the token comes from: the signed-in account (a cached one until it is near its end). */
export interface TokenSource {
  token(): Promise<string>
  /** The token was refused: the next `token()` fetches a new one. */
  forget(): void
}

const str = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

function deskOf(value: unknown): Desk | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  return {
    holderId: str(row.holderId),
    holderName: str(row.holderName),
    generation: Number(row.generation ?? 0) || 0,
    snapshotKey: str(row.snapshotKey),
    savedAt: str(row.savedAt),
    checkedAt: str(row.checkedAt),
    requestId: str(row.requestId),
    requestName: str(row.requestName),
    requestedAt: str(row.requestedAt),
    vaultSalt: str(row.vaultSalt),
    now: str(row.now)
  }
}

/** The desk functions, the signing function and the transfers of signed addresses, each call with the account's token. */
export class CloudClient {
  private readonly rest: string
  private readonly sync: string

  constructor(
    config: CloudConfig,
    private readonly fetchImpl: CloudFetch,
    private readonly tokens: TokenSource
  ) {
    this.rest = trimSlash(config.rest)
    this.sync = config.sync
  }

  /** A first call after a long idle may be refused once: a fresh token, one more try. */
  private async authorized<T>(fn: (token: string) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.tokens.token())
    } catch (error) {
      if (!(error instanceof CloudError) || error.code !== 'signed_out') throw error
      this.tokens.forget()
      return fn(await this.tokens.token())
    }
  }

  /** One desk function. Its refusals (`not_holder`, `stale`) come back as CloudError with that code. */
  rpc(name: DeskFunction, body: Record<string, unknown>): Promise<Desk | null> {
    return this.authorized(async (token) => {
      const answer = await call(
        this.fetchImpl,
        `${this.rest}/rpc/${name}`,
        { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) },
        CALL_TIMEOUT_MS
      )
      const parsed = await jsonOf(answer)
      if (answer.ok) return deskOf(parsed)
      const message = parsed && typeof parsed === 'object' ? String((parsed as { message?: unknown }).message ?? '') : ''
      if (answer.status === 401 || message === 'signed_out') throw new CloudError('signed_out', CLOUD_WORDS.sessionEnded)
      if (message === 'not_holder') throw new CloudError('not_holder', CLOUD_WORDS.notHolder)
      if (message === 'stale') throw new CloudError('stale', CLOUD_WORDS.notHolder)
      throw new CloudError('failed', cloudRefused(answer.status))
    })
  }

  private postSync(body: Record<string, unknown>): Promise<unknown> {
    return this.authorized(async (token) => {
      const answer = await call(this.fetchImpl, this.sync, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) }, CALL_TIMEOUT_MS)
      const parsed = await jsonOf(answer)
      if (answer.status === 401) throw new CloudError('signed_out', CLOUD_WORDS.sessionEnded)
      if (!answer.ok) throw new CloudError('failed', cloudRefused(answer.status))
      return parsed
    })
  }

  /** Signed addresses (15 minutes) for keys of the owner's folder, in the order asked. */
  async sign(method: 'PUT' | 'GET' | 'HEAD' | 'DELETE', keys: string[]): Promise<string[]> {
    const urls: string[] = []
    for (let i = 0; i < keys.length; i += MAX_KEYS_PER_SIGN) {
      const chunk = keys.slice(i, i + MAX_KEYS_PER_SIGN)
      const answer = (await this.postSync({ op: 'sign', method, keys: chunk })) as { signed?: Array<{ url?: unknown }> } | null
      const signed = answer?.signed ?? []
      if (signed.length !== chunk.length || signed.some((s) => typeof s.url !== 'string')) throw new CloudError('failed', cloudRefused(200))
      urls.push(...signed.map((s) => s.url as string))
    }
    return urls
  }

  /** Every key of the owner's folder under `prefix`, with its size. */
  async list(prefix: string): Promise<Array<{ key: string; size: number }>> {
    const found: Array<{ key: string; size: number }> = []
    let after: string | null = null
    do {
      const answer = (await this.postSync({ op: 'list', prefix, after })) as { keys?: Array<{ key?: unknown; size?: unknown }>; next?: unknown } | null
      for (const item of answer?.keys ?? []) if (typeof item.key === 'string') found.push({ key: item.key, size: Number(item.size ?? 0) || 0 })
      after = typeof answer?.next === 'string' && answer.next !== '' ? answer.next : null
    } while (after)
    return found
  }

  /** Puts a file (read from disk as it goes, never whole in memory) or bytes at a signed address. */
  async put(url: string, body: { path: string } | Buffer, signal?: AbortSignal): Promise<void> {
    const payload = Buffer.isBuffer(body) ? body : await openAsBlob(body.path)
    const answer = await call(this.fetchImpl, url, { method: 'PUT', body: payload }, TRANSFER_TIMEOUT_MS, signal)
    await answer.arrayBuffer().catch(() => undefined)
    if (!answer.ok) throw new CloudError('failed', transferFailed(answer.status))
  }

  /** Writes what a signed address holds into `path` as it arrives; returns its sha256 and size. `onBytes` hears every piece. */
  async download(url: string, path: string, signal?: AbortSignal, onBytes?: (bytes: number) => void): Promise<{ sha256: string; size: number }> {
    const answer = await call(this.fetchImpl, url, { method: 'GET' }, TRANSFER_TIMEOUT_MS, signal)
    if (!answer.ok || !answer.body) {
      await answer.arrayBuffer().catch(() => undefined)
      throw new CloudError('failed', transferFailed(answer.status))
    }
    const hash = createHash('sha256')
    let size = 0
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk)
        size += chunk.length
        onBytes?.(chunk.length)
        done(null, chunk)
      }
    })
    try {
      await pipeline(Readable.fromWeb(answer.body as NodeReadableStream<Uint8Array>), count, createWriteStream(path), signal ? { signal } : {})
    } catch {
      throw new CloudError(signal?.aborted ? 'aborted' : 'offline', CLOUD_WORDS.offline)
    }
    return { sha256: hash.digest('hex'), size }
  }

  /** What a signed address holds, whole (a manifest, the secrets copy: small). */
  async bytes(url: string, signal?: AbortSignal): Promise<Buffer> {
    const answer = await call(this.fetchImpl, url, { method: 'GET' }, CALL_TIMEOUT_MS, signal)
    if (!answer.ok) {
      await answer.arrayBuffer().catch(() => undefined)
      throw new CloudError('failed', transferFailed(answer.status))
    }
    return Buffer.from(await answer.arrayBuffer())
  }

  async remove(url: string): Promise<void> {
    const answer = await call(this.fetchImpl, url, { method: 'DELETE' }, CALL_TIMEOUT_MS)
    await answer.arrayBuffer().catch(() => undefined)
    if (!answer.ok && answer.status !== 404) throw new CloudError('failed', transferFailed(answer.status))
  }
}
