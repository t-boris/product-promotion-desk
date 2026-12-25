// What the Graph API of the tests holds, and how it writes it in an answer.
import type { HttpResponse } from '../../core/ports'
import type { FakeFacebook } from './fake-facebook'

export const FAKE_PAGE_TOKEN = 'EAAfakePageTokenForTests0123456789abcdefghijklmnopqrstuvwxyzABCDEFGH'
export const FAKE_USER_TOKEN = 'EAAfakeUserTokenForTests0123456789abcdefghijklmnopqrstuvwxyzABCDEFGH'
export const PAGE_ID = '100200300400'

export interface FakePost {
  id: string
  message: string
  created: number
  fromId: string
  fromName: string
  photos: number
  link: string | null
  reactions: number
  /** False while the Page keeps the post for its time. */
  published: boolean
  /** Seconds since 1970 of the time the post is kept for; null for a post published at once. */
  scheduledFor: number | null
  /** What Facebook counts as views of the post. */
  views: number
  /** The id of the place the post was published with (`place`), or null. */
  place: string | null
}

/** A Page Pages Search can find; a place is one with a location. */
export interface FakePlace {
  id: string
  name: string
  location?: { city?: string; state?: string; country?: string; latitude?: number; longitude?: number }
}

export interface FakeComment {
  id: string
  postId: string
  parentId: string | null
  message: string
  created: number
  fromId: string
  fromName: string
  /** Hidden from other readers by the Page. */
  hidden?: boolean
}

export interface FakeReel {
  id: string
  uploaded: boolean
  fileName: string | null
  fileSize: number | null
  finished: boolean
  description: string
  updatedTime: number
  looksLeft: number
  error: string | null
  published: boolean
  /** The place its last step named (`place`), or null. */
  place: string | null
}

/** One request to the Graph API as the fake reads it: the address without its version, and the parameters without the token. */
export interface FakeCall {
  method: string
  path: string
  params: Record<string, string>
  /** The files of a form, each as "field:name". */
  files: string[]
}

export const ok = (result: unknown): HttpResponse => ({ status: 200, headers: {}, text: JSON.stringify(result) })

export function no(code: number, message: string, status = 400): HttpResponse {
  return { status, headers: {}, text: JSON.stringify({ error: { message, type: 'OAuthException', code } }) }
}

/** The name of the file sent as `source`; undefined when none was. */
export const sourceOf = (files: string[]): string | undefined => files.find((f) => f.startsWith('source:'))?.slice('source:'.length)

function time(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+0000')
}

export function postJson(fake: FakeFacebook, post: FakePost): Record<string, unknown> {
  const all = fake.comments.filter((c) => c.postId === post.id)
  return {
    id: post.id,
    ...(post.message ? { message: post.message } : {}),
    created_time: time(post.created),
    permalink_url: `https://www.facebook.com/${fake.page.username ?? fake.page.id}/posts/${post.id.split('_')[1]}`,
    from: { id: post.fromId, name: post.fromName },
    is_published: post.published,
    ...(post.scheduledFor !== null ? { scheduled_publish_time: post.scheduledFor } : {}),
    reactions: { data: [], summary: { total_count: post.reactions } },
    comments: { data: [], summary: { total_count: all.length } }
  }
}

export function commentJson(fake: FakeFacebook, comment: FakeComment): Record<string, unknown> {
  const own = comment.fromId === fake.page.id
  return {
    id: comment.id,
    message: comment.message,
    created_time: time(comment.created),
    permalink_url: `https://www.facebook.com/${fake.page.username ?? fake.page.id}/posts/${comment.postId.split('_')[1]}?comment_id=${comment.id.split('_')[1]}`,
    ...(own || fake.namesAuthors ? { from: { id: comment.fromId, name: comment.fromName } } : {}),
    ...(comment.parentId ? { parent: { id: comment.parentId } } : {}),
    is_hidden: comment.hidden === true
  }
}
