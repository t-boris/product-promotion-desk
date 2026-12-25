// The numbers under the posts of a Page: reactions, comments and views.
import type { PostNumbers } from '../../shared/post-numbers'
import { parseExternalId, TOKEN_REFUSED, unreadable } from './answers'
import type { GraphApi, GraphCounts, GraphInsights } from './api'

/** "The number of times your content was played or displayed", counted over the post's whole life: what Meta gives in place of impressions. */
const VIEWS_METRIC = 'post_media_view'

const whole = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null)

/** The views of a post; 'refused' when Facebook does not give them. A refused token stops the reading. */
async function viewsOf(api: GraphApi, id: string): Promise<number | null | 'refused'> {
  const insights = await api.get<GraphInsights>(`${id}/insights`, { metric: VIEWS_METRIC })
  if (insights.ok) return whole((insights.result.data ?? []).find((entry) => entry.name === VIEWS_METRIC)?.values?.[0]?.value)
  if (insights.code === TOKEN_REFUSED) throw unreadable(insights)
  return 'refused'
}

/** The reactions and the comments of a post; null when Facebook does not give this post. A refused token stops the reading. */
async function countsOf(api: GraphApi, id: string): Promise<Pick<PostNumbers, 'likes' | 'comments'> | null> {
  const counts = await api.get<GraphCounts>(id, { fields: 'reactions.summary(total_count).limit(0),comments.filter(stream).summary(total_count).limit(0)' })
  if (counts.ok) return { likes: whole(counts.result.reactions?.summary?.total_count), comments: whole(counts.result.comments?.summary?.total_count) }
  if (counts.code === TOKEN_REFUSED) throw unreadable(counts)
  return null
}

/** The numbers of the posts by their ids in the application. A post Facebook does not give is left out. */
export async function numbersOf(api: GraphApi, posts: { externalId: string }[]): Promise<Record<string, PostNumbers>> {
  const found: Record<string, PostNumbers> = {}
  // Views come from the Page's insights, which Facebook gives only with the permission read_insights and to a Page with enough followers.
  // Refused once, they are not asked for again in this reading: the other two numbers do not depend on them.
  let viewsGiven = true
  for (const post of posts) {
    const id = parseExternalId(post.externalId)
    const counts = id ? await countsOf(api, id) : null
    if (!id || !counts) continue
    const views = viewsGiven ? await viewsOf(api, id) : null
    if (views === 'refused') viewsGiven = false
    found[post.externalId] = { ...counts, views: views === 'refused' ? null : views }
  }
  return found
}
