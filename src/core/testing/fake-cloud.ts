// The cloud of the cloud copy in memory, for tests: Neon Auth (accounts, session cookies, short tokens), the desk functions of the Data API
// with the semantics of cloud/schema.sql, the `sync` function (signing, listing) and the bucket behind signed addresses. No network.

import { randomBytes, randomUUID } from 'node:crypto'
import type { CloudConfig } from '../../shared/cloud-config'
import type { CloudFetch } from '../cloud/client'
import { SESSION_COOKIE } from '../cloud/client'
import { DESK_FUNCTIONS, emptyDesk, type DeskRow } from './fake-cloud-desk'

const json = (status: number, body: unknown, headers: Array<[string, string]> = []): Response =>
  new Response(JSON.stringify(body), { status, headers: [['content-type', 'application/json'], ...headers] })

const SIGNED_FOR_MS = 15 * 60_000
const TOKEN_FOR_S = 15 * 60

interface Credentials {
  email: string
  password: string
}

/** What the `sync` function is asked: to sign addresses for keys, or to list the keys of a folder page by page. */
interface SyncRequest {
  op: string
  method?: string
  keys?: string[]
  prefix?: string
  after?: string | null
}

/** The session named by the cookie of a request, whether or not it (still) exists; null without a cookie. */
function sessionOf(headers: Headers): string | null {
  const cookie = (headers.get('cookie') ?? '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${SESSION_COOKIE}=`))
  return cookie === undefined ? null : cookie.slice(SESSION_COOKIE.length + 1)
}

export class FakeCloud {
  readonly config: CloudConfig = { auth: 'https://auth.test/neondb/auth', rest: 'https://rest.test/neondb/rest/v1', sync: 'https://sync.test/' }
  private readonly users = new Map<string, { id: string; password: string }>()
  private readonly sessions = new Map<string, string>()
  private readonly tokens = new Map<string, string>()
  private readonly desks = new Map<string, DeskRow>()
  /** The bucket: full keys (`u/<user>/...`) → bytes. */
  readonly objects = new Map<string, Buffer>()
  private readonly signatures = new Map<string, { method: string; key: string; until: number }>()
  /** Every request, as "<what> <detail>" (never a token or a cookie). */
  readonly calls: string[] = []
  /** How many PUTs each key of the bucket got. */
  readonly puts = new Map<string, number>()
  /** No answer at all, as without a network. */
  offline = false
  /** Keys per page of a listing (small in a test of paging). */
  pageSize = 1000
  /** The next token check refuses this many tokens (a token the Data API no longer takes after an idle). */
  refuseTokens = 0
  /** The sessions end: get-session refuses every cookie. */
  sessionsEnded = false
  /** Called with every desk function before it runs (a test may change the desk there, as another computer would). */
  onRpc: ((name: string) => void) | null = null

  constructor(private readonly nowMs: () => number = () => Date.now()) {}

  private now(): string {
    return new Date(this.nowMs()).toISOString()
  }

  /** The desk of a user, as the cloud holds it (tests read it). */
  deskOf(email: string): DeskRow | null {
    const user = this.users.get(email)
    return user ? (this.desks.get(user.id) ?? null) : null
  }

  /** The keys of a user's folder (without the folder). */
  keysOf(email: string, prefix = ''): string[] {
    const user = this.users.get(email)
    if (!user) return []
    const folder = `u/${user.id}/`
    return [...this.objects.keys()].filter((key) => key.startsWith(folder + prefix)).map((key) => key.slice(folder.length)).sort()
  }

  objectOf(email: string, key: string): Buffer | null {
    const user = this.users.get(email)
    return user ? (this.objects.get(`u/${user.id}/${key}`) ?? null) : null
  }

  /** The owner changed the account's password (elsewhere). */
  setPassword(email: string, password: string): void {
    const user = this.users.get(email)
    if (!user) throw new Error('no such user')
    user.password = password
  }

  /** Another computer's step done directly on the desk (it is not under test). */
  act(email: string, change: (desk: DeskRow) => void): void {
    const user = this.users.get(email)
    if (!user) throw new Error('no such user')
    const desk = this.desks.get(user.id) ?? emptyDesk()
    change(desk)
    this.desks.set(user.id, desk)
  }

  readonly fetch: CloudFetch = async (url, init) => {
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError')
    if (this.offline) throw new TypeError('fetch failed')
    const address = new URL(url)
    const method = (init.method ?? 'GET').toUpperCase()
    const headers = new Headers(init.headers)
    const body = init.body === undefined || init.body === null ? Buffer.alloc(0) : Buffer.from(await new Response(init.body as ConstructorParameters<typeof Response>[0]).arrayBuffer())
    if (url.startsWith(this.config.auth)) return this.auth(url.slice(this.config.auth.length), method, headers, body)
    if (url.startsWith(this.config.rest)) return this.rpc(url.slice(this.config.rest.length), headers, body)
    if (url === this.config.sync) return this.sync(headers, body)
    if (address.host === 'bucket.test') return this.bucket(address, method, body)
    throw new TypeError('fetch failed')
  }

  // ───────────────────────────── auth ─────────────────────────────

  private newSession(userId: string): string {
    const value = randomBytes(16).toString('hex')
    this.sessions.set(value, userId)
    return value
  }

  private auth(path: string, method: string, headers: Headers, body: Buffer): Response {
    this.calls.push(`auth ${path}`)
    if (headers.get('origin') !== 'http://localhost') return json(403, { code: 'INVALID_ORIGIN' })
    switch (`${method} ${path}`) {
      case 'POST /sign-up/email':
        return this.signUp(JSON.parse(body.toString('utf8')) as Credentials)
      case 'POST /sign-in/email':
        return this.signIn(JSON.parse(body.toString('utf8')) as Credentials)
      case 'GET /get-session':
        return this.shortToken(sessionOf(headers))
      case 'POST /sign-out':
        return this.signOut(sessionOf(headers))
      default:
        return json(404, null)
    }
  }

  private signUp({ email, password }: Credentials): Response {
    if (this.users.has(email)) return json(422, { code: 'USER_ALREADY_EXISTS' })
    if (password.length < 8) return json(400, { code: 'PASSWORD_TOO_SHORT' })
    const user = { id: randomUUID(), password }
    this.users.set(email, user)
    return this.signedIn(user.id)
  }

  private signIn({ email, password }: Credentials): Response {
    const user = this.users.get(email)
    if (!user || user.password !== password) return json(401, { code: 'INVALID_EMAIL_OR_PASSWORD' })
    return this.signedIn(user.id)
  }

  private signedIn(userId: string): Response {
    const session = this.newSession(userId)
    return json(200, { user: { id: userId } }, [['set-cookie', `${SESSION_COOKIE}=${session}; Path=/; HttpOnly; Secure; SameSite=None`]])
  }

  private signOut(session: string | null): Response {
    if (session !== null) this.sessions.delete(session)
    return json(200, { success: true })
  }

  /** get-session: a new short token for the user of the session, in a header. */
  private shortToken(session: string | null): Response {
    const userId = session === null ? undefined : this.sessions.get(session)
    if (!userId || this.sessionsEnded) return json(401, null)
    const exp = Math.floor(this.nowMs() / 1000) + TOKEN_FOR_S
    const jwt = `${Buffer.from('{"alg":"EdDSA"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: userId, exp })).toString('base64url')}.${randomBytes(8).toString('base64url')}`
    this.tokens.set(jwt, userId)
    return json(200, { session: {} }, [['set-auth-jwt', jwt]])
  }

  /** The user of a bearer token, or null when the token is not (any more) taken. */
  private bearer(headers: Headers): string | null {
    const token = (headers.get('authorization') ?? '').replace(/^Bearer /, '')
    const userId = this.tokens.get(token)
    if (!userId) return null
    const claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8')) as { exp: number }
    if (claims.exp * 1000 <= this.nowMs()) return null
    if (this.refuseTokens > 0) {
      this.refuseTokens -= 1
      this.tokens.delete(token)
      return null
    }
    return userId
  }

  // ───────────────────────────── the desk functions ─────────────────────────────

  private rpc(path: string, headers: Headers, body: Buffer): Response {
    const name = path.replace(/^\/rpc\//, '')
    this.calls.push(`rpc ${name}`)
    const me = this.bearer(headers)
    if (!me) return json(401, { code: 'PGRST301', message: 'JWT expired' })
    this.onRpc?.(name)
    const args = JSON.parse(body.toString('utf8') || '{}') as Record<string, unknown>
    const run = DESK_FUNCTIONS[name]
    if (!run) return json(404, { message: 'no such function' })
    const answer = run({ desks: this.desks, me, computerId: String(args.computer_id ?? ''), now: this.now(), args })
    if (typeof answer === 'string') return json(400, { code: 'P0001', message: answer })
    return json(200, answer ? { ...answer, now: this.now() } : null)
  }

  // ───────────────────────────── sync and the bucket ─────────────────────────────

  private sync(headers: Headers, body: Buffer): Response {
    const me = this.bearer(headers)
    if (!me) return json(401, { error: 'signed_out' })
    const request = JSON.parse(body.toString('utf8')) as SyncRequest
    const folder = `u/${me}/`
    if (request.op === 'sign') return this.sign(folder, request)
    if (request.op === 'list') return this.list(folder, request)
    return json(400, { error: 'bad_op' })
  }

  private sign(folder: string, request: SyncRequest): Response {
    const keys = request.keys ?? []
    this.calls.push(`sign ${request.method} ${keys.length}`)
    if (keys.length > 200 || keys.some((key) => key.includes('..') || key.startsWith('/'))) return json(400, { error: 'bad_keys' })
    const signed = keys.map((key) => {
      const signature = randomBytes(12).toString('hex')
      this.signatures.set(signature, { method: request.method ?? 'GET', key: folder + key, until: this.nowMs() + SIGNED_FOR_MS })
      return { method: request.method, url: `https://bucket.test/${folder}${key}?sig=${signature}` }
    })
    return json(200, { signed })
  }

  private list(folder: string, request: SyncRequest): Response {
    this.calls.push(`list ${request.prefix}`)
    const all = [...this.objects.keys()].filter((key) => key.startsWith(folder + (request.prefix ?? ''))).sort()
    const from = request.after ? all.findIndex((key) => key > folder + request.after) : 0
    const page = from < 0 ? [] : all.slice(from, from + this.pageSize)
    const last = page[page.length - 1]
    const next = from >= 0 && from + this.pageSize < all.length && last ? last.slice(folder.length) : null
    return json(200, { keys: page.map((key) => ({ key: key.slice(folder.length), size: this.objects.get(key)?.length ?? 0 })), next })
  }

  /** Whether a signed address may be used: signed for this key and this method, and not too old. */
  private allows(signature: string, key: string, method: string): boolean {
    const signed = this.signatures.get(signature)
    return signed !== undefined && signed.key === key && signed.method === method && signed.until >= this.nowMs()
  }

  private bucket(address: URL, method: string, body: Buffer): Response {
    const key = decodeURIComponent(address.pathname.slice(1))
    if (!this.allows(address.searchParams.get('sig') ?? '', key, method)) return new Response('denied', { status: 403 })
    this.calls.push(`bucket ${method} ${key.replace(/^u\/[^/]+\//, '')}`)
    switch (method) {
      case 'PUT':
        this.objects.set(key, body)
        this.puts.set(key, (this.puts.get(key) ?? 0) + 1)
        return new Response(null, { status: 200 })
      case 'GET': {
        const bytes = this.objects.get(key)
        return bytes ? new Response(new Uint8Array(bytes), { status: 200 }) : new Response('missing', { status: 404 })
      }
      case 'HEAD':
        return new Response(null, { status: this.objects.has(key) ? 200 : 404 })
      case 'DELETE':
        this.objects.delete(key)
        return new Response(null, { status: 204 })
      default:
        return new Response(null, { status: 405 })
    }
  }

  /** How many PUTs went to keys of the folder of `email` that start with `prefix`. */
  putsUnder(email: string, prefix: string): number {
    const user = this.users.get(email)
    if (!user) return 0
    let count = 0
    for (const [key, n] of this.puts) if (key.startsWith(`u/${user.id}/${prefix}`)) count += n
    return count
  }
}
