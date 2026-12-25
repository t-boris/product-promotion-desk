// Reconciliation of sends whose result is not known (REQ-005 criterion 10): the platform is asked, or the owner says. An unknown result
// blocks every further attempt until one of them settled it, and absence on the platform alone never causes a blind resend: a not-found
// result only marks the attempt failed after a waiting period and returns the item to the owner for review.

import { ApiError } from '../../shared/api'
import type { Channel, Id, Opportunity, SendAction } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type PublishedRef } from '../ports'
import { buildPublishRequest } from './request'
import type { ReviewFlow } from './review'
import type { FlowStore } from './store'
import { errorMessage } from './util'
import { markVerified } from './verified-sends'

/** An unknown result is declared failed only after the platform has been silent for this long. */
export const UNKNOWN_WAIT_MS = 10 * 60 * 1000
export const NOT_FOUND_REASON = 'not found on the platform after 10 minutes; safe to retry after review'
export const OWNER_NOT_PUBLISHED_ERROR = 'Owner confirmed it was not published'

export type OwnerVerdict = 'published' | 'not_published'

interface ReconciliationDeps {
  core: Core
  store: FlowStore
  review: ReviewFlow
  /** Whether this process is executing the attempt right now; any other 'sending' row is a leftover of a stopped process. */
  isInFlight: (actionId: Id) => boolean
}

/** What a check of one attempt came to, as the run list shows it. */
interface CheckResult {
  action: SendAction
  status: 'ok' | 'failed' | 'suspended'
  summary: string
}

/** The answer of the platform (`ref` is null when it shows no such publication), or the check that could not be made. */
type LookUp = { ref: PublishedRef | null; connectorId: string } | { failed: CheckResult }

export class Reconciliation {
  private readonly core: Core
  private readonly store: FlowStore
  private readonly review: ReviewFlow
  private readonly reconciling = new Set<string>()

  constructor(private readonly deps: ReconciliationDeps) {
    this.core = deps.core
    this.store = deps.store
    this.review = deps.review
  }

  /** Attempts left 'sending' by a process that stopped are unknown outcomes, not failures. */
  private recoverInterrupted(): void {
    for (const action of this.store.sendingActions()) {
      if (this.deps.isInFlight(action.id)) continue
      this.core.db.transaction(() => this.markInterrupted(action))()
      this.core.log.warn('send', `Recovered an interrupted send ${action.id}: marked as unknown`)
    }
    this.store.notify()
  }

  private markInterrupted(action: SendAction): void {
    const info = this.core.db
      .prepare("UPDATE send_actions SET state = 'unknown', error = ? WHERE id = ? AND state = 'sending'")
      .run('The application stopped while this was being sent, so the result is not known.', action.id)
    if (info.changes !== 1) return
    this.store.updateOpportunity(action.opportunityId, {
      state: 'unknown_result',
      reason: 'The application stopped while this was being sent. No new attempt is possible until it is reconciled with the platform.'
    })
  }

  private unknownAction(opportunityId: Id): SendAction | undefined {
    return this.store.unknownActions().find((a) => a.opportunityId === opportunityId)
  }

  /**
   * Latest attempt for an item that was auto-closed as `NOT_FOUND_REASON` (so the owner can still run
   * "Check the platform" or mark "It was published" if the post actually went up instead of sending a duplicate).
   */
  private recoverableFailedAction(opportunityId: Id): SendAction | null {
    const row = this.core.db
      .prepare('SELECT id FROM send_actions WHERE opportunity_id = ? ORDER BY attempted_at DESC LIMIT 1')
      .get(opportunityId) as { id: Id } | undefined
    if (!row) return null
    const action = this.core.repos.action(row.id)
    return action.state === 'failed' && action.error === NOT_FOUND_REASON ? action : null
  }

  // ───────────── the platform is asked ─────────────

  async reconcile(opportunityId: Id): Promise<SendAction | null> {
    this.recoverInterrupted()
    const action = this.unknownAction(opportunityId) ?? this.recoverableFailedAction(opportunityId)
    if (!action) return null
    if (this.reconciling.has(action.id)) return action
    this.reconciling.add(action.id)
    try {
      let result = action
      const opp = this.store.requireOpportunity(opportunityId)
      await this.core.runs.track('reconcile', { channelId: opp.channelId, productId: opp.productId }, async () => {
        const checked = await this.checkPlatform(action)
        result = checked.action
        return { status: checked.status, summary: checked.summary }
      })
      return result
    } finally {
      this.reconciling.delete(action.id)
      this.store.notify()
    }
  }

