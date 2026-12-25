// The account's inbox (DEC-039).
//
// `/message/inbox.json` and `/message/mentions.json` answer with a Listing whose children are t1 (a comment that replied to the account, or named
// it) and t4 (a private message). Reddit documents the t1 fields used here (`name`, `author`, `body`, `parent_id`, `link_id`, `link_title`,
// `subreddit`, `context`, `created_utc`, `type`); whether a live account's answer carries them all is not proven (the Feed's inbox is built on
// the documented shape and local fixtures), so a missing field is made up from the ones that are there, or the item is skipped.

import type { RemoteInboxItem } from '../../core/ports'
import { asRecord, isoFromEpochSeconds, str } from '../text'
import { absoluteUrl, childrenOf, DELETED_BODIES, DELETED_NAMES, fullnameOf } from './listing'

export interface RedditInboxEntry {
  /** The community the item belongs to, as Reddit names it; the connector keeps only the channel's own. */
  subreddit: string
  item: RemoteInboxItem
}

const COMMENT_FULLNAME = /^t1_[a-z0-9]{1,12}$/i
const POST_FULLNAME = /^t3_[a-z0-9]{1,12}$/i
const THREAD_PATH = /^\/r\/([^/]+)\/comments\/([a-z0-9]{1,12})(?:\/([^/?#]*))?/i

/** A mention is what Reddit calls `username_mention`, or anything read from the mentions list. */
function kindOf(data: Record<string, unknown>, fromMentions: boolean): RemoteInboxItem['kind'] {
  const isMention = fromMentions || /mention/i.test(str(data.type)) || /username mention/i.test(str(data.subject))
  return isMention ? 'mention' : 'reply_to_me'
}

/** Whether there is a person to answer and a text to answer to. */
const isAnswerable = (author: string, body: string): boolean =>
  author !== '' && !DELETED_NAMES.has(author) && !DELETED_BODIES.has(body.trim()) && body.trim() !== ''

interface InboxPlace {
  subreddit: string
  /** Fullname of the post. */
  linkId: string
  discussionUrl: string
  commentUrl: string
}

/** The path of the post an item belongs to: as Reddit gives it, else made from the item's `context`, else from the post's id alone. */
function discussionPath(data: Record<string, unknown>, linkId: string, thread: RegExpExecArray | null): string {
  const given = str(data.link_permalink)
  if (given) return given
  if (!thread) return `/comments/${linkId.slice(3)}/`
  const [, subreddit, postId, slug] = thread
  return `/r/${subreddit}/comments/${postId}/${slug ? `${slug}/` : ''}`
}

/** Where an item lives: its `context` path says the community, the post and the comment. Null when it cannot be placed in a post. */
function placeOf(data: Record<string, unknown>, externalId: string): InboxPlace | null {
  const contextPath = str(data.context).split(/[?#]/)[0]
  const thread = THREAD_PATH.exec(contextPath)
  const linkId = str(data.link_id) || (thread ? `t3_${thread[2]}` : '')
  if (!POST_FULLNAME.test(linkId)) return null
  const subreddit = str(data.subreddit) || (thread ? thread[1] : '')
  if (subreddit === '') return null
  const discussionUrl = absoluteUrl(discussionPath(data, linkId, thread))
  const commentUrl = contextPath !== '' ? absoluteUrl(contextPath) : `${discussionUrl.replace(/\/$/, '')}/${externalId.slice(3)}/`
  return { subreddit, linkId, discussionUrl, commentUrl }
}

function mapInboxEntry(child: unknown, fromMentions: boolean): RedditInboxEntry | null {
  const thing = asRecord(child)
  const data = asRecord(thing?.data)
  if (!data || thing?.kind !== 't1') return null
  const externalId = fullnameOf(data, 't1')
  const author = str(data.author)
  const body = str(data.body)
  if (!COMMENT_FULLNAME.test(externalId) || !isAnswerable(author, body)) return null
  const place = placeOf(data, externalId)
  if (!place) return null
  return {
    subreddit: place.subreddit,
    item: {
      kind: kindOf(data, fromMentions),
      discussionExternalId: place.linkId,
      discussionUrl: place.discussionUrl,
      discussionTitle: str(data.link_title),
      comment: { externalId, parentExternalId: str(data.parent_id) || null, author, body, url: place.commentUrl, postedAt: isoFromEpochSeconds(data.created_utc) }
    }
  }
}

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
    const entry = mapInboxEntry(child, fromMentions)
    if (!entry || seen.has(entry.item.comment.externalId)) continue
    seen.add(entry.item.comment.externalId)
    entries.push(entry)
  }
  return entries
}
