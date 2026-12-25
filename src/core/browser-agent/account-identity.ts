// The places of a channel and who it posts as (DEC-105): what an address says about a place of the site, which identity a channel is expected to act
// as, and whether an identity seen in the browser is that one. Nothing here reads a page: it compares addresses, handles and names.

import { handleFromProfileUrl, handleKey, profileUrlOf } from '../../shared/people'
import type { ChannelIdentity, SeenIdentity } from '../../shared/channel-account'
import { isSessionAddress } from '../session-address'

// ───────────────────────── the places of a channel ─────────────────────────

/** Hosts that are one site under two names: an address on either is the same place. */
const SAME_HOST: Readonly<Record<string, string>> = { 'fb.com': 'facebook.com', 'twitter.com': 'x.com', 'threads.com': 'threads.net' }
/** The only query parameter seen to name a place: Facebook's `profile.php?id=`. Every other one (tracking, a tab, a referrer) is dropped. */
const IDENTIFYING_PARAMS = ['id']
/** Paths of a sign-in, a sign-up or a check of the person: the same words as the signed-out detector, the site's checkpoints and challenges, and Facebook's sign-up page (r.php). */
const SIGN_IN_PATH = /(^|\/)(?:login|log-in|signin|sign-in|signup|sign-up|register|onboarding|checkpoint|flow|challenge|two_step_verification|recover|r\.php)(?:\.php)?(?:\/|$)/i

/**
 * An address as a place: https, the host without "www."/"m." and with one name for a site of two (fb.com is facebook.com), the path in lower case
 * without a trailing slash, and only the query parameter that names a place. Null when it is not a web address.
 */
export function placeAddress(address: string): string | null {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const bare = url.hostname.toLowerCase().replace(/^(?:www|m|mobile|web)\./, '')
  const host = SAME_HOST[bare] ?? bare
  const path = url.pathname.replace(/\/+$/, '').toLowerCase()
  const kept = IDENTIFYING_PARAMS.filter((key) => url.searchParams.has(key)).map((key) => `${key}=${encodeURIComponent(url.searchParams.get(key) ?? '')}`)
  return `https://${host}${path}${kept.length > 0 ? `?${kept.join('&')}` : ''}`
}

/** Whether two addresses are one place by `placeAddress`. */
export function samePlace(a: string, b: string): boolean {
  const left = placeAddress(a)
  return left !== null && left === placeAddress(b)
}

/** An address a person signs in, signs out, switches account or proves who they are at: never kept as a place of a channel. */
export function isSignInAddress(address: string): boolean {
  if (isSessionAddress(address, 'page')) return true
  try {
    return SIGN_IN_PATH.test(new URL(address).pathname)
  } catch {
    return false
  }
}

export const onHosts = (address: string, hosts: string[]): boolean => {
  try {
    const host = new URL(address).hostname.toLowerCase()
    return hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))
  } catch {
    return false
  }
}

/**
 * Whether the site's landing address is another address of the channel's place: on the site, not a sign-in or check page, not the front page of
 * the site, and not the address that was asked for. The caller has already seen that the page does not ask to sign in.
 */
export function landingIsPlace(asked: string, landing: string, hosts: string[]): boolean {
  const place = placeAddress(landing)
  if (place === null || place === placeAddress(asked)) return false
  if (!onHosts(landing, hosts) || isSignInAddress(landing)) return false
  // The front page of the site is where a site sends what it cannot show: it is nobody's place.
  return new URL(place).pathname !== '/'
}

// ───────────────────────── who a channel posts as ─────────────────────────

/** Addresses that lead to whoever is signed in, not to one profile: they name nobody. */
const GENERIC_SELF = new Set(['me', 'profile', 'home', 'account', 'accounts', 'settings', 'feed', 'dashboard', 'notifications', 'messages', 'inbox', 'login', 'logout'])

/**
 * The key a profile's address gives (a handle, a Facebook number or vanity name), lower case; null when the address names no one profile. Facebook
 * also gives a Page without a name of its own an address like /people/<name>/<number>/: its number is the key.
 */
export function profileKey(platform: string, address: string): string | null {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  const pageNumber = platform === 'facebook' ? namelessPageNumber(url) : null
  if (pageNumber !== null) return pageNumber
  const found = handleFromProfileUrl(platform, address)
  if (found === null) return null
  const key = handleKey(found)
  return key === '' || GENERIC_SELF.has(key) ? null : key
}

/** The number in the address of a Facebook Page without a name of its own (/people/<name>/<number>/); null for any other address. */
function namelessPageNumber(url: URL): string | null {
  if (!/(?:^|\.)(?:facebook\.com|fb\.com)$/i.test(url.hostname)) return null
  const parts = url.pathname.split('/').filter((part) => part !== '')
  const number = parts[2] ?? ''
  return parts.length === 3 && parts[0]?.toLowerCase() === 'people' && /^\d{5,25}$/.test(number) ? number : null
}

