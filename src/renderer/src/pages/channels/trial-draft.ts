// What the owner writes down before a trial starts (DEC-058), as the form holds it: numbers stay text while they are typed.

import { DEFAULT_TRIAL_HOURS, DEFAULT_TRIAL_WEEKS, type TrialMetric } from '../../../../shared/channel-trial'

export interface TrialDraft {
  hypothesis: string
  weeks: number
  hours: string
  metric: TrialMetric
  /** The owner's name for their own number; used only with the metric `own`. */
  ownLabel: string
  threshold: string
  /** Why the AI proposes this number; empty until it proposed one. */
  why: string
}

export const emptyTrialDraft = (metric: TrialMetric): TrialDraft => ({
  hypothesis: '',
  weeks: DEFAULT_TRIAL_WEEKS,
  hours: String(DEFAULT_TRIAL_HOURS),
  metric,
  ownLabel: '',
  threshold: '',
  why: ''
})

const isCount = (text: string): boolean => Number.isInteger(Number(text)) && Number(text) >= 1

/** Whether everything a trial is judged by is filled in. */
export function canStartTrial(draft: TrialDraft): boolean {
  if (draft.hypothesis.trim() === '') return false
  if (!isCount(draft.threshold) || !isCount(draft.hours)) return false
  return draft.metric !== 'own' || draft.ownLabel.trim() !== ''
}
