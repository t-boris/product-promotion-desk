// One run of a continued research (DEC-079): its rounds, what they found, and how it ended.
import { ApiError } from '../../shared/api'
import {
  EXPANSION_LIMITS, gapKey, INSIGHT_LIMITS, retryable,
  type ExpansionOutcome, type ExpansionRound, type ExpansionStep, type ResearchGap, type ResearchStudy, type SearchPlan, type SearchResult, type StudyRef
} from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { AiError } from '../ports'
import type { SearchEnded } from '../services'
import type { ResearchAnalysis } from './analysis'
import type { ResearchEvidence } from './evidence'
import type { ExpansionHistory } from './expansion-history'
import type { ExpansionQuestions } from './expansion-questions'
import { canonicalAddress } from './intake'
import { RequestLimitReached, type RequestMeter } from './requests'
import type { ResearchSearch } from './search'
import { SearchReader, type WebScope } from './search-reader'
import type { ResearchStudies } from './studies'

/** The question changed while the run worked: what was found stays, nothing more is done for the earlier wording. */
export const QUESTION_CHANGED = 'The question changed. Reopen the study to continue the latest wording.'

const LIMIT_REACHED = 'The limit of AI requests of this run was reached.'

/** The services a run works with. */
export interface ExpansionServices {
  core: Core
  studies: ResearchStudies
  evidence: ResearchEvidence
  search: ResearchSearch
  analysis: ResearchAnalysis
  history: ExpansionHistory
  questions: ExpansionQuestions
}

/** What a run was started for: the stored run, the study as it was then, and the limits the owner set. */
export interface ExpansionJob {
  id: Id
  ref: StudyRef
  study: ResearchStudy
  iterations: number
  meter: RequestMeter
}

/** Why the rounds stop. */
interface RunEnd {
  outcome: ExpansionOutcome
  detail: string | null
}

const ended = (outcome: ExpansionOutcome, detail: string | null = null): RunEnd => ({ outcome, detail })

export class ExpansionWork {
  private readonly rounds: ExpansionRound[] = []
  private end: RunEnd = ended('failed')
  /** The new stories of all rounds. */
  private added = 0
  /** Sites that would not open and addresses already tried, shared by all searches of the run. */
  private readonly closed = new Set<string>()
  private readonly tried = new Map<string, string>()
  /** A gap whose question was proposed, by this run or an earlier one of the same question version, is not asked again: the answers are not in yet. */
  private proposed = new Set<string>()

  constructor(
    private readonly services: ExpansionServices,
    private readonly job: ExpansionJob
  ) {}

  /** Round after round until one says why to stop, then the closing reading. */
  async work(): Promise<void> {
    const { search, history } = this.services
    const plan = search.view(this.job.ref).plan
    this.proposed = history.proposedGaps(this.job.study)
    let end: RunEnd | null = null
    for (let iteration = 1; !end; iteration++) end = await this.round(iteration, plan)
    this.end = end
    await this.closingReading()
  }

  /** The work was cut by an error: the owner's Stop and the request limit are ends of their own, anything else is a failure. */
  fail(error: unknown): void {
    if ((error instanceof AiError && error.kind === 'cancelled') || error instanceof RequestLimitReached) {
      this.end.outcome = error instanceof RequestLimitReached && error.why === 'limit' ? 'requests' : 'stopped'
    } else {
      const { evidence } = this.services
      const detail = error instanceof ApiError ? error.message : evidence.failure(error)
      this.end = ended('failed', detail)
      evidence.log('info', `Continuing the research ended: ${detail}`)
    }
    for (const round of this.rounds) leave(round.steps, this.end.outcome === 'requests' ? 'limit' : 'stopped')
  }

  /** Keeps how the run ended and tells the assistant. */
  finish(): void {
    const { core } = this.services
    const { id, meter } = this.job
    core.db.prepare(`UPDATE research_expansions SET used = ?, rounds_json = ?, state = 'ended', outcome = ?, detail = ?, finished_at = ?
        WHERE id = ?`).run(meter.used, JSON.stringify(this.rounds), this.end.outcome, this.end.detail, core.clock.now().toISOString(), id)
    core.events.changed('research')
    this.tellAssistant()
  }

