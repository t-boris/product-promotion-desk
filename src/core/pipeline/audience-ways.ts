// How the audience of a channel (who follows its account, who liked its posts) can be read: by the platform's own API, by the AI in the account's
// browser, or not at all, with the reason in the owner's words. What the reading itself does is in audience.ts.
import { handleFromProfileUrl, profileUrlOf } from '../../shared/people'
import { platformLabel } from '../../shared/post-format'
import type { Account, Channel } from '../../shared/types'
import { openProblem } from '../browser-agent/watch'
import { webPlaces } from '../channels/web-places'
import type { Core } from '../core'
import { ownPlace } from './own-place'

/**
 * What the AI can read on each platform with the reading tools alone (a look, a scroll, opening a LINK; the AI presses nothing). A list is readable
 * where the site gives a link to it: Instagram links the likes of a post (/p/<code>/liked_by/); Facebook links the followers of a Page and opens who
 * reacted only by a press; X links the followers (/<name>/followers) and shows who liked only after a press; Threads and Pinterest open both lists
 * only by a press. Instagram's followers are the one exception the owner allowed (2026-12-03): their list opens only by a press on the count of
 * followers of the profile (seen on the real site), and the APPLICATION makes that one press on the owner's own profile (`FOLLOWERS_OPENED_BY_PRESS`,
 * followers-press.ts); the AI then reads the open list with the same reading tools. The rest is from the sites' link structure as known when it was
 * written and is NOT proven live: a line here is changed when a real reading shows otherwise. A platform that is not here has no profile pages the
 * application knows.
 */
export const READ_IN_BROWSER: Readonly<Record<string, { followers: boolean; likers: boolean }>> = {
  instagram: { followers: true, likers: true },
  facebook: { followers: true, likers: false },
  x: { followers: true, likers: false },
  threads: { followers: false, likers: false },
  pinterest: { followers: false, likers: false }
}

export const AUDIENCE_OFF = 'Reading who follows and who liked by the AI is turned off in Settings.'
export const NOT_OWN_PAGE = 'This channel is not the own page of its account (it is a community, or somebody else\'s page), so there are no followers of yours to read here.'
/**
 * The address of the list of followers itself, where the application can build it from the profile's address; null where it cannot. A site may draw
 * the link to the list without an address, so the reading is given this address as a place to open and falls back to a link on the profile. Like
 * the table above this is from the sites' address structure and NOT proven live for every site. Instagram's address of this kind shows the profile
 * alone (seen on the real site), so its reading is not given it: the application opens that list by its one press (`FOLLOWERS_OPENED_BY_PRESS`).
 */
export function followersAddress(platform: string, profileUrl: string): string | null {
  const handle = handleFromProfileUrl(platform, profileUrl)
  if (handle === null) return null
  if (platform === 'instagram') return `https://www.instagram.com/${handle}/followers/`
  if (platform === 'x') return `https://x.com/${handle}/followers`
  // A Facebook profile with a short name; one known by a number (profile.php?id=) has no such address.
  if (platform === 'facebook' && !/^\d+$/.test(handle) && !/profile\.php/i.test(profileUrl)) return `https://www.facebook.com/${handle}/followers`
  return null
}

/** The address of the list of the people who liked a post, built from the post's own address; null where the application cannot build it. */
export function likersAddress(platform: string, postUrl: string): string | null {
  if (platform !== 'instagram') return null
  try {
    const url = new URL(postUrl)
    const match = /^\/(?:[^/]+\/)?(p|reel)\/([A-Za-z0-9_-]+)\/?$/.exec(url.pathname)
    return match ? `https://www.instagram.com/${match[1]}/${match[2]}/liked_by/` : null
  } catch {
    return null
  }
}

