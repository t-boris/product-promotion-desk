// What the Ideas board remembers while it is open: what narrows it, the topic for a new session, the owner's own idea being typed, and the list of
// what the application already knows. What the AI makes is in useIdeaMaking.ts, what the owner does with one idea in useIdeaChanges.ts.

import { useEffect, useState } from 'react'
import { sourceOfKind, type IdeaSourceItem } from '../../../../shared/studio'
import { call, useAction, useQuery } from '../../hooks'
import { studioHref } from '../../route'
import { useOpenForm } from '../../ui'
import { SEARCH_DELAY_MS, START_FILTERS, type IdeaFilters } from './studio-view'

/** A value that follows another a moment late: the search box asks the core once the typing pauses. */
function useLate<T>(value: T, delay: number): T {
  const [late, setLate] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return late
}

/** What narrows the board. `search` is the box as typed; `filters` carries it a moment later. */
export function useIdeaFilters() {
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<Omit<IdeaFilters, 'search'>>({
    status: START_FILTERS.status,
    sort: START_FILTERS.sort
  })
  const filters: IdeaFilters = {
    ...chosen,
    search: useLate(search, SEARCH_DELAY_MS)
  }
  const reset = (): void => {
    setSearch('')
    setChosen({ status: START_FILTERS.status, sort: START_FILTERS.sort })
  }
  return { filters, search, setSearch, setChosen, reset }
}

/** The workbench without an idea: a topic, and the recent sessions. */
export function useTopicStart(productId: string) {
  const sessions = useQuery('studio.sessions.list', { productId }, ['studio'])
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState('')
  const [startTopic, startingTopic] = useAction(async () => {
    const session = await call('studio.sessions.open', {
      productId,
      topic
    })
    setTopic('')
    window.location.hash = studioHref({ sessionId: session.id })
  })
  return { sessions: sessions.data ?? [], open, toggle: () => setOpen((was) => !was), topic, setTopic, startTopic, startingTopic }
}
export type TopicStart = ReturnType<typeof useTopicStart>

/** The form for the owner's own idea. */
export function useOwnIdea(productId: string) {
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [detail, setDetail] = useState('')
  const saveVariant = useOpenForm(adding)
  const [save, saving] = useAction(async () => {
    await call('studio.ideas.add', { productId, title, detail })
    setTitle('')
    setDetail('')
    setAdding(false)
  })
  return { adding, setAdding, title, setTitle, detail, setDetail, saveVariant, save, saving }
}
export type OwnIdea = ReturnType<typeof useOwnIdea>

/** What the application already knows, offered as ideas. */
export function useKnownIdeas(productId: string) {
  const sources = useQuery('studio.ideas.sources', { productId }, ['studio', 'channels', 'products', 'opportunities'])
  const [open, setOpen] = useState(false)
  const [addItem, addingItem] = useAction(async (item: IdeaSourceItem) => {
    await call('studio.ideas.add', {
      productId,
      title: item.title,
      detail: item.detail,
      source: sourceOfKind(item.kind),
      sourceNote: item.sourceNote
    })
  })
  return { view: sources.data, open, toggle: () => setOpen((was) => !was), addItem, addingItem }
}
export type KnownIdeas = ReturnType<typeof useKnownIdeas>
