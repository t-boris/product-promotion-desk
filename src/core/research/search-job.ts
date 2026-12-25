// What the steps of one search share: the job they work for, how a page or a community answered, and the bounds of a continued research.
import { ApiError } from '../../shared/api'
import type { ResearchStudy, SearchPlan, SearchResult, SearchSource, StudyRef } from '../../shared/research'
import type { Core } from '../core'
import { AiError } from '../ports'
import type { ResearchEvidence } from './evidence'
import type { ResearchRead } from './intake'
import type { ResearchStudies } from './studies'

export interface SearchServices {
  core: Core
  studies: ResearchStudies
  evidence: ResearchEvidence
}

/** Starts a piece of work only while the study still takes new work for the question the search began with. */
export type Dispatch = <T>(work: () => T) => T

/** One search of a study: whose it is, what it looks for, and how its work is started. */
export interface SearchJob {
  ref: StudyRef
  study: ResearchStudy
  plan: SearchPlan
  dispatch: Dispatch
}

/** A source that is read as it stands: a connected community, or one address. */
export type ReadSource = Exclude<SearchSource, { kind: 'web' }>

/** A post of a connected community, ready for the AI to read. */
export interface Candidate {
  url: string
  postedAt: string | null
  text: ResearchRead<string>
  names: string[]
}

/** Why a source could not be read in full. */
export type ReadIssue = 'failed' | 'unreachable' | 'login'

/** An address a web search gave. `given` is the address as it came, which may name the community that the kept `url` leaves out (a Reddit thread); `community` is the part of the site the search result names. */
export interface Link {
  url: string
  given: string
  community: string | null
}

/** How a web search of a continued research is bounded and kept from repeating what the study has (DEC-079). */
export interface WebScope {
  /** The gap the search fills: what is missing, and what the program looks for. */
  gap: { missing: string; lookFor: string }
  /** Canonical addresses the study already has: never read again, and named to the search so that it looks for others. */
  known: ReadonlySet<string>
  /** Sites that would not open, and addresses tried by earlier steps of the same run: shared by all its steps. */
  closed: Set<string>
  tried: Map<string, string>
  /** The most pages this search reads. */
  pages: number
  /** Addresses the search gave that the study already has: counted here, never read. */
  skipped: number
  /** Pages of this search that opened and were read, with or without a story: none opened is a failure, some opened is an answer. */
  opened?: number
}

/** How far a web search is: the stories kept so far and a line for the step. */
export type Progress = (state: { found: number; detail: string }) => void

/** The start of the plan's period when it is written as a year or a date; null for free words, which only the AI can apply. */
export function periodStart(plan: SearchPlan): number | null {
  const start = /^\d{4}(?:-\d\d-\d\d)?$/.test(plan.period) ? Date.parse(plan.period) : NaN
  return Number.isFinite(start) ? start : null
}

/** Whether the plan excludes a part of a site: then the address alone may not tell whether a page belongs to it. */
export const partly = (plan: SearchPlan): boolean => (plan.excluded ?? []).some((place) => place.includes('/'))

export const outcome = (status: SearchResult['status'], found = 0): SearchResult => ({ status, found })

/** The study is paused, its question changed, or a limit of requests was reached: no new work may start. */
export const workRefused = (error: unknown): boolean => error instanceof ApiError && error.code === 'invalid_state'

/** The search was cut short, by the owner's Stop or because no new work may start; that is not a failure of the source. */
export const interrupted = (error: unknown): boolean => (error instanceof AiError && error.kind === 'cancelled') || workRefused(error)
