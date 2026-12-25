// The account's posts with the comments under them, as Instagram gives them, in the shapes the application keeps; and the search among them for
// what a send with a lost answer may have made.
import type { PublishedRef, PublishRequest, RemoteComment, RemoteDiscussion } from '../../core/ports'
import { earliestCreation } from '../reconcile'
import { sameText } from '../text'
import { profileAddress, type InstagramSession, type OwnProfile } from './accounts'
import type { InstagramAnswer, InstagramApi, InstagramComment, InstagramList, InstagramMedia } from './api'
import { commentIdOf, iso, parseExternalId, postIdOf } from './ids'
import { unreadable } from './refusals'

/** How many posts of the account one reading looks at. */
export const FEED_LIMIT = 25
/** Instagram gives at most this many comments of a post, the newest first, and its pages name no way to the older ones. */
export const MOST_COMMENTS = 50
export const POST_FIELDS = 'id,caption,media_type,permalink,timestamp,username,comments_count,like_count'
const REPLY_FIELDS = 'id,text,username,timestamp,from,parent_id,hidden'
const COMMENT_FIELDS = `${REPLY_FIELDS},replies{${REPLY_FIELDS}}`

export const askPosts = (api: InstagramApi, profile: OwnProfile): Promise<InstagramAnswer<InstagramList<InstagramMedia>>> =>
  api.get<InstagramList<InstagramMedia>>(`${profile.accountId}/media`, { fields: POST_FIELDS })

export const askComments = (api: InstagramApi, postId: string): Promise<InstagramAnswer<InstagramList<InstagramComment>>> =>
  api.get<InstagramList<InstagramComment>>(`${postId}/comments`, { fields: COMMENT_FIELDS })

const writerOf = (comment: InstagramComment): string | undefined => comment.username ?? comment.from?.username

function authorOf({ ctx, profile }: InstagramSession, comment: InstagramComment): string {
  const name = writerOf(comment)
  // What the account itself wrote is the account's own: nobody to answer.
  if (name !== undefined && name === profile.username) return ctx.account.identity ?? `@${name}`
  return name ? `@${name}` : 'Somebody on Instagram'
}

/** The comments under a post, each before its replies. `incomplete`: Instagram may have more than it gave. */
async function commentsUnder(session: InstagramSession, post: InstagramMedia, url: string): Promise<{ comments: RemoteComment[]; incomplete: boolean }> {
  // Instagram says how many comments a post has; a post it says nothing about is asked.
  if (post.comments_count === 0) return { comments: [], incomplete: false }
  const list = await askComments(session.api, post.id)
  if (!list.ok) throw unreadable(list)
  const top = list.result.data ?? []
  const one = (comment: InstagramComment, parent: string): RemoteComment => ({
    externalId: commentIdOf(comment.id),
    parentExternalId: parent,
    author: authorOf(session, comment),
    body: comment.text ?? '',
    // Instagram gives a comment no address of its own: it is found under its post.
    url,
    postedAt: iso(comment.timestamp),
    ...(comment.hidden === undefined ? {} : { hidden: comment.hidden })
  })
  const comments: RemoteComment[] = []
  // Instagram gives the newest first; the application keeps a conversation in the order it was written.
  for (const comment of [...top].reverse()) {
    comments.push(one(comment, postIdOf(post.id)))
    for (const reply of comment.replies?.data ?? []) comments.push(one(reply, commentIdOf(comment.id)))
  }
  return { comments, incomplete: list.result.paging?.next !== undefined || top.length >= MOST_COMMENTS }
}

/** Instagram's posts have no title: the first line of the caption stands for it. */
function titleOf(caption: string): string {
  const firstLine = caption.split('\n')[0] ?? ''
  return firstLine.length > 100 ? `${firstLine.slice(0, 99)}…` : firstLine
}

/** A post with its comments, read from Instagram now. */
export async function discussionOf(session: InstagramSession, post: InstagramMedia): Promise<RemoteDiscussion> {
  const { ctx, profile } = session
  const url = post.permalink ?? profileAddress(profile)
  const { comments, incomplete } = await commentsUnder(session, post, url)
  const body = post.caption ?? ''
  return {
    externalId: postIdOf(post.id),
    url,
    title: titleOf(body),
    author: ctx.account.identity ?? (profile.username ? `@${profile.username}` : 'Instagram account'),
    body,
    postedAt: iso(post.timestamp),
    comments,
    ...(incomplete ? { incomplete: true } : {})
  }
}

type IsRecent = (time: string | undefined) => boolean

const postRef = (post: InstagramMedia, profile: OwnProfile): PublishedRef => ({ url: post.permalink ?? profileAddress(profile), externalId: postIdOf(post.id) })

async function findStory({ api, profile }: InstagramSession, recent: IsRecent): Promise<PublishedRef | null> {
  const stories = await api.get<InstagramList<InstagramMedia>>(`${profile.accountId}/stories`, { fields: 'id,media_type,permalink,timestamp' })
  if (!stories.ok) throw unreadable(stories)
  const hit = (stories.result.data ?? []).find((item) => recent(item.timestamp))
  return hit ? postRef(hit, profile) : null
}

async function findPost({ api, profile }: InstagramSession, words: string, recent: IsRecent): Promise<PublishedRef | null> {
  const feed = await askPosts(api, profile)
  if (!feed.ok) throw unreadable(feed)
  const hit = (feed.result.data ?? []).slice(0, FEED_LIMIT).find((item) => sameText(item.caption ?? '', words) && recent(item.timestamp))
  return hit ? postRef(hit, profile) : null
}

async function findReply({ api, profile }: InstagramSession, request: PublishRequest, words: string, recent: IsRecent): Promise<PublishedRef | null> {
  const parent = parseExternalId(request.parentExternalId)
  if (!parent) throw new Error('The post this reply answers was not read through the Instagram API, so the reply cannot be looked for. Look at Instagram and say whether it is there.')
  const list = await api.get<InstagramList<InstagramComment>>(parent.kind === 'comment' ? `${parent.id}/replies` : `${parent.id}/comments`, { fields: REPLY_FIELDS })
  if (!list.ok) throw unreadable(list)
  const hit = (list.result.data ?? []).find((comment) => writerOf(comment) === profile.username && sameText(comment.text ?? '', words) && recent(comment.timestamp))
  return hit ? { url: request.destination, externalId: commentIdOf(hit.id) } : null
}

/** Looks among the account's posts, or under what was answered, for what a send with a lost answer may have made: the same words, not older than the attempt. */
export async function findSent(session: InstagramSession, request: PublishRequest): Promise<PublishedRef | null> {
  const floor = earliestCreation(request)
  const words = request.text.trim()
  const recent: IsRecent = (time) => Date.parse(iso(time) ?? '') >= floor
  if (request.kind !== 'post') return findReply(session, request, words, recent)
  return request.postForm === 'story' ? findStory(session, recent) : findPost(session, words, recent)
}
