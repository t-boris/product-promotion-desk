// One triage pass of a channel (triage.ts): what it works with, what it has counted so far and how it is summed up for the cycle.

import type { Account, Channel, Finding, Id } from '../../shared/types'
import type { Core } from '../core'
import type { Connector, ConnectorContext } from '../ports'

export const DAY_MS = 24 * 60 * 60 * 1000
/** Posts asked of one listing: what Reddit's listing can give at most (10 pages of 100). A listing that comes back full was cut: see `cutNote`. */
export const LIST_MAX = 1000

export interface TriageOutcome {
  /** Posts that left the "not judged" state in this pass (by their title, or by being read), each counted once. */
  judged: number
  /** Posts labelled `reply` in this pass (an opportunity opened, or the one the post had already). */
  replies: number
  noticed: number
  /** Opportunities this pass opened. */
  newOpportunities: number
  /** One piece of the cycle's summary, e.g. "triage: 7 judged, 1 reply, 2 noticed"; empty when there is nothing to say. */
  note: string
}

export class Tally {
  constructor(readonly startedAt: number) {}
  readonly touched = new Set<Id>()
  /** Threads fetched in this pass (a thread, or the answer that the post is gone): proof that the connector works, so a thread that failed is the post's fault. */
  reads = 0
  /** Posts whose thread could not be fetched: counted at the end if `reads > 0`. */
  readonly unreadable: Finding[] = []
  /** The pass stopped starting calls because its time was up (`PASS_BUDGET_MS`). */
  budgetHit = false
  /** When the listing came back full (cut at `LIST_MAX`): the time of the oldest post it holds, or '' when no post says; null when the listing was whole. */
  cutAt: string | null = null
  /** The engine gave a usable answer in this pass (about titles or about a post): proof that it works, so a post it could not answer for is the one at fault. */
  answered = false
  /** Whether a finding was labelled by a real judgment within `PROOF_WINDOW_MS` (read lazily, once per pass). */
  history: boolean | null = null
  /** Posts the engine answered for unusably, down to the last cut (one title and the pieces of five around it, or one read post): counted at the end if the engine is `proven`. */
  readonly unusable: Finding[] = []
  /** Both halves of a batch failed and nothing else was judged in the pass: the engine, not the titles, is at fault. The pass ended without blaming a post. */
  systemic = false
  replies = 0
  noticed = 0
  newOpportunities = 0
  /** The listing of posts failed, so this pass saw no new post. */
  listFailed = false
}

/** What every step of a pass needs: the channel with its login, the way to read it, and the tally. */
export interface TriagePass {
  channel: Channel
  account: Account
  connector: Connector
  ctx: ConnectorContext
  tally: Tally
}

/** A thread that belongs to a research study (DEC-066) is never judged. */
export function guardedThread(core: Core, channel: Channel, externalId: string): boolean {
  return core.services.researchEvidence?.guardsThread(channel.id, externalId) ?? false
}

/** What is said of the posts that wait for the next pass and of a pass that ran out of time. */
function waitingNote(waiting: number, budgetHit: boolean): string[] {
  if (waiting > 0) return [`${waiting} waiting${budgetHit ? ' (time budget)' : ''}`]
  return budgetHit ? ['time budget'] : []
}

function cutNote(cutAt: string | null): string[] {
  if (cutAt === null) return []
  return [cutAt === '' ? `looked back only partway (the list was cut at ${LIST_MAX} posts)` : `looked back only to ${cutAt}`]
}

/** The outcome of a pass that left `waiting` posts without a label. */
export function outcomeOf(tally: Tally, waiting: number): TriageOutcome {
  const parts: string[] = []
  if (tally.touched.size > 0) parts.push(`${tally.touched.size} judged`)
  if (tally.replies > 0) parts.push(`${tally.replies} ${tally.replies === 1 ? 'reply' : 'replies'}`)
  if (tally.noticed > 0) parts.push(`${tally.noticed} noticed`)
  parts.push(...waitingNote(waiting, tally.budgetHit), ...cutNote(tally.cutAt))
  if (tally.systemic) parts.push("the AI's answers could not be used; will retry")
  if (tally.listFailed) parts.push('posts not listed')
  return {
    judged: tally.touched.size,
    replies: tally.replies,
    noticed: tally.noticed,
    newOpportunities: tally.newOpportunities,
    note: parts.length > 0 ? `triage: ${parts.join(', ')}` : ''
  }
}
