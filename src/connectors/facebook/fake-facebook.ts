// A Graph API that lives in a test: one Page with its posts and their comments, and the token that speaks for it.
// It holds what there is and what a test sets; what it answers is in fake-facebook-reads.ts, fake-facebook-writes.ts and fake-facebook-reels.ts.
import type { HttpPort, HttpRequest, HttpResponse } from '../../core/ports'
import { HttpNoAnswerError } from '../../core/net/http'
import { answerRead } from './fake-facebook-reads'
import { answerReelUpload } from './fake-facebook-reels'
import { FAKE_PAGE_TOKEN, FAKE_USER_TOKEN, no, PAGE_ID, type FakeCall, type FakeComment, type FakePlace, type FakePost, type FakeReel } from './fake-facebook-shapes'
import { answerDelete, answerWrite } from './fake-facebook-writes'

export { FAKE_PAGE_TOKEN, FAKE_USER_TOKEN, PAGE_ID, type FakePlace } from './fake-facebook-shapes'

/** The parts of a request to the Graph API, and the token it came with. */
function readCall(req: HttpRequest, url: URL): { call: FakeCall; token: string | undefined } {
  const hit = /^\/v\d+\.\d+\/(.+)$/.exec(url.pathname)
  if (url.host !== 'graph.facebook.com' || !hit) throw new Error(`Not a Graph API address: ${url.origin}${url.pathname}`)
  const params: Record<string, string> = Object.fromEntries(url.searchParams)
  const files: string[] = []
  for (const [name, value] of Object.entries(req.form ?? {})) {
    if (typeof value === 'string') params[name] = value
    else files.push(`${name}:${value.name}`)
  }
  const token = params.access_token
  delete params.access_token
  return { call: { method: req.method, path: hit[1] as string, params, files }, token }
}

export class FakeFacebook implements HttpPort {
  token = FAKE_PAGE_TOKEN
  /** `link`: the address Facebook gives the Page, when a test wants another one than facebook.com/<username or number>. */
  page: { id: string; name: string; username?: string; link?: string } = { id: PAGE_ID, name: 'Natal Mystic', username: 'natalmystic' }
  /** Whether the token may read what visitors wrote: without it Facebook leaves the author of a comment out. */
  namesAuthors = true
  /** The next request that makes something fails this way, once: an error answer, or no answer at all after Facebook acted. */
  failNext: { status?: number; code: number; message: string } | 'lost' | null = null
  readonly calls: { method: string; path: string; params: Record<string, string>; files: string[] }[] = []
  readonly posts: FakePost[] = []
  readonly comments: FakeComment[] = []
  /** Views are given only with the permission read_insights and on a Page with enough followers: false makes Facebook refuse them. */
  givesViews = true
  /** How many readings of the Page's posts pass before the post of an uploaded video shows: Facebook processes a video first. */
  videoLooks = 1
  /** How many status checks of a Reel pass before it is published (or fails with `reelError`). */
  reelLooks = 1
  /** When set, the next Reel fails during processing with Facebook's message. */
  reelError: string | null = null
  /** The videos Facebook took, by their number: the file's name. */
  readonly videos = new Map<string, string>()
  /** The Reels started on the Page, by their video id. */
  readonly reels = new Map<string, FakeReel>()
  /** The preferred picture each Reel was given after it was published, by its video id: the file's name. */
  readonly covers = new Map<string, string>()
  /** The next picture given to a Reel is refused in Facebook's words, or gets no answer at all. */
  coverFails: { code: number; message: string } | 'lost' | null = null
  /** The posts of videos that are still processed, with the readings left before each shows. */
  readonly processing = new Map<string, number>()
  /** Facebook's pages disagree on whether every app may delete a post: true makes it refuse. */
  refusesDelete = false
  /** The Pages Pages Search finds: each one that shares a word with what is asked. */
  places: FakePlace[] = []
  /** Pages Search refused in Meta's words, as it is without "Page Public Metadata Access". */
  searchRefusal: { code: number; message: string } | null = null
  /** Every request that makes something with a place (`place`) is refused this way: Facebook does not take that place. */
  refusesPlace: { code: number; message: string } | null = null
  /** Photos uploaded for a post that is still to be made. */
  readonly unpublishedPhotos = new Map<string, { temporary: boolean }>()
  private next = 5000
  nowMs = Date.parse('2026-12-01T10:00:00.000Z')

