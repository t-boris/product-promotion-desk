// A post of a Page with its comments, read from Facebook and put in the form of the application.
import type { ConnectorContext, RemoteComment, RemoteDiscussion } from '../../core/ports'
import { COMMENT_FIELDS, COMMENTS_LIMIT, externalIdOf, iso, unreadable } from './answers'
import type { GraphApi, GraphComment, GraphFrom, GraphList, GraphPage, GraphPost } from './api'

function author(ctx: ConnectorContext, page: GraphPage, from: GraphFrom | undefined): string {
  // What the Page itself wrote is the account's own, whoever of its people typed it: nobody to answer.
  if (from?.id === page.id) return ctx.account.identity ?? page.name ?? page.id
  return from?.name ?? 'Somebody on Facebook'
}

/** A post of the Page with the comments under it. */
export async function discussion(ctx: ConnectorContext, api: GraphApi, page: GraphPage, post: GraphPost): Promise<RemoteDiscussion> {
  const url = post.permalink_url ?? `https://www.facebook.com/${post.id}`
  const list = await api.get<GraphList<GraphComment>>(`${post.id}/comments`, { fields: COMMENT_FIELDS, filter: 'stream', order: 'chronological', limit: String(COMMENTS_LIMIT) })
  if (!list.ok) throw unreadable(list)
  const postId = externalIdOf(post.id)
  const comments: RemoteComment[] = (list.result.data ?? []).map((c) => ({
    externalId: externalIdOf(c.id),
    parentExternalId: c.parent?.id ? externalIdOf(c.parent.id) : postId,
    author: author(ctx, page, c.from),
    body: c.message ?? '',
    url: c.permalink_url ?? url,
    postedAt: iso(c.created_time),
    ...(c.is_hidden === undefined ? {} : { hidden: c.is_hidden })
  }))
  const body = post.message ?? ''
  const firstLine = body.split('\n')[0] ?? ''
  return {
    externalId: postId,
    url,
    title: firstLine.length > 100 ? `${firstLine.slice(0, 99)}…` : firstLine,
    // A post with no author named is the Page's own: Facebook names the author of a visitor's post.
    author: author(ctx, page, post.from ?? { id: page.id }),
    body,
    postedAt: iso(post.created_time),
    comments,
    ...(list.result.paging?.next ? { incomplete: true } : {})
  }
}
