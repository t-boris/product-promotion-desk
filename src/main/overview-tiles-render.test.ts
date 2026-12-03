// The Overview's channel tiles and the card around them, rendered to markup (the renderer has no test runner of its own; this file is compiled
// with the renderer), and the pure rules that choose and order the tiles. The components import the application's transport, which wants a window
// with the bridge of the preload script: it is stubbed before they are loaded.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n/translate'
import type { Channel, OverviewChannel } from '../shared/types'
import type { ChannelTiles as ChannelTilesComponent } from '../renderer/src/pages/overview/ChannelTiles'
import type { ChannelsCard as ChannelsCardComponent } from '../renderer/src/pages/overview/ChannelsCard'
import type { TileLine } from '../renderer/src/pages/overview/overview-data'
import { DEFAULT_PREFS, FILTER_EMPTY, FILTER_LABEL, SORT_LABEL, filterCounts, filterTiles, followersOf, hiddenNames, readOverviewPrefs, sortTiles, splitHidden, writeOverviewPrefs, type OverviewSort } from '../renderer/src/pages/overview/overview-tiles'
import { channelRows } from '../renderer/src/pages/channels/channels-list'

const tile = (id: string, over: Partial<OverviewChannel> = {}): OverviewChannel => ({ channelId: id, platform: 'instagram', target: `@${id}`, status: 'active', waiting: 0, sent: 0, lastSuccessAt: null, nextCheckAt: null, lastSentAt: null, starred: false, overviewHidden: false, own: true, ...over })
const line = (key: string, latest: number | null): TileLine => ({ key, label: key, values: [latest], latest, drawn: false })
const ids = (channels: readonly OverviewChannel[]): string[] => channels.map((channel) => channel.channelId)
const NO_LINES = new Map<string, TileLine | null>()

describe('which tiles are drawn', () => {
  const all = [tile('a'), tile('b', { own: false }), tile('c', { overviewHidden: true }), tile('d', { own: false, overviewHidden: true }), tile('e')]

  it('leaves the hidden channels out of the tiles and counts the filters over the rest', () => {
    const { shown, hidden } = splitHidden(all)
    expect(ids(shown)).toEqual(['a', 'b', 'e'])
    expect(ids(hidden)).toEqual(['c', 'd'])
    expect(filterCounts(shown)).toEqual({ all: 3, own: 2, watched: 1 })
    expect(ids(filterTiles(shown, 'all'))).toEqual(['a', 'b', 'e'])
    expect(ids(filterTiles(shown, 'own'))).toEqual(['a', 'e'])
    expect(ids(filterTiles(shown, 'watched'))).toEqual(['b'])
    expect(filterCounts([])).toEqual({ all: 0, own: 0, watched: 0 })
  })

  it('names the first hidden channels in the quiet line', () => {
    expect(hiddenNames([tile('a'), tile('b')])).toBe('@a, @b')
    expect(hiddenNames([tile('a'), tile('b'), tile('c'), tile('d')])).toBe('@a, @b, @c, …')
  })
})