  async reconcileAllUnknown(): Promise<number> {
    this.recoverInterrupted()
    let resolved = 0
    for (const action of this.store.unknownActions()) {
      try {
        const after = await this.reconcile(action.opportunityId)
        if (after && after.state !== 'unknown') resolved++
      } catch (error) {
        this.core.log.error('reconcile', `Reconciling ${action.id} failed: ${errorMessage(error)}`)
      }
    }
    return resolved
  }

  private async checkPlatform(action: SendAction): Promise<CheckResult> {
    const opp = this.store.requireOpportunity(action.opportunityId)
    // The owner's own answer from a post of the Feed was made on a page the application cannot read: nothing here can find it, so it stays unknown until the
    // owner looks at the page and says (resolveUnknown). The wait of ten minutes never turns "cannot look" into "not published".
    if (opp.findingId !== null) {
      const summary = 'This answer was made on a page the application cannot read, so it cannot be looked for. Look at the post and say whether it is there.'
      this.store.updateOpportunity(opp.id, { reason: `${summary} No new attempt is possible until it is resolved.` })
      return { action, status: 'ok', summary }
    }
    const channel = this.store.requireChannel(opp.channelId)
    const looked = await this.lookUp(action, opp, channel)
    if ('failed' in looked) return looked.failed
    if (looked.ref && !this.belongsToAnotherSend(looked.ref, action, opp)) return this.recordFound(action, opp, looked.ref)
    // Browser-only social channels (UniversalConnector without a site profile) inspect the live DOM heuristically.
    return this.recordNotFound(action, opp, !channel.reads && looked.connectorId === 'universal')
  }

  private async lookUp(action: SendAction, opp: Opportunity, channel: Channel): Promise<LookUp> {
    const draft = this.core.repos.draft(action.draftId)
    // The comment the reply answers, or the post itself for a reply to a new post (DEC-039): both are what the platform shows it under.
    const parent = this.store.replyParentOf(opp)
    // The connector must only match what was created at or after this attempt: an older, identical reply or post
    // is not evidence that this one went out.
    const request = { ...buildPublishRequest(opp, draft, parent, action.destination, channel.platform), attemptedAt: action.attemptedAt }
    try {
      const { connector, ctx } = this.core.connectorContext(opp.channelId)
      return { connectorId: connector.id, ref: await connector.findPublished(ctx, request) }
    } catch (error) {
      const detail = `Could not check the platform: ${errorMessage(error)}`
      this.core.log.warn('reconcile', detail, opp.channelId)
      if (action.state === 'unknown') {
        this.store.updateOpportunity(opp.id, { reason: `${detail} The result is still unknown; no new attempt is possible until it is resolved.` })
      }
      return { failed: { action, status: error instanceof TakeoverError ? 'suspended' : 'failed', summary: detail } }
    }
  }

  /**
   * A reference that already belongs to another confirmed send of this account is that other publication, not
   * this attempt; treating it as a match would confirm something that may never have been published.
   */
  private belongsToAnotherSend(ref: PublishedRef, action: SendAction, opp: Opportunity): boolean {
    if (!ref.externalId || !this.store.externalIdUsed(ref.externalId, action.accountId, action.id)) return false
    this.core.log.warn('reconcile', `Ignored a platform match (${ref.externalId}) that belongs to another confirmed send`, opp.channelId)
    return true
  }

  private recordFound(action: SendAction, opp: Opportunity, ref: PublishedRef): CheckResult {
    const now = this.store.now()
    this.core.db.transaction(() => {
      this.core.db
        .prepare("UPDATE send_actions SET state = 'confirmed', completed_at = ?, result_url = ?, result_external_id = ?, error = NULL WHERE id = ? AND state IN ('unknown', 'failed')")
        .run(now, ref.url || null, ref.externalId || null, action.id)
      this.store.updateOpportunity(opp.id, { state: 'confirmed', reason: '' })
    })()
    // Capabilities are proven by a direct confirmed send. A reconciled match only counts when the connector
    // pointed at one specific, previously unused platform object.
    if (ref.externalId) markVerified(this.core, opp.channelId, opp.kind === 'standalone', ref.url || ref.externalId)
    this.core.log.info('reconcile', `Found the publication on the platform: ${ref.url}`, opp.channelId)
    return { action: this.core.repos.action(action.id), status: 'ok', summary: `Found on the platform: ${ref.url}` }
  }

