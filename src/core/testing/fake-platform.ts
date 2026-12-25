// What the tiny platform of the FakeConnector holds: its discussions, posts and inbox, what was published on it and what it keeps for later, with
// the helpers by which tests change it. Not imported by production code.

import type { Capability, CapabilityKey } from '../../shared/types'
import type { PublishRequest, PublishedRef, RemoteComment, RemoteDiscussion, RemoteInboxItem, SendTicket } from '../ports'

export interface PublishedItem {
  request: PublishRequest
  ticket: SendTicket
  /** Whether findPublished can see it, i.e. whether it really reached the platform. */
  visible: boolean
  ref: PublishedRef
  /** When it appeared on the platform; findPublished ignores items older than the attempt being reconciled. */
  createdAt?: string
}

const ALL_CAPABILITIES: CapabilityKey[] = ['read_posts', 'read_comments', 'detect_changes', 'publish_post', 'publish_reply', 'verify_send', 'metrics', 'membership', 'read_inbox']

export class FakePlatform {
  /** The world: what the platform currently shows. Tests mutate it directly or through the helpers. */
  discussions: RemoteDiscussion[] = []
  readonly lockedDiscussions = new Set<string>()
  /** Threads the fake can only read partially (like a page with unexpanded "load more" parts). */
  readonly incompleteDiscussions = new Set<string>()
  capabilities: Capability[] = ALL_CAPABILITIES.map((key) => ({ key, status: 'verified', detail: '', checkedAt: null }))

  /**
   * What `listPosts` shows (DEC-040): the posts of the community, newest first, each without comments. Empty until a test adds posts with `addPost`, so a
   * test that does not care about the triage sees none. Set `listPosts` to undefined for a platform that cannot list posts.
   */
  posts: RemoteDiscussion[] = []
  /** The whole threads of the posts that `addPost` added; `fetchThread` reads them, `fetchActivity` does not show them. */
  readonly postThreads = new Map<string, RemoteDiscussion>()
  /** What the account's inbox holds (DEC-039), newest first. */
  inbox: RemoteInboxItem[] = []
  readonly published: PublishedItem[] = []
  /** The posts the platform keeps to publish at their time (DEC-077), by the id it gave them. */
  readonly kept = new Map<string, { request: PublishRequest; ticket: SendTicket }>()
  /** The kept posts that were published since, by the id they were kept under. */
  protected readonly keptPublished = new Map<string, PublishedRef>()
  protected counter = 0

  /** `identity`: the platform name the account is known by, the author of its own comments. */
  constructor(public identity: string) {}

  // ───────────── world helpers ─────────────

  addDiscussion(d: Partial<RemoteDiscussion> & { externalId: string }): RemoteDiscussion {
    const discussion: RemoteDiscussion = {
      url: `https://fake.test/r/test/comments/${d.externalId}`,
      title: `Post ${d.externalId}`,
      author: 'op_user',
      body: 'Original post body',
      postedAt: '2026-11-01T10:00:00.000Z',
      comments: [],
      ...d
    }
    this.discussions.push(discussion)
    return discussion
  }

  /**
   * A post of the community that `listPosts` shows (without its comments) and `fetchThread` can read (with `comments`), but `fetchActivity` does not
   * return: the monitor's ordinary read stays out of the triage's way. Posts are listed newest first by `postedAt` (one without a time is listed first).
   */
  addPost(d: Partial<RemoteDiscussion> & { externalId: string }): RemoteDiscussion {
    const post: RemoteDiscussion = {
      url: `https://fake.test/r/test/comments/${d.externalId}`,
      title: `Post ${d.externalId}`,
      author: 'op_user',
      body: 'Original post body',
      postedAt: '2026-11-08T10:00:00.000Z',
      comments: [],
      ...d
    }
    this.postThreads.set(post.externalId, post)
    this.posts.push({ ...post, comments: [] })
    this.posts.sort((a, b) => Date.parse(b.postedAt ?? '9999-12-31') - Date.parse(a.postedAt ?? '9999-12-31'))
    return post
  }

