import { useCallback, useMemo, useState } from 'react'
import type { ChangeScope } from '../../../../shared/api'
import type { FindingCard, FindingCounts, FindingLabel, Id } from '../../../../shared/types'
import { call, useQuery, type Query } from '../../hooks'
import { FEED_LIMIT } from './feed-filter'
import { buildFindingRows, type FindingRow } from './finding-rows'

// There is no change scope of its own for findings: a check that judged posts ends by changing its channel (and the opportunities it opened),
// so the lists follow those; what the owner does here (marking seen) reloads them directly.
const SCOPES: ChangeScope[] = ['channels', 'opportunities']
const NOTICE: FindingLabel[] = ['notice']
const SKIP: FindingLabel[] = ['skip']

export interface Findings {
  /** The notices of the product, newest first: the Noted list. */
  notices: FindingRow[]
  /** What was judged not relevant, newest first; empty until `skipped` is asked for. */
  skipped: FindingRow[]
  counts: FindingCounts | undefined
  /** The first load of the notices or the counts has not come back yet. */
  loading: boolean
  /** The skipped list was asked for and has not come back yet. */
  loadingSkipped: boolean
  error: string | null
  /** A list is as long as the core returns: older findings exist and are not listed. */
  capped: boolean
  /** Marks the findings read, then reloads what counts them. Never throws: a failure is `error`. */
  markSeen: (ids: Id[]) => Promise<void>
  /** Marks the findings unread again, then reloads what counts them. Never throws: a failure is `error`. */
  markUnseen: (ids: Id[]) => Promise<void>
  /** Stars a post or takes its star off, then reloads the notices. Never throws: a failure is `error`. */
  setStarred: (id: Id, starred: boolean) => Promise<void>
}

const NO_CARDS: FindingCard[] = []

/** Asked for and not answered yet: a reload keeps the old answer on screen and is not one. */
const firstLoad = (query: Query<unknown>): boolean => query.loading && query.data === undefined

const isCapped = (cards: FindingCard[] | undefined): boolean => (cards?.length ?? 0) >= FEED_LIMIT

/** What the owner marks on a finding. Each mark reloads what it changes and keeps its failure in `markError`. */
function useFindingMarks(reloadNotices: () => void, reloadCounts: () => void): Pick<Findings, 'markSeen' | 'markUnseen' | 'setStarred'> & { markError: string | null } {
  const [markError, setMarkError] = useState<string | null>(null)
  const mark = useCallback(
    (api: 'findings.markSeen' | 'findings.markUnseen') =>
      async (ids: Id[]): Promise<void> => {
        try {
          await call(api, { ids })
          setMarkError(null)
          reloadNotices()
          reloadCounts()
        } catch (e) {
          setMarkError(e instanceof Error ? e.message : String(e))
        }
      },
    [reloadNotices, reloadCounts]
  )
  const markSeen = useMemo(() => mark('findings.markSeen'), [mark])
  const markUnseen = useMemo(() => mark('findings.markUnseen'), [mark])

  const setStarred = useCallback(
    async (id: Id, starred: boolean): Promise<void> => {
      try {
        await call('findings.setStarred', { id, starred })
        setMarkError(null)
        reloadNotices()
      } catch (e) {
        setMarkError(e instanceof Error ? e.message : String(e))
      }
    },
    [reloadNotices]
  )

  return { markError, markSeen, markUnseen, setStarred }
}

/**
 * What the AI judged of the product's posts (DEC-040): the notices (the Noted list), the counts (the badge of the tab, the quiet "judged not
 * relevant" line) and, only once the owner asks to look at them, the posts judged not relevant. Read-only except what the owner marks: read, unread, starred.
 */
export function useFindings(productId: Id, options: { skipped: boolean; channelId: Id | null }): Findings {
  const notices = useQuery('findings.list', { productId, labels: NOTICE, limit: FEED_LIMIT }, SCOPES)
  // The counts follow the channel the Feed is on, so "judged not relevant" and "waiting" say the same thing as the list beside them.
  const counts = useQuery('findings.counts', { productId, ...(options.channelId ? { channelId: options.channelId } : {}) }, SCOPES)
  const skipped = useQuery('findings.list', { productId, labels: SKIP, limit: FEED_LIMIT }, SCOPES, { skip: !options.skipped })
  const { markError, markSeen, markUnseen, setStarred } = useFindingMarks(notices.reload, counts.reload)

  const noticeRows = useMemo(() => buildFindingRows(notices.data ?? NO_CARDS, 'notice'), [notices.data])
  const skippedRows = useMemo(() => buildFindingRows(skipped.data ?? NO_CARDS, 'skip'), [skipped.data])

  return {
    notices: noticeRows,
    skipped: skippedRows,
    counts: counts.data,
    loading: firstLoad(notices) || firstLoad(counts),
    loadingSkipped: options.skipped && firstLoad(skipped),
    error: notices.error ?? counts.error ?? skipped.error ?? markError,
    capped: isCapped(notices.data) || isCapped(skipped.data),
    markSeen,
    markUnseen,
    setStarred
  }
}
