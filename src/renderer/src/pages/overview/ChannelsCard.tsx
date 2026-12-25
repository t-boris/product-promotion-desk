import { useState } from 'react'
import type { Channel, Id, OverviewChannel } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Card, ErrorNote, SegmentedControl } from '../../ui'
import { ChannelTiles } from './ChannelTiles'
import type { TileLine } from './overview-data'
import { FILTER_EMPTY, FILTER_LABEL, OVERVIEW_FILTERS, OVERVIEW_SORTS, SORT_LABEL, filterCounts, filterTiles, readOverviewPrefs, sortTiles, splitHidden, writeOverviewPrefs, type OverviewFilter, type OverviewPrefs, type OverviewSort, type PrefsStorage } from './overview-tiles'

/** The browser's storage, or undefined where the browser refuses even to hand it out. */
function browserStorage(): PrefsStorage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** Above the tiles: which channels are drawn, with how many each choice leaves, and in what order. */
function TileChoice({ prefs, counts, onChoose }: { prefs: OverviewPrefs; counts: Record<OverviewFilter, number>; onChoose: (patch: Partial<OverviewPrefs>) => void }) {
  return (
    <>
      <SegmentedControl<OverviewFilter>
        label="Which channels"
        name="overview-channels-filter"
        testIdPrefix="overview-filter-"
        value={prefs.filter}
        onChange={(filter) => onChoose({ filter })}
        options={OVERVIEW_FILTERS.map((value) => ({
          value,
          label: (
            <>
              {FILTER_LABEL[value]} {counts[value]}
            </>
          )
        }))}
      />
      <label className="ov-sort">
        <span className="muted">Sort:</span>
        <select className="input" aria-label="Sort channels" value={prefs.sort} onChange={(e) => onChoose({ sort: e.target.value as OverviewSort })} data-testid="overview-sort">
          {OVERVIEW_SORTS.map((value) => (
            <option key={value} value={value}>
              {SORT_LABEL[value]}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}

/**
 * The Overview's channels: the tiles, with what the owner chose to see of them. A filter (all, the owner's own pages, the places only
 * watched) and a sort stand above the tiles and are remembered for the product; a star puts a channel first and "hide" takes it off the
 * tiles (and off nothing else: the channel keeps working). The hidden ones are named in one quiet line under the tiles, closed at
 * every visit. Mount it with the product's id as its key: the remembered choice is read when it mounts.
 */
export function ChannelsCard({ productId, channels, lines, days, details }: { productId: Id; channels: readonly OverviewChannel[]; lines: ReadonlyMap<Id, TileLine | null>; days: number; details: readonly Channel[] }) {
  const [prefs, setPrefs] = useState<OverviewPrefs>(() => readOverviewPrefs(browserStorage(), productId))
  const [hiddenOpen, setHiddenOpen] = useState(false)
  const choose = (patch: Partial<OverviewPrefs>): void => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    writeOverviewPrefs(browserStorage(), productId, next)
  }
  const [change, changing] = useAction(async (work: () => Promise<unknown>) => {
    await work()
  })
  const { shown, hidden } = splitHidden(channels)
  const counts = filterCounts(shown)
  const tiles = sortTiles(filterTiles(shown, prefs.filter), prefs.sort, lines)
  return (
    <Card title="Channels" className="ov-channels" actions={<TileChoice prefs={prefs} counts={counts} onChoose={choose} />}>
      <ErrorNote error={changing.error} />
      <ChannelTiles
        channels={tiles}
        lines={lines}
        days={days}
        details={details}
        hidden={hidden}
        hiddenOpen={hiddenOpen}
        onHiddenOpen={setHiddenOpen}
        empty={FILTER_EMPTY[prefs.filter]}
        actions={{
          busy: changing.busy,
          onStar: (channelId, starred) => void change(() => call('channels.setStarred', { channelId, starred })),
          onHide: (channelId, hide) => void change(() => call('channels.setOverviewHidden', { channelId, hidden: hide }))
        }}
      />
    </Card>
  )
}