describe('the order of the tiles', () => {
  it('"Favorites first" puts the starred first and keeps the given order otherwise', () => {
    expect(ids(sortTiles([tile('a'), tile('b', { starred: true }), tile('c'), tile('d', { starred: true })], 'favorites', NO_LINES))).toEqual(['b', 'd', 'a', 'c'])
    expect(ids(sortTiles([tile('a'), tile('b')], 'favorites', NO_LINES))).toEqual(['a', 'b'])
  })

  it('puts the starred first in every order', () => {
    const channels = [tile('a', { target: 'Zed', sent: 9, lastSuccessAt: '2026-12-03T10:00:00.000Z' }), tile('b', { target: 'Alpha', starred: true, sent: 0 })]
    const lines = new Map([['a', line('followers', 500)], ['b', line('followers', 1)]])
    for (const sort of Object.keys(SORT_LABEL) as OverviewSort[]) expect(ids(sortTiles(channels, sort, lines))).toEqual(['b', 'a'])
  })

  it('sorts by name without minding the case, and by platform then name', () => {
    const channels = [tile('a', { target: 'vivaa', platform: 'threads' }), tile('b', { target: 'Alpha', platform: 'instagram' }), tile('c', { target: 'beta 10', platform: 'facebook' }), tile('d', { target: 'beta 9', platform: 'facebook' })]
    expect(ids(sortTiles(channels, 'name', NO_LINES))).toEqual(['b', 'd', 'c', 'a'])
    expect(ids(sortTiles(channels, 'platform', NO_LINES))).toEqual(['d', 'c', 'b', 'a'])
  })

  it('"Most followers" reads the tile line only when it counts followers; a channel with no such number is last, and ties keep their order', () => {
    const channels = [tile('a'), tile('b'), tile('c'), tile('d'), tile('e'), tile('f')]
    const lines = new Map<string, TileLine | null>([['a', line('karma', 9000)], ['b', line('followers', 120)], ['c', line('subscribers', 300)], ['d', null], ['e', line('followers', 120)], ['f', line('followers', null)]])
    expect(followersOf(lines.get('a'))).toBeNull()
    expect(followersOf(undefined)).toBeNull()
    expect(ids(sortTiles(channels, 'followers', lines))).toEqual(['c', 'b', 'e', 'a', 'd', 'f'])
    // A zero is a number: it is before the channels that have none.
    expect(ids(sortTiles([tile('x'), tile('y')], 'followers', new Map([['y', line('followers', 0)]])))).toEqual(['y', 'x'])
  })

  it('"Latest read" puts the newest reading first and a channel never read last; "Most sent" counts the period', () => {
    const channels = [tile('a', { lastSuccessAt: null, sent: 2 }), tile('b', { lastSuccessAt: '2026-12-01T10:00:00.000Z', sent: 5 }), tile('c', { lastSuccessAt: '2026-12-03T10:00:00.000Z', sent: 2 })]
    expect(ids(sortTiles(channels, 'read', NO_LINES))).toEqual(['c', 'b', 'a'])
    expect(ids(sortTiles(channels, 'sent', NO_LINES))).toEqual(['b', 'a', 'c'])
  })

  it('changes nothing in the list it was given', () => {
    const channels = [tile('b', { target: 'b' }), tile('a', { target: 'a' })]
    sortTiles(channels, 'name', NO_LINES)
    expect(ids(channels)).toEqual(['b', 'a'])
  })
})

describe('the remembered choice', () => {
  const storage = () => {
    const kept = new Map<string, string>()
    return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) }
  }

  it('is kept for each product apart, and read again after a restart', () => {
    const store = storage()
    expect(readOverviewPrefs(store, 'p1')).toEqual(DEFAULT_PREFS)
    writeOverviewPrefs(store, 'p1', { filter: 'own', sort: 'followers' })
    expect(readOverviewPrefs(store, 'p1')).toEqual({ filter: 'own', sort: 'followers' })
    expect(readOverviewPrefs(store, 'p2')).toEqual({ filter: 'all', sort: 'favorites' })
    expect([...store.kept.keys()]).toEqual(['ppd.overview.channels.p1'])
  })

  it('falls back to the defaults for what it cannot read, and works without storage', () => {
    const store = storage()
    store.kept.set('ppd.overview.channels.p1', '{broken')
    expect(readOverviewPrefs(store, 'p1')).toEqual(DEFAULT_PREFS)
    store.kept.set('ppd.overview.channels.p1', JSON.stringify({ filter: 'mine', sort: 'sent' }))
    expect(readOverviewPrefs(store, 'p1')).toEqual({ filter: 'all', sort: 'sent' })
    store.kept.set('ppd.overview.channels.p1', '7')
    expect(readOverviewPrefs(store, 'p1')).toEqual(DEFAULT_PREFS)
    expect(readOverviewPrefs(undefined, 'p1')).toEqual(DEFAULT_PREFS)
    expect(() => writeOverviewPrefs(undefined, 'p1', DEFAULT_PREFS)).not.toThrow()
    expect(() => writeOverviewPrefs({ getItem: () => null, setItem: () => { throw new Error('full') } }, 'p1', DEFAULT_PREFS)).not.toThrow()
  })
})

const html = (node: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(node)
let ChannelTiles: typeof ChannelTilesComponent
let ChannelsCard: typeof ChannelsCardComponent
const kept = new Map<string, string>()
const browserStore = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) }

beforeAll(async () => {
  vi.stubGlobal('window', {
    ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} },
    location: { search: '', hash: '' },
    localStorage: browserStore
  })
  ;({ ChannelTiles } = await import('../renderer/src/pages/overview/ChannelTiles'))
  ;({ ChannelsCard } = await import('../renderer/src/pages/overview/ChannelsCard'))
})

/** The markup of one tile's box: from its opening tag to the next box (or the end). */
const boxOf = (markup: string, id: string): string => {
  const start = markup.indexOf(`<li class="ov-tile-box`, markup.indexOf(`data-testid="overview-tile-${id}"`) - 200)
  const next = markup.indexOf('<li class="ov-tile-box', start + 1)
  return markup.slice(start, next < 0 ? undefined : next)
}

