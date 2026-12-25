// How well the sample fits whom the study is about, and what the AI reads in the stories as a whole.

import type { Id, IsoTime } from '../types'

export const FIT_VALUES = ['fits', 'differs', 'unknown'] as const
export type FitValue = (typeof FIT_VALUES)[number]
/** One condition a single story can be checked against, taken from the audience and place of the study. */
export interface FitCriterion {
  id: string
  title: string
}
export interface SampleFit {
  /** Per condition: the stories that say it holds, that say otherwise, and that do not say. Together they are the checked stories. */
  criteria: (FitCriterion & Record<FitValue, Id[]>)[]
  /** Included stories not checked yet. */
  pending: Id[]
}
export interface ResearchObservation {
  /** A candidate assumption in one sentence. */
  title: string
  /** What in the stories suggests it. */
  text: string
  evidenceIds: Id[]
}
/**
 * What the program does about a gap when the research is continued (DEC-079): `search` looks for public discussions that tell it, `ask`
 * prepares a question to buyers, for what people rarely write about unprompted.
 */
export const GAP_ACTIONS = ['search', 'ask'] as const
export type GapAction = (typeof GAP_ACTIONS)[number]
export interface ResearchGap {
  /** What the stories do not tell. */
  title: string
  /** What to ask or look for to learn it. */
  text: string
  /** Absent in readings written before the program planned its next actions. */
  action?: GapAction
  /** What the program will do, in one short line ("Find local parent communities"). */
  next?: string
}

/** The same gap or line, whatever its letter case, spacing and closing punctuation. */
export function gapKey(title: string): string {
  return title.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').replace(/[\s.,;:!?…。]+$/u, '').trim()
}

export interface ResearchInsights {
  createdAt: IsoTime
  /** Stories given to the AI, and the included stories there were. */
  storiesRead: number
  storiesTotal: number
  /** How buyers behave, in paragraphs. */
  summary: string[]
  contradictions: string[]
  recommendations: string[]
  observations: ResearchObservation[]
  gaps: ResearchGap[]
}
/** Bounds of what is kept from the AI's reading of a study. */
export const INSIGHT_LIMITS = { criteria: 5, criterion: 120, paragraphs: 6, paragraph: 1200, items: 6, item: 600, title: 240, stories: 150, fitBatch: 25 } as const
