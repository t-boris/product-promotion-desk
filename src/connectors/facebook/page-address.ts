// Which Page of Facebook an address names, and the address of a Page. Facebook writes the same Page in several ways: by its short name, by one of
// its numbers, and with its name and number together.
import type { GraphPage } from './api'

export const HOST = /^(?:https?:\/\/)?(?:www\.|m\.|web\.)?(?:facebook|fb)\.com\//i
/** First words of an address that are Facebook's own sections, never the name of a Page. */
const NOT_A_PAGE = new Set(
  'groups share sharer pages watch events marketplace login login.php r.php photo photo.php photos story.php permalink.php reel reels hashtag search gaming help settings friends messages notifications stories videos business ads privacy policies home.php me'.split(' ')
)

/** The address as a URL; null when it is not one of Facebook's. */
function facebookUrl(typed: string): URL | null {
  if (!HOST.test(typed)) return null
  try {
    return new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`)
  } catch {
    return null
  }
}

const pageNumber = (value: string | null | undefined): string | null => (value && /^\d{5,}$/.test(value) ? value : null)

/** The Page an address of one word names: "natalmystic", or the number at the end of "Some-Name-1000…". */
function pageOfWord(word: string): string | null {
  if (NOT_A_PAGE.has(word)) return null
  const numbered = /^[a-z0-9.-]+-(\d{8,})$/.exec(word)
  if (numbered) return numbered[1] as string
  return /^[a-z0-9.]{3,}$/.test(word) ? word : null
}

/**
 * The Page an address names: its name ("natalmystic") or its number. Null for anything that is not the address of a Page itself: a group, a
 * share link, a post. A share link is refused because it does not say which Page it is, and the token is checked against the Page.
 */
export function pageOf(input: string): string | null {
  const url = facebookUrl(input.trim())
  if (!url) return null
  const parts = url.pathname.split('/').filter(Boolean)
  const first = (parts[0] ?? '').toLowerCase()
  if (first === 'profile.php') return pageNumber(url.searchParams.get('id'))
  // "people/Some-Name/1000…" and "p/Some-Name-1000…": the number at the end is the Page.
  if (first === 'people') return pageNumber(parts[2])
  if (first === 'p') return pageNumber(/(?:^|-)(\d+)$/.exec(parts[1] ?? '')?.[1])
  return parts.length === 1 ? pageOfWord(first) : null
}

/** Facebook ignores the case and the dots of a Page's name. */
export const sameName = (a: string, b: string): boolean => a.toLowerCase().replaceAll('.', '') === b.toLowerCase().replaceAll('.', '')

/** The Page's own address as Facebook gives it; made from its short name or its number when Facebook leaves the link out. */
export const pageAddress = (page: GraphPage): string => page.link ?? (page.username ? `https://www.facebook.com/${page.username}` : `https://www.facebook.com/${page.id}`)
