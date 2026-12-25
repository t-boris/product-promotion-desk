import { ApiError } from '../../shared/api'
import type { AnalysisSnapshot, AnalysisView, DecisionStatus, ResearchDecision, ResearchStudy } from '../../shared/research'
import type { Id } from '../../shared/types'
import { isRecord } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { childNames, scrubOwnText } from './scrub'

export interface DecisionInput {
  expectedDecisionId: Id | null
  snapshotId: Id | null
  status: DecisionStatus
  decision: string
  nextTest: string
  conclusionCorrection?: string
}
type DecisionWords = Pick<ResearchDecision, 'decision' | 'nextTest' | 'conclusionCorrection'>

export function checkDecisionInput(input: DecisionInput): void {
  if (!isRecord(input) || !['decided', 'insufficient', 'open'].includes(input.status) || typeof input.decision !== 'string' || typeof input.nextTest !== 'string') {
    throw new ApiError('invalid_input', 'Check the decision and next test.')
  }
}

/** The summary the decision is made on. The owner must have seen the current decision, and the summary must be of this study. */
function decidedSnapshot(view: AnalysisView, input: DecisionInput): AnalysisSnapshot | undefined {
  if ((view.decisions[0]?.id ?? null) !== input.expectedDecisionId) throw new ApiError('invalid_state', 'The decision changed. Review the current decision.')
  const snapshot = view.snapshots.find((s) => s.id === input.snapshotId)
  if (input.snapshotId !== null && !snapshot) throw new ApiError('not_found', 'Snapshot not found in this study.')
  return snapshot
}

function decisionWords(view: AnalysisView, input: DecisionInput): DecisionWords {
  const previousForSnapshot = view.decisions.find((d) => d.snapshotId === input.snapshotId)
  const rawCorrection = typeof input.conclusionCorrection === 'string' ? input.conclusionCorrection : previousForSnapshot?.conclusionCorrection ?? ''
  // The owner's own plan is kept as typed: the telephone of a venue, the date of a test and a community's name are the plan. Only the name
  // of a child that the words themselves identify ("my son Toby") leaves it, from all three fields.
  const names = [input.decision, input.nextTest, rawCorrection].flatMap(childNames)
  return {
    decision: scrubOwnText(input.decision, 2000, { names }),
    nextTest: scrubOwnText(input.nextTest, 2000, { names }),
    conclusionCorrection: scrubOwnText(rawCorrection, 2000, { names })
  }
}

function sameDecision(latest: ResearchDecision | undefined, input: DecisionInput, words: DecisionWords): boolean {
  return latest !== undefined && latest.status === input.status && latest.snapshotId === input.snapshotId &&
    latest.decision === words.decision && latest.nextTest === words.nextTest && latest.conclusionCorrection === words.conclusionCorrection
}

/** Saves the owner's decision on what the view shows. False when it is the decision already saved. */
export function recordDecision(core: Core, study: ResearchStudy, view: AnalysisView, input: DecisionInput): boolean {
  const snapshot = decidedSnapshot(view, input)
  const words = decisionWords(view, input)
  const { decision, nextTest, conclusionCorrection } = words
  if (conclusionCorrection && !snapshot) throw new ApiError('invalid_input', 'Save a conclusion before correcting it.')
  if (input.status === 'decided' && (!decision || !nextTest)) throw new ApiError('invalid_input', 'Record both a decision and a next test.')
  if (sameDecision(view.decisions[0], input, words)) return false
  core.db.prepare(`INSERT INTO research_owner_decisions (id, study_id, question_version, snapshot_id, status, decision, next_test, conclusion_correction, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(newId(), study.id, snapshot?.result.questionVersion ?? study.version,
    input.snapshotId, input.status, decision, nextTest, conclusionCorrection, core.clock.now().toISOString())
  core.db.prepare(`UPDATE research_studies SET updated_at = ?, stage = CASE WHEN stage <> 'ended' AND ? <> 'open' THEN 'decision' ELSE stage END
      WHERE id = ?`).run(core.clock.now().toISOString(), input.status, study.id)
  return true
}
