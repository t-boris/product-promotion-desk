// The People screen's rules and wording, without components: what the controls ask the core for, what each chip shows, the sentences of a row and
// of a person's history, and how the pages of a long list are put together. The list is never whole in the window: the core searches, narrows,
// sorts and counts; the screen only says what it wants.

import type { AudienceChannelState, InteractionKind, PeopleCounts, PeopleMark, PeoplePage, PeoplePageQuery, PeopleSort, Person, PersonFields, PersonInteraction, PersonName } from '../../../../shared/people'

/** How many people one request brings, and how many "Load more" adds. */
export const PEOPLE_STEP = 50
/** How many meetings "Show more" adds to a person's history. */
export const HISTORY_STEP = 50
/** How long the search box waits after the last key before the list is asked for. */
export const SEARCH_DELAY_MS = 250

// ───────────── Filters and the question for the core ─────────────

export interface PeopleFilters {
  search: string
  /** People with a meeting of any of these kinds; none chosen means every kind. */
  kinds: InteractionKind[]
  /** One mark at most, on top of the kinds. */
  mark: PeopleMark | null
  platform: string
  channelId: string
  /** Only people met in the last so many days; null for all time. */
  sinceDays: number | null
  sort: PeopleSort
}

export const NO_FILTERS: PeopleFilters = {
  search: '',
  kinds: [],
  mark: null,
  platform: '',
  channelId: '',
  sinceDays: null,
  sort: 'last'
}

export const PERIODS: readonly { days: number | null; label: string }[] = [
  { days: null, label: 'All time' },
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' }
]

export const SORTS: readonly { id: PeopleSort; label: string }[] = [
  { id: 'last', label: 'Latest met first' },
  { id: 'times', label: 'Most times first' },
  { id: 'first', label: 'Newest people first' },
  { id: 'name', label: 'By name' }
]

/** What a page of the list is asked for. A control left alone adds nothing to the question. */
export function pageQuery(productId: string, filters: PeopleFilters, offset = 0, limit = PEOPLE_STEP): PeoplePageQuery {
  const query: PeoplePageQuery = {
    productId,
    sort: filters.sort,
    offset,
    limit
  }
  const search = filters.search.trim()
  if (search !== '') query.query = search
  if (filters.kinds.length > 0) query.kinds = [...filters.kinds]
  if (filters.mark) query.mark = filters.mark
  if (filters.platform !== '') query.platform = filters.platform
  if (filters.channelId !== '') query.channelId = filters.channelId
  if (filters.sinceDays !== null) query.sinceDays = filters.sinceDays
  return query
}

/** Whether anything narrows the list (the sort does not). */
export function isNarrowed(filters: PeopleFilters): boolean {
  return filters.search.trim() !== '' || filters.kinds.length > 0 || filters.mark !== null || filters.platform !== '' || filters.channelId !== '' || filters.sinceDays !== null
}

/** The same sort with every filter cleared. */
export function clearedFilters(filters: PeopleFilters): PeopleFilters {
  return { ...NO_FILTERS, sort: filters.sort }
}

// ───────────── Chips ─────────────

export type ChipId = 'all' | InteractionKind | PeopleMark

const KIND_CHIPS: readonly { id: InteractionKind; label: string }[] = [
  { id: 'comment', label: 'Commented' },
  { id: 'reply', label: 'Replied to me' },
  { id: 'mention', label: 'Mentioned me' },
  { id: 'follow', label: 'Followers' },
  { id: 'like', label: 'Liked' }
]
const MARK_CHIPS: readonly { id: PeopleMark; label: string }[] = [
  { id: 'notes', label: 'With my notes' },
  { id: 'owed', label: 'Owed' },
  { id: 'testimonials', label: 'Testimonials' },
  { id: 'mine', label: 'Added by me' }
]
const isKind = (id: ChipId): id is InteractionKind => KIND_CHIPS.some((chip) => chip.id === id)

export interface Chip {
  id: ChipId
  label: string
  /** How many people the chip would show; null until the first answer came. */
  count: number | null
  on: boolean
  /** Nobody is behind it: it stays in its place, drawn quietly. */
  quiet: boolean
}

