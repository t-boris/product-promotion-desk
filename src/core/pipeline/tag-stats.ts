// The numbers of the tags of the Feed. Every number here is counted by the application from the posts it holds and from the numbers the SITES showed for them:
// the AI only names the tags and says which post carries which (finding-tags.ts); it counts nothing. A number a site did not show stays missing, never zero.

import type { FeedPeriod, Id, TagStat, TagsView } from '../../shared/types'
import { dayRange, localDay } from '../../shared/local-day'

const DAY_MS = 86_400_000
/** The days the small picture of a tag shows. */
export const TAG_DAYS = 30

/** One noted post as the counting reads it. */
export interface TaggedPost {
  id: Id
  /** When the application first saw the post. */
  createdAt: string
  replies: number | null
  score: number | null
  /** The AI has been through this post (it may have given it no tag at all). */
  tagged: boolean
  tagIds: Id[]
}

export interface TagName {
  id: Id
  name: string
}

/** A tag while it is counted: the numbers the sites showed for its posts of the period are kept one by one, and summed at the end. */
interface TagCount extends Pick<TagStat, 'id' | 'name' | 'posts' | 'before' | 'known' | 'daily'> {
  replies: number[]
  scores: number[]
}

function countCurrent(count: TagCount, post: TaggedPost): void {
  count.posts += 1
  if (post.replies !== null) count.replies.push(post.replies)
  if (post.score !== null) count.scores.push(post.score)
  if (post.replies !== null || post.score !== null) count.known += 1
}

type Age = 'current' | 'before' | 'older'

/** Whether a post was noted in the period that ends now, in the one before it, or earlier than both. */
function ageOf(at: number, now: number, days: FeedPeriod): Age {
  if (at >= now - days * DAY_MS) return 'current'
  return at >= now - 2 * days * DAY_MS ? 'before' : 'older'
}

/** Counts a post for each tag it carries. `day`: its column in the days of the small picture, when it is one of them. */
function countPost(counts: ReadonlyMap<Id, TagCount>, post: TaggedPost, age: Age, day: number | undefined): void {
  for (const id of post.tagIds) {
    const count = counts.get(id)
    if (!count) continue
    if (age === 'current') countCurrent(count, post)
    if (age === 'before') count.before += 1
    if (day !== undefined) count.daily[day] += 1
  }
}

/** The sum of the numbers that were shown; null when none was. */
const sumShown = (numbers: readonly number[]): number | null => (numbers.length > 0 ? numbers.reduce((a, b) => a + b, 0) : null)

/** The tags the period has posts of, ranked. */
function ranked(counts: Iterable<TagCount>): TagStat[] {
  return [...counts]
    .filter((count) => count.posts > 0)
    .map(({ replies, scores, ...count }): TagStat => ({ ...count, replies: sumShown(replies), score: sumShown(scores) }))
    .sort((a, b) => b.posts - a.posts || (b.replies ?? -1) - (a.replies ?? -1) || a.name.localeCompare(b.name))
}

/**
 * The tags of a period: for each tag, how many noted posts of the period carry it (and of the period before, to tell a tag that grows from one that fades),
 * the comments and the score the sites showed for them, and its posts of each of the last thirty days. Ranked by how many posts it has, then by its comments, then
 * by name. `posts` counts every noted post of the period and `untagged` the ones the AI has not been through yet.
 */
export function countTags(input: { tags: readonly TagName[]; posts: readonly TaggedPost[]; days: FeedPeriod; channelId: Id | null; now: Date; offsetMinutes: number }): TagsView {
  const now = input.now.getTime()
  const thirty = now - TAG_DAYS * DAY_MS
  const today = localDay(input.now, input.offsetMinutes)
  const days = dayRange(localDay(now - (TAG_DAYS - 1) * DAY_MS, input.offsetMinutes), today)
  const column = new Map(days.map((day, i) => [day, i]))
  const counts = new Map<Id, TagCount>(input.tags.map((tag) => [tag.id, { id: tag.id, name: tag.name, posts: 0, before: 0, known: 0, daily: days.map(() => 0), replies: [], scores: [] }]))
  let posts = 0
  let untagged = 0
  let beforeTagged = 0
  for (const post of input.posts) {
    const at = Date.parse(post.createdAt)
    if (!Number.isFinite(at) || at > now + 60_000) continue
    const age = ageOf(at, now, input.days)
    if (age === 'current') {
      posts += 1
      if (!post.tagged) untagged += 1
    }
    if (age === 'before' && post.tagged && post.tagIds.length > 0) beforeTagged += 1
    countPost(counts, post, age, at >= thirty ? column.get(localDay(at, input.offsetMinutes)) : undefined)
  }
  return { days: input.days, channelId: input.channelId, tags: ranked(counts.values()), posts, untagged, compared: beforeTagged > 0 }
}
