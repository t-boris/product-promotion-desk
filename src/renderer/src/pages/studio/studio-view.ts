// The rules and the wording of the Studio's Ideas board, without components: what the controls ask the core for, what each chip and each score
// meter shows, the sentences of a card, which ideas can go into a mix, and how the pages of a long list are put together. The list is never whole
// in the window: the core searches, narrows, sorts and counts; the screen only says what it wants.

import {
  IDEAS_COUNT_MAX,
  IDEAS_COUNT_MIN,
  IDEA_FILTERS,
  IDEA_SCORE_KEYS,
  IDEA_SOURCE_KINDS,
  MIX_MAX,
  MIX_MIN,
  type IdeaCounts,
  type IdeaFilter,
  type IdeaScoreKey,
  type IdeaScores,
  type IdeaSort,
  type IdeaSource,
  type IdeaSourceItem,
  type IdeaSourceKind,
  type IdeasMade,
  type IdeasPage,
  type IdeasPageQuery,
  type StudioIdea
} from '../../../../shared/studio'
import type { Tone } from '../../tone'

/** How many ideas one request brings, and how many "Show more" adds. */
export const IDEAS_STEP = 30
/** How long the search box waits after the last key before the list is asked for. */
export const SEARCH_DELAY_MS = 250

// ───────────── Filters and the question for the core ─────────────

export interface IdeaFilters {
  status: IdeaFilter
  search: string
  sort: IdeaSort
}

/** What the board shows first: every idea that is not rejected, the newest first. */
export const START_FILTERS: IdeaFilters = {
  status: 'all',
  search: '',
  sort: 'newest'
}

const FILTER_LABEL: Record<IdeaFilter, string> = {
  new: 'New',
  starred: 'Starred',
  used: 'Used',
  rejected: 'Rejected',
  all: 'All'
}

export const SORTS: readonly { id: IdeaSort; label: string }[] = [
  { id: 'newest', label: 'Newest first' },
  { id: 'appeal', label: 'Most appealing first' },
  { id: 'honesty', label: 'Most honest first' },
  { id: 'results', label: 'Best results first' }
]

export interface FilterChip {
  id: IdeaFilter
  label: string
  /** Null until the first answer came. */
  count: number | null
  on: boolean
  /** Nothing is behind it: it keeps its place and is drawn quietly. */
  quiet: boolean
}

export function chipModel(counts: IdeaCounts | null, status: IdeaFilter): FilterChip[] {
  return IDEA_FILTERS.map((id) => ({
    id,
    label: FILTER_LABEL[id],
    count: counts ? counts[id] : null,
    on: id === status,
    quiet: counts !== null && counts[id] === 0 && id !== status
  }))
}

/** What a page of the list is asked for. An empty search adds nothing to the question. */
export function pageQuery(productId: string, filters: IdeaFilters, offset = 0, limit = IDEAS_STEP): IdeasPageQuery {
  const query: IdeasPageQuery = {
    productId,
    status: filters.status,
    sort: filters.sort,
    offset,
    limit
  }
  const search = filters.search.trim()
  if (search !== '') query.query = search
  return query
}

/** Whether the product keeps no idea at all, rejected ones included: the board then explains itself instead of showing an empty list. */
export function nothingKept(counts: IdeaCounts | null, filters: IdeaFilters): boolean {
  return counts !== null && filters.search.trim() === '' && counts.all === 0 && counts.rejected === 0
}

/** What an empty list says under a filter or a search. */
export function emptyListLine(filters: IdeaFilters): string {
  if (filters.search.trim() !== '') return 'No idea matches the search.'
  if (filters.status === 'new') return 'No new ideas. Ask the AI for more, or add your own.'
  if (filters.status === 'starred') return 'No starred ideas yet. Star the ones worth a post.'
  if (filters.status === 'used') return 'No post was made from an idea yet.'
  if (filters.status === 'rejected') return 'Nothing rejected.'
  return 'Every idea you keep is rejected. Ask the AI for more, or add your own.'
}

