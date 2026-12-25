// DEC-079. Continuing a study: the program acts on the gaps the reading of the stories names, round after round, within the limits the
// owner set beside the button. A "search" gap gets a web search that never reads an address the study already has; an "ask" gap gets a
// question proposed to publish (nothing is posted). Every AI request of the run is counted (ResearchStudies.request).
import { ApiError } from '../../shared/api'
import { EXPANSION_LIMITS, type ExpansionView, type ResearchStudy, type StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { ResearchAnalysis } from './analysis'
import type { ResearchEvidence } from './evidence'
import { ExpansionHistory } from './expansion-history'
import { ExpansionQuestions } from './expansion-questions'
import { ExpansionWork, QUESTION_CHANGED, type ExpansionServices } from './expansion-run'
import type { RequestMeter } from './requests'
import type { ResearchSearch } from './search'
import type { ResearchStudies } from './studies'

export class ResearchExpansion {
  /** The meters of the runs under way, by study: one run per study at a time. */
  private readonly running = new Map<Id, RequestMeter>()
  private readonly history: ExpansionHistory
  private readonly services: ExpansionServices

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    evidence: ResearchEvidence,
    private readonly search: ResearchSearch,
    private readonly analysis: ResearchAnalysis
  ) {
    this.history = new ExpansionHistory(core, (studyId) => this.isRunning(studyId))
    this.services = { core, studies, evidence, search, analysis, history: this.history, questions: new ExpansionQuestions(core, studies, evidence) }
  }

  isRunning(studyId: Id): boolean {
    return this.running.has(studyId)
  }

  view(ref: StudyRef): ExpansionView {
    return this.history.view(this.studies.require(ref))
  }

  /** What the runs of the current question version did about each gap, for the reading of the stories. */
  done(study: ResearchStudy): { gap: string; done: string }[] {
    return this.history.done(study)
  }

  /** The owner's Stop: the request under way is ended, and no other starts. What was found stays. */
  stop(ref: StudyRef): ExpansionView {
    const study = this.studies.require(ref)
    const meter = this.running.get(study.id)
    if (meter) {
      meter.stop()
      for (const task of this.core.aiActivity.list()) if (task.subject === study.id && task.status === 'running') this.core.aiActivity.stop(task.id)
    }
    return this.view(ref)
  }

  private limits(input: unknown): { iterations: number; requests: number } {
    const value = isRecord(input) ? input : {}
    const within = (raw: unknown, bounds: { min: number; max: number }): raw is number =>
      typeof raw === 'number' && Number.isInteger(raw) && raw >= bounds.min && raw <= bounds.max
    if (!within(value.iterations, EXPANSION_LIMITS.iterations) || !within(value.requests, EXPANSION_LIMITS.requests)) {
      throw new ApiError('invalid_input', `Choose ${EXPANSION_LIMITS.iterations.min} to ${EXPANSION_LIMITS.iterations.max} iterations and ${EXPANSION_LIMITS.requests.min} to ${EXPANSION_LIMITS.requests.max} AI requests.`)
    }
    return { iterations: value.iterations, requests: value.requests }
  }

  /**
   * Continues the study round after round: brings the reading up to date, proposes questions for its "ask" gaps, searches for its "search"
   * gaps, and stops at the first of: the iteration limit, the request limit, a round without a new story, no gap left to search, the owner's
   * Stop. Ends with the reading and a saved conclusion when stories were added.
   */
  async run(ref: StudyRef, version: number, input: unknown): Promise<ExpansionView> {
    const study = this.studies.startJob(ref, (current) => current)
    if (study.version !== version) throw new ApiError('invalid_state', QUESTION_CHANGED)
    const limits = this.limits(input)
    if (this.search.isRunning(study.id) || this.analysis.isRunning(study.id)) {
      throw new ApiError('invalid_state', 'A search or a recalculation is running in this study. Wait until it finishes.')
    }
    const { meter, release } = this.studies.meter(study.id, limits.requests)
    this.running.set(study.id, meter)
    const id = newId()
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare(`INSERT INTO research_expansions (id, study_id, question_version, iterations, requests, state, started_at)
      VALUES (?, ?, ?, ?, ?, 'running', ?)`).run(id, study.id, study.version, limits.iterations, limits.requests, now)
    const work = new ExpansionWork(this.services, { id, ref, study, iterations: limits.iterations, meter })
    try {
      await work.work()
    } catch (error) {
      work.fail(error)
    } finally {
      this.running.delete(study.id)
      release()
      work.finish()
    }
    return this.view(ref)
  }
}
