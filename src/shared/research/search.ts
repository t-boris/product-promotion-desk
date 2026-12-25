// The search for stories: its plan, its sources and what each of them gave.

import type { PreferredPlace } from '../search-places'
import type { Id } from '../types'

// Search is a list of independent reads. The renderer can submit a plan or retry one saved step,
// never findings, status changes or arbitrary connector instructions.
export interface SearchPlan {
  web: boolean
  phrases: string[]
  language: string
  period: string
  channelIds: Id[]
  links: { url: string; channelId: Id | null }[]
  /** Where to look first and why: guidance for the AI, which may read other sites too. Absent when none is named. */
  preferred?: PreferredPlace[]
  /** Sites never searched, as addresses (`reddit.com`): the program discards every found page of theirs. Absent when none is named. */
  excluded?: string[]
}

export type SearchSource = { kind: 'web' } | { kind: 'community'; channelId: Id } | { kind: 'link'; url: string; channelId: Id | null }
export type SearchStatus = 'pending' | 'found' | 'empty' | 'unreachable' | 'login' | 'partial' | 'failed' | 'removed' | 'interrupted'
export interface SearchResult {
  status: SearchStatus
  issue?: 'login' | 'unreachable'
  found: number
  detail?: string
  /** Found addresses the program discarded because they belong to an excluded place, by place. Absent when none was. */
  excluded?: { place: string; count: number }[]
  /** Found pages left out because a part of their site is excluded and nothing tells which part they belong to. Absent when none was. */
  unplaced?: number
}

export interface SearchView {
  version: number
  plan: SearchPlan
  channels: { id: Id; target: string; account: string }[]
  running: boolean
  runId: Id | null
  results: SearchResult[]
}

export function searchSources(plan: SearchPlan): SearchSource[] {
  return [
    ...(plan.web ? [{ kind: 'web' as const }] : []),
    ...plan.channelIds.map((channelId) => ({ kind: 'community' as const, channelId })),
    ...plan.links.map(({ url, channelId }) => ({ kind: 'link' as const, url, channelId }))
  ]
}

/** Why a source of a search gave nothing, in the application's words; null when it worked. One that needs the owner's sign-in is said first. */
export function sourceTrouble(results: readonly { status: SearchStatus; issue?: SearchResult['issue']; found: number; detail?: string; web: boolean }[]): string | null {
  const signIn = results.find((result) => (result.status === 'login' && !result.found) || (result.issue === 'login' && !result.web))
  if (signIn) return signIn.detail ?? 'A source of the search needs you to sign in.'
  const broken = results.find((result) => !result.found && ['unreachable', 'failed', 'partial'].includes(result.status))
  return broken ? broken.detail ?? 'A source of the search could not be read.' : null
}

export function retryable(status: SearchStatus): boolean {
  return ['unreachable', 'login', 'partial', 'failed', 'interrupted'].includes(status)
}
