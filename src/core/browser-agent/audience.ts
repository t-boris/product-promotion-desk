// The two looks at an account's audience: who follows it, and who liked its recent posts. Where a platform gives neither list to an application
// (Instagram, Facebook, Threads), the AI reads them on the account's own pages in the account's browser, the way a numbers look reads the numbers under
// posts (DEC-075): a watch mission with the same reading tools (no click, no typing), whose record tool is people_record.
//
// What the AI may record is held here. A person is recorded by the LINK of their profile, and only by a link that a snapshot of this mission showed
// to the AI: the application derives who it is from that link (`handleFromProfileUrl`) and never keeps a name the AI typed as the person's handle.
// Where the site shows a name and not a handle (Facebook), the name is the text of that very link as the page gave it.
import { handleFromProfileUrl, handleKey } from '../../shared/people'
import { cleanText } from '../pipeline/triage-prompt'
import { isRecord, oneLine } from '../assist/kit'
import type { FollowersPressOutcome } from './followers-press'
import { openProblem } from './watch'

/**
 * The people one people_record call takes: a screen of a list shows 12 to 20 rows, so two screens fit, and a call the AI filled from memory instead of
 * from the screen does not.
 */
export const PEOPLE_MAX_PER_CALL = 40
/**
 * The followers one reading keeps at most. A reading is an AI going down a list a screen at a time inside the twenty minutes of a look: it reaches a
 * thousand or two at best, and a list longer than this is never called read to its end.
 */
export const FOLLOWERS_MAX = 2000
/** The people kept for one post's likes in one reading: the first screens of the list, which are the newest likes. */
export const LIKERS_MAX_PER_POST = 200
/** The posts one reading of likes is asked about, the newest first: each is a page to open and a list to go down. */
export const LIKERS_MAX_POSTS = 5
/** The tool calls of a followers reading (a screen is a scroll, a snapshot and a record) and of a likes reading. The look's time ends a long one first. */
export const FOLLOWERS_MAX_CALLS = 300
export const LIKERS_MAX_CALLS = 150
/** How many profile links one mission remembers it showed. */
export const PROFILES_SHOWN_MAX = 6000
/** How the places of a reading are named in its brief: the prompt tells the AI what to do by these words. */
export const FOLLOWERS_LIST_LABEL = 'The list of followers itself'
/** The place of a followers reading on a site that opens the list only by a press: the application makes that press when the place is opened. */
export const FOLLOWERS_PRESS_LABEL = 'The account\'s own profile, where the application opens the list of followers'
export const LIKES_LIST_LABEL = 'The list of likes of post'
const MAX_NAME = 60

/** A profile link a snapshot showed: who it stands for (from the link), the link itself, and the text the page gave the link. */
export interface ShownProfile {
  handle: string
  href: string
  name: string
}

/** A person as the application keeps them from a list the AI read. */
export interface PersonRead {
  handle: string
  profileUrl: string
}

/** One people_record call, as the flow gets it. */
export interface PeopleBatch {
  people: PersonRead[]
  /** Likes only: the number of the post in the brief. Null in a followers reading. */
  post: number | null
  /** The list was read to its end, as the application itself saw (see the toolbox's end rule): never the AI's word alone. */
  end: boolean
  /**
   * Likes only: the pages the list can belong to, as the application saw them: the page the AI is on and the page it opened this one from, each with
   * the post text the application read there (null when that page showed none). The flow accepts the likes only for the post one of them is.
   */
  pages: { url: string; body: string | null }[]
}

/** What the toolbox is held to when the watch mission reads people. */
export interface PeopleSetup {
  kind: 'followers' | 'likers'
  /** The platform of the channel ("instagram"): how a profile link is read. */
  platform: string
  /** Likes: how many posts the brief lists. 0 in a followers reading. */
  posts: number
  record: (batch: PeopleBatch) => { stored: number; refused?: string[] }
  /**
   * Followers on a site that opens their list only by a press (Instagram, by the owner's word): when the AI opens `place` (the account's own
   * profile, numbered from 1), the application itself presses the count of followers there, once in the reading (`openFollowersList`), and tells
   * the flow how it went. `handle` is the account's own name, which the address of the page must be. The AI gets no tool for it.
   */
  listPress?: { place: number; handle: string; done: (outcome: FollowersPressOutcome) => void }
}

/** The profile links among the elements of a snapshot: links of the channel's own site that stand for one person. */
export function profilesOn(platform: string, hosts: string[], elements: readonly { role: string; name: string; href?: string }[]): ShownProfile[] {
  const found: ShownProfile[] = []
  for (const element of elements) {
    if (element.role !== 'link' || !element.href || openProblem(element.href, hosts) !== null) continue
    const handle = handleFromProfileUrl(platform, element.href)
    if (handle !== null) found.push({ handle, href: element.href, name: oneLine(cleanText(element.name), MAX_NAME) })
  }
  return found
}

/**
 * Reads what the AI handed to people_record. Each person is `{ name, profileUrl }`; the address must be on the channel's own site, must be the page
 * of one person, and that person's link must have been shown by a snapshot of this mission (`shown`, by `handleKey` of who the link stands for).
 * Anything else is refused with the reason and the others stand. An empty list is a list: it is how the end of a list is said after its last screen.
 */
export function readPeopleItems(raw: unknown, shown: ReadonlyMap<string, ShownProfile>, platform: string, hosts: string[]): { people: PersonRead[]; refused: string[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: `people must be a list of at most ${PEOPLE_MAX_PER_CALL} people, each with name and profileUrl (the address of the link of their profile, as browser_snapshot lists it).` }
  if (raw.length > PEOPLE_MAX_PER_CALL) return { error: `At most ${PEOPLE_MAX_PER_CALL} people in one call; send the rest in the next one.` }
  const people: PersonRead[] = []
  const refused: string[] = []
  const taken = new Set<string>()
  raw.forEach((entry: unknown, index) => {
    const at = `Person ${index + 1}`
    if (!isRecord(entry)) return void refused.push(`${at}: not an object.`)
    const address = typeof entry.profileUrl === 'string' ? entry.profileUrl.trim() : ''
    if (address === '') return void refused.push(`${at}: profileUrl is missing. Give the address of the link of the person's profile, as browser_snapshot lists it.`)
    if (openProblem(address, hosts) !== null) return void refused.push(`${at}: profileUrl must be a profile on ${hosts.join(', ')}.`)
    const named = handleFromProfileUrl(platform, address)
    if (named === null) return void refused.push(`${at}: that address is not the page of one person's profile.`)
    const link = shown.get(handleKey(named))
    if (!link) return void refused.push(`${at}: no browser_snapshot of this mission listed a link to that profile. Record only people whose link you were shown.`)
    if (taken.has(handleKey(named))) return
    taken.add(handleKey(named))
    // Facebook shows a name and its address holds a number or a word of its own: the person is known by the name the page gave the link. The name
    // the AI typed is kept nowhere: it only makes the AI read the row it records.
    const handle = platform === 'facebook' ? link.name || link.handle : link.handle
    people.push({ handle, profileUrl: link.href })
  })
  return { people, refused }
}
