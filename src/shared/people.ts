// The people met while promoting a product: who, where, what was said, what is owed, and their words about the product with their permission.
// A person is in the list because the owner typed them in (DEC-066), or because the application read that they commented under a post of the owner's in a channel of the
// product, answered the owner, named the owner, follow or liked a post: the application then adds them by itself and keeps each such meeting.
// The notes, what is owed and the testimonial are the owner's own on every person. The application gives none of it to the AI and quotes nobody
// by itself.

export const PERMISSIONS = ['none', 'asked', 'given'] as const
export type Permission = (typeof PERMISSIONS)[number]
export const PERMISSION_LABEL: Record<Permission, string> = { none: 'Not asked', asked: 'Asked', given: 'Given' }

export const MAX_HANDLE = 80
export const MAX_WHERE = 120
export const MAX_NOTE = 1000
export const MAX_OWED = 300
export const MAX_TESTIMONIAL = 600
export const MAX_SOURCE = 500
/** How many people the owner may add by hand to one product. People the application met are not counted and have no cap. */
export const MAX_PEOPLE = 500
/** The longest excerpt of a person's words kept with a meeting. */
export const MAX_INTERACTION_TEXT = 300
export const PEOPLE_PAGE_DEFAULT = 50
export const PEOPLE_PAGE_MAX = 200
/** The most people the picker of "join with" is given. */
export const JOIN_CANDIDATES_MAX = 20

/** `owner`: added by the owner's hand. `app`: met by the application in what it read. */
export type PersonOrigin = 'owner' | 'app'

/** How a person met the product: a comment under the owner's own post, an answer to the owner, the owner named, following, a like. */
export const INTERACTION_KINDS = ['comment', 'reply', 'mention', 'follow', 'like'] as const
export type InteractionKind = (typeof INTERACTION_KINDS)[number]

export interface Person {
  id: string
  productId: string
  /** The name or handle the owner knows them by. */
  handle: string
  /** A platform name from the list, or '' when it is none of them. */
  platform: string
  /** Where they met: a community, an event, a thread. */
  where: string
  /** What was said. */
  note: string
  /** What the owner owes them; '' when nothing. */
  owed: string
  /** Their words about the product; '' when none. */
  testimonial: string
  /** The address where they said it; '' when unknown. */
  testimonialSource: string
  permission: Permission
  origin: PersonOrigin
  /** The address of their profile on the platform; '' when it cannot be known. */
  profileUrl: string
  /** When the application first and last read something of theirs; null for a person it never met. */
  firstSeenAt: string | null
  lastSeenAt: string | null
  /** The kind of the latest meeting; '' for a person the application never met. */
  lastKind: InteractionKind | ''
  /** How many meetings are kept. */
  times: number
  /** Whether they follow an account of the product, as last read; `followedAt` is when the application first saw it. */
  follows: boolean
  followedAt: string | null
  /** The other names of this person: entries the owner joined to this one (the same human on another platform). Empty normally. */
  names: PersonName[]
  createdAt: string
  /** The owner's last edit. What the application reads never moves it. */
  updatedAt: string
}

/** Another name of a person: an entry the owner joined to them. It keeps its own handle, platform and profile. */
export interface PersonName {
  id: string
  handle: string
  platform: string
  profileUrl: string
}

/** One meeting: something a person did that the application read. */
export interface PersonInteraction {
  id: string
  kind: InteractionKind
  /** When it happened, or when it was read if the site did not say. */
  at: string
  /** The address of the comment or the post; '' when unknown. */
  url: string
  /** What it was under; '' when unknown. */
  postTitle: string
  /** An excerpt of their words; '' for a follow or a like. */
  text: string
  channelId: string | null
  /** The channel as the owner names it; '' when the channel is gone. */
  channelName: string
  platform: string
}

export type PeopleMark = 'notes' | 'owed' | 'testimonials' | 'mine'
export type PeopleSort = 'last' | 'times' | 'first' | 'name'

/** What a page of the list is asked for. Everything but the product may be left out. */
export interface PeoplePageQuery {
  productId: string
  /** Searches the handle, the place, the note, what is owed and the testimonial. */
  query?: string
  /** People with at least one meeting of any of these kinds (within the period and the channel when those are set). */
  kinds?: InteractionKind[]
  follows?: boolean
  platform?: string
  channelId?: string
  /** Only people met in the last so many days. */
  sinceDays?: number | null
  /** `mine`: added by the owner's hand. */
  mark?: PeopleMark | null
  /** `last` (the default): the latest met first. `times`: the most meetings first. `first`: the latest newcomers first. `name`: by handle. */
  sort?: PeopleSort
  offset?: number
  limit?: number
}

/** How many people each chip would show, under the same search, platform, channel and period. */
export type PeopleCounts = Record<'all' | InteractionKind | PeopleMark, number>

export interface PeoplePage {
  total: number
  people: Person[]
  counts: PeopleCounts
  /** The platforms the product's people are on, for the platform choice. */
  platforms: string[]
}