/** Every key an identity can be told by: its ids, its handle, and the key of its profile's address. */
export function identityKeys(platform: string, identity: Pick<ChannelIdentity, 'handle' | 'profileUrl' | 'ids'>): Set<string> {
  const keys = new Set<string>()
  for (const id of identity.ids) if (handleKey(id) !== '') keys.add(handleKey(id))
  if (identity.handle && handleKey(identity.handle) !== '') keys.add(handleKey(identity.handle))
  const own = identity.profileUrl ? profileKey(platform, identity.profileUrl) : null
  if (own) keys.add(own)
  return keys
}

export const nameForm = (name: string): string => name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()

/** Two names are one when they read the same, whatever their case and spaces. */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = nameForm(a ?? '')
  return left !== '' && left === nameForm(b ?? '')
}

/**
 * Whether the browser acts as the expected identity. The profile's address decides: the same place, or a key of it (a handle, a Facebook number or
 * vanity name, the number of a place the channel's address was sent to) that the expected identity has. Names are compared only when nothing else is
 * known of the expected identity, and then exactly (case and spaces aside): a name is what anybody can call a Page.
 *
 * A site may show the acting profile as a name without a link (Facebook's account menu). Such a reading has no address to decide by, so its name
 * does: the expected name exactly, or the expected handle. It counts only when the application itself read the name on the site's account control
 * (`readFrom`): a name from anywhere else on the page proves nothing.
 */
export function sameIdentity(expected: Pick<ChannelIdentity, 'handle' | 'name' | 'profileUrl' | 'ids'>, seen: SeenIdentity, platform: string): boolean {
  if (expected.profileUrl && seen.profileUrl && samePlace(expected.profileUrl, seen.profileUrl)) return true
  if (!seen.profileUrl && seen.readFrom) return sameName(expected.name, seen.name) || namedByHandle(expected.handle, seen.name)
  const keys = identityKeys(platform, expected)
  if (keys.size > 0) {
    const key = seen.profileUrl ? profileKey(platform, seen.profileUrl) : null
    return key !== null && keys.has(key)
  }
  return sameName(expected.name, seen.name)
}

/** Whether a name shown without a link is the handle itself ("natalmystic", "@natalmystic"): some sites name the acting profile by its handle. */
export function namedByHandle(handle: string | null | undefined, name: string | null | undefined): boolean {
  const key = handle ? handleKey(handle) : ''
  return key !== '' && handleKey((name ?? '').trim()) === key
}

/** An identity the owner said is not the one, as an identity to compare with. */
export const asIdentity = (seen: SeenIdentity): ChannelIdentity => ({ handle: null, name: seen.name, profileUrl: seen.profileUrl, ids: [], how: 'owner' })

/** An address for the owner to read: host and path, without the scheme and the query's noise. */
export function shownAddress(address: string): string {
  try {
    const url = new URL(address)
    return `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}${url.searchParams.has('id') ? `?id=${url.searchParams.get('id')}` : ''}`
  } catch {
    return address.slice(0, 120)
  }
}

