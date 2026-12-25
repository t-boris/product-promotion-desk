// Why a button of the "Your decision" card cannot be pressed now, in the words shown under it. Null when it can.

import type { AnalysisView, DecisionStatus, ResearchDecision } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'

/** What stands in the fields of the card. */
export interface DecisionDraft {
  decision: string
  nextTest: string
  correction: string
}

/** What is saved already: the last decision, the conclusion it is about and the owner's correction to that conclusion. */
export interface SavedDecision {
  latest: ResearchDecision | undefined
  snapshotId: Id | null
  correction: string
}

export interface DecisionReasons {
  decision: string | null
  insufficient: string | null
  correction: string | null
}

export function savedDecision(view: AnalysisView): SavedDecision {
  const snapshotId = view.snapshots[0]?.id ?? null
  return {
    latest: view.decisions[0],
    snapshotId,
    correction: view.decisions.find((entry) => entry.snapshotId === snapshotId)?.conclusionCorrection ?? ''
  }
}

export function correctionChanged(draft: DecisionDraft, saved: SavedDecision): boolean {
  return draft.correction.trim() !== saved.correction
}

const MISSING = 'Record both a decision and a next test.'

const isFilled = (draft: DecisionDraft): boolean => Boolean(draft.decision.trim() && draft.nextTest.trim())

/** Saving the draft with this status would record what is recorded already. */
function isUnchanged(draft: DecisionDraft, saved: SavedDecision, status: DecisionStatus): boolean {
  const { latest, snapshotId } = saved
  if (!latest || latest.status !== status || latest.snapshotId !== snapshotId) return false
  return latest.decision === draft.decision.trim() && latest.nextTest === draft.nextTest.trim() && !correctionChanged(draft, saved)
}

function decisionReason(draft: DecisionDraft, saved: SavedDecision): string | null {
  if (!isFilled(draft)) return MISSING
  return isUnchanged(draft, saved, 'decided') ? 'No changes to save.' : null
}

function correctionReason(draft: DecisionDraft, saved: SavedDecision): string | null {
  if (!correctionChanged(draft, saved)) return 'No changes to the conclusion correction.'
  return saved.latest?.status === 'decided' && !isFilled(draft) ? MISSING : null
}

export function decisionReasons(draft: DecisionDraft, saved: SavedDecision): DecisionReasons {
  return {
    decision: decisionReason(draft, saved),
    insufficient: isUnchanged(draft, saved, 'insufficient') ? 'Data is already marked as insufficient.' : null,
    correction: correctionReason(draft, saved)
  }
}