  /** Takes a post off the platform: it is no longer listed and its thread cannot be read. */
  removePost(externalId: string): void {
    this.postThreads.delete(externalId)
    this.posts = this.posts.filter((p) => p.externalId !== externalId)
  }

  addComment(discussionId: string, c: Partial<RemoteComment> & { externalId: string }): RemoteComment {
    const discussion = this.postThreads.get(discussionId) ?? this.discussion(discussionId)
    const comment: RemoteComment = {
      parentExternalId: discussionId,
      author: 'some_user',
      body: `Comment ${c.externalId}`,
      url: `${discussion.url}/${c.externalId}`,
      postedAt: '2026-11-02T10:00:00.000Z',
      ...c
    }
    discussion.comments.push(comment)
    return comment
  }

  editComment(discussionId: string, externalId: string, body: string): void {
    const comment = this.discussion(discussionId).comments.find((c) => c.externalId === externalId)
    if (!comment) throw new Error(`No comment ${externalId}`)
    comment.body = body
  }

  removeComment(discussionId: string, externalId: string): void {
    const discussion = this.discussion(discussionId)
    discussion.comments = discussion.comments.filter((c) => c.externalId !== externalId)
  }

  lock(discussionId: string): void {
    this.lockedDiscussions.add(discussionId)
  }

  markIncomplete(discussionId: string): void {
    this.incompleteDiscussions.add(discussionId)
  }

  setCapability(key: CapabilityKey, status: Capability['status'], detail = ''): void {
    this.capabilities = this.capabilities.map((c) => (c.key === key ? { ...c, status, detail } : c))
  }

  private discussion(id: string): RemoteDiscussion {
    const found = this.discussions.find((d) => d.externalId === id)
    if (!found) throw new Error(`No discussion ${id}`)
    return found
  }

  // ───────────── what the account publishes ─────────────

  /** The platform publishes a kept post at its time. `renumbered`: the published post gets a new id and the kept one is no longer known. */
  publishKept(externalId: string, at: string, options: { renumbered?: boolean } = {}): PublishedRef {
    const held = this.kept.get(externalId)
    if (!held) throw new Error(`no kept post ${externalId}`)
    this.kept.delete(externalId)
    const { publishAt: _publishAt, ...request } = held.request
    const item = this.record(request, held.ticket, true, at)
    if (!options.renumbered) this.keptPublished.set(externalId, item.ref)
    return item.ref
  }

  /** Gives a post handed over for its time an id, and keeps it when it really reached the platform. */
  protected keepPost(request: PublishRequest, ticket: SendTicket, reached: boolean): string {
    this.counter += 1
    const id = `fake-kept-${this.counter}`
    if (reached) this.kept.set(id, { request, ticket })
    return id
  }

  protected record(request: PublishRequest, ticket: SendTicket, visible: boolean, createdAt: string): PublishedItem {
    this.counter += 1
    const ref: PublishedRef = { url: `${request.destination}#published-${this.counter}`, externalId: `fake-pub-${this.counter}` }
    const item: PublishedItem = { request, ticket, visible, ref, createdAt }
    this.published.push(item)
    return item
  }

  protected showAsOwnComment(request: PublishRequest, ref: PublishedRef): void {
    if (request.kind !== 'reply' || !request.parentExternalId) return
    // A reply to a comment, or a top-level comment on a post (the parent is then the discussion itself).
    const discussion = this.discussions.find((d) => d.externalId === request.parentExternalId || d.comments.some((c) => c.externalId === request.parentExternalId))
    if (!discussion) return
    discussion.comments.push({
      externalId: ref.externalId,
      parentExternalId: request.parentExternalId,
      author: this.identity,
      body: request.text,
      url: ref.url,
      postedAt: new Date().toISOString()
    })
  }
}