/** The row of chips: All, the kinds of meeting (several may be on), the marks (one may be on). */
export function chipModel(counts: PeopleCounts | null, filters: Pick<PeopleFilters, 'kinds' | 'mark'>): Chip[] {
  const chip = (id: ChipId, label: string, on: boolean): Chip => {
    const count = counts ? counts[id] : null
    return { id, label, count, on, quiet: count === 0 && !on }
  }
  return [chip('all', 'All', filters.kinds.length === 0 && filters.mark === null), ...KIND_CHIPS.map((c) => chip(c.id, c.label, filters.kinds.includes(c.id))), ...MARK_CHIPS.map((c) => chip(c.id, c.label, filters.mark === c.id))]
}

/** A press on a chip: All clears the chips, a kind joins or leaves the chosen kinds, a mark replaces the chosen mark (or leaves when pressed again). */
export function toggleChip<F extends Pick<PeopleFilters, 'kinds' | 'mark'>>(filters: F, id: ChipId): F {
  if (id === 'all') return { ...filters, kinds: [], mark: null }
  if (isKind(id)) {
    const kinds = filters.kinds.includes(id) ? filters.kinds.filter((kind) => kind !== id) : KIND_CHIPS.map((c) => c.id).filter((kind) => kind === id || filters.kinds.includes(kind))
    return { ...filters, kinds }
  }
  return { ...filters, mark: filters.mark === id ? null : id }
}

// ───────────── Sorting by a column ─────────────

export type SortColumn = 'who' | 'last' | 'times'
const COLUMN_SORT: Record<SortColumn, PeopleSort> = {
  who: 'name',
  last: 'last',
  times: 'times'
}

export function sortOfColumn(column: SortColumn): PeopleSort {
  return COLUMN_SORT[column]
}

/** What a column header says about the order: names go up the alphabet, the latest and the most go first. */
export function ariaSortOf(column: SortColumn, sort: PeopleSort): 'ascending' | 'descending' | 'none' {
  if (COLUMN_SORT[column] !== sort) return 'none'
  return column === 'who' ? 'ascending' : 'descending'
}

// ───────────── Numbers and times ─────────────

export type Locale = 'en-US' | 'ru-RU'

export function countText(n: number, locale: Locale = 'en-US'): string {
  return n.toLocaleString(locale)
}

/** "1,284 people", "1 person". */
export function peopleCountLine(total: number, locale: Locale = 'en-US'): string {
  return `${countText(total, locale)} ${total === 1 ? 'person' : 'people'}`
}

/** "Showing 150 of 1,284". */
export function showingLine(shown: number, total: number, locale: Locale = 'en-US'): string {
  return `Showing ${countText(shown, locale)} of ${countText(total, locale)}`
}

/** "Load 50 more", or what is left when it is less. */
export function loadMoreLabel(shown: number, total: number, step = PEOPLE_STEP): string {
  return `Load ${Math.max(1, Math.min(step, total - shown))} more`
}

/** A day in the fewest words: "Nov 12", with the year when it is not this one. */
export function dayText(iso: string, now: Date = new Date(), locale: Locale = 'en-US'): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return '—'
  return at.toLocaleDateString(locale, at.getFullYear() === now.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}

/** How long ago: "just now", "5 min ago", "3 h ago", "2 d ago" for a week, then the day. */
export function whenText(iso: string, now: Date = new Date(), locale: Locale = 'en-US'): string {
  const at = new Date(iso).getTime()
  if (Number.isNaN(at)) return '—'
  const seconds = Math.round((now.getTime() - at) / 1000)
  if (seconds < 60) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  return days < 7 ? `${days} d ago` : dayText(iso, now, locale)
}

// ───────────── A row ─────────────

const LAST_WORD: Record<InteractionKind, string> = {
  comment: 'commented',
  reply: 'replied to you',
  mention: 'mentioned you',
  follow: 'followed',
  like: 'liked'
}

/** The "Last" cell: what they did last and when; a dash for a person the application never met. */
export function lastLine(person: Pick<Person, 'lastKind' | 'lastSeenAt'>, now: Date = new Date(), locale: Locale = 'en-US'): string {
  if (!person.lastSeenAt) return '—'
  const when = whenText(person.lastSeenAt, now, locale)
  return person.lastKind === '' ? when : `${LAST_WORD[person.lastKind]} · ${when}`
}

export const NOTE_PREVIEW = 80