  private tellAssistant(): void {
    const { outcome, detail } = this.end
    // A run that searched has something to tell; one that found nothing to search for ended before any search.
    const searches = this.rounds.flatMap((round) => round.steps).filter((step) => step.action === 'search')
    const searched = searches.some((step) => !['waiting', 'skipped', 'stopped'].includes(step.status))
    if (!searched && outcome !== 'failed') return
    const broken = searches.find((step) => step.status === 'failed')
    const end = searchEnd(outcome, this.added, broken !== undefined)
    this.services.core.services.assistant?.searchEnded(this.job.ref, { key: this.job.id, end, added: this.added, detail: detail ?? broken?.detail ?? null })
  }

  private save(): void {
    const { core } = this.services
    core.db.prepare('UPDATE research_expansions SET used = ?, rounds_json = ? WHERE id = ?').run(this.job.meter.used, JSON.stringify(this.rounds), this.job.id)
    core.events.changed('research')
  }

  /** The closing reading needs a request per 25 new stories to check them against the audience, and one to read the stories. */
  private reserveClosingReading(): void {
    this.job.meter.reserve = 2 + Math.ceil((this.added + EXPANSION_LIMITS.pages) / INSIGHT_LIMITS.fitBatch)
  }

  private refused(): ExpansionOutcome {
    return this.job.meter.refused === 'limit' ? 'requests' : 'stopped'
  }

  /** One round: the gaps of an up-to-date reading, a question for each "ask" gap, a web search for each "search" gap. Null when another round may follow. */
  private async round(iteration: number, plan: SearchPlan): Promise<RunEnd | null> {
    const gaps = await this.currentGaps()
    if (!Array.isArray(gaps)) return gaps
    const steps: ExpansionStep[] = gaps
      .filter((gap) => gap.action !== 'ask' || !this.proposed.has(gapKey(gap.title)))
      .map((gap) => ({ gap: gap.title, action: gap.action ?? 'search', next: gap.next || gap.text, status: 'waiting', evidenceIds: [], known: 0 }))
    if (!steps.length) return ended('nothing_to_search')
    this.rounds.push({ iteration, steps })
    this.save()

    // The questions first: they cost one request and the owner has them even when the searches use up the limit.
    const end = await this.askQuestions(steps) ?? await this.searchGaps(steps, plan)
    if (end) return end
    return iteration >= this.job.iterations ? ended('iterations') : null
  }

  /** The gaps the stories leave, from a reading brought up to date; or why the run ends without them. */
  private async currentGaps(): Promise<ResearchGap[] | RunEnd> {
    const { meter, ref } = this.job
    meter.reserve = 0
    if (this.reading().stale) await this.services.analysis.refreshReading(ref)
    if (meter.refused) return ended(this.refused())
    const reading = this.reading()
    if (!reading.gaps || (reading.stale && reading.issue)) {
      return ended('failed', reading.issue ?? 'The stories could not be read as a whole, so nothing is known to be missing.')
    }
    return reading.gaps.length ? reading.gaps : ended('nothing_missing')
  }

  /** The current reading of the stories, and whether it must be brought up to date before its gaps can be acted on. */
  private reading(): { gaps: ResearchGap[] | null; stale: boolean; issue: string | undefined } {
    const view = this.services.analysis.view(this.job.ref)
    const insights = view.current.insights ?? null
    const gaps = insights?.gaps ?? null
    return { gaps, issue: view.insightsIssue, stale: !insights || Boolean(view.insightsIssue) || Boolean(gaps?.some((gap) => !gap.action)) }
  }

  private async askQuestions(steps: ExpansionStep[]): Promise<RunEnd | null> {
    const { meter, ref, study } = this.job
    this.reserveClosingReading()
    const asks = steps.filter((step) => step.action === 'ask')
    if (!asks.length) return null
    const { history, questions, studies } = this.services
    const earlier = history.view(studies.require(ref)).proposals.map((proposal) => proposal.title)
    await questions.propose({ ref, study, steps: asks, earlier })
    for (const step of asks) if (step.question) this.proposed.add(gapKey(step.gap))
    this.save()
    if (!meter.refused) return null
    leave(steps, meter.refused)
    this.save()
    return ended(this.refused())
  }

  /** One web search per "search" gap. Ends the run when a search was interrupted or none of them gave a new story. */
  private async searchGaps(steps: ExpansionStep[], plan: SearchPlan): Promise<RunEnd | null> {
    const searches = steps.filter((step) => step.action === 'search')
    for (const step of searches) {
      const result = await this.searchGap(step, plan)
      if (result.status === 'interrupted') return this.interrupted(steps)
    }
    if (!searches.length) return ended('nothing_to_search')
    if (searches.some((step) => step.evidenceIds.length)) return null
    // Every search failed: that is the reason, not a round without new stories.
    return searches.every((step) => step.status === 'failed') ? ended('failed', searches[0]!.detail ?? null) : ended('no_new')
  }

