// The limits of an account (REQ-004), part (d) of the send gate: how many sends an account may make in an hour and in a day. Asked by gate.ts and by
// nothing else.

import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { block, type GateBlock, type Snapshot } from './gate-block'
import type { FlowStore } from './store'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** What the count is made for: `exceptActionId` is an attempt not counted against itself, `at` the time a post handed to its platform goes out. */
export interface LimitQuestion {
  exceptActionId?: Id
  at?: string
}

/**
 * A channel's perHour/perDay is the budget of the ACCOUNT it posts with, not of the channel alone: this
 * channel's limit is compared with the number of sends made by the account across ALL its channels. Channels
 * that share an account therefore share one budget, and each channel's own limit is the ceiling it is
 * measured against. That keeps one real login within the platform's tolerance.
 */
export function checkAccountLimits({ core, store }: { core: Core; store: FlowStore }, s: Snapshot, { exceptActionId, at }: LimitQuestion): GateBlock | null {
  const { channel, account } = s
  // A post handed to its platform goes out at its own time: the window is counted back from then, with what the platform already holds for it.
  const now = at ? Date.parse(at) : core.clock.now().getTime()
  const { perHour, perDay } = channel.settings.limits
  const windows = [
    { label: 'hourly', code: 'limit_hour', ms: HOUR_MS, max: perHour },
    { label: 'daily', code: 'limit_day', ms: DAY_MS, max: perDay }
  ]
  for (const w of windows) {
    const since = new Date(now - w.ms).toISOString()
    const sent = store.countActions(account.id, since, exceptActionId)
    const oldest = sent.oldest
    const count = sent.count + store.countKept(account.id, since, new Date(now).toISOString(), s.opp.id)
    if (count >= w.max) {
      // All of the account's channels share one allowance: count what was sent anywhere with this account.
      const next = oldest ? new Date(new Date(oldest).getTime() + w.ms).toISOString() : null
      return block(
        'hold',
        w.code,
        `The ${w.label} limit of ${w.max} is reached for account "${account.label}" (${count} send(s) across all its channels).${next ? ` Try again after ${next}.` : ''}`
      )
    }
  }
  return null
}
