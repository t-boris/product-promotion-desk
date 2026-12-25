// What a send may have made on a Page: the address of a post, and the search for a post, a Reel or a reply whose answer was lost.
import { noteProblem } from '../../shared/problems'
import type { PublishedRef, PublishRequest } from '../../core/ports'
import { earliestCreation } from '../reconcile'
import { sameText, wordsWithLink } from '../text'
import { COMMENT_FIELDS, COMMENTS_LIMIT, externalIdOf, FEED_LIMIT, iso, parseExternalId, POST_FIELDS, unreadable } from './answers'
import type { GraphApi, GraphComment, GraphFrom, GraphList, GraphPage, GraphPost } from './api'

/** The address Facebook gives the post or the comment; its plain address by id when Facebook does not say. */
export async function addressOf(api: GraphApi, id: string): Promise<string> {
  try {
    const made = await api.get<{ permalink_url?: string }>(id, { fields: 'permalink_url' })
    // Facebook writes the address of a video from the site's root.
    if (made.ok && made.result.permalink_url) return made.result.permalink_url.startsWith('/') ? `https://www.facebook.com${made.result.permalink_url}` : made.result.permalink_url
  } catch (error) {
    // Published all the same: the address by id opens it.
    noteProblem('facebook', 'The address of a published post could not be read', error)
  }
  return `https://www.facebook.com/${id}`
}

/** What a publication of one attempt looks like: its words, and the earliest time it can have. */
interface Attempt {
  words: string
  floor: number
}

/** The Page's own post or comment, with the words of the attempt, not older than it. */
const madeBy = (page: GraphPage, attempt: Attempt) => (item: { message?: string; created_time?: string; from?: GraphFrom }): boolean =>
  (item.from === undefined || item.from.id === page.id) && sameText(item.message ?? '', attempt.words) && Date.parse(iso(item.created_time) ?? '') >= attempt.floor

const refTo = (hit: { id: string; permalink_url?: string }): PublishedRef => ({ url: hit.permalink_url ?? `https://www.facebook.com/${hit.id}`, externalId: externalIdOf(hit.id) })

type GraphReel = { id: string; description?: string; updated_time?: string | number; created_time?: string | number }

/** The time of a Reel in milliseconds: Facebook writes it in seconds or in words. */
const reelTime = (time: string | number | undefined): number => (/^\d+$/.test(String(time ?? '')) ? Number(time) * 1000 : Date.parse(iso(String(time ?? '')) ?? ''))

/** A Reel is looked for among the Page's Reels (the guide's "Get a List of Reels"): by its description and its time. */
async function findReel(api: GraphApi, page: GraphPage, attempt: Attempt): Promise<PublishedRef | null> {
  const reels = await api.get<GraphList<GraphReel>>(`${page.id}/video_reels`)
  if (!reels.ok) throw unreadable(reels)
  const hit = (reels.result.data ?? []).find((item) => sameText(item.description ?? '', attempt.words) && reelTime(item.updated_time ?? item.created_time) >= attempt.floor)
  return hit ? { url: await addressOf(api, hit.id), externalId: externalIdOf(hit.id) } : null
}

async function findPost(api: GraphApi, page: GraphPage, attempt: Attempt): Promise<PublishedRef | null> {
  const feed = await api.get<GraphList<GraphPost>>(`${page.id}/feed`, { fields: POST_FIELDS, limit: String(FEED_LIMIT) })
  if (!feed.ok) throw unreadable(feed)
  const hit = (feed.result.data ?? []).find(madeBy(page, attempt))
  return hit ? refTo(hit) : null
}

async function findReply(api: GraphApi, page: GraphPage, attempt: Attempt, parentExternalId: string | null): Promise<PublishedRef | null> {
  const parent = parseExternalId(parentExternalId)
  if (!parent) throw new Error('The comment this reply answers was not read through the Page\'s API, so the reply cannot be looked for. Look at Facebook and say whether it is there.')
  const list = await api.get<GraphList<GraphComment>>(`${parent}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', order: 'reverse_chronological', limit: String(COMMENTS_LIMIT) })
  if (!list.ok) throw unreadable(list)
  const hit = (list.result.data ?? []).find(madeBy(page, attempt))
  return hit ? refTo(hit) : null
}

/** Looks in the Page's posts, or under the answered comment, for what a send with a lost answer may have made: the Page's own, with the same words, not older than the attempt. */
export async function findMade(api: GraphApi, page: GraphPage, request: PublishRequest): Promise<PublishedRef | null> {
  const attempt: Attempt = { floor: earliestCreation(request), words: wordsWithLink(request) }
  if (request.kind !== 'post') return findReply(api, page, attempt, request.parentExternalId)
  return request.videoAs === 'reel' ? findReel(api, page, attempt) : findPost(api, page, attempt)
}

/** The post Facebook keeps for the request's time with the request's words. */
export async function findKept(api: GraphApi, page: GraphPage, request: PublishRequest): Promise<string | null> {
  const list = await api.get<GraphList<GraphPost>>(`${page.id}/scheduled_posts`, { fields: 'id,message,scheduled_publish_time', limit: '100' })
  if (!list.ok) throw unreadable(list)
  const at = Math.floor(Date.parse(request.publishAt ?? '') / 1000)
  const seconds = (time: number | string | undefined): number => (typeof time === 'number' ? time : Math.floor(Date.parse(iso(time) ?? '') / 1000))
  const words = wordsWithLink(request)
  const hit = (list.result.data ?? []).find((post) => seconds(post.scheduled_publish_time) === at && sameText(post.message ?? '', words))
  return hit ? externalIdOf(hit.id) : null
}