export const NOT_KNOWN_OWN = 'The application cannot tell that this page is yours: who follows is read only where you publish.'
const ONLY_LOOKS = 'the AI only looks here: nothing is pressed.'
/** Why a platform's lists (or one of them) are not read, in the owner's words; '' when both are read. */
export function notReadNote(platform: string): string {
  const reads = READ_IN_BROWSER[platform]
  if (!reads || (reads.followers && reads.likers)) return ''
  const what = !reads.followers && !reads.likers ? 'who follows and who liked' : reads.followers ? 'who liked a post' : 'who follows'
  return `${platformLabel(platform)} shows ${what} only after a press, and ${ONLY_LOOKS}`
}
export const signInProblem = (platform: string): string => `Sign in to ${platformLabel(platform)} in this account's browser window to read who follows and who liked.`
export const tryLaterProblem = (platform: string): string => `${platformLabel(platform)} said to try again later. The next reading is tried in a day.`

export const channelNameOf = (channel: Channel): string => channel.name?.trim() || channel.target

/** How a channel's audience is read, or why it is not. */
export interface AudienceWay {
  way: 'api' | 'browser' | 'none'
  problem: string
  /** `browser`: the account's own profile and the domains the reading stays on. */
  profileUrl?: string
  hosts?: string[]
  /** `browser`: which of the two lists the platform lets the AI read, and the sentence about the one it does not ('' when both are read). */
  reads?: { followers: boolean; likers: boolean }
  note?: string
  /** `browser`: the owner turned the AI's reading off. */
  off?: boolean
}

const none = (problem: string): AudienceWay => ({ way: 'none', problem })

export function audienceWay(core: Core, channel: Channel): AudienceWay {
  const account = core.repos.findAccount(channel.accountId)
  if (!account) return none('The account of this channel is gone.')
  if (typeof core.connectors.get(channel.connectorId)?.readFollowers === 'function') return apiWay(core, channel)
  const reads = READ_IN_BROWSER[channel.platform]
  const address = profileAddress(channel, account)
  if (!reads || !address || !/^https?:\/\//i.test(address)) {
    // Reddit and the like: the channel is a community. A platform the application knows no profile pages of has nothing it could read.
    return none(channel.platform === 'reddit' ? NOT_OWN_PAGE : `The application has no way to read who follows on ${platformLabel(channel.platform)}.`)
  }
  return browserWay(core, channel, address, reads)
}

/** The followers are the account's, whichever of its channels they are read through: one channel reads them, so nobody is counted twice. */
function apiWay(core: Core, channel: Channel): AudienceWay {
  const first = core.repos
    .listChannels()
    .filter((other) => other.productId === channel.productId && other.accountId === channel.accountId && other.connectorId === channel.connectorId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0]
  if (first && first.id !== channel.id) return none(`The followers of this account are read through ${channelNameOf(first)}.`)
  return { way: 'api', problem: '' }
}

/** An API account is read at the address its key names; a key that named none leaves the profile of the account's own handle. */
function profileAddress(channel: Channel, account: Account): string | null {
  return account.access === 'api' ? account.identityUrl?.trim() || profileUrlOf(channel.platform, account.identity ?? '') : channel.url
}

function browserWay(core: Core, channel: Channel, profileUrl: string, reads: { followers: boolean; likers: boolean }): AudienceWay {
  const hosts = webPlaces({ platform: channel.platform, url: profileUrl }).hosts
  const handle = handleFromProfileUrl(channel.platform, profileUrl)
  if (handle === null || hosts.length === 0 || openProblem(profileUrl, hosts) !== null) return none(NOT_OWN_PAGE)
  // A channel of a browser account can be anybody's page (one that is only watched): it is the owner's own when the account is named as the page
  // is, or when the owner publishes there. Otherwise a stranger's followers would be taken for the owner's.
  // The rule is `ownPlace`, which the Overview asks too.
  if (!ownPlace(core, channel)) return none(NOT_KNOWN_OWN)
  // A list that opens only by a press is not asked of the AI: a mission that is known to fail is not started.
  const note = notReadNote(channel.platform)
  if (!reads.followers && !reads.likers) return none(note)
  if (!core.services.watchMissions) return none('The AI browser is not available in this version.')
  const way: AudienceWay = { way: 'browser', problem: '', profileUrl, hosts, reads, note }
  return core.settings.app().audienceReads === false ? { ...way, problem: AUDIENCE_OFF, off: true } : way
}
