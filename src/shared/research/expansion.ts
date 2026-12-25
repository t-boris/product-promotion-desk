// Continuing a study (DEC-079): the rounds that go after the gaps the reading of the stories named.

import type { Id, IsoTime } from '../types'
import type { GapAction } from './insights'

/** The limits of one continued research, as the owner sets them beside the button. */
export const EXPANSION_LIMITS = {
  iterations: { min: 1, max: 5, default: 2 },
  requests: { min: 10, max: 500, default: 80 },
  /** The most pages one gap's search reads. */
  pages: 6
} as const

export type ExpansionStepStatus = 'waiting' | 'working' | 'found' | 'nothing_new' | 'failed' | 'skipped' | 'stopped' | 'proposed'
/** What one round did about one gap. */
export interface ExpansionStep {
  gap: string
  action: GapAction
  next: string
  status: ExpansionStepStatus
  /** The stories the step added to the study: the new ones only. */
  evidenceIds: Id[]
  /** Addresses the search gave that the study already had: not read again. */
  known: number
  /** In the application's words: why a step failed or was not done, or how far a search is. */
  detail?: string
  /** An "ask" step: the question proposed to publish. Nothing is posted. */
  question?: { title: string; text: string }
}
export interface ExpansionRound {
  iteration: number
  steps: ExpansionStep[]
}
/**
 * Why a run ended. `iterations`, `requests`: a limit was reached; `no_new`: a round found no new story; `nothing_to_search`: no gap is left
 * that a search can fill; `nothing_missing`: the reading names no gap; `stopped`: the owner stopped it or paused the study; `interrupted`:
 * the application closed while it ran; `failed`: see the detail.
 */
export type ExpansionOutcome = 'iterations' | 'requests' | 'no_new' | 'nothing_to_search' | 'nothing_missing' | 'stopped' | 'interrupted' | 'failed'
export interface ExpansionRun {
  id: Id
  questionVersion: number
  limits: { iterations: number; requests: number }
  /** AI requests made by the run. */
  used: number
  running: boolean
  outcome: ExpansionOutcome | null
  detail: string | null
  rounds: ExpansionRound[]
  startedAt: IsoTime
  finishedAt: IsoTime | null
}
export interface ExpansionView {
  /** The latest run of the current question version; null before the first. */
  last: ExpansionRun | null
  /** The latest step for each gap across the runs of the current question version: what the program last did about it. */
  latest: ExpansionStep[]
  /** The questions the runs of the current question version proposed to publish, newest first, each once. Nothing is posted. */
  proposals: { gap: string; title: string; text: string }[]
}