  /** `heuristicLook`: the page was only searched by its looks, so not finding the post there says nothing. */
  private recordNotFound(action: SendAction, opp: Opportunity, heuristicLook: boolean): CheckResult {
    if (action.state !== 'unknown') {
      const summary = 'Not spotted on the page automatically; open the page and mark it published if it is already up.'
      this.core.log.info('reconcile', `${summary} (${action.id})`, opp.channelId)
      return { action, status: 'ok', summary }
    }

    // Spotting the post in the DOM confirms it, but missing it there never proves it was not published. Never auto-fail
    // or revert an unknown result back to Draft on such a channel.
    if (heuristicLook) {
      const summary = 'Looked on the page and did not spot the post automatically. Open the page to check and say whether it was published.'
      this.core.log.info('reconcile', `${summary} (${action.id})`, opp.channelId)
      this.store.updateOpportunity(opp.id, { reason: `${summary} No new attempt is possible until it is resolved.` })
      return { action, status: 'ok', summary }
    }

    const waitedMs = this.core.clock.now().getTime() - Date.parse(action.attemptedAt)
    if (waitedMs < UNKNOWN_WAIT_MS) {
      const minutes = Math.ceil((UNKNOWN_WAIT_MS - waitedMs) / 60_000)
      const summary = `Not found on the platform yet; it stays unknown and can be checked again in about ${minutes} minute(s)`
      this.store.updateOpportunity(opp.id, { reason: `${summary}. No new attempt is possible until it is resolved.` })
      return { action, status: 'ok', summary }
    }

    // Absence alone never triggers a resend: the attempt is closed as failed and the owner decides.
    this.core.db.transaction(() => {
      this.core.db
        .prepare("UPDATE send_actions SET state = 'failed', completed_at = ?, error = ? WHERE id = ? AND state = 'unknown'")
        .run(this.store.now(), NOT_FOUND_REASON, action.id)
      this.review.returnToReview(opp.id, `The earlier attempt was ${NOT_FOUND_REASON}.`, { settlingAttempt: true })
    })()
    this.core.log.warn('reconcile', `Attempt ${action.id} ${NOT_FOUND_REASON}`, opp.channelId)
    return { action: this.core.repos.action(action.id), status: 'ok', summary: `Not found after 10 minutes; marked failed and returned to review` }
  }

  // ───────────── the owner says ─────────────

  /** Settles the unknown result of an item by what the owner saw on the platform. The caller holds the account's lock. */
  settleByOwner(opp: Opportunity, verdict: OwnerVerdict, link: string | null): SendAction {
    this.recoverInterrupted()
    const action = this.unknownAction(opp.id) ?? (verdict === 'published' ? this.recoverableFailedAction(opp.id) : null)
    if (!action) throw new ApiError('invalid_state', 'Only an item whose last send has an unknown result can be settled this way.')
    const now = this.store.now()
    this.core.db.transaction(() => {
      if (verdict === 'published') this.recordOwnerPublished(action, link, now)
      else this.recordOwnerNotPublished(action, now)
    })()
    this.core.log.info(
      'send',
      verdict === 'published' ? `Owner confirmed that the unknown send ${action.id} was published${link ? ` (${link})` : ''}` : `Owner confirmed that the unknown send ${action.id} was not published`,
      opp.channelId
    )
    this.store.notify()
    return this.core.repos.action(action.id)
  }

  private recordOwnerPublished(action: SendAction, link: string | null, now: string): void {
    const info = this.core.db
      .prepare("UPDATE send_actions SET state = 'confirmed', completed_at = ?, result_url = ?, result_external_id = NULL, authorization_basis = ?, error = NULL WHERE id = ? AND state IN ('unknown', 'failed')")
      .run(now, link, `${action.authorizationBasis}; resolved by owner`, action.id)
    if (info.changes !== 1) throw new ApiError('conflict', 'The result of this send was settled in the meantime.')
    this.store.updateOpportunity(action.opportunityId, { state: 'confirmed', reason: '' })
  }

  private recordOwnerNotPublished(action: SendAction, now: string): void {
    const info = this.core.db.prepare("UPDATE send_actions SET state = 'failed', completed_at = ?, error = ? WHERE id = ? AND state = 'unknown'").run(now, OWNER_NOT_PUBLISHED_ERROR, action.id)
    if (info.changes !== 1) throw new ApiError('conflict', 'The result of this send was settled in the meantime.')
    this.review.returnToReview(action.opportunityId, 'You confirmed that the earlier attempt was not published. Review it and approve again to send.', { settlingAttempt: true })
  }
}
