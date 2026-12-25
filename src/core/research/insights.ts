import {
  FIT_VALUES, INSIGHT_LIMITS,
  type AnalysisResult, type AnalysisStory, type FitCriterion, type FitValue, type ResearchInsights, type ResearchStudy, type SampleFit, type StudyRef
} from '../../shared/research'
import type { AppSettings, Id } from '../../shared/types'
import { askWithRepair, type Parsed } from '../assist/kit'
import type { Core } from '../core'
import { sha256 } from '../pipeline/util'
import { AiError } from '../ports'
import { maskHistory, type ResearchEvidence } from './evidence'
import {
  criteriaTask, fitTask, insightsTask, readCriteria, readFits, readInsights, readRegions, regionsTask, storyText,
  type ReadingInput, type StudyTask, type UnplacedStory
} from './insights-tasks'
import { scrubOwnText } from './scrub'
import type { ResearchStudies } from './studies'

/** One refresh of the reading of a study: how its stories are counted now, and how the AI is asked about them. */
interface ReadingJob {
  ref: StudyRef
  study: ResearchStudy
  language: AppSettings['language']
  analyse: () => AnalysisResult
  ask: <T>(task: StudyTask, read: (raw: unknown) => Parsed<T>) => Promise<T>
}

interface Row {
  criteriaKey: string | null
  criteria: string
  insightsKey: string | null
  insights: string | null
  issue: string | null
}

/**
 * The form of the reading the prompt asks for. It is part of the key of a stored reading, so a reading written in an earlier form is asked
 * for again once: 2 added the next action of the program to every gap (DEC-079).
 */
const READING_FORMAT = 2

/**
 * What the AI reads in a study as a whole (2026-12-18): how well the stories fit whom the study is about, how the buyers behave, what
 * contradicts what, what to do, what no assumption covers yet and what is still missing. The counts stay the application's own; this adds
 * the interpretation beside them. Every answer is stored with the input it was given for, so an unchanged input is never asked about twice.
 */
