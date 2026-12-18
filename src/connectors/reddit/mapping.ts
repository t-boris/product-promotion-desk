// Pure mapping from Reddit's documented listing/comment JSON to the connector contract.
// Everything is defensive: a malformed node is skipped instead of failing the whole read.

import type { Membership, RemoteComment, RemoteDiscussion, RemoteInboxItem } from '../../core/ports'
import { asRecord, isoFromEpochSeconds, num, str } from '../text'

export const REDDIT_ORIGIN = 'https://www.reddit.com'

export interface RedditPost {
  /** Fullname, e.g. "t3_abc123". Used as the discussion's externalId. */
  fullname: string
  title: string
  author: string
  body: string
  permalink: string
  url: string
  createdAt: string | null
  score: number | null
  numComments: number | null
  upvoteRatio: number | null
  locked: boolean
  archived: boolean
  removed: boolean
  /** Who removed it, as Reddit names it (`removed_by_category`: "reddit", "moderator", "automod_filtered", "deleted"...). Null when it was not removed, or Reddit does not say. */
  removedBy: string | null
  subreddit: string
}

export interface MappedComments {
  comments: RemoteComment[]
  /** Ids (without prefix) hidden behind "load more" stubs that can still be expanded. */
  moreIds: string[]
  /** Fullnames (e.g. "t1_abc") explicitly marked deleted or removed in this read. */
  removedIds: string[]
  /** Deleted or removed comments that were left out. */
  skipped: number
  /**
   * Some comments could not be read and cannot be recovered by expanding `moreIds`: a "continue this thread" stub,
   * nesting cut off by the depth guard, or an unusable morechildren answer.
   */
  incomplete: boolean
}

const DELETED_NAMES = new Set(['[deleted]', '[removed]'])
const DELETED_BODIES = new Set(['[deleted]', '[removed]'])

