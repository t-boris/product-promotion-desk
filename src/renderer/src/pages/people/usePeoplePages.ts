import { useCallback, useEffect, useRef, useState } from 'react'
import { PEOPLE_PAGE_MAX, type PeoplePage } from '../../../../shared/people'
import { call, useEvents } from '../../hooks'
import { EMPTY_LIST, PEOPLE_STEP, mergePage, pageQuery, type PageAnswer, type PeopleFilters, type PeopleList } from './people-view'

/** How long a run of changes (a reading that adds people one after another) is let to settle before the shown rows are asked for again. */
const REFRESH_DELAY_MS = 400

export interface PeoplePages {
  list: PeopleList
  /** No answer came yet: there is nothing to show. */
  first: boolean
  /** A question is on its way; the rows of the last answer stay on the screen meanwhile. */
  loading: boolean
  loadingMore: boolean
  error: string | null
  more: () => void
  /** Asks again for the rows that are shown (after the owner joined or separated two entries). */
  reload: () => void
}

interface PeopleQuestion {
  productId: string
  filters: PeopleFilters
}

/** The first `count` rows, in as many requests as the core's page size needs. Null when a newer question was asked meanwhile. */
async function readFirstRows({ productId, filters }: PeopleQuestion, count: number, isNewest: () => boolean): Promise<PeoplePage | null> {
  const people: PeoplePage['people'] = []
  let last: PeoplePage | null = null
  while (people.length < count) {
    const page = await call('people.page', pageQuery(productId, filters, people.length, Math.min(count - people.length, PEOPLE_PAGE_MAX)))
    if (!isNewest()) return null
    last = page
    people.push(...page.people)
    if (page.people.length === 0 || people.length >= page.total) break
  }
  return last && { ...last, people }
}

/** The list as the core's answers make it, and why the last question failed. Every question has a ticket; only the newest one's answer counts. */
function usePeopleAnswers() {
  const [list, setList] = useState<PeopleList>(EMPTY_LIST)
  const [error, setError] = useState<string | null>(null)
  const newest = useRef(0)
  const take = useCallback((answer: PageAnswer): void => {
    setList((current) => mergePage(current, answer, newest.current))
    if (answer.ticket === newest.current) setError(null)
  }, [])
  const fail = useCallback((ticket: number, e: unknown): void => {
    if (ticket === newest.current) setError(e instanceof Error ? e.message : String(e))
  }, [])
  return { list, error, newest, take, fail }
}

/** Says once that the people changed in the core, after a run of changes has settled. */
function usePeopleChanges(onSettled: () => void): void {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEvents((event) => {
    if (event.type !== 'changed' || event.scope !== 'people') return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(onSettled, REFRESH_DELAY_MS)
  })
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )
}

/**
 * The list of people a page at a time. A change of the filters asks for the first page again; "more" adds the next one; a change in the core asks
 * again for as many rows as are shown, so the owner is not thrown back to the top. The whole list is never asked for.
 */
export function usePeoplePages(productId: string, filters: PeopleFilters): PeoplePages {
  const { list, error, newest, take, fail } = usePeopleAnswers()
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const shown = useRef(0)
  shown.current = list.people.length
  const asked = useRef<PeopleQuestion>({ productId, filters })
  asked.current = { productId, filters }
  // What the question depends on: the same filters typed again ask nothing new.
  const key = JSON.stringify(pageQuery(productId, filters, 0, PEOPLE_STEP))

  /** Asks for the first `count` rows (in as many requests as the core's page size needs) and replaces the list with them. */
  const load = useCallback(async (count: number): Promise<void> => {
    const ticket = ++newest.current
    setLoading(true)
    try {
      const page = await readFirstRows(asked.current, count, () => ticket === newest.current)
      if (page) take({ ticket, offset: 0, page })
    } catch (e) {
      fail(ticket, e)
    } finally {
      if (ticket === newest.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [newest, take, fail])

  useEffect(() => {
    void load(PEOPLE_STEP)
  }, [load, key])

  usePeopleChanges(() => void load(Math.max(PEOPLE_STEP, shown.current)))

  const more = useCallback(() => {
    const ticket = newest.current
    const offset = shown.current
    setLoadingMore(true)
    call('people.page', pageQuery(asked.current.productId, asked.current.filters, offset, PEOPLE_STEP))
      .then((page) => take({ ticket, offset, page }))
      .catch((e: unknown) => fail(ticket, e))
      .finally(() => {
        if (ticket === newest.current) setLoadingMore(false)
      })
  }, [newest, take, fail])

  const reload = useCallback(() => void load(Math.max(PEOPLE_STEP, shown.current)), [load])

  return { list, first: list.ticket === 0, loading, loadingMore, error, more, reload }
}
