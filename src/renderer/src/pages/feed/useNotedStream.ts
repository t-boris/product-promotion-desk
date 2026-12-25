import { useEffect, useMemo, useState } from 'react'
import { usePaging } from '../../list-paging'
import { rowsOfFocus } from './analysis-card'
import type { FeedFocus } from './FeedAnalysisCard'
import { unreadIds } from './read-marks'
import { filterByTags, filterStream, searchStream, sortStream, streamCounts, toggleTag, type StreamFilter, type StreamSort } from './stream-filter'
import type { FeedLists } from './useFeedLists'

export type NotedStream = ReturnType<typeof useNotedStream>

/** The Noted posts as the owner asked for them: filtered, searched, sorted, narrowed to tags or to a theme of the analysis, a page at a time. */
export function useNotedStream({ notices, channelId, tab }: FeedLists) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<StreamFilter>('all')
  const [sort, setSort] = useState<StreamSort>('newest')
  // The posts of a theme (or the one post of a question) of the analysis card: the stream below shows only them until the owner shows all again.
  const [focus, setFocus] = useState<FeedFocus | null>(null)
  // The whole analysis, opened from the compact card of the right rail: it takes the width above the feed until it is closed.
  const [analysisOpen, setAnalysisOpen] = useState(false)
  // The tags the owner picked (on a card or in the analysis): the stream shows only the posts that carry every one of them.
  const [pickedTags, setPickedTags] = useState<string[]>([])

  // A theme of the analysis is about the channel it was opened in: another channel or another list starts from every post again.
  useEffect(() => setFocus(null), [channelId, tab])
  const counts = useMemo(() => streamCounts(notices), [notices])
  const rows = useMemo(() => rowsOfFocus(sortStream(searchStream(filterByTags(filterStream(notices, filter), pickedTags), search), sort), focus), [notices, filter, pickedTags, search, sort, focus])
  // A new tab, channel, search or sort starts again from the top.
  const paged = usePaging(rows, `${tab}|${channelId}|${filter}|${pickedTags.join(',')}|${search}|${sort}|${focus?.label ?? ''}`)
  const unread = useMemo(() => unreadIds(rows), [rows])

  const pickTag = (name: string): void => setPickedTags((picked) => toggleTag(picked, name))
  const clearTags = (): void => setPickedTags([])
  /** Every noted post again, in the order the owner chose. */
  const showAll = (): void => {
    setSearch('')
    setFilter('all')
    clearTags()
  }
  return { rows, paged, unread, counts, search, setSearch, filter, setFilter, sort, setSort, focus, setFocus, analysisOpen, setAnalysisOpen, pickedTags, pickTag, clearTags, showAll }
}