describe('a tile', () => {
  const actions = { onStar: () => {}, onHide: () => {} }
  const tiles = (over: Partial<Parameters<typeof ChannelTilesComponent>[0]> = {}): string => html(createElement(ChannelTiles, { channels: [tile('c1', { target: 'Insta Vivaa', starred: true }), tile('c2', { target: 'Threads Vivaa', platform: 'threads' })], lines: NO_LINES, days: 30, actions, ...over }))

  it('keeps its link and test ids, and the star and "hide" are buttons beside the link, never inside it', () => {
    const markup = tiles()
    expect(markup).toContain('data-testid="overview-channels"')
    expect(markup).toContain('<a class="ov-tile" href="#/channels/c1" data-testid="overview-channel-c1">')
    expect(markup.match(/<a /g)).toHaveLength(2)
    // No interactive element inside a link: every link closes before the first button after it.
    for (const link of markup.match(/<a [\s\S]*?<\/a>/g) ?? []) expect(link).not.toMatch(/<button|<input|<select/)
    const box = boxOf(markup, 'c1')
    expect(box.indexOf('</a>')).toBeLessThan(box.indexOf('<button'))
    expect(box.match(/<button type="button"/g)).toHaveLength(2)
    // The keyboard reaches the link first, then the star, then "hide".
    expect(box.indexOf('overview-star-c1')).toBeLessThan(box.indexOf('overview-hide-c1'))
  })

  it('says by aria what each button is and whether it is on, and what hiding does', () => {
    const starred = boxOf(tiles(), 'c1')
    expect(starred).toContain('class="ov-tile-box starred with-tools"')
    expect(starred).toMatch(/class="icon-btn ov-tile-star on" aria-label="Favorite" aria-pressed="true" title="Remove from favorites"/)
    expect(starred).toContain('data-icon="starFilled"')
    expect(starred).toMatch(/aria-label="Hide from the Overview" aria-pressed="false" title="Hide from the Overview. The channel keeps working."/)
    const plain = boxOf(tiles(), 'c2')
    expect(plain).toMatch(/class="icon-btn ov-tile-star" aria-label="Favorite" aria-pressed="false"/)
    expect(plain).toContain('data-icon="star"')
    expect(plain).not.toContain('starred')
  })

  it('has no buttons where nothing can be done to it', () => {
    const markup = tiles({ actions: undefined })
    expect(markup).not.toContain('<button')
    expect(markup).not.toContain('with-tools')
  })

  it('says so in one line when no tile is drawn', () => {
    const markup = tiles({ channels: [], empty: FILTER_EMPTY.watched })
    expect(markup).not.toContain('data-testid="overview-channels"')
    expect(markup).toContain('data-testid="overview-channels-none"')
    expect(markup).toContain('None of the shown channels is a place you only watch.')
  })
})

describe('the hidden channels', () => {
  const hidden = [tile('h1', { target: 'MiamiNewTimes', overviewHidden: true, own: false }), tile('h2', { target: 'TimeOutMiami', overviewHidden: true, own: false })]
  const tiles = (hiddenOpen: boolean): string => html(createElement(ChannelTiles, { channels: [tile('c1')], lines: NO_LINES, days: 30, actions: { onStar: () => {}, onHide: () => {} }, hidden, hiddenOpen }))

  it('are one quiet line under the tiles, with "Show", and are not drawn', () => {
    const markup = tiles(false)
    expect(markup).toContain('data-testid="overview-hidden"')
    expect(markup).toContain('<span>Hidden:</span> 2 (MiamiNewTimes, TimeOutMiami)')
    expect(markup).toMatch(/aria-expanded="false"[^>]*data-testid="overview-hidden-toggle"[^>]*>Show</)
    expect(markup).not.toContain('overview-channel-h1')
    expect(markup).not.toContain('overview-hidden-tiles')
    expect(html(createElement(ChannelTiles, { channels: [tile('c1')], lines: NO_LINES, days: 30 }))).not.toContain('overview-hidden')
  })

  it('are drawn dimmed when shown, each with the button that puts it back and without the star and "hide"', () => {
    const markup = tiles(true)
    expect(markup).toMatch(/aria-expanded="true"[^>]*data-testid="overview-hidden-toggle"[^>]*>Hide again</)
    const box = boxOf(markup, 'h1')
    expect(box).toContain('class="ov-tile-box dimmed"')
    expect(box).toContain('href="#/channels/h1"')
    expect(box).toMatch(/aria-pressed="true"[^>]*data-testid="overview-unhide-h1"[^>]*>Show in the Overview</)
    expect(box).not.toContain('overview-star-h1')
    expect(box).not.toContain('overview-hide-h1')
    expect(box.indexOf('</a>')).toBeLessThan(box.indexOf('<button'))
  })
})

