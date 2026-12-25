// Which tiles of the Overview's channels are drawn and in what order: the owner hides a channel from the tiles, stars a favourite, shows only
// their own pages or only the places they watch, and sorts. Pure, so it is tested from src/main/overview-logic.test.ts. A channel that is
// hidden here is hidden from the tiles and from nothing else.

import { remember } from '../../remember'
import { platformLabel } from '../../../../shared/post-format'
import type { Id, OverviewChannel } from '../../../../shared/types'
import type { TileLine } from './overview-data'

export const OVERVIEW_FILTERS = ['all', 'own', 'watched'] as const
export type OverviewFilter = (typeof OVERVIEW_FILTERS)[number]
export const FILTER_LABEL: Record<OverviewFilter, string> = { all: 'All', own: 'My pages', watched: 'Watched' }
/** What the tiles say when a filter leaves none. */
export const FILTER_EMPTY: Record<OverviewFilter, string> = {
  all: 'Every channel is hidden from the Overview.',
  own: 'None of the shown channels is a page of your own.',
  watched: 'None of the shown channels is a place you only watch.'
}

export const OVERVIEW_SORTS = ['favorites', 'name', 'platform', 'followers', 'read', 'sent'] as const
export type OverviewSort = (typeof OVERVIEW_SORTS)[number]
export const SORT_LABEL: Record<OverviewSort, string> = {
  favorites: 'Favorites first',
  name: 'By name',
  platform: 'By platform',
  followers: 'Most followers',
  read: 'Latest read',
  sent: 'Most sent'
}

/** The metrics that count the people who follow a place: what "Most followers" sorts by. A tile whose line shows another metric has no such number. */
const FOLLOWER_METRICS = new Set(['followers', 'subscribers'])

/** The channels drawn as tiles and the ones the owner hid, each in the order given. */
export function splitHidden(channels: readonly OverviewChannel[]): { shown: OverviewChannel[]; hidden: OverviewChannel[] } {
  return { shown: channels.filter((channel) => !channel.overviewHidden), hidden: channels.filter((channel) => channel.overviewHidden) }
}

/** How many channels each filter leaves, counted over the channels that are not hidden. */
export function filterCounts(shown: readonly OverviewChannel[]): Record<OverviewFilter, number> {
  const own = shown.filter((channel) => channel.own).length
  return { all: shown.length, own, watched: shown.length - own }
}

export function filterTiles(shown: readonly OverviewChannel[], filter: OverviewFilter): OverviewChannel[] {
  return filter === 'all' ? [...shown] : shown.filter((channel) => channel.own === (filter === 'own'))
}

/** The number "Most followers" sorts a channel by: the newest reading of its tile line when that line counts followers; null otherwise. */
export function followersOf(line: TileLine | null | undefined): number | null {
  return line && FOLLOWER_METRICS.has(line.key) ? line.latest : null
}

/** Larger first; a channel without the number after every channel that has one. */
const byNumber = (a: number | null, b: number | null): number => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : b - a)
const text = (a: string, b: string): number => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })

const readAt = (channel: OverviewChannel): number | null => (channel.lastSuccessAt ? Date.parse(channel.lastSuccessAt) : null)

type TileLines = ReadonlyMap<Id, TileLine | null>

/** How each order compares two channels; 0 leaves them as they were given. */
const COMPARE: Record<OverviewSort, (a: OverviewChannel, b: OverviewChannel, lines: TileLines) => number> = {
  favorites: () => 0,
  name: (a, b) => text(a.target, b.target),
  platform: (a, b) => text(platformLabel(a.platform), platformLabel(b.platform)) || text(a.target, b.target),
  followers: (a, b, lines) => byNumber(followersOf(lines.get(a.channelId)), followersOf(lines.get(b.channelId))),
  read: (a, b) => byNumber(readAt(a), readAt(b)),
  sent: (a, b) => b.sent - a.sent
}

/**
 * The tiles in the chosen order. Starred channels come first in every order; within the starred and within the rest the order is the chosen one,
 * and channels the order cannot tell apart stay as they were given (the existing order of the Overview).
 */
export function sortTiles(channels: readonly OverviewChannel[], sort: OverviewSort, lines: TileLines): OverviewChannel[] {
  const compare = COMPARE[sort]
  return channels
    .map((channel, index) => ({ channel, index }))
    .sort((a, b) => Number(b.channel.starred) - Number(a.channel.starred) || compare(a.channel, b.channel, lines) || a.index - b.index)
    .map((entry) => entry.channel)
}

/** The names the quiet "Hidden" line lists: the first few, then an ellipsis. */
export function hiddenNames(hidden: readonly Pick<OverviewChannel, 'target'>[], most = 3): string {
  const names = hidden.slice(0, most).map((channel) => channel.target)
  return hidden.length > most ? `${names.join(', ')}, …` : names.join(', ')
}

// ───────────── the remembered choice ─────────────

export interface OverviewPrefs {
  filter: OverviewFilter
  sort: OverviewSort
}
export const DEFAULT_PREFS: OverviewPrefs = { filter: 'all', sort: 'favorites' }

/** The part of the browser's storage the choice needs; a test hands in a map. */
export interface PrefsStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

const prefsKey = (productId: Id): string => `ppd.overview.channels.${productId}`

/** The filter and the sort the owner chose for this product last; the defaults when nothing was kept, or what was kept cannot be read. */
export function readOverviewPrefs(storage: PrefsStorage | undefined, productId: Id): OverviewPrefs {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(prefsKey(productId)) ?? 'null')
    if (typeof kept !== 'object' || kept === null) return DEFAULT_PREFS
    const { filter, sort } = kept as { filter?: unknown; sort?: unknown }
    return {
      filter: OVERVIEW_FILTERS.find((value) => value === filter) ?? DEFAULT_PREFS.filter,
      sort: OVERVIEW_SORTS.find((value) => value === sort) ?? DEFAULT_PREFS.sort
    }
  } catch {
    return DEFAULT_PREFS
  }
}

/** Keeps the choice for this product. Storage that refuses (a full or closed one) loses the choice and nothing else. */
export function writeOverviewPrefs(storage: PrefsStorage | undefined, productId: Id, prefs: OverviewPrefs): void {
  remember(() => storage, prefsKey(productId), JSON.stringify(prefs))
}
