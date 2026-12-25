// The runs of a continued research as they are kept (DEC-079): what each did, as it is shown to the owner and told to the next reading.
import {
  gapKey, type ExpansionOutcome, type ExpansionRound, type ExpansionRun, type ExpansionStep, type ExpansionView, type ResearchStudy
} from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'

interface Row {
  id: Id
  questionVersion: number
  iterations: number
  requests: number
  used: number
  state: 'running' | 'ended'
  outcome: ExpansionOutcome | null
  detail: string | null
  rounds: string
  startedAt: string
  finishedAt: string | null
}

const RUNS = `SELECT e.id, e.question_version AS questionVersion, e.iterations, e.requests, e.used, e.state, e.outcome, e.detail,
  e.rounds_json AS rounds, e.started_at AS startedAt, e.finished_at AS finishedAt
  FROM research_expansions e WHERE e.study_id = ? AND e.question_version = ?`

/** The most questions the runs of one question version keep proposing at a time. */
const PROPOSALS = 12

export class ExpansionHistory {
  constructor(
    private readonly core: Core,
    private readonly isRunning: (studyId: Id) => boolean
  ) {}

  private rows(study: ResearchStudy): Row[] {
    return this.core.db.prepare(`${RUNS} ORDER BY e.started_at DESC, e.rowid DESC`).all(study.id, study.version) as Row[]
  }

  private toRun(study: ResearchStudy, row: Row): ExpansionRun {
    const running = row.state === 'running' && this.isRunning(study.id)
    const rounds = JSON.parse(row.rounds) as ExpansionRound[]
    // A run left "running" by an earlier start of the application was cut by the restart: it is shown, and kept, as interrupted.
    if (row.state === 'running' && !running) {
      for (const step of rounds.flatMap((round) => round.steps)) if (step.status === 'waiting' || step.status === 'working') step.status = 'stopped'
      this.core.db.prepare("UPDATE research_expansions SET state = 'ended', outcome = 'interrupted', rounds_json = ? WHERE id = ? AND state = 'running'")
        .run(JSON.stringify(rounds), row.id)
      return { ...this.shape(row, rounds), running: false, outcome: 'interrupted' }
    }
    return { ...this.shape(row, rounds), running }
  }

  private shape(row: Row, rounds: ExpansionRound[]): Omit<ExpansionRun, 'running'> {
    return {
      id: row.id, questionVersion: row.questionVersion, limits: { iterations: row.iterations, requests: row.requests }, used: row.used,
      outcome: row.outcome, detail: row.detail, rounds, startedAt: row.startedAt, finishedAt: row.finishedAt
    }
  }

  view(study: ResearchStudy): ExpansionView {
    const rows = this.rows(study)
    const last = rows[0] ? this.toRun(study, rows[0]) : null
    const steps = this.steps(rows, last)
    const proposals = new Map<string, ExpansionView['proposals'][number]>()
    for (const step of [...steps].reverse()) {
      if (step.question && !proposals.has(gapKey(step.question.title)) && proposals.size < PROPOSALS) proposals.set(gapKey(step.question.title), { gap: step.gap, ...step.question })
    }
    return { last, latest: [...this.latestByGap(steps).values()], proposals: [...proposals.values()] }
  }

  /** Every step of the runs of a question version, oldest first; the latest run as shown (a run cut by a restart has its steps stopped). */
  private steps(rows: Row[], last: ExpansionRun | null): ExpansionStep[] {
    return [...rows].reverse().flatMap((row) => (row.id === last?.id ? last.rounds : JSON.parse(row.rounds) as ExpansionRound[]).flatMap((round) => round.steps))
  }

  /** The latest step for each gap, whatever the letter case and closing punctuation of its title. */
  private latestByGap(steps: ExpansionStep[]): Map<string, ExpansionStep> {
    const latest = new Map<string, ExpansionStep>()
    for (const step of steps) {
      latest.delete(gapKey(step.gap))
      latest.set(gapKey(step.gap), step)
    }
    return latest
  }

  /** The keys of the gaps a question was proposed for, by any run of the current question version. */
  proposedGaps(study: ResearchStudy): Set<string> {
    return new Set(this.steps(this.rows(study), null).filter((step) => step.status === 'proposed').map((step) => gapKey(step.gap)))
  }

  /**
   * What the runs of the current question version did about each gap, for the reading of the stories: a gap that still stands keeps its
   * title, a gap with a prepared question stays a question, a search without new stories is not repeated in the same place.
   */
  done(study: ResearchStudy): { gap: string; done: string }[] {
    const said: Partial<Record<ExpansionStep['status'], (step: ExpansionStep) => string>> = {
      found: (step) => `searched the web: ${step.evidenceIds.length} new stories found`,
      nothing_new: () => 'searched the web: no new stories',
      proposed: () => 'prepared a question to buyers; the answers are not in yet'
    }
    return [...this.latestByGap(this.steps(this.rows(study), null)).values()]
      .flatMap((step) => { const done = said[step.status]?.(step); return done ? [{ gap: step.gap, done }] : [] })
  }
}
