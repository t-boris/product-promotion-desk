// How things of Instagram are named here: a profile by its address, a post and a comment by the id the application stores, a time by Instagram's writing.

const HOST = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i
/** First words of an address that are pages of Instagram itself, not a profile. */
const NOT_A_PROFILE = new Set(['p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'direct', 'tv', 'about', 'developer', 'legal'])

/** The profile an address names, in lower case: "@name", or the profile's address on instagram.com. Null for anything else, a post included. */
export function handleOf(input: string): string | null {
  const typed = input.trim()
  const name = (value: string): string | null => (/^[a-z0-9._]{1,30}$/i.test(value) && !NOT_A_PROFILE.has(value.toLowerCase()) ? value.toLowerCase() : null)
  if (typed.startsWith('@')) return name(typed.slice(1))
  if (!HOST.test(typed)) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  return parts.length === 1 ? name(parts[0] as string) : null
}

/** A post's id and a comment's id as the application stores them: a reply is made at another address for each. */
export const postIdOf = (mediaId: string): string => `ig:m:${mediaId}`
export const commentIdOf = (commentId: string): string => `ig:c:${commentId}`

export function parseExternalId(id: string | null): { kind: 'post' | 'comment'; id: string } | null {
  const hit = /^ig:([mc]):(\d+)$/.exec(id ?? '')
  return hit ? { kind: hit[1] === 'm' ? 'post' : 'comment', id: hit[2] as string } : null
}

/** Instagram writes a time as "2026-11-20T10:00:00+0000". */
export function iso(time: string | undefined): string | null {
  if (!time) return null
  const ms = Date.parse(time.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}