export interface PersonDetail {
  person: Person
  /** The newest meetings, at most 50; `people.interactions` gives more. */
  interactions: PersonInteraction[]
  interactionsTotal: number
}

/**
 * Where the followers and the likes of one channel come from, and how the last reading went. `way`: `api` (the platform gives the list), `browser`
 * (the AI reads the account's own pages in its browser), `none` (neither can be done for this channel; `problem` says why).
 */
export interface AudienceChannelState {
  channelId: string
  channelName: string
  platform: string
  way: 'api' | 'browser' | 'none'
  /** When the list of followers was last read, how many were seen in it, and whether the list was read to its end. */
  followersReadAt: string | null
  followersSeen: number
  followersComplete: boolean
  /** When who liked the recent posts was last read. */
  likesReadAt: string | null
  /** Whether a reading of this channel is running now. */
  reading: boolean
  /** Why nothing can be read, or what stopped the last reading, in words for the owner; '' when nothing did. */
  problem: string
}

/** What the owner's press "read now" started: how many channels are being read, and those left out with the reason. */
export interface AudienceReadStarted {
  started: number
  skipped: { channelName: string; reason: string }[]
}

/** A handle without its decoration: "u/Moon_Reader", "/u/Moon_Reader" and "@Moon_Reader" are all "Moon_Reader". */
function bareHandle(handle: string): string {
  return handle
    .trim()
    .replace(/^\/?u\//i, '')
    .replace(/^@/, '')
    .trim()
}

/** What two spellings of one handle share: lower case, no "@" or "u/" in front. The same rule tells the owner's own logins apart (`normalizeIdentity`). */
export function handleKey(handle: string): string {
  return bareHandle(handle).toLowerCase()
}

const PROFILE_URL: Record<string, { name: RegExp; url: (name: string) => string }> = {
  reddit: { name: /^[A-Za-z0-9_-]{2,30}$/, url: (name) => `https://www.reddit.com/user/${name}` },
  instagram: { name: /^[A-Za-z0-9._]{1,30}$/, url: (name) => `https://www.instagram.com/${name}/` },
  threads: { name: /^[A-Za-z0-9._]{1,30}$/, url: (name) => `https://www.threads.net/@${name}` },
  x: { name: /^[A-Za-z0-9_]{1,15}$/, url: (name) => `https://x.com/${name}` }
}

/**
 * The address of a person's profile, from the platform and the handle alone; '' when it cannot be known: a platform that shows a name and not a
 * handle (Facebook), a site that is not listed, or a handle that is not one the platform could have given.
 */
export function profileUrlOf(platform: string, handle: string): string {
  const rule = PROFILE_URL[platform]
  const name = bareHandle(handle)
  return rule && rule.name.test(name) ? rule.url(name) : ''
}

/** Pages of a platform that stand where a profile's name would and are not a profile. */
const NOT_A_PERSON = new Set([
  'explore', 'home', 'search', 'p', 'reel', 'reels', 'tv', 'stories', 'direct', 'accounts', 'settings', 'notifications', 'messages', 'about', 'help', 'legal', 'privacy',
  'terms', 'tos', 'login', 'logout', 'signup', 'i', 'compose', 'hashtag', 'intent', 'share', 'sharer', 'watch', 'groups', 'pages', 'events', 'marketplace', 'gaming',
  'friends', 'photo', 'photos', 'videos', 'story.php', 'permalink.php', 'pin', 'ideas', 'today', 'business', 'topics', 'user', 'u', 'r', 'followers', 'following', 'likes',
  'profile.php', 'people', 'public', 'policies', 'ads', 'developers', 'download', 'jobs', 'press', 'blog', 'api', 'static', 'web', 'emails', 'challenge', 'oauth'
])

const hostIs = (host: string, ...domains: string[]): boolean => domains.some((domain) => host === domain || host.endsWith(`.${domain}`))

const PROFILE_PAGE: Record<string, { on: (host: string) => boolean; name: RegExp }> = {
  instagram: { on: (host) => hostIs(host, 'instagram.com'), name: /^[A-Za-z0-9._]{1,30}$/ },
  x: { on: (host) => hostIs(host, 'x.com', 'twitter.com'), name: /^[A-Za-z0-9_]{1,15}$/ },
  pinterest: { on: (host) => /(^|\.)pinterest\.[a-z.]{2,6}$/.test(host), name: /^[A-Za-z0-9_]{3,30}$/ }
}

/** An address of a page taken apart: its host in small letters and the parts of its path. */
interface PageAddress {
  url: URL
  host: string
  parts: string[]
}

/** Null when the text is not an address of a web page. */
function pageAddress(address: string): PageAddress | null {
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  return { url, host: url.hostname.toLowerCase(), parts: url.pathname.split('/').filter((part) => part !== '') }
}

const isPerson = (name: string): boolean => !NOT_A_PERSON.has(name.toLowerCase())

/** "/user/name" or "/u/name". */
function redditName({ host, parts }: PageAddress): string | null {
  if (!hostIs(host, 'reddit.com') || parts.length !== 2 || !/^(?:user|u)$/i.test(parts[0])) return null
  return /^[A-Za-z0-9_-]{2,30}$/.test(parts[1]) ? parts[1] : null
}

/** "/@name". */
function threadsName({ host, parts }: PageAddress): string | null {
  if (!hostIs(host, 'threads.net', 'threads.com') || parts.length !== 1) return null
  return /^@[A-Za-z0-9._]{1,30}$/.test(parts[0]) ? parts[0].slice(1) : null
}

/** "/name", or the number of "/profile.php?id=". */
function facebookName({ url, host, parts }: PageAddress): string | null {
  if (!hostIs(host, 'facebook.com', 'fb.com') || parts.length !== 1) return null
  const [name] = parts
  if (name.toLowerCase() === 'profile.php') {
    const id = url.searchParams.get('id') ?? ''
    return /^\d{5,25}$/.test(id) ? id : null
  }
  return /^[A-Za-z0-9.-]{2,80}$/.test(name) && isPerson(name) && !/\.php$/i.test(name) ? name : null
}

/** A site the application has no rule for: the last part of the path, when it reads as a name. */
function lastPartName({ parts }: PageAddress): string | null {
  if (parts.length === 0 || parts.length > 3) return null
  const last = parts[parts.length - 1].replace(/^@/, '')
  return /^[\p{L}\p{N}._-]{2,60}$/u.test(last) && isPerson(last) ? last : null
}

/**
 * Who an address of a profile stands for, from the address alone: "https://www.instagram.com/moon.reader/" is "moon.reader". Null when the address
 * is not the page of one person on that platform (a post, a search, a community, a page of another site). The people the AI reads off a list are
 * named by this and never by what the AI typed. Facebook gives the name in the address, or the number of `profile.php?id=`: a key for the person,
 * not what the site shows (it shows a name). A site that is not listed gives the last part of the path.
 */
export function handleFromProfileUrl(platform: string, address: string): string | null {
  const page = pageAddress(address)
  if (!page) return null
  if (platform === 'reddit') return redditName(page)
  if (platform === 'threads') return threadsName(page)
  if (platform === 'facebook') return facebookName(page)
  const rule = PROFILE_PAGE[platform]
  if (!rule) return lastPartName(page)
  const { host, parts } = page
  return rule.on(host) && parts.length === 1 && rule.name.test(parts[0]) && isPerson(parts[0]) ? parts[0] : null
}

const NOBODY = new Set(['', '[deleted]', '[removed]', 'deleted', 'removed', 'anonymous', 'unknown', 'someone', 'somebody', 'channel'])

/**
 * A platform's own robots that write under posts and are not people. Kept tiny on purpose: only a name the platform itself gives its robot, never a
 * guess at who might be one. "AutoModerator" is Reddit's moderation robot, which comments under posts of many communities.
 */
export const PLATFORM_ROBOTS: readonly string[] = ['automoderator']

/**
 * Whether an author names nobody: what a connector writes when the platform gave no name ("Somebody on Instagram", Telegram's "someone"), a deleted
 * or removed author, an empty one, a platform's own robot. Such an author is never added to the people.
 */
export function namesNobody(author: string): boolean {
  const key = handleKey(author)
  return NOBODY.has(key) || PLATFORM_ROBOTS.includes(key) || /^(somebody|someone) on /.test(key)
}

export type PersonFields = Pick<Person, 'handle' | 'platform' | 'where' | 'note' | 'owed' | 'testimonial' | 'testimonialSource' | 'permission'>

export const emptyPerson = (): PersonFields => ({ handle: '', platform: '', where: '', note: '', owed: '', testimonial: '', testimonialSource: '', permission: 'none' })

export const PEOPLE_FILTERS = ['all', 'owed', 'testimonials'] as const
export type PeopleFilter = (typeof PEOPLE_FILTERS)[number]

export function matchesFilter(person: Pick<Person, 'owed' | 'testimonial'>, filter: PeopleFilter): boolean {
  return filter === 'all' || (filter === 'owed' ? person.owed.trim() !== '' : person.testimonial.trim() !== '')
}

/** The people a filter and a search show: the search reads the handle, the place and the notes. */
export function shownPeople<T extends Person>(people: readonly T[], filter: PeopleFilter, query: string): T[] {
  const q = query.trim().toLowerCase()
  return people.filter((p) => matchesFilter(p, filter) && (q === '' || `${p.handle}\n${p.where}\n${p.note}\n${p.owed}\n${p.testimonial}`.toLowerCase().includes(q)))
}

/** Whether a person's words may be quoted: there are words and the permission is given. */
export function usableTestimonial(person: Pick<Person, 'testimonial' | 'permission'>): boolean {
  return person.testimonial.trim() !== '' && person.permission === 'given'
}

/** Whether the form differs from the kept entry. */
export function personChanged(form: PersonFields, kept: PersonFields): boolean {
  return (Object.keys(emptyPerson()) as (keyof PersonFields)[]).some((key) => form[key].trim() !== kept[key].trim())
}