export function absoluteUrl(permalink: string): string {
  if (/^https?:\/\//i.test(permalink)) return permalink
  return `${REDDIT_ORIGIN}${permalink.startsWith('/') ? '' : '/'}${permalink}`
}

function childrenOf(listing: unknown): unknown[] {
  const data = asRecord(asRecord(listing)?.data)
  return Array.isArray(data?.children) ? data.children : []
}

function commentChildren(listing: unknown): unknown[] | null {
  const root = asRecord(listing)
  if (root?.kind !== 'Listing') return null
  const data = asRecord(root.data)
  return Array.isArray(data?.children) ? data.children : null
}

export function mapPost(thing: unknown): RedditPost | null {
  const node = asRecord(thing)
  const data = asRecord(node?.data)
  if (!data || node?.kind !== 't3') return null
  const fullname = str(data.name) || (str(data.id) ? `t3_${str(data.id)}` : '')
  if (!fullname) return null
  const selftext = str(data.selftext)
  const isSelf = data.is_self === true
  const outbound = str(data.url_overridden_by_dest) || str(data.url)
  const removedCategory = data.removed_by_category
  return {
    fullname,
    title: str(data.title),
    author: str(data.author, '[deleted]'),
    body: selftext || (!isSelf && outbound ? `Link: ${outbound}` : ''),
    permalink: absoluteUrl(str(data.permalink)),
    url: outbound,
    createdAt: isoFromEpochSeconds(data.created_utc),
    score: num(data.score),
    numComments: num(data.num_comments),
    upvoteRatio: num(data.upvote_ratio),
    locked: data.locked === true,
    archived: data.archived === true,
    removed: (typeof removedCategory === 'string' && removedCategory !== '') || DELETED_BODIES.has(selftext.trim()),
    removedBy: typeof removedCategory === 'string' && removedCategory !== '' ? removedCategory : null,
    subreddit: str(data.subreddit)
  }
}

export function mapListing(json: unknown): RedditPost[] | null {
  const root = asRecord(json)
  if (!root || root.kind !== 'Listing') return null
  const children = commentChildren(root)
  if (!children) return null
  return children.flatMap((child) => {
    const post = mapPost(child)
    return post ? [post] : []
  })
}

/** A page of a listing and where the next one starts. */
export interface ListingPage {
  posts: RedditPost[]
  /** Fullname to pass as `after` for the next page; null when the listing ends. */
  after: string | null
  /** The page contained unusable post entries alongside any valid posts. */
  incomplete?: true
}

/** What `after` may look like: a fullname. It goes into the next request's address, so nothing else is accepted. */
const AFTER_TOKEN = /^t[0-9]_[a-z0-9]{1,12}$/i

/**
 * A listing with the token for its next page. A token Reddit gave that is not a fullname makes the whole page unusable (null), not "the end":
 * a listing that cannot be continued must not be taken for one that is complete. A missing or empty token is the end.
 */
export function mapListingPage(json: unknown): ListingPage | null {
  const posts = mapListing(json)
  if (!posts) return null
  const children = commentChildren(json)!
  const incomplete = posts.length < children.length ? true as const : undefined
  const after = asRecord(asRecord(json)?.data)?.after
  if (after !== undefined && after !== null && after !== '' && (typeof after !== 'string' || !AFTER_TOKEN.test(after))) return null
  return { posts, after: typeof after === 'string' && after !== '' ? after : null, ...(incomplete ? { incomplete } : {}) }
}

function mapComment(data: Record<string, unknown>, fallbackBase: string, strict: boolean): RemoteComment | { skipped: string; explicit: boolean } | null {
  const fullname = str(data.name) || (str(data.id) ? `t1_${str(data.id)}` : '')
  if (!fullname) return null
  const author = str(data.author)
  const body = str(data.body)
  if (DELETED_BODIES.has(body.trim()) || data.removal_reason || data.banned_by) return { skipped: fullname, explicit: true }
  // A deleted account whose message is still there: an ordinary reader leaves it out as it always did (nobody is there to answer); a reader that
  // needs every message takes it, and never reads it as a deleted message.
  if (!strict && DELETED_NAMES.has(author)) return { skipped: fullname, explicit: false }
  if (strict && (typeof data.author !== 'string' || typeof data.body !== 'string')) return null
  const permalink = str(data.permalink)
  return {
    externalId: fullname,
    parentExternalId: str(data.parent_id) || null,
    author,
    body,
    url: permalink ? absoluteUrl(permalink) : `${fallbackBase}${str(data.id)}/`,
    postedAt: isoFromEpochSeconds(data.created_utc)
  }
}

/**
 * Flattens a comment tree. Nested replies become entries with `parentExternalId`; deleted and removed
 * comments are skipped (their replies are kept) and their ids are recorded in `removedIds`; "load more" stubs are reported in `moreIds`.
 *
 * `strict` is for a reader that must know whether it saw every message (research): anything in the answer that it cannot account for (a node of
 * an unknown kind, a comment without an author or a text, a stub that names something else than ids, a listing of an unexpected shape) makes the
 * read `incomplete`, and a message of a deleted account is delivered. Without it the tree is read exactly as the ordinary pipeline always read it:
 * what cannot be mapped is left out silently, and only stubs that hide comments make the read incomplete.
 */
export function flattenComments(listing: unknown, postPermalink: string, strict = false): MappedComments {
  const out: MappedComments = { comments: [], moreIds: [], removedIds: [], skipped: 0, incomplete: false }
  const seen = new Set<string>()
  const removed = new Set<string>()
  const doubt = (): void => {
    if (strict) out.incomplete = true
  }
  const visit = (nodes: unknown[], depth: number): void => {
    if (depth > 60) {
      // Pathological nesting: stop instead of overflowing the stack, and say that the rest was not read.
      if (nodes.length > 0) out.incomplete = true
      return
    }
    for (const node of nodes) {
      const thing = asRecord(node)
      const data = asRecord(thing?.data)
      if (!thing || !data) {
        doubt()
        continue
      }
      if (thing.kind === 'more') {
        const ids = (Array.isArray(data.children) ? data.children : []).filter((id): id is string => typeof id === 'string' && id !== '' && id !== '_')
        out.moreIds.push(...ids)
        // A stub without expandable ids ("continue this thread") hides comments that only a deeper page load would show.
        if (ids.length === 0) out.incomplete = true
        else if (!Array.isArray(data.children) || ids.length !== data.children.length) doubt()
        continue
      }
      if (thing.kind !== 't1') {
        doubt()
        continue
      }
      const mapped = mapComment(data, postPermalink, strict)
      if (mapped && 'skipped' in mapped) {
        out.skipped += 1
        if (mapped.explicit && !removed.has(mapped.skipped)) {
          removed.add(mapped.skipped)
          out.removedIds.push(mapped.skipped)
        }
      } else if (mapped && !seen.has(mapped.externalId)) {
        seen.add(mapped.externalId)
        out.comments.push(mapped)
      }
      if (!mapped) doubt()
      // Replies of a skipped comment are still real discussion content.
      if (data.replies) {
        const replies = commentChildren(data.replies)
        if (!replies) doubt()
        visit(replies ?? (strict ? [] : childrenOf(data.replies)), depth + 1)
      }
    }
  }
  const children = commentChildren(listing)
  if (!children) doubt()
  visit(children ?? (strict ? [] : childrenOf(listing)), 0)
  return out
}

export interface MappedThread {
  post: RedditPost
  mapped: MappedComments
}

/** Maps the two-listing response of /comments/<id>.json. `strict`: see `flattenComments`. */
export function mapThread(json: unknown, strict = false): MappedThread | null {
  if (!Array.isArray(json) || json.length < 2) return null
  const posts = mapListing(json[0])
  const post = posts?.[0]
  if (!post) return null
  return { post, mapped: flattenComments(json[1], post.permalink, strict) }
}

/** Items of /api/morechildren.json (a flat list of things). `strict`: see `flattenComments`. */
export function mapMoreChildren(json: unknown, postPermalink: string, strict = false): MappedComments {
  const payload = asRecord(asRecord(json)?.json)
  const things = asRecord(payload?.data)?.things
  const wrapped = { kind: 'Listing', data: { children: Array.isArray(things) ? things : [] } }
  const mapped = flattenComments(wrapped, postPermalink, strict)
  // An error answer or an unexpected shape means the requested ids were not delivered.
  if (!Array.isArray(things) || (strict && Array.isArray(payload?.errors) && payload.errors.length > 0)) mapped.incomplete = true
  return mapped
}

/**
 * The comments of one post that `/api/info.json` returned for the ids asked: each is read as in a strict tree read (a deleted or removed one is
 * named in `removedIds`). A comment of another post is left out. An id the answer does not hold is simply absent: nothing is known of it.
 */
export function mapInfoComments(json: unknown, postFullname: string, postPermalink: string): MappedComments | null {
  const children = commentChildren(json)
  if (!children) return null
  const own = children.filter((child) => {
    const thing = asRecord(child)
    return thing?.kind === 't1' && str(asRecord(thing.data)?.link_id) === postFullname
  })
  return flattenComments({ kind: 'Listing', data: { children: own } }, postPermalink, true)
}

/**
 * `incomplete`, `locked` and `archived` are set only when true, so an ordinary thread looks exactly like it did before the flags existed. `locked` and
 * `archived` are what the ingest reads to open no reply for a post that cannot be answered: without them here that guard saw nothing on Reddit.
 */
export function toDiscussion(post: RedditPost, comments: RemoteComment[], incomplete = false, removedCommentIds: string[] = []): RemoteDiscussion {
  return {
    externalId: post.fullname,
    url: post.permalink,
    title: post.title,
    author: post.author,
    body: post.body,
    postedAt: post.createdAt,
    comments,
    ...(incomplete ? { incomplete: true } : {}),
    ...(removedCommentIds.length > 0 ? { removedCommentIds } : {}),
    ...(post.locked ? { locked: true } : {}),
    ...(post.archived ? { archived: true } : {})
  }
}

export interface AboutInfo {
  displayName: string
  subscribers: number | null
  activeUsers: number | null
  subredditType: string
  submissionType: string
  userIsBanned: boolean
  userIsContributor: boolean
  /** Whether the signed-in account has joined: true or false as Reddit said, null when it did not say (signed out, hidden). */
  userIsSubscriber: boolean | null
  over18: boolean
}

export function mapAbout(json: unknown): AboutInfo | null {
  const root = asRecord(json)
  const data = asRecord(root?.data)
  if (!data || root?.kind !== 't5') return null
  return {
    displayName: str(data.display_name),
    subscribers: num(data.subscribers),
    activeUsers: num(data.accounts_active) ?? num(data.active_user_count),
    subredditType: str(data.subreddit_type, 'public'),
    submissionType: str(data.submission_type, 'any'),
    userIsBanned: data.user_is_banned === true,
    userIsContributor: data.user_is_contributor === true,
    userIsSubscriber: typeof data.user_is_subscriber === 'boolean' ? data.user_is_subscriber : null,
    over18: data.over18 === true || data.over_18 === true
  }
}

/** How a community admits people, from Reddit's `subreddit_type`: only an open or a restricted one is joined by pressing a button. */
function accessOf(type: string): Membership['access'] {
  if (type === 'public' || type === 'archived') return 'open'
  if (type === 'restricted' || type === 'gold_restricted') return 'restricted'
  if (type === 'private' || type === 'employees_only') return 'private'
  return 'unknown'
}

/** What a community's page says about the signed-in account's place in it (DEC-029). Pure. */
export function membershipOf(about: AboutInfo): Membership {
  return { member: about.userIsSubscriber, banned: about.userIsBanned, access: accessOf(about.subredditType) }
}

/** Username from /api/me.json (`{data:{name}}`) or /api/v1/me (`{name}`); null when logged out. */
export function mapMe(json: unknown): string | null {
  const root = asRecord(json)
  const name = str(asRecord(root?.data)?.name) || str(root?.name)
  return /^[A-Za-z0-9_-]{3,20}$/.test(name) ? name : null
}

export interface OwnComment {
  fullname: string
  author: string
  parentFullname: string
  body: string
  permalink: string
  createdAt: string | null
  score: number | null
  subreddit: string
}

export function mapOwnComments(json: unknown): OwnComment[] | null {
  const root = asRecord(json)
  if (!root || root.kind !== 'Listing') return null
  return childrenOf(root).flatMap((node) => {
    const thing = asRecord(node)
    const data = asRecord(thing?.data)
    if (!data || thing?.kind !== 't1') return []
    return [
      {
        fullname: str(data.name),
        author: str(data.author),
        parentFullname: str(data.parent_id),
        body: str(data.body),
        permalink: absoluteUrl(str(data.permalink)),
        createdAt: isoFromEpochSeconds(data.created_utc),
        score: num(data.score),
        subreddit: str(data.subreddit)
      }
    ]
  })
}

// ───────────── the account's inbox (DEC-039) ─────────────
//
// `/message/inbox.json` and `/message/mentions.json` answer with a Listing whose children are t1 (a comment that replied to the account, or named
// it) and t4 (a private message). Reddit documents the t1 fields used here (`name`, `author`, `body`, `parent_id`, `link_id`, `link_title`,
// `subreddit`, `context`, `created_utc`, `type`); whether a live account's answer carries them all is not proven (the Feed's inbox is built on
// the documented shape and local fixtures), so a missing field is made up from the ones that are there, or the item is skipped.

export interface RedditInboxEntry {
  /** The community the item belongs to, as Reddit names it; the connector keeps only the channel's own. */
  subreddit: string
  item: RemoteInboxItem
}

const COMMENT_FULLNAME = /^t1_[a-z0-9]{1,12}$/i
const POST_FULLNAME = /^t3_[a-z0-9]{1,12}$/i
const THREAD_PATH = /^\/r\/([^/]+)\/comments\/([a-z0-9]{1,12})(?:\/([^/?#]*))?/i

/** A mention is what Reddit calls `username_mention`, or anything read from the mentions list. */
const isMentionType = (type: string, subject: string): boolean => /mention/i.test(type) || /username mention/i.test(subject)

/**
 * The items of an inbox or mentions listing, newest first as Reddit lists them. Private messages (t4), deleted authors and removed or deleted bodies
 * are left out; so is a comment that cannot be placed in a post. Null when the answer is not a listing at all.
 */
export function mapInbox(json: unknown, fromMentions: boolean): RedditInboxEntry[] | null {
  const root = asRecord(json)
  if (!root || root.kind !== 'Listing') return null
  const entries: RedditInboxEntry[] = []
  const seen = new Set<string>()
  for (const child of childrenOf(root)) {
    const thing = asRecord(child)
    const data = asRecord(thing?.data)
    if (!thing || !data || thing.kind !== 't1') continue
    const externalId = str(data.name) || (str(data.id) ? `t1_${str(data.id)}` : '')
    const author = str(data.author)
    const body = str(data.body)
    if (!COMMENT_FULLNAME.test(externalId) || seen.has(externalId)) continue
    if (author === '' || DELETED_NAMES.has(author) || DELETED_BODIES.has(body.trim()) || body.trim() === '') continue

    // Where it lives: the `context` path of the item says the community, the post and the comment.
    const context = str(data.context)
    const contextPath = context.split(/[?#]/)[0]
    const thread = THREAD_PATH.exec(contextPath)
    const linkId = str(data.link_id) || (thread ? `t3_${thread[2]}` : '')
    if (!POST_FULLNAME.test(linkId)) continue
    const subreddit = str(data.subreddit) || (thread ? thread[1] : '')
    if (subreddit === '') continue
    const discussionUrl = absoluteUrl(str(data.link_permalink) || (thread ? `/r/${thread[1]}/comments/${thread[2]}/${thread[3] ? `${thread[3]}/` : ''}` : `/comments/${linkId.slice(3)}/`))
    const commentUrl = contextPath !== '' ? absoluteUrl(contextPath) : `${discussionUrl.replace(/\/$/, '')}/${externalId.slice(3)}/`

    seen.add(externalId)
    entries.push({
      subreddit,
      item: {
        kind: fromMentions || isMentionType(str(data.type), str(data.subject)) ? 'mention' : 'reply_to_me',
        discussionExternalId: linkId,
        discussionUrl,
        discussionTitle: str(data.link_title),
        comment: { externalId, parentExternalId: str(data.parent_id) || null, author, body, url: commentUrl, postedAt: isoFromEpochSeconds(data.created_utc) }
      }
    })
  }
  return entries
}
