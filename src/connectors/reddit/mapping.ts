// Pure mapping from Reddit's documented listing/comment JSON to the connector contract.
// Everything is defensive: a malformed node is skipped instead of failing the whole read.

import type { Membership, RemoteComment, RemoteDiscussion } from '../../core/ports'
import { asRecord, isoFromEpochSeconds, num, str } from '../text'
import { flattenComments, type MappedComments } from './comment-tree'
import { absoluteUrl, childrenOf, commentChildren, DELETED_BODIES, fullnameOf } from './listing'

export { flattenComments, mapInfoComments, mapMoreChildren, type MappedComments } from './comment-tree'
export { mapInbox, type RedditInboxEntry } from './inbox-mapping'
export { absoluteUrl, REDDIT_ORIGIN } from './listing'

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

const removalCategory = (data: Record<string, unknown>): string | null => str(data.removed_by_category) || null

/** The text of a post; a post that only points at an address says which. */
function postBody(data: Record<string, unknown>, outbound: string): string {
  const selftext = str(data.selftext)
  if (selftext) return selftext
  return data.is_self !== true && outbound ? `Link: ${outbound}` : ''
}

export function mapPost(thing: unknown): RedditPost | null {
  const node = asRecord(thing)
  const data = asRecord(node?.data)
  if (!data || node?.kind !== 't3') return null
  const fullname = fullnameOf(data, 't3')
  if (!fullname) return null
  const outbound = str(data.url_overridden_by_dest) || str(data.url)
  const removedBy = removalCategory(data)
  return {
    fullname,
    title: str(data.title),
    author: str(data.author, '[deleted]'),
    body: postBody(data, outbound),
    permalink: absoluteUrl(str(data.permalink)),
    url: outbound,
    createdAt: isoFromEpochSeconds(data.created_utc),
    score: num(data.score),
    numComments: num(data.num_comments),
    upvoteRatio: num(data.upvote_ratio),
    locked: data.locked === true,
    archived: data.archived === true,
    removed: removedBy !== null || DELETED_BODIES.has(str(data.selftext).trim()),
    removedBy,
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

/** The token of the next page; null when the listing ends, undefined when Reddit gave something that is not a token. */
function nextPageToken(after: unknown): string | null | undefined {
  if (after === undefined || after === null || after === '') return null
  return typeof after === 'string' && AFTER_TOKEN.test(after) ? after : undefined
}

/**
 * A listing with the token for its next page. A token Reddit gave that is not a fullname makes the whole page unusable (null), not "the end":
 * a listing that cannot be continued must not be taken for one that is complete. A missing or empty token is the end.
 */
export function mapListingPage(json: unknown): ListingPage | null {
  const posts = mapListing(json)
  if (!posts) return null
  const children = commentChildren(json)!
  const incomplete = posts.length < children.length ? true as const : undefined
  const after = nextPageToken(asRecord(asRecord(json)?.data)?.after)
  if (after === undefined) return null
  return { posts, after, ...(incomplete ? { incomplete } : {}) }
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
