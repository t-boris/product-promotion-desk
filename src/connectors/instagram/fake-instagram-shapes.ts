// What the Instagram of the tests holds, and how it writes it in an answer: the shapes Meta's pages show.
import type { HttpRequest, HttpResponse } from '../../core/ports'

export const FAKE_IG_TOKEN = 'IGAAfakeLongLivedTokenOfTheDashboard0123456789abcdefghijklmnopqrstuvwxyz'
export const FAKE_UNIFIED_IG_TOKEN = 'EAAZfakeUnifiedLoginTokenOfTheDashboard0123456789abcdefghijklmnopqrstuvwxyz'
/** How long a token lasts from the moment it is made: 60 days. */
export const FAKE_TOKEN_LIFE_MS = 60 * 24 * 3_600_000
/** The id of the professional account (`user_id`), and the id of the same person inside the app (`id`). */
export const IG_ACCOUNT_ID = '17841400000000009'
export const IG_APP_SCOPED_ID = '9900000000000001'

export interface FakeUnifiedIgAccount {
  id: string
  username: string
  name: string
  followers_count: number
}

/** A Facebook Page Pages Search can find (on graph.facebook.com); a place is one with a location. */
export interface FakePlace {
  id: string
  name: string
  location?: { city?: string; state?: string; country?: string; latitude?: number; longitude?: number }
}

export interface FakeComment {
  id: string
  text: string
  username: string
  created: number
  replies: FakeComment[]
  /** Hidden from other readers by the account. */
  hidden?: boolean
}

export interface FakeMedia {
  id: string
  caption: string | null
  kind: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM'
  /** True when published as a 24-hour Story (`media_type=STORIES`). */
  story?: boolean
  /** Custom picture alt text passed on creation, if any. */
  altText?: string | null
  /** Tagged people passed on creation, if any. */
  userTags?: { username: string; x: number; y: number }[]
  /** The place of the post (`location_id` of the container that was published), if any. */
  locationId?: string
  created: number
  likes: number
  views: number
  /** The addresses Instagram read the files from, in their order. */
  files: { kind: 'IMAGE' | 'VIDEO'; url: string }[]
  /** False for a reel that is shown in the Reels tab only. */
  inFeed: boolean
  comments: FakeComment[]
}

export interface FakeContainer {
  id: string
  body: Record<string, unknown>
  status: string
}

/** One request as the fake reads it: the address without its version and its token, and the two words most addresses are made of. */
export interface FakeCall {
  method: HttpRequest['method']
  path: string
  first: string
  second: string | undefined
  /** Whether the address names a version of the API. */
  versioned: boolean
  query: Record<string, string>
  body: Record<string, unknown>
  /** The names in `fields`, without what is asked inside each. */
  fields: string[]
}

export const ok = (body: unknown): HttpResponse => ({ status: 200, headers: {}, text: JSON.stringify(body) })

export function refused(status: number, code: number, message: string, userMessage?: string): HttpResponse {
  const forPerson = userMessage ? { error_user_title: 'Not possible', error_user_msg: userMessage } : {}
  return { status, headers: {}, text: JSON.stringify({ error: { message, type: 'OAuthException', code, ...forPerson, fbtrace_id: 'Atrace' } }) }
}

/** An object with the asked fields only. */
export const onlyFields = (whole: object, fields: string[]): Record<string, unknown> => Object.fromEntries(Object.entries(whole).filter(([name]) => fields.includes(name)))

function time(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 19)}+0000`
}

export function commentJson(username: string, comment: FakeComment, parentId: string | null, withReplies: boolean): Record<string, unknown> {
  return {
    id: comment.id,
    text: comment.text,
    username: comment.username,
    timestamp: time(comment.created),
    from: { id: comment.username === username ? IG_ACCOUNT_ID : `u-${comment.username}`, username: comment.username },
    ...(parentId ? { parent_id: parentId } : {}),
    hidden: comment.hidden === true,
    ...(withReplies && comment.replies.length > 0 ? { replies: { data: comment.replies.map((reply) => commentJson(username, reply, comment.id, false)) } } : {})
  }
}

export function mediaJson(username: string, item: FakeMedia, fields: string[]): Record<string, unknown> {
  const whole: Record<string, unknown> = {
    id: item.id,
    ...(item.caption !== null ? { caption: item.caption } : {}),
    media_type: item.kind,
    permalink: `https://www.instagram.com/p/C${item.id}/`,
    timestamp: time(item.created),
    username,
    comments_count: item.comments.reduce((n, c) => n + 1 + c.replies.length, 0),
    like_count: item.likes
  }
  return Object.fromEntries(Object.entries(whole).filter(([name]) => name === 'id' || fields.includes(name)))
}

export function findComment(posts: FakeMedia[], id: string): { post: FakeMedia; top: FakeComment; comment: FakeComment } | null {
  for (const post of posts) {
    for (const top of post.comments) {
      if (top.id === id) return { post, top, comment: top }
      const reply = top.replies.find((r) => r.id === id)
      if (reply) return { post, top, comment: reply }
    }
  }
  return null
}