/** How an identity is named to the owner: its name, else its handle, else the address of its profile. */
export function describeIdentity(identity: { name?: string | null; handle?: string | null; profileUrl?: string | null }): string {
  if (identity.name && identity.name.trim()) return identity.name.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (identity.handle && identity.handle.trim()) return `@${handleKey(identity.handle)}`
  if (identity.profileUrl) return shownAddress(identity.profileUrl)
  return 'an unknown profile'
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether a text says a name as whole words, whatever the case and spaces; a name of one character says nothing. */
export function saysWhole(text: string, needle: string): boolean {
  const form = nameForm(needle)
  return form.length >= 2 && new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(form)}(?![\\p{L}\\p{N}])`, 'u').test(nameForm(text))
}

/** Whether a text (a control, its card) or one of its links names the identity: its whole name, its handle (with or without "@"), or a link to its profile. */
export function namesIdentity(platform: string, identity: Pick<ChannelIdentity, 'handle' | 'name' | 'profileUrl' | 'ids'>, text: string, links: string[]): boolean {
  const has = (needle: string): boolean => saysWhole(text, needle)
  if (identity.name && has(identity.name)) return true
  if (identity.handle && has(handleKey(identity.handle))) return true
  const keys = identityKeys(platform, identity)
  return links.some((link) => {
    const key = profileKey(platform, link)
    return key !== null && keys.has(key)
  })
}

/** Platforms whose channel address is the profile the channel posts as: the address names the identity. */
const ADDRESS_IS_PROFILE = new Set(['facebook', 'instagram', 'threads', 'x', 'tiktok', 'pinterest', 'linkedin'])

/** Whether a channel of this platform posts as the profile its own address names. */
export const addressIsProfile = (platform: string): boolean => ADDRESS_IS_PROFILE.has(platform)

/** What the expected identity of a channel is told from. */
export interface IdentitySources {
  platform: string
  /**
   * The channel is the owner's own place (`ownPlace`). Only then does a profile address say who the channel posts as: a stranger's page the owner
   * watches, or replies on as a visitor, is never the identity the browser is expected to act as.
   */
  own: boolean
  /** The channel's address. */
  url: string
  /** The channel's target as the owner gave it ("@vivaa", "r/astrology"). */
  target: string
  /** Who the account is signed in as when its connector says so (a Reddit user); null when it does not. */
  accountIdentity: string | null
  /** The other addresses of the channel's place. */
  places: string[]
  /** The name the channel's own page shows (its heading); null when it was not read. */
  placeName: string | null
  /** The identity kept from a check, or the owner's; null when none is kept. */
  kept: { name: string | null; profileUrl: string | null; how: 'first_check' | 'owner' } | null
}

/**
 * Who a channel posts as. The owner's own channel whose address is a profile (Instagram, Threads, X, TikTok, Pinterest, LinkedIn, a Facebook Page or
 * personal profile) posts as that profile: its handle or number, the numbers of the places its address was sent to, and the name its page shows. A
 * Reddit channel posts as the account's own user. Anything else, a stranger's page among them, posts as the identity a first good check saw, or the
 * owner said; null when none is known.
 */
export function expectedIdentity(sources: IdentitySources): ChannelIdentity | null {
  return profileOfAddress(sources) ?? accountsOwnUser(sources) ?? keptIdentity(sources)
}

/** The profile the owner's own channel is, by its address (else by its target "@name"); null when the channel is not the owner's or its address is no profile. */
function profileOfAddress(sources: IdentitySources): ChannelIdentity | null {
  const { platform } = sources
  if (!sources.own || !ADDRESS_IS_PROFILE.has(platform)) return null
  const own = profileKey(platform, sources.url) ?? handleOfTarget(sources.target)
  if (!own) return null
  const ids = [own, ...sources.places.map((place) => profileKey(platform, place)).filter((key): key is string => key !== null)]
  return { handle: platform === 'facebook' ? null : own, name: sources.placeName, profileUrl: placeAddress(sources.url), ids: [...new Set(ids)], how: 'target' }
}

/** The handle a target written as "@name" gives; null for any other target. */
function handleOfTarget(target: string): string | null {
  return target.trim().startsWith('@') && handleKey(target) !== '' ? handleKey(target) : null
}

/** The Reddit user the account is signed in as; null on another platform, or when the connector does not say who that is. */
function accountsOwnUser(sources: IdentitySources): ChannelIdentity | null {
  if (sources.platform !== 'reddit' || !sources.accountIdentity) return null
  const handle = handleKey(sources.accountIdentity)
  if (handle === '') return null
  const url = profileUrlOf('reddit', handle)
  return { handle, name: null, profileUrl: url ? placeAddress(url) : null, ids: [handle], how: 'target' }
}

/** The identity a first good check saw, or the owner said; null when none is kept. */
function keptIdentity({ platform, kept }: IdentitySources): ChannelIdentity | null {
  if (!kept || (!kept.name && !kept.profileUrl)) return null
  const key = kept.profileUrl ? profileKey(platform, kept.profileUrl) : null
  return { handle: null, name: kept.name, profileUrl: kept.profileUrl, ids: key ? [key] : [], how: kept.how }
}

/**
 * Whether the channel's address names another handle than the account is known to be (accounts.identity), while the browser acts as that very
 * account: no switch can put that right, and the address is most likely mistyped (live: the channel "@natalmystic.offical" of the account
 * "@natalmystic.official"). Only a handle the channel's own address gave counts: a Facebook Page has none (its number names it, and one login acts as
 * several Pages), and the profile link the AI named, which is on the page, decides who the browser acts as (or, where the site shows no link, the
 * name the application read on the account control).
 */
export function addressMisnamesAccount(platform: string, expected: Pick<ChannelIdentity, 'handle' | 'how'>, seen: SeenIdentity, accountIdentity: string | null | undefined): boolean {
  if (expected.how !== 'target' || !expected.handle || !accountIdentity) return false
  const own = handleKey(accountIdentity)
  if (own === '' || own === handleKey(expected.handle)) return false
  if (seen.profileUrl) return profileKey(platform, seen.profileUrl) === own
  // A name without a link, read on the account control: the account itself when it is the account's own handle.
  return seen.readFrom !== undefined && namedByHandle(own, seen.name)
}
