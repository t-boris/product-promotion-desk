// What the send gate looks at and what it answers when it says no: shared by the gate (gate.ts), its check of the
// live thread (gate-thread.ts) and its check of the account's limits (gate-limits.ts).

import type { Account, Channel, Comment, Discussion, Draft, Opportunity } from '../../shared/types'
import type { RemoteDiscussion } from '../ports'

/**
 * hold   - not allowed now; nothing changes (limits, pause, account trouble). The item stays where it is.
 * review - the approval no longer applies; the item goes back to the owner.
 * cancel - the reply is pointless now (the owner already replied, the thread is gone or locked).
 */
export type GateEffect = 'hold' | 'review' | 'cancel'

export interface GateBlock {
  allowed: false
  effect: GateEffect
  code: string
  reasons: string[]
  /** The thread as read from the platform, when the block is about a changed comment. */
  thread?: RemoteDiscussion
}

export const block = (effect: GateEffect, code: string, ...reasons: string[]): GateBlock => ({ allowed: false, effect, code, reasons })

/** The records a decision is made from, read together at one moment. */
export interface Snapshot {
  opp: Opportunity
  channel: Channel
  account: Account
  draft: Draft | null
  comment: Comment | null
  /** The post a reply to a new post answers (DEC-039); null for any other opportunity. */
  post: Discussion | null
}
