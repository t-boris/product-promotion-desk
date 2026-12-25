// The profile's posts and the replies under them, in the shape the application reads a discussion in.
import type { ConnectorContext, RemoteComment, RemoteDiscussion } from '../../core/ports'
import { externalIdOf, profileUrl } from './address'
import { REPLY_FIELDS, iso, type ThreadsApi, type ThreadsList, type ThreadsMedia, type ThreadsProfile } from './api'
import { unreadable } from './refusal'

function authorOf(ctx: ConnectorContext, profile: ThreadsProfile, item: ThreadsMedia, own: boolean): string {
  // What the profile itself wrote is the account's own: nobody to answer.
  if (own || (item.username !== undefined && item.username === profile.username)) return ctx.account.identity ?? (profile.username ? `@${profile.username}` : profile.id)
  // Threads gives the name of a public profile only.
  return item.username ? `@${item.username}` : 'Somebody on Threads'
}

/** A post of the profile with the replies under it, read from Threads at this moment. */
export async function readDiscussion(ctx: ConnectorContext, api: ThreadsApi, profile: ThreadsProfile, post: ThreadsMedia): Promise<RemoteDiscussion> {
  const url = post.permalink ?? profileUrl(profile)
  const postId = externalIdOf(post.id)
  let comments: RemoteComment[] = []
  let incomplete = false
  // Threads says whether a post has replies; a post it says nothing about is asked.
  if (post.has_replies !== false) {
    const list = await api.get<ThreadsList<ThreadsMedia>>(`${post.id}/conversation`, { fields: REPLY_FIELDS, reverse: 'false' })
    if (!list.ok) throw unreadable(list)
    comments = (list.result.data ?? []).map((reply) => ({
      externalId: externalIdOf(reply.id),
      parentExternalId: reply.replied_to?.id ? externalIdOf(reply.replied_to.id) : postId,
      author: authorOf(ctx, profile, reply, reply.is_reply_owned_by_me === true),
      body: reply.text ?? '',
      url: reply.permalink ?? url,
      postedAt: iso(reply.timestamp),
      // Threads says of each reply whether the account hid it.
      ...(reply.hide_status ? { hidden: reply.hide_status === 'HIDDEN' } : {})
    }))
    incomplete = list.result.paging?.next !== undefined
  }
  const body = post.text ?? ''
  const firstLine = body.split('\n')[0] ?? ''
  return {
    externalId: postId,
    url,
    title: firstLine.length > 100 ? `${firstLine.slice(0, 99)}…` : firstLine,
    author: authorOf(ctx, profile, post, true),
    body,
    postedAt: iso(post.timestamp),
    comments,
    ...(incomplete ? { incomplete: true } : {})
  }
}
