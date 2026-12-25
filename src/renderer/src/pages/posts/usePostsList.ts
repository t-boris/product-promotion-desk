import { useEffect, useMemo, useRef, useState } from 'react'
import type { Id, PostGroupCard } from '../../../../shared/types'
import { usePaging } from '../../list-paging'
import { SELECTION_KEYS, selectionAfterKey, type SelectionKey } from '../../list-selection'
import { postsCalendarAsked } from '../../route'
import { useListSelection } from '../../use-list-selection'
import { selectionAfterDismiss } from '../inbox/inbox-groups'
import { isForList } from '../list-keys'
import { useMainActionOwner } from '../review/main-action'
import { stateCounts, visibleRows, type PostFilter, type PostRow, type PostSort, type PostStateFilter } from './posts-filter'

export type PostsView = 'list' | 'calendar'

/** What the owner narrows the posts by: the state, the channel and a search. */
function usePostFilter() {
  const [state, setState] = useState<PostStateFilter>('all')
  const [channelId, setChannelId] = useState<Id | null>(null)
  const [query, setQuery] = useState('')
  const clearFilters = (): void => {
    setState('all')
    setChannelId(null)
    setQuery('')
  }
  return { state, setState, channelId, setChannelId, query, setQuery, clearFilters }
}

/** The arrow keys walk the list while it is shown (`active`); a focused field, button or link of the post keeps its own keys. */
function useListKeys(active: boolean, order: readonly Id[], selectedId: Id | null, choose: (id: Id) => void): void {
  const latest = useRef({ order, selectedId })
  latest.current = { order, selectedId }
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      if (!SELECTION_KEYS.includes(event.key) || event.defaultPrevented || !isForList(event, '[data-testid="posts-list"]')) return
      const next = selectionAfterKey(latest.current.order, latest.current.selectedId, event.key as SelectionKey)
      if (next === null) return
      event.preventDefault()
      choose(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}

/** The posts as the owner looks at them: the list or the calendar, what narrows and sorts them, and the post shown beside the list. */
export function usePostsList(rows: PostRow[], groups: PostGroupCard[], writing: boolean) {
  // A link may ask for the calendar (the Inbox item about dates ahead does).
  const [view, setView] = useState<PostsView>(() => (postsCalendarAsked(window.location.hash) ? 'calendar' : 'list'))
  const [sort, setSort] = useState<PostSort>('updated')
  const narrowing = usePostFilter()
  const { state, channelId, query, clearFilters } = narrowing

  const filter: PostFilter = { state, channelId, query }
  const visible = useMemo(() => visibleRows(rows, filter, sort), [rows, state, channelId, query, sort])
  const counts = useMemo(() => stateCounts(rows, { channelId, query }), [rows, channelId, query])

  // The row shown: the chosen one while it is listed; when it leaves the list (it was deleted under a filter, say) the one that was next to it.
  // A long list is shown a page at a time (the calendar shows them all); a new filter, search or sort starts again from the top.
  const paged = usePaging(visible, `${state}|${channelId}|${query}|${sort}`)
  const listed = view === 'list' ? paged.visible : visible
  const order = useMemo(() => listed.map((row) => row.id), [listed])
  const [selectedId, choose] = useListSelection(order, selectionAfterDismiss)
  const selected = visible.find((row) => row.id === selectedId)
  const selectedGroup = selected?.kind === 'group' ? (groups.find((g) => g.group.id === selected.id) ?? null) : null

  // The one filled button belongs to the selected post (or group) while it offers a main action.
  const main = useMainActionOwner(selectedId ? [selectedId] : [])
  useListKeys(view === 'list' && !writing, order, selectedId, choose)

  const show = (id: Id): void => {
    // A post the filters hide is shown by clearing them: the owner asked for that post.
    if (!visible.some((row) => row.id === id)) clearFilters()
    choose(id)
    setView('list')
  }
  return { ...narrowing, view, setView, sort, setSort, visible, counts, paged, listed, selectedId, selected, selectedGroup, choose, main, show }
}

export type PostsListState = ReturnType<typeof usePostsList>