describe('the card of channels', () => {
  const channels = [tile('c1', { target: 'Zeta' }), tile('c2', { target: 'Alpha', own: false }), tile('c3', { target: 'Mid', starred: true }), tile('h1', { target: 'MiamiNewTimes', own: false, overviewHidden: true })]
  const card = (productId: string): string => html(createElement(ChannelsCard, { productId, channels, lines: NO_LINES, days: 30, details: [] as Channel[] }))
  const order = (markup: string): string[] => [...markup.matchAll(/data-testid="overview-channel-([a-z0-9]+)"/g)].map((m) => m[1])

  it('has the filter with counts that ignore the hidden channel, the sort, and the favourite first', () => {
    const markup = card('p1')
    expect(markup).toContain('role="radiogroup" aria-label="Which channels"')
    for (const text of ['/>All 3</label>', '/>My pages 2</label>', '/>Watched 1</label>']) expect(markup).toContain(text)
    expect(markup).toMatch(/<input type="radio" data-testid="overview-filter-all" name="overview-channels-filter" checked=""\/>/)
    expect(markup).toContain('data-testid="overview-sort"')
    expect(markup).toContain('<option value="favorites" selected="">Favorites first</option>')
    for (const label of Object.values(SORT_LABEL)) expect(markup).toContain(`>${label}</option>`)
    expect(order(markup)).toEqual(['c3', 'c1', 'c2'])
    // The hidden channels are closed at every visit.
    expect(markup).toContain('<span>Hidden:</span> 1 (MiamiNewTimes)')
    expect(markup).not.toContain('overview-hidden-tiles')
  })

  it('opens with the filter and the sort the owner chose for this product last', () => {
    writeOverviewPrefs(browserStore, 'p2', { filter: 'own', sort: 'name' })
    const markup = card('p2')
    expect(markup).toMatch(/data-testid="overview-filter-own" name="overview-channels-filter" checked=""/)
    expect(markup).toContain('<option value="name" selected="">By name</option>')
    expect(order(markup)).toEqual(['c3', 'c1'])
    // Another product keeps its own.
    expect(order(card('p1'))).toEqual(['c3', 'c1', 'c2'])
    writeOverviewPrefs(browserStore, 'p3', { filter: 'watched', sort: 'favorites' })
    expect(order(card('p3'))).toEqual(['c2'])
  })

  it('says in one line that a filter leaves nothing', () => {
    writeOverviewPrefs(browserStore, 'p4', { filter: 'watched', sort: 'favorites' })
    const markup = html(createElement(ChannelsCard, { productId: 'p4', channels: [tile('c1')], lines: NO_LINES, days: 30, details: [] as Channel[] }))
    expect(markup).toContain(FILTER_EMPTY.watched)
    expect(markup).not.toContain('data-testid="overview-channels"')
  })
})

describe('the same star in the list of channels', () => {
  it('puts the favourites first and marks them', () => {
    const channel = (id: string, target: string, over: Partial<Channel> = {}): Channel => ({ id, productId: 'p1', accountId: 'a', platform: 'instagram', target, status: 'active', reads: false, ...over }) as unknown as Channel
    const rows = channelRows([channel('c1', '@alpha'), channel('c2', '@zeta', { starred: true })], new Map(), [])
    expect(rows.map((row) => [row.id, row.starred ?? false])).toEqual([['c2', true], ['c1', false]])
  })
})

describe('Russian for the new words', () => {
  it('has every sentence the tiles and the card show', () => {
    const words = [...Object.values(FILTER_LABEL), ...Object.values(SORT_LABEL), ...Object.values(FILTER_EMPTY), 'Which channels', 'Sort channels', 'Sort:', 'Hidden:', 'Show', 'Hide again', 'Show in the Overview', 'Favorite', 'Remove from favorites', 'Add to favorites: favorites come first', 'Hide from the Overview', 'Hide from the Overview. The channel keeps working.']
    for (const text of words) {
      const ru = translateText(text, 'ru')
      expect(ru, text).not.toBe(text)
      expect(ru, text).toMatch(/[а-яё]/i)
    }
  })
})