/** The choices of how many ideas to ask for. */
export const COUNT_CHOICES: readonly number[] = Array.from({ length: (IDEAS_COUNT_MAX - IDEAS_COUNT_MIN) / 2 + 1 }, (_, i) => IDEAS_COUNT_MIN + i * 2)

// ───────────── The pages of the list ─────────────

export interface IdeaList {
  /** The question the ideas answer; 0 before the first answer. */
  ticket: number
  ideas: StudioIdea[]
  total: number
  counts: IdeaCounts | null
}

export const EMPTY_LIST: IdeaList = {
  ticket: 0,
  ideas: [],
  total: 0,
  counts: null
}

export interface PageAnswer {
  ticket: number
  offset: number
  page: IdeasPage
}

/**
 * Puts an answer into the list. Only an answer to the newest question counts: one that comes late, after the filters changed, is dropped. A first
 * page replaces the ideas; a further page adds its ideas after them, each idea once.
 */
export function mergePage(list: IdeaList, answer: PageAnswer, newestTicket: number): IdeaList {
  if (answer.ticket !== newestTicket) return list
  const { page } = answer
  if (answer.offset === 0)
    return {
      ticket: answer.ticket,
      ideas: page.ideas,
      total: page.total,
      counts: page.counts
    }
  // A further page of a question whose first page is not here has nothing to follow.
  if (answer.ticket !== list.ticket) return list
  const have = new Set(list.ideas.map((idea) => idea.id))
  return {
    ticket: list.ticket,
    ideas: [...list.ideas, ...page.ideas.filter((idea) => !have.has(idea.id))],
    total: page.total,
    counts: page.counts
  }
}

/** "Show 30 more (45 left)": the same words as under every long list. */
export function moreIdeasLabel(shown: number, total: number): string | null {
  const hidden = total - shown
  return hidden > 0 ? `Show ${Math.min(hidden, IDEAS_STEP)} more (${hidden} left)` : null
}

// ───────────── A card ─────────────

const SOURCE_LABEL: Record<IdeaSource, string> = {
  ai: 'From the AI',
  owner: 'Your own',
  mix: 'A mix',
  feed: 'From the Feed',
  words: "From the audience's words",
  dates: 'From a date ahead'
}

/** Where an idea came from: the label of its source and, when it is known, what it grew from in words. For a mix the ideas it was made of. */
export function originOf(idea: Pick<StudioIdea, 'source' | 'sourceNote' | 'parents'>): { label: string; note: string; parents: string | null } {
  return {
    label: SOURCE_LABEL[idea.source],
    note: idea.sourceNote,
    parents: idea.source === 'mix' && idea.parents.length > 0 ? idea.parents.map((parent) => parent.title).join(' + ') : null
  }
}

export const SCORE_LABEL: Record<IdeaScoreKey, string> = {
  appeal: 'Appeal',
  clickbait: 'Clickbait',
  honesty: 'Honesty',
  effort: 'Effort'
}

/**
 * The tone of a score. Appeal and honesty are good when high. Clickbait is a warning when it is not low and is never good: a low one is plain,
 * not green. Effort is information, not a judgement: it has no tone.
 */
export function scoreTone(key: IdeaScoreKey, value: number): Tone {
  if (key === 'appeal') return value >= 7 ? 'good' : value <= 3 ? 'warn' : 'neutral'
  if (key === 'honesty') return value >= 7 ? 'good' : value <= 3 ? 'bad' : 'warn'
  if (key === 'clickbait') return value >= 7 ? 'bad' : value >= 4 ? 'warn' : 'neutral'
  return 'neutral'
}

export interface ScoreMeter {
  key: IdeaScoreKey
  label: string
  value: number
  /** How much of the bar is filled, 10 to 100. */
  percent: number
  tone: Tone
  reason: string
  /** A clickbait score high enough to say so in words beside the number. */
  warning: string | null
}

