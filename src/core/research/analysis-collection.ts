import { searchSources, type AnalysisResult, type ResearchStudy, type SearchPlan, type SearchSource, type StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'

type CollectionIssue = AnalysisResult['collectionIssues'][number]
interface SearchRow {
  question_version: number
  plan: string
  results: string
}
interface ThreadRow {
  question_version: number
  url: string
  last_error_kind: string | null
  incomplete_last_read: number
  last_success_at: string | null
  thread_state: string
}

/** The place as the owner knows it: a link's address or a channel's name, otherwise the kind of the source or its place in the plan. */
function sourceName(core: Core, productId: Id, source: SearchSource | undefined, index: number): string {
  if (!source) return String(index + 1)
  if (source.kind === 'link') return source.url
  if (source.kind !== 'community') return source.kind
  const channel = core.db.prepare('SELECT target FROM channels WHERE id = ? AND product_id = ?').get(source.channelId, productId) as { target: string } | undefined
  return channel?.target ?? source.kind
}

function searchIssues(core: Core, ref: StudyRef, study: ResearchStudy, search: SearchRow): CollectionIssue[] {
  const sources = searchSources(JSON.parse(search.plan) as SearchPlan)
  const results = JSON.parse(search.results) as { status: string; issue?: string }[]
  // A source still waiting in a search that no longer runs will never be read.
  const interrupted = (status: string): boolean => status === 'pending' &&
    (search.question_version !== study.version || !core.services.researchSearch?.view(ref).running)
  return results.flatMap(({ status, issue }, index): CollectionIssue[] => {
    if (['found', 'empty'].includes(status)) return []
    const said = issue ? `${status}: ${issue}` : status
    return [{
      questionVersion: search.question_version, source: sourceName(core, study.productId, sources[index], index),
      status: interrupted(status) ? 'interrupted' : said
    }]
  })
}

/** What is wrong with the last reading of a thread, or null when it was read in full. */
function threadIssue(thread: ThreadRow): string | null {
  if (thread.last_error_kind !== null) return thread.last_error_kind
  if (thread.thread_state === 'removed') return 'removed'
  if (thread.incomplete_last_read) return 'partial'
  return thread.last_success_at ? null : 'pending'
}

/** The sources and threads whose stories may be missing from the counts, and why. */
export function collectionIssues(core: Core, ref: StudyRef, study: ResearchStudy): CollectionIssue[] {
  const searches = core.db.prepare('SELECT question_version, plan, results FROM research_searches WHERE study_id = ?').all(study.id) as SearchRow[]
  const issues = searches.flatMap((search) => searchIssues(core, ref, study, search))
  const threads = core.db.prepare(`SELECT question_version, url, last_error_kind, incomplete_last_read, last_success_at, thread_state
      FROM research_linked_threads WHERE study_id = ?`).all(study.id) as ThreadRow[]
  for (const thread of threads) {
    const status = threadIssue(thread)
    if (status) issues.push({ questionVersion: thread.question_version, source: thread.url, status })
  }
  return issues
}