/** The first words of the owner's note, on one line. */
export function notePreview(note: string, max = NOTE_PREVIEW): string {
  const flat = note.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat
}

/** A platform as the screen names it: the application's own name for one it knows, the owner's word for anything else. */
export function platformText(platform: string, known: readonly { platform: string; label: string }[]): string {
  return known.find((p) => p.platform === platform)?.label ?? platform
}

// ───────────── A person's panel ─────────────

/** Under the name: when the application first read something of theirs and how many times since, and since when they follow. */
export function seenLine(person: Pick<Person, 'firstSeenAt' | 'times' | 'follows' | 'followedAt' | 'origin'>, now: Date = new Date(), locale: Locale = 'en-US'): string {
  const parts: string[] = []
  if (person.firstSeenAt) parts.push(`First seen ${dayText(person.firstSeenAt, now, locale)}`, `${countText(person.times, locale)} ${person.times === 1 ? 'time' : 'times'}`)
  else parts.push(person.origin === 'owner' ? 'Added by you' : 'Not met yet')
  if (person.follows) parts.push(person.followedAt ? `Follows since ${dayText(person.followedAt, now, locale)}` : 'Follows you')
  return parts.join(' · ')
}

/** One meeting as a sentence: what they did, and under what or whom they follow when that is known. */
export function interactionSentence(interaction: Pick<PersonInteraction, 'kind' | 'postTitle' | 'channelName'>): string {
  const title = interaction.postTitle.replace(/\s+/g, ' ').trim()
  switch (interaction.kind) {
    case 'comment':
      return title ? `commented on “${title}”` : 'commented'
    case 'reply':
      return 'replied to you'
    case 'mention':
      return 'mentioned you'
    case 'follow':
      return interaction.channelName ? `started following ${interaction.channelName}` : 'started following you'
    case 'like':
      return title ? `liked “${title}”` : 'liked a post'
  }
}

/** The meetings read so far with new ones merged in: each once, the newest first. */
export function mergeInteractions(seen: readonly PersonInteraction[], incoming: readonly PersonInteraction[]): PersonInteraction[] {
  const byId = new Map<string, PersonInteraction>()
  for (const one of [...seen, ...incoming]) byId.set(one.id, one)
  return [...byId.values()].sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1))
}

export const fieldsOf = (person: Person): PersonFields => ({
  handle: person.handle,
  platform: person.platform,
  where: person.where,
  note: person.note,
  owed: person.owed,
  testimonial: person.testimonial,
  testimonialSource: person.testimonialSource,
  permission: person.permission
})

/**
 * What a save sends. The name and the platform of a person the application met are the site's own, so they are not sent; the owner's notes always are.
 */
export function savedFields(form: PersonFields, origin: Person['origin'] | null): Partial<PersonFields> {
  if (origin !== 'app') return form
  return {
    where: form.where,
    note: form.note,
    owed: form.owed,
    testimonial: form.testimonial,
    testimonialSource: form.testimonialSource,
    permission: form.permission
  }
}

// ───────────── The pages of the list ─────────────

export interface PeopleList {
  /** The question the rows answer; 0 before the first answer. */
  ticket: number
  people: Person[]
  total: number
  counts: PeopleCounts | null
  platforms: string[]
}

export const EMPTY_LIST: PeopleList = {
  ticket: 0,
  people: [],
  total: 0,
  counts: null,
  platforms: []
}

export interface PageAnswer {
  /** The question this answers. */
  ticket: number
  offset: number
  page: PeoplePage
}

/**
 * Puts an answer into the list. Only an answer to the newest question counts: one that comes late, after the filters changed, is dropped, so the rows
 * never belong to filters that are no longer chosen. A first page replaces the rows; a further page adds its people after them, each person once.
 */
export function mergePage(list: PeopleList, answer: PageAnswer, newestTicket: number): PeopleList {
  if (answer.ticket !== newestTicket) return list
  const { page } = answer
  if (answer.offset === 0)
    return {
      ticket: answer.ticket,
      people: page.people,
      total: page.total,
      counts: page.counts,
      platforms: page.platforms
    }
  // A further page of a question whose first page is not here (it never came, or another replaced it) has nothing to follow.
  if (answer.ticket !== list.ticket) return list
  const have = new Set(list.people.map((p) => p.id))
  return {
    ticket: list.ticket,
    people: [...list.people, ...page.people.filter((p) => !have.has(p.id))],
    total: page.total,
    counts: page.counts,
    platforms: page.platforms
  }
}

