// What was read of an X account, kept while the application runs, and the discussions and Inbox items made of it.
import type { RemoteComment, RemoteDiscussion, RemoteInboxItem } from '../../core/ports'
import type { XPost, XUser } from './api'
import { addressOf, answered, isId, iso, postIdOf, withoutNames } from './posts'

/**
 * What is read of an account: its own posts and answers, and what was written to it, of the last 30 days. Kept while the application runs, so
 * X is asked only for what is newer than what is here: X charges for every post it gives, once a day.
 */
export interface Talk {
  /** The id of the user it was read for: another one signing in starts anew. */
  who: string
  own: Map<string, XPost>
  said: Map<string, XPost>
  /** The handle of each person who wrote, by their id. */
  names: Map<string, string>
}

/** The account itself as its discussions show it: the name its own words stand under, and its handle. */
export interface Self {
  shown: string
  handle: string
}

export const emptyTalk = (who: string): Talk => ({ who, own: new Map<string, XPost>(), said: new Map<string, XPost>(), names: new Map<string, string>() })

/** The newest of the posts, by its id: ids grow with time. */
function newestOf(posts: Map<string, XPost>): string | null {
  let top: bigint | null = null
  for (const id of posts.keys()) {
    const value = BigInt(id)
    if (top === null || value > top) top = value
  }
  return top === null ? null : top.toString()
}

/** What X is asked for: what is newer than the newest post kept, or everything since `floorMs` while nothing is. */
export function newerThan(kept: Map<string, XPost>, floorMs: number): Record<string, string> {
  const newest = newestOf(kept)
  return newest ? { since_id: newest } : { start_time: new Date(floorMs).toISOString().replace(/\.\d{3}Z$/, 'Z') }
}

/** Adds what was read: the account's own posts, and what other people wrote with the names of those people. */
export function remember(talk: Talk, own: XPost[], said: { posts: XPost[]; users: XUser[] }): void {
  for (const post of own) if (isId(post.id)) talk.own.set(post.id, post)
  for (const post of said.posts) if (isId(post.id) && post.author_id !== talk.who) talk.said.set(post.id, post)
  for (const person of said.users) if (person.username) talk.names.set(person.id, person.username)
}

export function forgetBefore(talk: Talk, floorMs: number): void {
  for (const posts of [talk.own, talk.said]) for (const [id, post] of posts) if (Date.parse(post.created_at ?? '') < floorMs) posts.delete(id)
}

/** For sorting: ids grow with time. */
export const oldestFirst = (a: XPost, b: XPost): number => (BigInt(a.id) < BigInt(b.id) ? -1 : 1)
export const newestFirst = (a: XPost, b: XPost): number => (BigInt(a.id) > BigInt(b.id) ? -1 : 1)

const authorName = (name: string | undefined): string => (name ? `@${name}` : 'Somebody on X')

/** The address of a post; X opens one without the name of its writer too. */
const postAddress = (name: string | undefined, id: string): string => (name ? addressOf(name, id) : `https://x.com/i/status/${id}`)

/** The title of a discussion: the first line of its words. */
function titleOf(body: string): string {
  const firstLine = body.split('\n')[0] ?? ''
  return firstLine.length > 100 ? `${firstLine.slice(0, 99)}…` : firstLine
}

/** A post inside the conversation that started with the post `startId`. */
function commentOf(self: Self, talk: Talk, post: XPost, startId: string): RemoteComment {
  const mine = talk.own.has(post.id)
  const name = mine ? self.handle : talk.names.get(post.author_id ?? '')
  return {
    externalId: postIdOf(post.id),
    parentExternalId: postIdOf(answered(post) ?? startId),
    // What the account itself wrote is the account's own: nobody to answer.
    author: mine ? self.shown : authorName(name),
    body: withoutNames(post.text ?? ''),
    url: postAddress(name, post.id),
    postedAt: iso(post.created_at)
  }
}

/** A post of the account with what was said under it: the replies that name the account and the account's own answers, oldest first. */
export function ownDiscussion(self: Self, talk: Talk, root: XPost): RemoteDiscussion {
  const inside = [...talk.own.values(), ...talk.said.values()].filter((post) => post.id !== root.id && post.conversation_id === root.id)
  inside.sort(oldestFirst)
  const comments = inside.map((post) => commentOf(self, talk, post, root.id))
  const body = root.text ?? ''
  return { externalId: postIdOf(root.id), url: addressOf(self.handle, root.id), title: titleOf(body), author: self.shown, body, postedAt: iso(root.created_at), comments }
}

/** A conversation started by somebody else that mentions the account, built from what was already read. */
export function mentionDiscussion(self: Self, talk: Talk, convId: string, mentions: XPost[]): RemoteDiscussion {
  const ownReplies = [...talk.own.values()].filter((post) => post.conversation_id === convId)
  const all = [...mentions, ...ownReplies].sort(oldestFirst)
  const root = all.find((post) => post.id === convId) ?? (all[0] as XPost)
  const rootName = talk.names.get(root.author_id ?? '')
  const author = talk.own.has(root.id) ? self.shown : authorName(rootName)
  const body = withoutNames(root.text ?? '')
  const comments = all.map((post) => commentOf(self, talk, post, convId))
  return { externalId: postIdOf(convId), url: postAddress(rootName, root.id), title: titleOf(body), author, body, postedAt: iso(root.created_at), comments }
}

/** A post of somebody else that mentions the account, as an item of the Inbox. */
export function mentionItem(talk: Talk, post: XPost): RemoteInboxItem {
  const name = talk.names.get(post.author_id ?? '')
  const url = postAddress(name, post.id)
  const body = withoutNames(post.text ?? '')
  const convId = post.conversation_id ?? post.id
  return {
    kind: 'mention',
    discussionExternalId: postIdOf(convId),
    discussionUrl: convId === post.id ? url : postAddress(undefined, convId),
    discussionTitle: titleOf(body),
    comment: { externalId: postIdOf(post.id), parentExternalId: postIdOf(answered(post) ?? convId), author: authorName(name), body, url, postedAt: iso(post.created_at) }
  }
}
