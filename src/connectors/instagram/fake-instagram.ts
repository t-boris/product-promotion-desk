// An Instagram that lives in a test: one professional account behind the Instagram API with Instagram Login, in the shapes Meta's pages show.
// It holds what there is and what a test sets; what it answers is in fake-instagram-reads.ts and fake-instagram-writes.ts.
import type { HttpPort, HttpRequest, HttpResponse } from '../../core/ports'
import { answerRead } from './fake-instagram-reads'
import {
  FAKE_IG_TOKEN,
  FAKE_TOKEN_LIFE_MS,
  FAKE_UNIFIED_IG_TOKEN,
  IG_ACCOUNT_ID,
  IG_APP_SCOPED_ID,
  refused,
  type FakeCall,
  type FakeComment,
  type FakeContainer,
  type FakeMedia,
  type FakePlace,
  type FakeUnifiedIgAccount
} from './fake-instagram-shapes'
import { answerWrite } from './fake-instagram-writes'

export { FAKE_IG_TOKEN, FAKE_UNIFIED_IG_TOKEN, IG_ACCOUNT_ID, IG_APP_SCOPED_ID, type FakePlace, type FakeUnifiedIgAccount } from './fake-instagram-shapes'

/** The parts of a request, and the token it came with: a parameter of a read, the Authorization header of a write. */
function readCall(req: HttpRequest, url: URL): { call: FakeCall; token: string | null } {
  const { access_token: queryToken, ...query } = Object.fromEntries(url.searchParams.entries()) as Record<string, string>
  const path = url.pathname.replace(/^\/(v\d+\.\d+\/)?/, '')
  const [first, second] = path.split('/') as [string, string | undefined]
  const bearer = /^Bearer (.+)$/.exec(req.headers?.authorization ?? '')?.[1] ?? null
  const fields = (query.fields ?? '').split(/,(?![^{]*\})/).map((f) => f.replace(/\{.*$/, '')).filter(Boolean)
  return {
    call: { method: req.method, path, first, second, versioned: /^\/v\d+\.\d+\//.test(url.pathname), query, body: (req.json ?? {}) as Record<string, unknown>, fields },
    token: req.method === 'GET' ? (queryToken ?? null) : bearer
  }
}

export class FakeInstagram implements HttpPort {
  host: 'graph.instagram.com' | 'graph.facebook.com' = 'graph.instagram.com'
  profile = { id: IG_APP_SCOPED_ID, user_id: IG_ACCOUNT_ID, username: 'natalmystic', name: 'Natal Mystic', account_type: 'Business', followers_count: 340 }
  /** Unified Login accounts returned by `GET me/assigned_instagram_accounts` on `graph.facebook.com`. */
  assignedAccounts: FakeUnifiedIgAccount[] | null = null
  /** Fallback Page-linked accounts returned by `GET me/accounts?fields=instagram_business_account{...}` on `graph.facebook.com`. */
  pageLinkedAccounts: FakeUnifiedIgAccount[] = []
  /** Optional refusal returned by `GET me/assigned_instagram_accounts` (e.g. classic Facebook User token). */
  assignedEndpointError: { code: number; message: string } | null = null
  /** Every token Instagram knows, and when each ends. */
  readonly tokens = new Map<string, { expiresAt: number }>()
  /** True gives the profile inside a `data` list, as one of Meta's pages shows it. */
  profileInList = false
  /** The next request that makes something fails this way, once: an error answer, or no answer at all after Instagram acted. */
  failNext: { status?: number; code: number; message: string; userMessage?: string } | 'lost' | null = null
  /** What a new container says of itself the first times it is asked. */
  containerStates: string[] = []
  /** What a container still being prepared says of itself besides its state (Instagram's `status`), when anything. */
  containerMessage: string | null = null
  /** Whether Instagram can read a file from this address at the moment it is given. */
  reads: (url: string) => boolean = () => true
  /** True makes Instagram publish a post without its caption and say so. */
  losesCaption = false
  /** False makes Instagram refuse the views of a post (no insights permission). */
  givesInsights = true
  quotaUsage = 4
  quotaTotal = 100
  /** The Pages Pages Search finds on graph.facebook.com: each one that shares a word with what is asked. */
  places: FakePlace[] = []
  /** Pages Search refused in Meta's words, as it is without "Page Public Metadata Access". */
  searchRefusal: { code: number; message: string } | null = null
  /** Every container made with a place (`location_id`) is refused this way: Instagram does not take that place. */
  refusesLocation: { code: number; message: string; userMessage?: string } | null = null
  readonly calls: { method: string; path: string; params: Record<string, unknown>; auth: string | null }[] = []
  readonly media: FakeMedia[] = []
  readonly containers: FakeContainer[] = []
  private next = 5000
  private minted = 0
  nowMs = Date.parse('2026-12-01T10:00:00.000Z')

  constructor(options?: { host?: 'graph.instagram.com' | 'graph.facebook.com' }) {
    if (options?.host) this.host = options.host
    const initialToken = this.host === 'graph.facebook.com' ? FAKE_UNIFIED_IG_TOKEN : FAKE_IG_TOKEN
    this.tokens.set(initialToken, { expiresAt: this.nowMs + FAKE_TOKEN_LIFE_MS })
  }

  /** Moves Instagram's clock, and the prepared token with it. */
  startAt(ms: number): void {
    this.nowMs = ms
    const initialToken = this.host === 'graph.facebook.com' ? FAKE_UNIFIED_IG_TOKEN : FAKE_IG_TOKEN
    this.tokens.set(initialToken, { expiresAt: ms + FAKE_TOKEN_LIFE_MS })
  }

  newId(): string {
    return String(this.next++)
  }

  /** Whether an id is one of a professional account the token may use. */
  isAccount(id: string): boolean {
    return id !== '' && [{ id: this.profile.user_id }, ...(this.assignedAccounts ?? []), ...this.pageLinkedAccounts].some((account) => account.id === id)
  }

  /** A renewed token, good from now. */
  mintToken(): string {
    const made = `IGAAfakeRenewedToken${String(++this.minted).padStart(3, '0')}0123456789abcdefghijklmnopqrstuvwxyzABCDEF`
    this.tokens.set(made, { expiresAt: this.nowMs + FAKE_TOKEN_LIFE_MS })
    return made
  }

  /** The owner posts on Instagram by hand. */
  ownerPosts(caption: string): FakeMedia {
    const item: FakeMedia = { id: this.newId(), caption, kind: 'IMAGE', created: this.nowMs, likes: 0, views: 0, files: [], inFeed: true, comments: [] }
    this.media.unshift(item)
    return item
  }

  /** Somebody comments under a post, or answers a comment. */
  comment(mediaId: string, text: string, username: string, underCommentId?: string): FakeComment {
    const post = this.media.find((m) => m.id === mediaId)
    if (!post) throw new Error('no such post in the fake')
    const made: FakeComment = { id: this.newId(), text, username, created: this.nowMs, replies: [] }
    if (underCommentId) (post.comments.find((c) => c.id === underCommentId) as FakeComment).replies.push(made)
    else post.comments.unshift(made)
    return made
  }

  private note({ method, path, query, body }: FakeCall, token: string | null): void {
    if (method === 'GET') this.calls.push({ method, path, params: query, auth: 'query' })
    else this.calls.push({ method, path, params: body, auth: token ? 'bearer' : null })
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url)
    if (url.host !== this.host) throw new Error(`Not an address of the fake Instagram (${this.host}): ${url.host}`)
    const { call, token } = readCall(req, url)
    this.note(call, token)
    const known = token ? this.tokens.get(token) : undefined
    if (!known || known.expiresAt <= this.nowMs) return refused(400, 190, 'Error validating access token: Session has expired.')
    if (call.method === 'GET') return answerRead(this, call)
    if (call.method === 'POST') return answerWrite(this, call)
    throw new Error(`The fake Instagram has no ${call.method} ${call.path}`)
  }
}
