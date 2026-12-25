// A LinkedIn that lives in a test: one member behind the self-serve products "Share on LinkedIn" and "Sign In with LinkedIn using OpenID
// Connect", in the shapes LinkedIn's pages show. One fake answers for both hosts: api.linkedin.com and the host of a video's upload.
import { HttpNoAnswerError } from '../../core/net/http'
import type { HttpPort, HttpRequest, HttpResponse } from '../../core/ports'

export const FAKE_LI_TOKEN = `AQV${'fakeLinkedInAccessTokenOfTheTokenGenerator0123456789_-'.repeat(4)}`
export const LI_MEMBER_ID = '782bbtaQ'

interface FakeAsset {
  urn: string
  id: string
  kind: 'image' | 'video'
  /** The name of the file that was uploaded for it; null until it is. */
  file: string | null
  /** What the asset says of itself the next times it is asked, then AVAILABLE. */
  states: string[]
}

interface FakePost {
  urn: string
  text: string
  category: string
  /** The uploaded files' names in their order, or the address of an article share. */
  media: string[]
  visibility: string
}

interface SentRegistration {
  registerUploadRequest?: { recipes?: string[]; owner?: string; serviceRelationships?: { relationshipType?: string; identifier?: string }[] }
}

interface SentMedia {
  status?: string
  media?: string
  originalUrl?: string
}

interface SentPost {
  author?: string
  lifecycleState?: string
  specificContent?: { 'com.linkedin.ugc.ShareContent'?: { shareCommentary?: { text?: string }; shareMediaCategory?: string; media?: SentMedia[] } }
  visibility?: { 'com.linkedin.ugc.MemberNetworkVisibility'?: string }
}

/** The kind of file each upload recipe is for. */
const KIND_OF_RECIPE: Partial<Record<string, FakeAsset['kind']>> = {
  'urn:li:digitalmediaRecipe:feedshare-video': 'video',
  'urn:li:digitalmediaRecipe:feedshare-image': 'image'
}
const MISMATCH = 'The media of the post does not match its category'

/** The body of a request as the list of calls keeps it: of a file, its name. */
const shownBody = (req: HttpRequest): unknown => req.json ?? (req.file ? { file: req.file.name } : null)

export class FakeLinkedIn implements HttpPort {
  member = { sub: LI_MEMBER_ID, name: 'Ann Lee', given_name: 'Ann', family_name: 'Lee', locale: 'en-US' }
  readonly tokens = new Set<string>([FAKE_LI_TOKEN])
  /** The next request that makes or registers something fails this way, once: an error answer, or no answer at all after LinkedIn acted. */
  failNext: { status: number; message: string; on?: 'register' | 'upload' | 'post' } | 'lost' | null = null
  /** What a new video says of itself the first times it is asked. */
  videoStates: string[] = []
  /** False makes LinkedIn answer a new post with no id. */
  namesPosts = true
  readonly calls: { method: string; host: string; path: string; body: unknown; auth: boolean; headers: Record<string, string> }[] = []
  readonly assets: FakeAsset[] = []
  readonly posts: FakePost[] = []
  private next = 7000

  private json(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
    return { status, headers, text: body === null ? '' : JSON.stringify(body) }
  }

  private error(status: number, message: string): HttpResponse {
    return this.json(status, { message, serviceErrorCode: status === 401 ? 65600 : 100, status })
  }

