// The addresses and the ids of Threads as this application writes them.
import type { ThreadsProfile } from './api'

const HOST = /^(?:https?:\/\/)?(?:www\.)?threads\.(?:net|com)\//i

/** The profile an address names, in lower case: "@name", or the profile's address on threads.net or threads.com. Null for anything else, a post included. */
export function handleOf(input: string): string | null {
  const typed = input.trim()
  const name = (value: string): string | null => (/^[a-z0-9._]{1,30}$/i.test(value) ? value.toLowerCase() : null)
  if (typed.startsWith('@')) return name(typed.slice(1))
  if (!HOST.test(typed)) return null
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  return parts.length === 1 && (parts[0] as string).startsWith('@') ? name((parts[0] as string).slice(1)) : null
}

/** A post's or a reply's id as the application stores it. */
export const externalIdOf = (mediaId: string): string => `th:${mediaId}`

export function parseExternalId(id: string | null): string | null {
  return /^th:(\d+)$/.exec(id ?? '')?.[1] ?? null
}

export function profileUrl(profile: ThreadsProfile): string {
  return profile.username ? `https://www.threads.net/@${profile.username}` : 'https://www.threads.net/'
}

/** How a profile is named to the owner: by its handle, else by its name, else by its id. */
export function nameOf(profile: ThreadsProfile): string {
  return profile.username ? `@${profile.username}` : (profile.name ?? profile.id)
}
