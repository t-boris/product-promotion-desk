// How a post of X and a profile are named and written: their ids, their addresses, and the words of a post as people see them.
import type { XPost } from './api'

export const isId = (id: unknown): id is string => typeof id === 'string' && /^\d{1,25}$/.test(id)

export const iso = (time: string | undefined): string | null => (time && !Number.isNaN(Date.parse(time)) ? new Date(Date.parse(time)).toISOString() : null)

/** The post another one answers; null for a post that starts a conversation. */
export const answered = (post: XPost): string | null => {
  const id = post.referenced_tweets?.find((ref) => ref.type === 'replied_to')?.id
  return isId(id) ? id : null
}

/** A reply as X's pages show it: without the names it begins with, which X puts there for the people it answers. */
export const withoutNames = (text: string): string => text.replace(/^(?:@\w{1,15}\s+)+/, '')

/** X writes every address in a post as a short one of its own, and adds one for a picture: words are compared without addresses. */
export const plain = (value: string): string => withoutNames(value).replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim()

const HOST = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\//i
/** First words of an address that are pages of X itself, not a profile. */
const NOT_A_PROFILE = new Set(['home', 'explore', 'search', 'i', 'settings', 'notifications', 'messages', 'compose', 'hashtag', 'intent', 'share', 'login', 'signup', 'tos', 'privacy', 'jobs', 'about'])

/** The profile an address names ("x.com/name"): the handle in lower case. Null for a post, a list, a search or a page of X itself. */
export function profileOf(input: string): string | null {
  const typed = input.trim()
  if (!HOST.test(typed)) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts.length !== 1) return null
  const handle = (parts[0] as string).replace(/^@/, '').toLowerCase()
  return /^[a-z0-9_]{1,15}$/.test(handle) && !NOT_A_PROFILE.has(handle) ? handle : null
}

/** A post's id as the application stores it. */
export const postIdOf = (id: string): string => `x:${id}`

export function parseExternalId(id: string | null): string | null {
  const hit = /^x:(\d+)$/.exec(id ?? '')
  return hit ? (hit[1] as string) : null
}

export const addressOf = (handle: string, id: string): string => `https://x.com/${handle}/status/${id}`
