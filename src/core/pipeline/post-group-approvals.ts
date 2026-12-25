// The owner's one press over every version of a group (DEC-032, DEC-093): approve what they read, plan what they approved, send what was approved at the press.
// Each version is held to its own approval: one that cannot go is named with its reason and holds nothing else back.

import type { Approval, Draft, Id, Opportunity, PostGroupResult } from '../../shared/types'
import type { Core } from '../core'
import { SendBlockedError } from './gate'
import { done, failed, labelOf, resultOf, skipped, type VersionResult } from './post-group-results'
import type { ReviewFlow } from './review'
import type { SendingFlow } from './sending'
import type { FlowStore } from './store'
import { errorMessage } from './util'

/** A pause between one send of a group and the next: the sites see a person posting, not a burst. */
export const GROUP_SEND_GAP_MS = 5000

const FINISHED: Opportunity['state'][] = ['sending', 'confirmed', 'unknown_result']

export interface PostGroupsOptions {
  /** The pause between two sends; tests make it nothing. */
  sleep?: (ms: number) => Promise<void>
  gapMs?: number
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The draft of each version the owner was shown. */
export type SeenDrafts = Record<Id, Id>

export class GroupApprovals {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly review: Pick<ReviewFlow, 'approve' | 'currentHash'>,
    private readonly sending: Pick<SendingFlow, 'send'>,
    private readonly options: PostGroupsOptions
  ) {}

  // ───────────── approve ─────────────

  async approve(versions: Opportunity[], seen: SeenDrafts): Promise<PostGroupResult[]> {
    const results: PostGroupResult[] = []
    for (const opp of versions) {
      const label = this.labelOf(opp)
      const left = this.whyNotApproved(opp, seen)
      results.push(resultOf(opp, label, left === null ? await this.approveOne(opp) : skipped(left)))
    }
    return results
  }

  private whyNotApproved(opp: Opportunity, seen: SeenDrafts): string | null {
    if (FINISHED.includes(opp.state)) return 'It was sent already.'
    const draft = this.core.repos.latestDraft(opp.id)
    if (!draft) return 'It has no text yet.'
    if (seen[opp.id] === undefined) return 'It was not shown to you: read it, then approve.'
    if (seen[opp.id] !== draft.id) return 'It changed after you looked at it: read it again, then approve.'
    return null
  }

  /** The approval is the single post's: its checks, its hash, its refusals (the platform's limits, a picture that is gone). */
  private async approveOne(opp: Opportunity): Promise<VersionResult> {
    try {
      await this.review.approve(opp.id)
      return done('Approved.')
    } catch (error) {
      return skipped(errorMessage(error))
    }
  }

  // ───────────── plan ─────────────

  /** `apply` gives one version its time, by the same rule as a single post. */
  plan(versions: Opportunity[], seen: SeenDrafts, apply: (opp: Opportunity) => Opportunity): PostGroupResult[] {
    return versions.map((opp) => {
      const label = this.labelOf(opp)
      const left = this.whyNotPlanned(opp, seen)
      return resultOf(opp, label, left === null ? this.planOne(opp, apply) : skipped(left))
    })
  }

  private whyNotPlanned(opp: Opportunity, seen: SeenDrafts): string | null {
    if (FINISHED.includes(opp.state)) return 'It was sent already.'
    const draft = this.core.repos.latestDraft(opp.id)
    if (!draft) return 'It has no text yet.'
    const approval = this.core.repos.activeApproval(draft.id)
    if (opp.state !== 'ready' || !approval) return 'It is not approved yet: approve it first.'
    if (approval.approvedBy !== 'user') return 'Only a version you approved yourself can be scheduled.'
    if (seen[opp.id] === undefined) return 'It was not shown to you: read it, then set a time.'
    if (seen[opp.id] !== draft.id) return 'It changed after you looked at it: read it again, then set a time.'
    if (!this.stillApplies(approval, opp, draft)) return 'Its approval no longer applies: review and approve it again.'
    return null
  }

  /** The approval is of exactly what would be sent now: the content, the account and the destination. */
  private stillApplies(approval: Approval, opp: Opportunity, draft: Draft): boolean {
    const current = this.review.currentHash(opp, draft)
    return approval.contentHash === current.hash && approval.accountId === current.accountId && approval.destination === current.destination
  }

  private planOne(opp: Opportunity, apply: (opp: Opportunity) => Opportunity): VersionResult {
    try {
      const { scheduledAt } = apply(opp)
      return { ...done(`Scheduled for ${scheduledAt}.`), ...(scheduledAt ? { scheduledAt } : {}) }
    } catch (error) {
      return skipped(errorMessage(error))
    }
  }

  // ───────────── send ─────────────

  async send(versions: Opportunity[]): Promise<PostGroupResult[]> {
    const pressed = this.approvalsAtThePress(versions)
    const results: PostGroupResult[] = []
    let first = true
    for (const opp of versions) {
      const label = this.labelOf(opp)
      const left = this.whyNotSent(opp, pressed.get(opp.id))
      if (left !== null) {
        results.push(resultOf(opp, label, skipped(left)))
        continue
      }
      if (!first) await (this.options.sleep ?? realSleep)(this.options.gapMs ?? GROUP_SEND_GAP_MS)
      first = false
      results.push(resultOf(opp, label, await this.sendOne(opp)))
    }
    return results
  }

  /** version -> the approval it had at the press (an approval is of one exact draft, so this says both). */
  private approvalsAtThePress(versions: Opportunity[]): Map<Id, Id> {
    const pressed = new Map<Id, Id>()
    for (const opp of versions) {
      if (opp.state !== 'ready') continue
      const approval = this.approvalNow(opp)
      if (approval) pressed.set(opp.id, approval.id)
    }
    return pressed
  }

  private whyNotSent(opp: Opportunity, mark: Id | undefined): string | null {
    if (FINISHED.includes(opp.state)) return 'It was sent already.'
    if (opp.scheduledAt && opp.scheduledAt > this.store.now()) return `It is scheduled for ${opp.scheduledAt}: it goes out then, or press Send on it.`
    if (!mark) return 'It was not approved when you pressed Send all.'
    // An approval is of one exact draft and ends with any edit, deferral or withdrawal: the same approval still active is the same post.
    if (this.approvalNow(opp)?.id !== mark) return 'It changed after you pressed Send all, so it was not sent.'
    return null
  }

  private async sendOne(opp: Opportunity): Promise<VersionResult> {
    try {
      const action = await this.sending.send(opp.id)
      if (action.state === 'confirmed') return done('Published.')
      if (action.state === 'unknown') return failed('The result is unknown: check the page, then say whether it was published.')
      return failed(action.error ?? 'It was not published.')
    } catch (error) {
      return skipped(error instanceof SendBlockedError ? error.message : errorMessage(error))
    }
  }

  // ───────────── parts ─────────────

  private approvalNow(opp: Opportunity): Approval | null {
    const draft = this.core.repos.latestDraft(opp.id)
    return draft ? this.core.repos.activeApproval(draft.id) : null
  }

  private labelOf(opp: Opportunity): string {
    return labelOf(this.store.requireChannel(opp.channelId))
  }
}