export class ResearchInsightReader {
  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies,
    private readonly evidence: ResearchEvidence,
    /** What Continue research already did about earlier gaps of the current question version (DEC-079). */
    private readonly done: (study: ResearchStudy) => { gap: string; done: string }[] = () => []
  ) {}

  private row(studyId: Id): Row | undefined {
    return this.core.db.prepare(`SELECT criteria_key AS criteriaKey, criteria_json AS criteria, insights_key AS insightsKey,
      insights_json AS insights, issue FROM research_insights WHERE study_id = ?`).get(studyId) as Row | undefined
  }

  private save(studyId: Id, column: 'criteria' | 'insights' | 'issue', key: string | null, value: string | null): void {
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare('INSERT OR IGNORE INTO research_insights (study_id, updated_at) VALUES (?, ?)').run(studyId, now)
    if (column === 'issue') this.core.db.prepare('UPDATE research_insights SET issue = ?, updated_at = ? WHERE study_id = ?').run(value, now, studyId)
    else this.core.db.prepare(`UPDATE research_insights SET ${column}_key = ?, ${column}_json = ?, updated_at = ? WHERE study_id = ?`)
      .run(key, column === 'criteria' ? value ?? '[]' : value, now, studyId)
  }

  private criteriaKey(study: ResearchStudy): string | null {
    return study.audience.trim() || study.geography.trim() ? sha256(JSON.stringify([study.audience.trim(), study.geography.trim()])) : null
  }

  /** The conditions of the study as it is described now; none while they were not worked out for this description. */
  criteria(study: ResearchStudy): FitCriterion[] {
    const row = this.row(study.id)
    const key = this.criteriaKey(study)
    return key && row?.criteriaKey === key ? JSON.parse(row.criteria) as FitCriterion[] : []
  }

  private fitKey(criteria: FitCriterion[], story: AnalysisStory): string {
    return sha256(JSON.stringify([criteria, storyText(story)]))
  }

  private fitRows(studyId: Id): Map<Id, { key: string; fit: Record<string, FitValue> }> {
    return new Map((this.core.db.prepare(`SELECT f.evidence_id AS id, f.input_key AS key, f.fit_json AS fit FROM research_story_fit f
      JOIN research_evidence e ON e.id = f.evidence_id WHERE e.study_id = ?`).all(studyId) as { id: Id; key: string; fit: string }[])
      .map((row) => [row.id, { key: row.key, fit: JSON.parse(row.fit) as Record<string, FitValue> }]))
  }

  /** How the given stories answer each condition. A story whose answer was given for another text or other conditions waits to be checked. */
  fit(study: ResearchStudy, stories: AnalysisStory[]): SampleFit {
    const criteria = this.criteria(study)
    const rows = this.fitRows(study.id)
    const checked = new Map<Id, Record<string, FitValue>>()
    for (const story of stories) {
      const row = rows.get(story.evidence.id)
      if (criteria.length && row?.key === this.fitKey(criteria, story)) checked.set(story.evidence.id, row.fit)
    }
    return {
      criteria: criteria.map((criterion) => ({
        ...criterion,
        ...Object.fromEntries(FIT_VALUES.map((value) => [value, [...checked].filter(([, fit]) => (fit[criterion.id] ?? 'unknown') === value).map(([id]) => id)])) as Record<FitValue, Id[]>
      })),
      pending: criteria.length ? stories.filter((story) => !checked.has(story.evidence.id)).map((story) => story.evidence.id) : []
    }
  }

  /** The stored reading, shown by today's privacy rules. */
  insights(studyId: Id): ResearchInsights | null {
    const stored = this.row(studyId)?.insights
    return stored ? maskHistory(JSON.parse(stored) as ResearchInsights).shown : null
  }

  /** Everything the reading is written from. Two equal inputs get one reading. */
  private input(study: ResearchStudy, result: AnalysisResult): ReadingInput {
    const included = result.stories.filter((story) => story.evidence.counts)
    const read = included.slice(0, INSIGHT_LIMITS.stories)
    const number = new Map(read.map((story, index) => [story.evidence.id, index + 1]))
    const numbers = (ids: Id[]): number[] => ids.flatMap((id) => number.get(id) ?? [])
    const data = {
      question: study.question, audience: study.audience, place: study.geography, pendingDecision: study.pendingDecision,
      assumptions: result.assumptions.filter((a) => a.inCurrentQuestion).map((a) => ({
        statement: a.statement, storiesFor: numbers(a.support.evidenceIds), storiesAgainst: numbers(a.counter.evidenceIds), storiesSayingNothing: a.unclear.evidenceIds.length
      })),
      sampleFit: (result.fit?.criteria ?? []).map((c) => ({ condition: c.title, fits: c.fits.length, differs: c.differs.length, notSaid: c.unknown.length })),
      alreadyDone: this.done(study),
      stories: read.map((story) => ({
        n: number.get(story.evidence.id), ...storyText(story), date: story.evidence.publishedAt ?? '',
        ...(story.labelled && { payment: story.payment, price: story.price ?? '', outcomeKind: story.scenario })
      }))
    }
    return { key: sha256(JSON.stringify({ format: READING_FORMAT, data })), data, ids: read.map((story) => story.evidence.id), total: included.length }
  }

  /** Why the reading is missing or older than the stories; undefined when it is current or there is nothing to read. */
  issue(study: ResearchStudy, result: AnalysisResult): string | undefined {
    const row = this.row(study.id)
    if (row?.issue) return row.issue
    const input = this.input(study, result)
    if (!input.total) return undefined
    if (!row?.insights) return 'The stories are not read as a whole yet. Recalculate to get the interpretation, the gaps and new observations.'
    if (row.insightsKey !== input.key || result.fit?.pending.length) return 'The stories or the study changed after this was written. Recalculate to read them again.'
    return undefined
  }

  /** A redaction for privacy: what was written from the earlier texts is not kept. */
  forget(studyId: Id): void {
    this.core.db.prepare('UPDATE research_insights SET insights_key = NULL, insights_json = NULL WHERE study_id = ?').run(studyId)
  }

  /** The conditions, once per description of the audience and place. */
  private async workOutCriteria({ study, language, ask }: ReadingJob): Promise<void> {
    const key = this.criteriaKey(study)
    if (!key || this.row(study.id)?.criteriaKey === key) return
    const titles = await ask(criteriaTask(study, language), readCriteria)
    // The conditions are the owner's own description in parts: only the name of a child leaves them.
    this.save(study.id, 'criteria', key, JSON.stringify(titles.map((title, index) => ({ id: `c${index + 1}`, title: scrubOwnText(title, INSIGHT_LIMITS.criterion) }))))
  }

  /**
   * The region of the counted stories that were read before a page's region was worked out (owner 2026-12-19), from what was saved of
   * them: the site, the address and the minimized record. Once per story; a region the owner corrected is the owner's and is not asked about.
   */
  private async workOutRegions({ ref, study, language, ask }: ReadingJob): Promise<void> {
    const todo = this.core.db.prepare(`SELECT e.id, e.url, e.channel AS site, e.summary, e.situation, e.spending, e.quote FROM research_evidence e
      WHERE e.study_id = ? AND e.region = '' AND e.region_checked_at IS NULL AND e.included = 1 AND e.source_state = 'verifiable'
        AND NOT EXISTS (SELECT 1 FROM research_corrections c WHERE c.evidence_id = e.id AND c.field = 'region')
      ORDER BY e.first_seen_at, e.rowid`).all(study.id) as UnplacedStory[]
    for (let start = 0; start < todo.length; start += INSIGHT_LIMITS.fitBatch) {
      const batch = todo.slice(start, start + INSIGHT_LIMITS.fitBatch)
      const regions = await ask(regionsTask(batch, language), (raw) => readRegions(raw, batch))
      if (this.saveRegions(batch, regions)) this.studies.evidenceChanged(ref)
    }
  }

  /** Keeps the regions of a batch; true when a story got one. */
  private saveRegions(batch: UnplacedStory[], regions: string[]): boolean {
    const now = this.core.clock.now().toISOString()
    let changed = false
    batch.forEach((story, index) => {
      const region = regions[index] ?? ''
      // Only a story still without a region and not corrected in the meantime takes the answer.
      const updated = this.core.db.prepare(`UPDATE research_evidence SET region = ?, region_checked_at = ?, updated_at = CASE WHEN ? = '' THEN updated_at ELSE ? END
        WHERE id = ? AND region = '' AND region_checked_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM research_corrections c WHERE c.evidence_id = research_evidence.id AND c.field = 'region')`).run(region, now, region, now, story.id)
      if (updated.changes && region) changed = true
    })
    return changed
  }

  /** Each story against the conditions, in batches; only the stories not checked for these conditions and this text. */
  private async checkFit({ study, analyse, ask }: ReadingJob): Promise<void> {
    const criteria = this.criteria(study)
    if (!criteria.length) return
    const included = analyse().stories.filter((story) => story.evidence.counts)
    const waiting = new Set(this.fit(study, included).pending)
    const todo = included.filter((story) => waiting.has(story.evidence.id))
    for (let start = 0; start < todo.length; start += INSIGHT_LIMITS.fitBatch) {
      const batch = todo.slice(start, start + INSIGHT_LIMITS.fitBatch)
      const answers = await ask(fitTask(criteria, batch), (raw) => readFits(raw, criteria, batch))
      // An answer is kept only for the text it was given for.
      const current = new Map(analyse().stories.map((story) => [story.evidence.id, story]))
      batch.forEach((story, index) => {
        const now = current.get(story.evidence.id)
        if (!now?.evidence.counts || this.fitKey(criteria, now) !== this.fitKey(criteria, story)) return
        this.core.db.prepare(`INSERT INTO research_story_fit (evidence_id, input_key, fit_json) VALUES (?, ?, ?)
              ON CONFLICT(evidence_id) DO UPDATE SET input_key = excluded.input_key, fit_json = excluded.fit_json`)
          .run(story.evidence.id, this.fitKey(criteria, story), JSON.stringify(answers[index]))
      })
    }
  }

  /** The reading of the stories as a whole. */
  private async readStories({ study, language, analyse, ask }: ReadingJob): Promise<void> {
    const input = this.input(study, analyse())
    if (!input.total || this.row(study.id)?.insightsKey === input.key) return
    const insights = await ask(insightsTask(input.data, language), (raw) => readInsights(raw, input))
    // Not kept when the stories changed while the AI was reading: the next recalculation reads them again.
    if (this.input(study, analyse()).key !== input.key) return
    this.save(study.id, 'insights', input.key, JSON.stringify({ createdAt: this.core.clock.now().toISOString(), ...insights } satisfies ResearchInsights))
  }

  /**
   * Brings the conditions, the fit of each story and the reading up to date, asking the AI only for what changed. A failure leaves the
   * counts untouched and is kept as the reason shown beside them; a stop by the owner is passed on.
   */
  async refresh(ref: StudyRef, analyse: () => AnalysisResult): Promise<void> {
    const study = this.studies.startJob(ref, (current) => current)
    try {
      const engine = this.core.engines.require()
      const job: ReadingJob = {
        ref, study, analyse, language: this.core.settings.app().language,
        ask: (task, read) => askWithRepair({ run: (attempt, options) => this.studies.request(ref, () => engine.run(attempt, options)) }, { ...task, subject: study.id }, read, {})
      }
      await this.workOutCriteria(job)
      // Where the stories read before the region rule happened, so the place condition can tell a story from another country.
      await this.workOutRegions(job)
      await this.checkFit(job)
      await this.readStories(job)
      this.save(study.id, 'issue', null, null)
    } catch (error) {
      if (error instanceof AiError && error.kind === 'cancelled') throw error
      const reason = this.evidence.failure(error)
      this.save(ref.studyId, 'issue', null, reason)
      this.evidence.log('info', `Reading of the stories incomplete: ${reason}`)
    }
    this.core.events.changed('research')
  }
}
