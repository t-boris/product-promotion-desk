// A study: its question, its context and the stage it is at.

import type { Id, IsoTime, OpportunityState } from '../types'

export const RESEARCH_STAGES = ['question', 'search', 'own_question', 'replies', 'summary', 'decision', 'ended'] as const
export type ResearchStage = (typeof RESEARCH_STAGES)[number]

export interface StudyRef {
  productId: Id
  studyId: Id
}

export interface StudyContext {
  audience: string
  geography: string
  language: string
  period: string
  hypothesis: string
  pendingDecision: string
  /** What found in the stories would change the owner's mind. Optional: empty means that nothing is judged when a search ends. */
  changeCondition: string
}

export type NewStudy = { productId: Id; question: string } & Partial<StudyContext>
export type StudyChanges = Partial<StudyContext & { question: string; stage: ResearchStage }>

export interface ResearchStudy extends StudyContext {
  id: Id
  productId: Id
  question: string
  version: number
  stage: ResearchStage
  paused: boolean
  newReplies: number
  summaryVersion: number | null
  summaryStale: boolean
  createdAt: IsoTime
  updatedAt: IsoTime
}

/** Bounds of what the owner types into a study. The longest single assumption line is bounded by EVIDENCE_LIMITS.field. */
export const STUDY_LIMITS = { question: 1000, context: 500, hypothesis: 6000 } as const

const INVISIBLE = String.raw`\p{C}\p{Z}\u115F\u1160\u2800\u3164\uFFA0`
const INVISIBLE_EDGES = new RegExp(`^[${INVISIBLE}]+|[${INVISIBLE}]+$`, 'gu')
const INVISIBLE_ANY = new RegExp(`[${INVISIBLE}]`, 'gu')

/**
 * The text the owner typed without the spaces, control and format characters around it.
 * A text that shows nothing (only spaces, zero-width or blank filler characters) becomes empty.
 * Invisible characters inside a visible text stay: joiners are part of some scripts and emoji.
 */
export function visibleText(value: string): string {
  return value.replace(INVISIBLE_ANY, '') === '' ? '' : value.replace(INVISIBLE_EDGES, '')
}

export interface StudyPost {
  opportunityId: Id
  target: string
  account: string
  scheduledAt: IsoTime
  state: OpportunityState
}

export interface StudyDetail extends ResearchStudy {
  history: { version: number; question: string; createdAt: IsoTime }[]
  scheduledPosts: StudyPost[]
}
