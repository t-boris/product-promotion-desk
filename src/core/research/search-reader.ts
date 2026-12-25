// Search adapters have no send path. A model may describe a numbered post or return a public
// citation. It cannot choose a channel, add a step, change inclusion or report a removal.
import { ApiError } from '../../shared/api'
import type { Assumption, ResearchStudy, SearchPlan, SearchResult, SearchSource, StudyRef } from '../../shared/research'
import { excludedBy, maybeExcluded } from '../../shared/search-places'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import type { ResearchEvidence } from './evidence'
import { assumptionsFor } from './labels'
import { readBatch, type Batch } from './search-answers'
import { CommunityReading, type CommunityPosts } from './search-community'
import {
  interrupted, outcome, periodStart, workRefused,
  type Dispatch, type Link, type Progress, type ReadIssue, type ReadSource, type SearchJob, type SearchServices, type WebScope
} from './search-job'
import { readingTask } from './search-prompts'
import { OUTSIDE_PERIOD, WebSearch } from './search-web'
import type { ResearchStudies } from './studies'

export { publicAddress } from './intake'
export { statedRegion } from './search-answers'
export { redditThread } from './search-community'
export type { WebScope } from './search-job'

/**
 * The page may tell that it belongs to an excluded part of its site when its address does not. When nothing tells, the story is left out and
 * counted: keeping it would be a guess against the owner's ban. Null when the stories may stay.
 */
function excludedPage(batch: Batch, link: Link, excluded: SearchPlan['excluded']): SearchResult | null {
  if (!excluded || !batch.items.length) return null
  const place = batch.community ? excludedBy(batch.community, excluded) : null
  if (place) return { ...outcome('empty'), excluded: [{ place, count: 1 }] }
  const known = [batch.community, link.community].some((name) => name && !maybeExcluded(name, excluded, true))
  return !known && maybeExcluded(link.given, excluded) ? { ...outcome('empty'), unplaced: 1 } : null
}

/**
 * A page a web search found is checked against the plan's period here: the AI is only asked to keep to it, and its dates were never
 * looked at (BUG-070). A story with no known date stays; a link the owner attached is the owner's choice and is not filtered.
 * Null when the page held stories, all of them older.
 */
function withinPeriod(batch: Batch, plan: SearchPlan): Batch | null {
  const start = periodStart(plan)
  if (start === null) return batch
  const items = batch.items.filter((item) => !(item.publishedAt && Date.parse(item.publishedAt) < start))
  return !items.length && batch.items.length && !batch.issue ? null : { ...batch, items }
}

/** How the reading ends when the study cannot take its stories; null for an error of the program itself. */
function intakeRefused(error: unknown): SearchResult | null {
  // The account or channel may have been removed while the extractor ran.
  if (error instanceof ApiError && error.code === 'not_found') return outcome('unreachable')
  return workRefused(error) ? outcome('interrupted') : null
}

/** What a reading that kept `count` stories comes to. */
function readingResult(count: number, issue: ReadIssue | null, incomplete: boolean): SearchResult {
  if (issue && count) return { ...outcome('partial', count), ...(issue !== 'failed' ? { issue } : {}) }
  if (incomplete && !issue) return outcome('partial', count)
  return outcome(issue ?? (count ? 'found' : 'empty'), count)
}

export class SearchReader {
  readonly collected = new Set<string>()
  private readonly services: SearchServices

  constructor(core: Core, studies: ResearchStudies, evidence: ResearchEvidence) {
    this.services = { core, studies, evidence }
  }

  /**
   * One source of the plan. A web search reports how far it is through `progress`, because it is many reads: what a page gave is kept
   * as soon as that page is read, so a later failure loses nothing.
   */
  collect(ref: StudyRef, study: ResearchStudy, plan: SearchPlan, source: SearchSource, dispatch: Dispatch, progress: Progress = () => {}, scope?: WebScope): Promise<SearchResult> {
    const job: SearchJob = { ref, study, plan, dispatch }
    if (source.kind !== 'web') return this.read(job, source)
    return new WebSearch(this.services, job, (link) => this.read(job, { kind: 'link', url: link.url, channelId: null }, link), progress, scope).run()
  }

  /** The posts of a connected community, a thread the owner attached, or one public page (`found`: how a web search gave it). */
  private async read(job: SearchJob, source: ReadSource, found?: Link): Promise<SearchResult> {
    const { plan, study } = job
    const assumptions = assumptionsFor(this.services.core, study.id, study.version)
    let connected: CommunityPosts | undefined
    if (source.channelId !== null) {
      const community = await new CommunityReading(this.services, job, source, source.channelId).read()
      if ('status' in community) return community
      connected = community
    }

    let batch: Batch
    try {
      batch = await this.extract(job, { source, assumptions, connected, found: Boolean(found) })
    } catch (error) {
      if (interrupted(error)) return outcome('interrupted')
      return { ...outcome('failed'), detail: this.services.evidence.failure(error) }
    }
    if (found) {
      const excluded = excludedPage(batch, found, plan.excluded)
      if (excluded) return excluded
      const inPeriod = withinPeriod(batch, plan)
      if (!inPeriod) return { ...outcome('empty'), detail: OUTSIDE_PERIOD }
      batch = inPeriod
    }
    return this.keep(job, batch, assumptions, connected)
  }

  /** The stories the AI finds in the posts of a community, or in a page it opens. */
  private extract(job: SearchJob, read: { source: ReadSource; assumptions: Assumption[]; connected?: CommunityPosts; found: boolean }): Promise<Batch> {
    const { core, studies } = this.services
    const { source, assumptions, connected, found } = read
    const { ref, study, plan, dispatch } = job
    const posts = connected?.posts
    const engine = core.engines.require()
    const task = readingTask({
      study, plan, today: core.clock.now().toISOString().slice(0, 10), source, assumptions, uiLanguage: core.settings.app().language, posts, found
    })
    // The format repair is another AI call. The owner may have paused while the first one ran.
    return askWithRepair({
      run: (attempt, options) => dispatch(() => studies.request(ref, () => engine.run(attempt, options)))
    }, task, (raw) => readBatch(raw, { source, channel: connected?.channel, posts, found }), {})
  }

  /** Takes the stories into the study. */
  private keep({ ref, study, dispatch }: SearchJob, batch: Batch, assumptions: Assumption[], connected?: CommunityPosts): SearchResult {
    let result
    try {
      result = dispatch(() => this.services.evidence.intake(ref, batch.items, { questionVersion: study.version, assumptions }))
    } catch (error) {
      const end = intakeRefused(error)
      if (!end) throw error
      return end
    }
    const kept = [...result.added, ...result.updated, ...result.unchanged]
    for (const id of kept) this.collected.add(id)
    const issue = connected?.issue ?? batch.issue ?? (result.refused.length ? 'failed' : null)
    return readingResult(kept.length, issue, Boolean(connected?.incomplete))
  }
}