  newId(): string {
    return String(this.next++)
  }

  newPost(message: string, from: { id: string; name: string }, extra: { photos?: number; link?: string | null; place?: string | null } = {}): FakePost {
    const post: FakePost = {
      id: `${this.page.id}_${this.newId()}`,
      message,
      created: this.nowMs,
      fromId: from.id,
      fromName: from.name,
      photos: extra.photos ?? 0,
      link: extra.link ?? null,
      published: true,
      scheduledFor: null,
      views: 0,
      reactions: 0,
      place: extra.place ?? null
    }
    this.posts.unshift(post)
    return post
  }

  /** The owner writes a post on Facebook by hand, as the Page. */
  ownerPosts(message: string): FakePost {
    return this.newPost(message, this.page)
  }

  /** Somebody comments under a post, or answers a comment. */
  comment(postId: string, message: string, fromName: string, parentId: string | null = null): FakeComment {
    const comment: FakeComment = { id: `${postId.split('_')[1]}_${this.newId()}`, postId, parentId, message, created: this.nowMs, fromId: `u-${fromName}`, fromName }
    this.comments.push(comment)
    return comment
  }

  /** The posts the Page keeps for a time. */
  get kept(): FakePost[] {
    return this.posts.filter((p) => !p.published)
  }

  /** Facebook's own clock reaches `nowMs`: every kept post whose time has come is published. `renumbered`: the published post gets a new id. */
  runSchedule(options: { renumbered?: boolean } = {}): void {
    for (const post of this.posts) {
      if (post.published || post.scheduledFor === null || post.scheduledFor * 1000 > this.nowMs) continue
      post.published = true
      post.created = post.scheduledFor * 1000
      if (options.renumbered) post.id = `${this.page.id}_${this.newId()}`
    }
  }

  /** One reading of the Page's posts. A video's post shows only after Facebook has processed the video: some readings later. */
  lookAtFeed(): FakePost[] {
    const shown = this.posts.filter((p) => p.published && !this.processing.has(p.id))
    for (const [id, left] of [...this.processing]) {
      if (left <= 1) this.processing.delete(id)
      else this.processing.set(id, left - 1)
    }
    return shown
  }

  seen(postId: string, times: number): void {
    const post = this.posts.find((p) => p.id === postId)
    if (post) post.views += times
  }

  react(postId: string, times: number): void {
    const post = this.posts.find((p) => p.id === postId)
    if (post) post.reactions += times
  }

  /** The failure a test prepared for the next request that makes something, used up: a refusal instead of it, or its answer lost after it is done. */
  takeFailure(): { refusal: HttpResponse | null; lost: boolean } {
    const failure = this.failNext
    this.failNext = null
    if (failure === 'lost') return { refusal: null, lost: true }
    return { refusal: failure ? no(failure.code, failure.message, failure.status ?? 400) : null, lost: false }
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url)
    if (url.host === 'rupload.facebook.com') return answerReelUpload(this, req, url)
    const { call, token } = readCall(req, url)
    this.calls.push(call)
    if (token === FAKE_USER_TOKEN) {
      // A person's token: it has no field of a Page.
      return call.path === 'me' ? no(100, '(#100) Tried accessing nonexisting field (category) on node type (User)') : no(200, '(#200) This needs a Page access token')
    }
    if (token !== this.token) return no(190, 'Error validating access token: Session has expired.')
    if (call.method === 'GET') return answerRead(this, call)
    if (call.method === 'DELETE') return answerDelete(this, call.path)
    const { refusal, lost } = this.takeFailure()
    if (refusal) return refusal
    const answer = answerWrite(this, call)
    if (lost) throw new HttpNoAnswerError('no answer within 30 seconds')
    return answer
  }
}
