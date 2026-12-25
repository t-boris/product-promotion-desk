// Reads the comment trees of Reddit's answers (a thread, the expanded stubs, comments asked for by id) into a flat list.

import type { RemoteComment } from '../../core/ports'
import { asRecord, isoFromEpochSeconds, str } from '../text'
import { absoluteUrl, childrenOf, commentChildren, DELETED_BODIES, DELETED_NAMES, fullnameOf } from './listing'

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

/** Nesting beyond this is pathological: reading stops instead of overflowing the stack. */
const MAX_DEPTH = 60

/** The text itself is gone, or Reddit says that somebody took the comment down. */
function isTakenDown(data: Record<string, unknown>): boolean {
  return DELETED_BODIES.has(str(data.body).trim()) || Boolean(data.removal_reason) || Boolean(data.banned_by)
}

function mapComment(data: Record<string, unknown>, fallbackBase: string, strict: boolean): RemoteComment | { skipped: string; explicit: boolean } | null {
  const fullname = fullnameOf(data, 't1')
  if (!fullname) return null
  if (isTakenDown(data)) return { skipped: fullname, explicit: true }
  const author = str(data.author)
  // A deleted account whose message is still there: an ordinary reader leaves it out as it always did (nobody is there to answer); a reader that
  // needs every message takes it, and never reads it as a deleted message.
  if (!strict && DELETED_NAMES.has(author)) return { skipped: fullname, explicit: false }
  if (strict && (typeof data.author !== 'string' || typeof data.body !== 'string')) return null
  const permalink = str(data.permalink)
  return {
    externalId: fullname,
    parentExternalId: str(data.parent_id) || null,
    author,
    body: str(data.body),
    url: permalink ? absoluteUrl(permalink) : `${fallbackBase}${str(data.id)}/`,
    postedAt: isoFromEpochSeconds(data.created_utc)
  }
}

/** One walk through a comment tree. What `strict` changes is said at `flattenComments`. */
class CommentTreeReading {
  readonly out: MappedComments = { comments: [], moreIds: [], removedIds: [], skipped: 0, incomplete: false }
  private readonly seen = new Set<string>()
  private readonly removed = new Set<string>()

  constructor(
    private readonly postPermalink: string,
    private readonly strict: boolean
  ) {}

  readListing(listing: unknown, depth: number): void {
    const children = commentChildren(listing)
    if (!children) this.doubt()
    this.readNodes(children ?? (this.strict ? [] : childrenOf(listing)), depth)
  }

  /** Something in the answer cannot be accounted for: only a strict reader minds. */
  private doubt(): void {
    if (this.strict) this.out.incomplete = true
  }

  private readNodes(nodes: unknown[], depth: number): void {
    if (depth > MAX_DEPTH) {
      // Say that the rest was not read.
      if (nodes.length > 0) this.out.incomplete = true
      return
    }
    for (const node of nodes) this.readNode(node, depth)
  }

  private readNode(node: unknown, depth: number): void {
    const thing = asRecord(node)
    const data = asRecord(thing?.data)
    if (data && thing?.kind === 'more') this.takeStub(data.children)
    else if (data && thing?.kind === 't1') {
      this.takeComment(data)
      // Replies of a skipped comment are still real discussion content.
      if (data.replies) this.readListing(data.replies, depth + 1)
    } else this.doubt()
  }

  private takeStub(children: unknown): void {
    const named: unknown[] = Array.isArray(children) ? children : []
    const ids = named.filter((id): id is string => typeof id === 'string' && id !== '' && id !== '_')
    this.out.moreIds.push(...ids)
    // A stub without expandable ids ("continue this thread") hides comments that only a deeper page load would show.
    if (ids.length === 0) this.out.incomplete = true
    else if (ids.length !== named.length) this.doubt()
  }

  private takeComment(data: Record<string, unknown>): void {
    const mapped = mapComment(data, this.postPermalink, this.strict)
    if (!mapped) this.doubt()
    else if ('skipped' in mapped) this.skip(mapped)
    else if (!this.seen.has(mapped.externalId)) {
      this.seen.add(mapped.externalId)
      this.out.comments.push(mapped)
    }
  }

  private skip(comment: { skipped: string; explicit: boolean }): void {
    this.out.skipped += 1
    if (!comment.explicit || this.removed.has(comment.skipped)) return
    this.removed.add(comment.skipped)
    this.out.removedIds.push(comment.skipped)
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
  const reading = new CommentTreeReading(postPermalink, strict)
  reading.readListing(listing, 0)
  return reading.out
}

const reportsErrors = (payload: Record<string, unknown> | null): boolean => Array.isArray(payload?.errors) && payload.errors.length > 0

/** Items of /api/morechildren.json (a flat list of things). `strict`: see `flattenComments`. */
export function mapMoreChildren(json: unknown, postPermalink: string, strict = false): MappedComments {
  const payload = asRecord(asRecord(json)?.json)
  const things = asRecord(payload?.data)?.things
  const wrapped = { kind: 'Listing', data: { children: Array.isArray(things) ? things : [] } }
  const mapped = flattenComments(wrapped, postPermalink, strict)
  // An error answer or an unexpected shape means the requested ids were not delivered.
  if (!Array.isArray(things) || (strict && reportsErrors(payload))) mapped.incomplete = true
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