export function metersOf(scores: IdeaScores | null): ScoreMeter[] {
  if (!scores) return []
  return IDEA_SCORE_KEYS.map((key) => {
    const value = Math.min(10, Math.max(1, Math.round(scores[key].value)))
    return {
      key,
      label: SCORE_LABEL[key],
      value,
      percent: value * 10,
      tone: scoreTone(key, value),
      reason: scores[key].reason,
      warning: key === 'clickbait' && value >= 7 ? 'Promises more than the post gives' : null
    }
  })
}

export function postsMadeLine(count: number): string {
  return count === 1 ? '1 post made' : `${count} posts made`
}

/** The name of a platform as the owner knows it; the key itself for one the application has no name for. */
export function platformName(platform: string, known: readonly { platform: string; label: string }[]): string {
  return known.find((p) => p.platform === platform)?.label ?? platform
}

// ───────────── Mixing ─────────────

/** Ticks or unticks an idea for the mix. A sixth idea is not taken: five at most go into one mix. */
export function toggleSelected(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((other) => other !== id)
  return selected.length >= MIX_MAX ? [...selected] : [...selected, id]
}

/** Whether an idea's tick box can be pressed: a ticked one always, another one until five are ticked. */
export function canSelect(selected: readonly string[], id: string): boolean {
  return selected.includes(id) || selected.length < MIX_MAX
}

export interface MixBarModel {
  label: string
  canMix: boolean
  /** What is missing, or the limit reached; null when there is nothing to say. */
  hint: string | null
}

/** The bar that appears once an idea is ticked; null while none is. */
export function mixBar(selected: number): MixBarModel | null {
  if (selected <= 0) return null
  return {
    label: `Mix selected (${selected})`,
    canMix: selected >= MIX_MIN && selected <= MIX_MAX,
    hint: selected < MIX_MIN ? 'Select one more idea to mix.' : selected >= MIX_MAX ? 'Five ideas at most go into one mix.' : null
  }
}

// ───────────── What the AI gave, and what the application already knows ─────────────

/** What is said after the AI answered, when some of its ideas were left out because the owner already keeps them. */
export function repeatedNote(made: Pick<IdeasMade, 'repeated'>): string | null {
  if (made.repeated <= 0) return null
  return made.repeated === 1 ? '1 idea the AI proposed was left out: you already keep it.' : `${made.repeated} ideas the AI proposed were left out: you already keep them.`
}

const SOURCE_PART: Record<IdeaSourceKind, (n: number) => string> = {
  feed: (n) => (n === 1 ? '1 Feed theme' : `${n} Feed themes`),
  words: (n) => (n === 1 ? '1 audience question' : `${n} audience questions`),
  dates: (n) => (n === 1 ? '1 date ahead' : `${n} dates ahead`),
  notes: (n) => (n === 1 ? '1 note' : `${n} notes`)
}

/** The parts of the quiet line "Can also come from: 3 Feed themes · 12 audience questions · 2 dates ahead · 1 note"; a kind with nothing is not named. */
export function sourceParts(counts: Record<IdeaSourceKind, number> | undefined): { kind: IdeaSourceKind; text: string }[] {
  if (!counts) return []
  return IDEA_SOURCE_KINDS.filter((kind) => counts[kind] > 0).map((kind) => ({
    kind,
    text: SOURCE_PART[kind](counts[kind])
  }))
}

const SOURCE_HEADING: Record<IdeaSourceKind, string> = {
  feed: 'Feed themes',
  words: 'Audience questions',
  dates: 'Dates ahead',
  notes: 'Your notes'
}

/** The offered items under their headings, in the order of the line; a kind with nothing has no heading. */
export function sourceGroups(items: readonly IdeaSourceItem[]): { kind: IdeaSourceKind; heading: string; items: IdeaSourceItem[] }[] {
  return IDEA_SOURCE_KINDS.map((kind) => ({
    kind,
    heading: SOURCE_HEADING[kind],
    items: items.filter((item) => item.kind === kind)
  })).filter((group) => group.items.length > 0)
}
