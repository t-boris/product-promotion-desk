// The approved posts and replies whose planned time has come, sent without a click.

import type { Id } from '../../shared/types'
import { scheduleGraceMs } from '../../shared/schedule'
import type { Core } from '../core'
import { SendBlockedError } from './gate'
import type { ReviewFlow } from './review'
import type { FlowStore } from './store'
import { errorMessage } from './util'

export const SCHEDULE_MISSED_REASON = 'The scheduled time passed while the app was not running; confirm to send'

interface DuePublicationsDeps {
  core: Core
  store: FlowStore
  review: ReviewFlow
  /** Whether the item's platform holds the post and publishes it by itself (DEC-077). */
  keptByPlatform: (opportunityId: Id) => boolean
  /** The automatic send of one item: it passes the gate like any other. */
  send: (opportunityId: Id) => Promise<unknown>
}

interface DueItem {
  id: Id
  at: string
  finding: string | null
}

export class DuePublications {
  constructor(private readonly deps: DuePublicationsDeps) {}

  /**
   * Sends, without a click, the approved posts and replies whose planned time has come: a time the owner set is the owner's press made ahead of time, on
   * exactly the content they approved (the gate and `sendWays` let those through, an automatic rule's approval never; DEC-049, DEC-053). Two
   * guards keep that safe:
   *  - only what was approved BEFORE its planned time is picked up: approving something whose time already passed
   *    is the owner looking at it, and sending it is then the owner's Send, never an immediate side effect;
   *  - one later than the owner's limit (`scheduleGraceHours`; the app was not running) goes back to review instead of going out stale.
   */
  async sendAll(): Promise<number> {
    const { core } = this.deps
    // Scheduled publications go out without a click, so the global pause applies to them.
    if (core.settings.getRaw('automation.paused', false)) return 0
    const nowMs = core.clock.now().getTime()
    const due = this.due()
    // How late an item may still go out by itself is the owner's setting (DEC-053).
    const graceMs = scheduleGraceMs(core.settings.app().scheduleGraceHours)
    let attempted = 0
    for (const item of due) {
      try {
        if (!this.approvedInTime(item)) continue
        const lateMs = nowMs - Date.parse(item.at)
        if (lateMs > graceMs) {
          this.returnMissed(item, lateMs)
          continue
        }
        await this.deps.send(item.id)
        attempted++
      } catch (error) {
        if (!(error instanceof SendBlockedError)) core.log.error('send', `Scheduled publication ${item.id} failed: ${errorMessage(error)}`)
      }
    }
    return attempted
  }

  private due(): DueItem[] {
    return this.deps.core.db
      .prepare(
        `SELECT id, scheduled_at AS at, finding_id AS finding FROM opportunities
          WHERE state = 'ready' AND scheduled_at IS NOT NULL AND scheduled_at <= ?
          ORDER BY scheduled_at, rowid`
      )
      .all(this.deps.store.now()) as DueItem[]
  }

  /** Whether this application has to send the item, on an approval given before the planned time. */
  private approvedInTime({ id, at }: DueItem): boolean {
    const { repos } = this.deps.core
    // A post its platform holds is the platform's to publish; `keepOwnSchedules` asks what became of it.
    if (this.deps.keptByPlatform(id)) return false
    const draft = repos.latestDraft(id)
    const approval = draft ? repos.activeApproval(draft.id) : null
    if (!approval) return false
    return !(Date.parse(approval.approvedAt) > Date.parse(at))
  }

  private returnMissed({ id, finding }: DueItem, lateMs: number): void {
    const { core, store, review } = this.deps
    review.returnToReview(id, SCHEDULE_MISSED_REASON)
    // An answer from the Feed is shown in its window as "Scheduled for ...": with the approval gone that line would be a lie.
    if (finding !== null) store.updateOpportunity(id, { scheduledAt: null })
    core.log.warn('send', `Scheduled publication ${id} was ${Math.round(lateMs / 60_000)} minutes late; returned to review`)
    store.notify()
  }
}