  private async searchGap(step: ExpansionStep, plan: SearchPlan): Promise<SearchResult> {
    const { core, studies, evidence } = this.services
    const { ref, study, meter } = this.job
    step.status = 'working'
    this.save()
    const before = new Set(evidence.list(ref).map((item) => item.id))
    const scope: WebScope = {
      gap: { missing: step.gap, lookFor: step.next },
      known: new Set(evidence.list(ref).flatMap((item) => canonicalAddress(item.url) ?? [])),
      closed: this.closed, tried: this.tried, pages: EXPANSION_LIMITS.pages, skipped: 0
    }
    this.reserveClosingReading()
    const dispatch = <T>(work: () => T): T => studies.startJob(ref, (current) => {
      if (current.version !== study.version) throw new ApiError('invalid_state', QUESTION_CHANGED)
      return work()
    })
    const reader = new SearchReader(core, studies, evidence)
    const result = await reader.collect({ ref, study, plan, dispatch }, { kind: 'web' }, (state) => {
      step.detail = state.detail
      this.save()
    }, scope)
    step.evidenceIds = evidence.list(ref).map((item) => item.id).filter((evidenceId) => !before.has(evidenceId))
    step.known = scope.skipped
    this.added += step.evidenceIds.length
    Object.assign(step, stepResult(result, step.evidenceIds.length, scope.opened ?? 0, meter))
    this.save()
    return result
  }

  /** A search was cut: by the request limit, the owner's Stop, or a change of the question. */
  private interrupted(steps: ExpansionStep[]): RunEnd {
    const { meter, ref, study } = this.job
    leave(steps, meter.refused ?? 'stopped')
    const changed = !meter.refused && this.services.studies.require(ref).version !== study.version
    this.save()
    return ended(this.refused(), changed ? QUESTION_CHANGED : null)
  }

  /** The closing reading: it learns what was added and which gaps gave nothing; with new stories a conclusion is saved. */
  private async closingReading(): Promise<void> {
    const { meter, ref, study } = this.job
    const { outcome } = this.end
    meter.reserve = 0
    if (outcome === 'stopped' || meter.isStopped || (outcome === 'failed' && !this.added)) return
    if (this.added) await this.services.analysis.recalculate(ref, study.version)
    else await this.services.analysis.refreshReading(ref)
  }
}

/** How the assistant is told a run ended. */
function searchEnd(outcome: ExpansionOutcome, added: number, broken: boolean): SearchEnded['end'] {
  if (outcome === 'requests') return 'limit'
  if (outcome === 'stopped') return 'stopped'
  if (outcome === 'failed') return added ? 'partial' : 'failed'
  if (broken) return 'partial'
  return added ? 'read' : 'empty'
}

/** The steps a run did not get to: not done for the limit, or stopped. */
function leave(steps: ExpansionStep[], why: 'limit' | 'stopped'): void {
  for (const step of steps) {
    if (step.status !== 'waiting' && step.status !== 'working') continue
    step.status = why === 'limit' ? 'skipped' : 'stopped'
    step.detail = why === 'limit' ? LIMIT_REACHED : undefined
  }
}

/**
 * What a search step's result says to the owner. Only the new stories count as found; pages that opened and held nothing new are an
 * answer ("nothing new", with how many would not open), and only a search that could open no page did not get done.
 */
function stepResult(result: SearchResult, added: number, opened: number, meter: RequestMeter): Pick<ExpansionStep, 'status' | 'detail'> {
  if (result.status === 'interrupted') {
    return meter.refused === 'limit'
      ? { status: added ? 'found' : 'skipped', detail: LIMIT_REACHED }
      : { status: added ? 'found' : 'stopped', detail: undefined }
  }
  if (added) return { status: 'found', detail: result.detail }
  if (retryable(result.status) && result.status !== 'partial' && !opened) return { status: 'failed', detail: result.detail ?? unfinished(result) }
  return { status: 'nothing_new', detail: result.detail }
}

function unfinished({ status }: SearchResult): string {
  return status === 'login' || status === 'unreachable' ? 'The pages the search found would not open.' : 'The search could not finish.'
}