// ───────────── Followers and likes ─────────────

const READ_WAY: Record<AudienceChannelState['way'], string> = {
  api: 'the platform gives the list',
  browser: "read in the account's browser",
  none: 'cannot be read for this channel'
}

export const isReading = (states: readonly AudienceChannelState[]): boolean => states.some((state) => state.reading)

/** The one line of the strip: for how many channels followers and likes were read, and when last. */
export function audienceSummary(states: readonly AudienceChannelState[], now: Date = new Date(), locale: Locale = 'en-US'): string {
  if (isReading(states)) return 'Followers and likes: reading now…'
  const times = states.flatMap((state) => [state.followersReadAt, state.likesReadAt]).filter((at): at is string => at !== null)
  if (times.length === 0) return 'Followers and likes: not read yet'
  const read = states.filter((state) => state.followersReadAt !== null || state.likesReadAt !== null).length
  const last = times.reduce((a, b) => (a > b ? a : b))
  return `Followers and likes: read for ${read} of ${states.length} ${states.length === 1 ? 'channel' : 'channels'} · last ${whenText(last, now, locale)}`
}

/** Where a channel's followers and likes come from, or what stands in the way. */
export function audienceWay(state: Pick<AudienceChannelState, 'way' | 'problem'>): { text: string; problem: boolean } {
  if (state.problem.trim() !== '') return { text: state.problem, problem: true }
  return { text: READ_WAY[state.way], problem: state.way === 'none' }
}

export function followersLine(state: Pick<AudienceChannelState, 'followersReadAt' | 'followersSeen' | 'followersComplete'>, now: Date = new Date(), locale: Locale = 'en-US'): string {
  if (!state.followersReadAt) return 'followers not read yet'
  return `followers read ${whenText(state.followersReadAt, now, locale)}, ${countText(state.followersSeen, locale)} seen (${state.followersComplete ? 'the whole list' : 'part of the list'})`
}

export function likesLine(state: Pick<AudienceChannelState, 'likesReadAt'>, now: Date = new Date(), locale: Locale = 'en-US'): string {
  return state.likesReadAt ? `likes read ${whenText(state.likesReadAt, now, locale)}` : 'likes not read yet'
}

// ───────────── One person under several names ─────────────

type Known = readonly { platform: string; label: string }[]

/** After the handle in the table, quietly: the other names the owner joined to this person; '' when there are none. */
export function alsoText(person: Pick<Person, 'names'>): string {
  return person.names.length === 0 ? '' : `also ${person.names.map((name) => name.handle).join(', ')}`
}

/** Every platform the person is on (their own first, then those of the joined names), each once, as the screen names them. */
export function platformsOf(person: Pick<Person, 'platform' | 'names'>, known: Known): string[] {
  const all = [person.platform, ...person.names.map((name) => name.platform)].filter((platform) => platform !== '')
  return [...new Set(all)].map((platform) => platformText(platform, known))
}

/** Whether what the person did may have happened on different platforms, so each line of the history says where. */
export function onSeveralPlatforms(person: Pick<Person, 'platform' | 'names'>): boolean {
  return new Set([person.platform, ...person.names.map((name) => name.platform)].filter((platform) => platform !== '')).size > 1
}

/** "Dia Mond (Facebook)"; the handle alone when no platform is known. */
export function nameWithPlatform(who: Pick<PersonName, 'handle' | 'platform'>, known: Known): string {
  return who.platform === '' ? who.handle : `${who.handle} (${platformText(who.platform, known)})`
}

/** What the owner is asked before two entries become one person. The person being looked at is named first: it is the one kept. */
export function joinQuestion(kept: Pick<PersonName, 'handle' | 'platform'>, joined: Pick<PersonName, 'handle' | 'platform'>, known: Known): string {
  return `Join ${nameWithPlatform(kept, known)} with ${nameWithPlatform(joined, known)}? They become one person: what both did and your notes are kept together. You can separate them later.`
}

/** What the owner is asked before a joined name becomes an entry of its own again. */
export function separateQuestion(name: Pick<PersonName, 'handle'>): string {
  return `Separate ${name.handle}? What they did under this name goes back to it; your notes stay here.`
}
