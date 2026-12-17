// The place a published post carries (feature default-location-on-published-posts-miami-fl). One application-wide place, "Miami, Florida" unless
// the owner writes another, which a product and a channel may each override (DEC-002); the most specific one wins, and it is read at the moment
// the post is sent, not when it was approved. Only posts get it, never replies, and only on platforms where the application sets a place (DEC-003).

/** The application-wide place until the owner writes another (REQ-002). */
export const DEFAULT_POST_LOCATION = 'Miami, Florida'

/** The longest place the owner may write: a place is a few words, not a text. */
export const MAX_LOCATION_LENGTH = 120

/**
 * The platforms whose posts get a place: in the composer of the AI browser (a location field Instagram and Facebook are known to have) and through
 * their APIs (Instagram `location_id`, Facebook `place`: DEC-004). Threads is left out until its composer is seen to have one (I-7); Reddit has none.
 */
const LOCATION_PLATFORMS: ReadonlySet<string> = new Set(['instagram', 'facebook'])

/** Whether the application puts a place on posts of this platform. Only these channels show the field, and only their posts can be marked. */
export const takesLocation = (platform: string): boolean => LOCATION_PLATFORMS.has(platform)

/** A place as written, trimmed and with its spaces made single; null when nothing is written. */
export function cleanLocation(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const flat = value.replace(/\s+/g, ' ').trim()
  return flat === '' ? null : flat
}

/** The place the owner would call the same: case, spaces and punctuation around the words do not count ("miami,florida" is "Miami, Florida"). */
export function placeKey(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, ' ')
    .trim()
}

/** Whether two names are the same place by `placeKey`. Never a prefix or a likeness: "Miami, Florida Beach" is another place. */
export const samePlace = (a: string, b: string): boolean => placeKey(a) !== '' && placeKey(a) === placeKey(b)

/**
 * The place a post on this channel gets, most specific first (REQ-002): the channel's own, then the product's, then the application's. A blank one
 * counts as none, so clearing an override falls back to the next.
 */
export function effectiveLocation(levels: { channel?: string | null; product?: string | null; app?: string | null }): string {
  return cleanLocation(levels.channel) ?? cleanLocation(levels.product) ?? cleanLocation(levels.app) ?? DEFAULT_POST_LOCATION
}

/**
 * The place a post is sent with, as the application resolved it when the post was sent. `facebookId` is the id of the place's Facebook Page, which
 * the Instagram and Facebook APIs take (DEC-004); null when none is known, and then `missing` says why (for the mark on the post).
 */
export interface PostLocation {
  name: string
  facebookId: string | null
  missing?: string | null
}

/** What became of the place of a published post: it is on the post, or it is not and why (DEC-001). Absent where no place applies. */
export type LocationOutcome = { attached: true; place: string } | { attached: false; place: string; reason: string }

/** Where the application found a place's Facebook id: by the place's name through the API, or in the address of its page the owner gave. */
export type PlaceSource = 'search' | 'owner'

/** What the application knows about the Facebook place of one name (DEC-004), as Settings shows it. */
export interface PlaceStatus {
  /** The place as the owner wrote it. */
  name: string
  /** Where it is used: 'Settings', a product's name, a channel's name. */
  usedBy: string[]
  /** The id of its Facebook Page; null when none is known. */
  facebookId: string | null
  /** The name Facebook gives that page, when the application found it. */
  facebookName: string | null
  source: PlaceSource | null
  /** Why no id is known (Meta refused the search, no place of that name, no API account to ask with); null when one is, or nobody asked yet. */
  problem: string | null
  checkedAt: string | null
}

/**
 * The id of a Facebook place from what the owner pasted: the number itself, a page address that ends in it
 * (facebook.com/pages/Miami-Florida/108…, facebook.com/Miami-Florida-108…), or a profile address (profile.php?id=108…). Null when there is no id in it:
 * an address by a page's user name alone (facebook.com/miami) names no number the application can read without asking Meta.
 */
export function facebookPlaceId(input: string): string | null {
  const text = input.trim()
  if (/^\d{5,20}$/.test(text)) return text
  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (!/(^|\.)facebook\.com$|(^|\.)fb\.com$/i.test(url.hostname)) return null
  const byQuery = url.searchParams.get('id')
  if (byQuery && /^\d{5,20}$/.test(byQuery)) return byQuery
  const last = url.pathname.replace(/\/+$/, '').split('/').pop() ?? ''
  const tail = /(?:^|-)(\d{5,20})$/.exec(last)
  return tail ? (tail[1] as string) : null
}
