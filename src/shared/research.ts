import type { Id, IsoTime, OpportunityState } from './types'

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