  private fails(on: 'register' | 'upload' | 'post'): HttpResponse | null {
    const fail = this.failNext
    if (!fail || fail === 'lost' || (fail.on ?? 'post') !== on) return null
    this.failNext = null
    return this.error(fail.status, fail.message)
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    const url = new URL(req.url)
    const path = `${url.pathname.replace(/^\//, '')}${url.search}`
    const headers = Object.fromEntries(Object.entries(req.headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]))
    const bearer = /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1] ?? null
    this.calls.push({ method: req.method, host: url.host, path, body: shownBody(req), auth: bearer !== null, headers })

    const upload = /^(?:mediaUpload|dms-uploads)\/([^/]+)\//.exec(url.pathname.replace(/^\//, ''))
    if (upload && req.method === 'PUT') return this.takeUpload(upload[1] as string, req, bearer, headers)

    if (url.host !== 'api.linkedin.com') return this.error(404, 'Not found')
    return this.refusesCaller(bearer, headers) ?? this.answer(`${req.method} ${path}`, req.json)
  }

  private refusesCaller(bearer: string | null, headers: Record<string, string>): HttpResponse | null {
    if (bearer === null) return this.error(401, 'Empty oauth2_access_token')
    if (!this.tokens.has(bearer)) return this.error(401, 'The token used in the request has expired')
    return headers['x-restli-protocol-version'] === '2.0.0' ? null : this.error(400, 'The protocol version header is missing')
  }

  private answer(asked: string, json: unknown): HttpResponse {
    if (asked === 'GET v2/userinfo') return this.json(200, this.member)
    if (asked === 'POST v2/assets?action=registerUpload') return this.registerUpload(json as SentRegistration)
    if (asked === 'POST v2/ugcPosts') return this.createPost(json as SentPost)
    const asset = /^GET v2\/assets\/([^/?]+)$/.exec(asked)
    return asset ? this.assetState(asset[1] as string) : this.error(404, 'Not found')
  }

  /** The upload of a file to the address LinkedIn named for it. */
  private takeUpload(id: string, req: HttpRequest, bearer: string | null, headers: Record<string, string>): HttpResponse {
    const asset = this.assets.find((a) => a.id === id)
    if (!asset || !req.file) return this.error(404, 'No such upload')
    const refused = this.fails('upload') ?? (asset.kind === 'image' ? this.refusesPicture(bearer) : this.refusesVideo(bearer, headers))
    if (refused) return refused
    asset.file = req.file.name
    return this.json(asset.kind === 'image' ? 201 : 200, null)
  }

  private refusesPicture(bearer: string | null): HttpResponse | null {
    return bearer !== null && this.tokens.has(bearer) ? null : this.error(401, 'Empty oauth2_access_token')
  }

  /** A video's upload must carry no token, and carries the header LinkedIn named. */
  private refusesVideo(bearer: string | null, headers: Record<string, string>): HttpResponse | null {
    return bearer === null && headers['media-type-family'] === 'VIDEO' ? null : this.error(400, 'Bad upload request')
  }

  private registerUpload(sent: SentRegistration): HttpResponse {
    const refused = this.fails('register')
    if (refused) return refused
    const kind = this.kindToUpload(sent.registerUploadRequest)
    if (!kind) return this.error(400, 'Invalid registerUploadRequest')
    const id = `C55${this.next++}`
    const asset: FakeAsset = { urn: `urn:li:digitalmediaAsset:${id}`, id, kind, file: null, states: kind === 'video' ? [...this.videoStates] : [] }
    this.assets.push(asset)
    const mechanism = {
      headers: kind === 'video' ? { 'media-type-family': 'VIDEO' } : {},
      uploadUrl: kind === 'image' ? `https://api.linkedin.com/mediaUpload/${id}/feedshare-uploadedImage/0?ca=vector_feedshare&cn=uploads&sync=1` : `https://www.linkedin.com/dms-uploads/${id}/uploadedVideo/0?ca=vector_feedshare&cn=uploads_secure`
    }
    const value = {
      uploadMechanism: { 'com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest': mechanism },
      mediaArtifact: `urn:li:digitalmediaMediaArtifact:(${asset.urn},urn:li:digitalmediaMediaArtifactClass:uploaded)`,
      asset: asset.urn
    }
    return this.json(200, { value })
  }

  /** The kind of file a registration is for; undefined when it is not one of this member for a post. */
  private kindToUpload(ask: SentRegistration['registerUploadRequest']): FakeAsset['kind'] | undefined {
    const ours = ask?.owner === `urn:li:person:${this.member.sub}` && ask.serviceRelationships?.[0]?.identifier === 'urn:li:userGeneratedContent'
    return ours ? KIND_OF_RECIPE[ask.recipes?.[0] ?? ''] : undefined
  }

  private assetState(id: string): HttpResponse {
    const asset = this.assets.find((a) => a.id === id)
    if (!asset) return this.error(404, 'No such asset')
    const status = asset.file === null ? 'WAITING_UPLOAD' : (asset.states.shift() ?? 'AVAILABLE')
    return this.json(200, { id: asset.id, recipes: [{ recipe: `urn:li:digitalmediaRecipe:feedshare-${asset.kind}`, status }] })
  }

  private createPost(body: SentPost): HttpResponse {
    const refused = this.fails('post')
    if (refused) return refused
    const content = this.contentOf(body)
    if (!content) return this.error(400, 'Invalid ugcPost')
    if ([...content.text].length > 3000) return this.error(422, 'The text of the post is too long')
    const shared = this.sharedMedia(content.category, content.items)
    if ('wrong' in shared) return this.error(400, shared.wrong)
    const urn = `urn:li:share:${this.next++}`
    this.posts.unshift({ urn, text: content.text, category: content.category, media: shared.media, visibility: body.visibility?.['com.linkedin.ugc.MemberNetworkVisibility'] ?? '' })
    if (this.failNext === 'lost') {
      this.failNext = null
      throw new HttpNoAnswerError('the connection failed')
    }
    return this.namesPosts ? this.json(201, { id: urn }, { 'x-restli-id': urn }) : this.json(201, {})
  }

  /** What a post says and shares; null when it is not a post of this member with words, published at once. */
  private contentOf(body: SentPost): { text: string; category: string; items: SentMedia[] } | null {
    const content = body.specificContent?.['com.linkedin.ugc.ShareContent']
    const text = content?.shareCommentary?.text
    if (body.author !== `urn:li:person:${this.member.sub}` || body.lifecycleState !== 'PUBLISHED' || !content || typeof text !== 'string') return null
    return { text, category: content.shareMediaCategory ?? '', items: content.media ?? [] }
  }

  /** The files or the address a post shares, when they fit its category; otherwise what is wrong with them. */
  private sharedMedia(category: string, items: SentMedia[]): { media: string[] } | { wrong: string } {
    const media: string[] = []
    for (const item of items) {
      if (item.status !== 'READY') return { wrong: 'Media must be READY' }
      const shared = category === 'ARTICLE' ? item.originalUrl : this.uploadedFile(category, item.media)
      if (!shared) return { wrong: category === 'ARTICLE' ? 'An article needs originalUrl' : MISMATCH }
      media.push(shared)
    }
    return (category === 'NONE') === (media.length === 0) ? { media } : { wrong: MISMATCH }
  }

  /** The name of the file uploaded for an asset, when it is there and is of the post's category. */
  private uploadedFile(category: string, urn: string | undefined): string | null {
    const asset = this.assets.find((a) => a.urn === urn)
    return asset && (category === 'IMAGE') === (asset.kind === 'image') ? asset.file : null
  }
}
