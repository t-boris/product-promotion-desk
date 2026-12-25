import { useMemo, useState } from 'react'
import type { Channel, Id } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { buildFeedRows, stateCounts, widestFilter, type FeedSourceFilter } from './feed-filter'
import { opportunityListOf, visibleFindings, type FeedTab } from './finding-rows'
import { useFeedCards } from './useFeedCards'
import { useFindings } from './useFindings'
import { useWatchingContext } from './useWatching'

const NO_CHANNELS: Channel[] = []

export type FeedLists = ReturnType<typeof useFeedLists>

/** What the Feed of a product is made of, and what the owner chose to see of it: the tab, the channel, the source, or the posts the AI judged not relevant. */
export function useFeedLists(productId: Id) {
  const channelsQuery = useQuery('channels.list', { productId }, ['channels', 'products'])
  const channels = channelsQuery.data ?? NO_CHANNELS
  const feed = useFeedCards(productId)
  const rows = useMemo(() => buildFeedRows(feed.cards), [feed.cards])

  const [source, setSource] = useState<FeedSourceFilter>('all')
  // The tab the owner chose; until they choose one, the Feed opens on "To decide", or on Noted when nothing waits to be decided and posts were noted.
  const [picked, setTab] = useState<FeedTab | null>(null)
  const [chosenChannel, setChosenChannel] = useState<Id | ''>('')
  // The posts the AI judged not relevant, listed read-only in place of the Feed's lists (asked for only now).
  const [auditing, setAuditing] = useState(false)
  const watching = useWatchingContext()

  // A channel that left the product is no filter any more.
  const channelId: Id | null = chosenChannel !== '' && channels.some((c) => c.id === chosenChannel) ? chosenChannel : null
  const findings = useFindings(productId, { skipped: auditing, channelId })
  const states = useMemo(() => stateCounts(rows, { source, channelId }), [rows, source, channelId])
  const notices = useMemo(() => visibleFindings(findings.notices, channelId), [findings.notices, channelId])
  const defaultTab: FeedTab = states.decide === 0 && notices.length > 0 ? 'noted' : 'decide'
  const tab: FeedTab = picked ?? defaultTab
  // Noted lists findings, not opportunities: the three lists of opportunities (and the source chips, which are theirs) do not apply to it.
  const list = opportunityListOf(tab)

  /** Of the opportunity lists, the source and the state that show something. */
  const widen = (): void => {
    const widest = widestFilter(rows)
    setSource(widest.source)
    setTab(widest.state)
  }
  return { channelsQuery, channels, channelId, setChosenChannel, feed, rows, source, setSource, states, findings, notices, tab, setTab, list, widen, auditing, setAuditing, watching }
}

/** The first load of the list on the screen, or of the channels, has not come back yet. */
export function isFirstLoad({ channelsQuery, auditing, list, findings, feed }: FeedLists): boolean {
  if (channelsQuery.loading && channelsQuery.data === undefined) return true
  if (auditing) return findings.loadingSkipped
  return list === null ? findings.loading : feed.loading
}
