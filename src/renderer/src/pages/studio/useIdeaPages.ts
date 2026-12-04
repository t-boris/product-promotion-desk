import { useCallback, useEffect, useRef, useState } from 'react'
import { IDEAS_PAGE_MAX, type IdeasPage } from '../../../../shared/studio'
import { call, useEvents } from '../../hooks'
import { EMPTY_LIST, IDEAS_STEP, mergePage, pageQuery, type IdeaFilters, type IdeaList } from './studio-view'

/** How long a run of changes is let to settle before the shown ideas are asked for again. */
const REFRESH_DELAY_MS = 300

export interface IdeaPages {
  list: IdeaList
  /** No answer came yet: there is nothing to show. */
  first: boolean
  /** A question is on its way; the ideas of the last answer stay on the screen meanwhile. */
  loading: boolean
  loadingMore: boolean
  error: string | null
  more: () => void
}

/**
 * The ideas a page at a time, the way the People are listed. A change of the filters asks for the first page again; "more" adds the next one; a
 * change in the core (an idea kept, starred or removed; a post made or deleted) asks again for as many ideas as are shown, so the owner is not
 * thrown back to the top.
 */
export function useIdeaPages(productId: string, filters: IdeaFilters): IdeaPages {
  const [list, setList] = useState<IdeaList>(EMPTY_LIST)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const newest = useRef(0)
  const shown = useRef(0)
  shown.current = list.ideas.length
  const asked = useRef({ productId, filters })
  asked.current = { productId, filters }
  // What the question depends on: the same filters chosen again ask nothing new.
  const key = JSON.stringify(pageQuery(productId, filters, 0, IDEAS_STEP))

  /** Asks for the first `count` ideas (in as many requests as the core's page size needs) and replaces the list with them. */
  const load = useCallback(async (count: number): Promise<void> => {
    const ticket = ++newest.current
    const { productId: product, filters: chosen } = asked.current
    setLoading(true)
    try {
      const ideas: IdeasPage['ideas'] = []
      let last: IdeasPage | null = null
      while (ideas.length < count) {
        const page = await call('studio.ideas.page', pageQuery(product, chosen, ideas.length, Math.min(count - ideas.length, IDEAS_PAGE_MAX)))
        if (ticket !== newest.current) return
        last = page
        ideas.push(...page.ideas)
        if (page.ideas.length === 0 || ideas.length >= page.total) break
      }
      if (!last) return
      const whole: IdeasPage = { ...last, ideas }
      setList((current) => mergePage(current, { ticket, offset: 0, page: whole }, newest.current))
      setError(null)
    } catch (e) {
      if (ticket === newest.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (ticket === newest.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [])

  useEffect(() => {
    void load(IDEAS_STEP)
  }, [load, key])

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEvents((event) => {
    // A post made from an idea, or deleted, changes what its card says.
    if (event.type !== 'changed' || (event.scope !== 'studio' && event.scope !== 'opportunities')) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void load(Math.max(IDEAS_STEP, shown.current)), REFRESH_DELAY_MS)
  })
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const more = useCallback(() => {
    const ticket = newest.current
    const offset = shown.current
    const { productId: product, filters: chosen } = asked.current
    setLoadingMore(true)
    call('studio.ideas.page', pageQuery(product, chosen, offset, IDEAS_STEP))
      .then((page) => {
        setList((current) => mergePage(current, { ticket, offset, page }, newest.current))
        if (ticket === newest.current) setError(null)
      })
      .catch((e: unknown) => {
        if (ticket === newest.current) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (ticket === newest.current) setLoadingMore(false)
      })
  }, [])

  return { list, first: list.ticket === 0, loading, loadingMore, error, more }
}
