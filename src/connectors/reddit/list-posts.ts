// The posts of a community since a moment, page by page (DEC-040).

import type { BrowserPage, PostListOptions, RemoteDiscussion } from '../../core/ports'
import { RedditApi } from './api'
import { refusalError } from './auth'
import { toDiscussion, type ListingPage, type RedditPost } from './mapping'

/** Posts asked for in one page (Reddit's own maximum), and the most pages read whatever `max` and `since` say: 1000 posts. */
const LIST_PAGE_SIZE = 100
const LIST_MAX_PAGES = 10

/** The posts wanted by a caller, collected from the pages in the order Reddit lists them. */
class PostCollection {
  readonly posts: RemoteDiscussion[] = []
  private readonly seen = new Set<string>()
  private readonly sinceMs: number

  constructor(private readonly options: PostListOptions) {
    this.sinceMs = Date.parse(options.since)
  }

  /** Takes the posts of a page. True when the collection is complete: a post older than `since` was met, or there are `max` posts. */
  take(listed: RedditPost[]): boolean {
    for (const post of listed) {
      if (post.createdAt !== null && Date.parse(post.createdAt) < this.sinceMs) return true
      if (post.removed) {
        this.options.onRemoved?.(post.fullname)
        continue
      }
      if (this.seen.has(post.fullname)) continue
      this.seen.add(post.fullname)
      this.posts.push(toDiscussion(post, [], false))
      if (this.posts.length >= this.options.max) return true
    }
    return false
  }
}

async function readPage(page: BrowserPage, api: RedditApi, sub: string, number: number, after: string | null): Promise<ListingPage> {
  const read = await api.listingPage(sub, LIST_PAGE_SIZE, after)
  if (!read.ok) throw await refusalError(page, api, read, `Could not read page ${number} of the posts of r/${sub}: ${read.reason}`)
  return read.value
}

/**
 * Tells a caller that handles partial reads that a page held posts that could not be read, and returns whether it was told. A listing of which
 * nothing at all could be read is a failure, not a partial read.
 */
function reportUnreadable(read: ListingPage, collected: RemoteDiscussion[], options: PostListOptions): boolean {
  if (!read.incomplete || !options.onPartial) return false
  const error = new Error('The community listing contains unreadable posts.')
  if (read.posts.length === 0 && collected.length === 0) throw error
  options.onPartial(error)
  return true
}

/** A page with no post cannot lead anywhere, whatever token it carries. */
const isLastPage = (read: ListingPage): boolean => read.after === null || read.posts.length === 0

/**
 * DEC-040: the posts of the community written since `since`, newest first, at most `max` (and never more than LIST_MAX_PAGES pages of
 * LIST_PAGE_SIZE), each WITHOUT its comments. Read-only, through the account's signed-in page; no thread is ever opened.
 *
 * Not probed against live Reddit: that `/new.json` pages with `after=<fullname of the last post>` as written here, that the listing is strictly
 * newest first, and how Reddit rates a month of such reads are all unproven until the owner runs it on a real account.
 *
 * It stops at the first of: a post older than `since` (compared by `created_utc`; a post with no time is never older and is kept; the listing is
 * taken as newest first, so one out-of-order post ends the read there and the posts after it are not read), `max` posts collected, no next page,
 * the page ceiling. Removed posts are left out, as `fetchActivity` leaves them out.
 *
 * Only callers that explicitly handle a partial read (research) can take the posts from the completed pages on failure.
 * Triage needs the entire window before advancing its cursor, so the default is still all or nothing.
 */
export async function listNewPosts(
  page: BrowserPage,
  sub: string,
  options: PostListOptions,
  pace: { pacingMs: number; sleep(ms: number): Promise<void> }
): Promise<RemoteDiscussion[]> {
  const api = new RedditApi(page)
  const collection = new PostCollection(options)
  let after: string | null = null
  for (let number = 1; number <= LIST_MAX_PAGES; number += 1) {
    if (number > 1 && pace.pacingMs > 0) await pace.sleep(pace.pacingMs)
    let read: ListingPage
    try {
      read = await readPage(page, api, sub, number, after)
    } catch (error) {
      if (!collection.posts.length || !options.onPartial) throw error
      options.onPartial(error)
      break
    }
    const partial = reportUnreadable(read, collection.posts, options)
    if (collection.take(read.posts) || partial || isLastPage(read)) break
    after = read.after
  }
  return collection.posts
}
