import { useEffect, useMemo, useRef } from 'react'
import { localDay } from '../../../../shared/local-day'
import type { Id } from '../../../../shared/types'
import { usePaging } from '../../list-paging'
import { SELECTION_KEYS, selectionAfterKey, type SelectionKey } from '../../list-selection'
import { useListSelection } from '../../use-list-selection'
import { selectionAfterDismiss } from '../inbox/inbox-groups'
import { isForList } from '../list-keys'
import { useMainActionOwner } from '../review/main-action'
import { groupByDay, visibleRows, type FeedRow } from './feed-filter'
import type { ListedRow } from './finding-rows'
import type { FeedLists } from './useFeedLists'

const NO_ROWS: FeedRow[] = []
const NO_LISTED: ListedRow[] = []

/** The viewer's offset from UTC in minutes, east positive: an item is listed under the day the owner lives it on. */
const localOffsetMinutes = (): number => -new Date().getTimezoneOffset()

export type FeedPane = ReturnType<typeof useFeedPane>

/** The list with a pane beside it: its rows a page at a time, under their days, and the selected one. */
export function useFeedPane({ rows, source, list, channelId, tab, auditing, findings }: FeedLists) {
  const visible = useMemo(() => (list === null ? NO_ROWS : visibleRows(rows, { source, state: list, channelId })), [rows, source, list, channelId])
  const paged = usePaging(visible, `${tab}|${source}|${channelId}`)

  // What the list shows: the posts judged not relevant while the owner checks them (a list with a pane), else the opportunities of the list. The Noted posts
  // are a stream of cards, each with its thread, and have no selected row.
  const opportunities: readonly ListedRow[] = list === null ? NO_LISTED : paged.visible
  const listed = auditing ? findings.skipped : opportunities
  const listedById = useMemo(() => new Map<string, ListedRow>(listed.map((row) => [row.id, row])), [listed])

  const offset = localOffsetMinutes()
  const today = localDay(new Date(), offset)
  const days = useMemo(() => groupByDay(listed, today, offset), [listed, today, offset])

  // The row shown: the chosen one while it is listed; when it leaves the list (sent, rejected) the one that took its place. A finding and an
  // opportunity are told apart by the row, not by the selection: the same hook and keys walk either list.
  const order = useMemo(() => listed.map((row) => row.id), [listed])
  const [selectedId, select] = useListSelection(order, selectionAfterDismiss)
  const selected = selectedId !== null ? listedById.get(selectedId) : undefined
  // The one filled button belongs to the selected item while it offers a main action.
  const main = useMainActionOwner(selectedId ? [selectedId] : [])

  return { visible, paged, listed, listedById, days, order, selectedId, select, selected, main }
}

/** The arrow keys walk the list while it is on the screen (`active`); a focused field, button or link of the item keeps its own keys. */
export function useFeedKeys(active: boolean, { order, selectedId, select }: { order: readonly Id[]; selectedId: Id | null; select: (id: Id | null) => void }): void {
  const latest = useRef({ order, selectedId })
  latest.current = { order, selectedId }
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      if (!SELECTION_KEYS.includes(event.key) || event.defaultPrevented || !isForList(event, '.feed-list')) return
      const next = selectionAfterKey(latest.current.order, latest.current.selectedId, event.key as SelectionKey)
      if (next === null) return
      event.preventDefault()
      select(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
