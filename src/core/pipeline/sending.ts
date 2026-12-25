// Authorized sending and reconciliation (I-6, REQ-004, REQ-005 criterion 10).
//
// Invariants kept here:
//  - every send passes the SendGate and runs one account at a time (aggregate limits, no concurrent control);
//  - the attempt row is written in state 'sending' BEFORE the connector is called, and the database's unique
//    index on open attempts is the last line of defence against a duplicate;
//  - exactly ONE connector.publish call per attempt; any exception after the ticket was used means the result
//    is unknown, and an unknown result blocks every further attempt until it is reconciled with the platform;
//  - absence on the platform alone never causes a blind resend: a not-found result only marks the attempt
//    failed after a waiting period and returns the item to the owner for review.
//
// The connector takes browser control itself (ctx.session.withAgentControl); the session is not re-entrant, so
// this service must not hold control around the connector call.
//
// The one call that may publish is in send-attempt.ts, how its result is read in send-outcome.ts, the settling of unknown results in
// reconciliation.ts and the sends whose planned time has come in due-publications.ts.

import { ApiError } from '../../shared/api'
import type { LocationOutcome } from '../../shared/post-location'
import type { Id, PostResultsView, SendAction } from '../../shared/types'
import { setCommentHidden } from './comment-hiding'
import { DuePublications } from './due-publications'
import { OwnSchedule } from './own-schedule'
import { PostResults } from './post-results'
import type { Core } from '../core'
import type { SendingService, StandingChange } from '../services'
import { SendBlockedError, type GateBlock, type GateGrant, type SendGate } from './gate'
import type { Ingestor } from './ingest'
import type { LoginWatch } from './login-watch'
import { AI_BROWSER_BASIS, MissionPublisher, type Executor } from './mission-publisher'
import { Reconciliation, type OwnerVerdict } from './reconciliation'
import type { ReviewFlow } from './review'
import { SendAttempts, type LoginProblem } from './send-attempt'
import { describeOutcome, shownToOwner, type AttemptOutcome, type ConfirmedOutcome, type FailedOutcome, type UnknownOutcome } from './send-outcome'
import { StandingChecks } from './standing'
import { SEND_LOCKED_STATES, type FlowStore } from './store'
import { KeyedMutex, errorMessage } from './util'
import { markVerified } from './verified-sends'

export { SCHEDULE_MISSED_REASON } from './due-publications'
export { NOT_FOUND_REASON, OWNER_NOT_PUBLISHED_ERROR, UNKNOWN_WAIT_MS } from './reconciliation'

export interface SendOptions {
  /** Initiated by a rule or the scheduler instead of an explicit click: the global pause applies. */
  automatic?: boolean
}

function isHttpUrl(value: string): boolean {
  try {
    return /^https?:$/.test(new URL(value).protocol)
  } catch {
    return false
  }
}

const isUniqueViolation = (error: unknown): boolean => typeof error === 'object' && error !== null && (error as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE'

/** What a send goes through: the gate that allows it, the review its item goes back to, what stores a thread that was read, and who watches the sign-in. */
export interface SendingParts {
  gate: SendGate
  review: ReviewFlow
  ingestor: Ingestor
  watch: LoginWatch
}

export class SendingFlow implements SendingService {
  private readonly gate: SendGate
  private readonly review: ReviewFlow
  private readonly ingestor: Ingestor
  private readonly watch: LoginWatch
  private readonly locks = new KeyedMutex()
  /** Attempts being executed by this process right now; any other 'sending' row is a leftover of a stopped process. */
  private readonly inFlight = new Set<string>()
  private readonly lastHold = new Map<string, string>()
  private readonly missions: MissionPublisher
  private readonly attempts: SendAttempts
  private readonly reconciliation: Reconciliation
  private readonly duePublications: DuePublications
  private readonly standings: StandingChecks
  private readonly results: PostResults
  private readonly ownSchedule: OwnSchedule

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    parts: SendingParts
  ) {
    const { gate, review, ingestor, watch } = parts
    this.gate = gate
    this.review = review
    this.ingestor = ingestor
    this.watch = watch
    this.missions = new MissionPublisher(core, gate, store)
    this.attempts = new SendAttempts(core, this.missions, watch)
    this.reconciliation = new Reconciliation({ core, store, review, isInFlight: (actionId) => this.inFlight.has(actionId) })
    this.standings = new StandingChecks(core, store)
    this.results = new PostResults(core, store)
    this.ownSchedule = new OwnSchedule({
      core,
      store,
      gate,
      review,
      locks: this.locks,
      byConnector: (grant) => this.missions.executorFor(grant, true) === 'connector',
      markVerified: (channelId, standalone, reference) => markVerified(core, channelId, standalone, reference)
    })
    this.duePublications = new DuePublications({
      core,
      store,
      review,
      keptByPlatform: (opportunityId) => this.ownSchedule.kept(opportunityId) !== null,
      send: (opportunityId) => this.send(opportunityId, { automatic: true })
    })
  }

  readPostNumbers(stop?: () => boolean): Promise<number> {
    return this.results.readDue(stop)
  }

  postResults(channelId: Id): PostResultsView {
    return this.results.view(channelId)
  }

  /** The owner hides the comment an item answers from other readers, or shows it again: one request, under the account's lock. */
  setCommentHidden(opportunityId: Id, hidden: boolean): Promise<void> {
    const channel = this.store.requireChannel(this.store.requireOpportunity(opportunityId).channelId)
    return this.locks.run(channel.accountId, () => setCommentHidden(this.core, this.store, opportunityId, hidden))
  }

  readPostResultsNow(channelId: Id): Promise<PostResultsView> {
    return this.results.readNow(channelId)
  }

  /** Looks again at the confirmed posts that are due: a site may have removed one since it was published (see standing.ts). */
  checkStandings(stop?: () => boolean): Promise<StandingChange[]> {
    return this.standings.checkDue(stop)
  }

  // ───────────── sending ─────────────

  async send(opportunityId: Id, options: SendOptions = {}): Promise<SendAction> {
    const opp = this.store.requireOpportunity(opportunityId)
    const channel = this.store.requireChannel(opp.channelId)
    return this.locks.run(channel.accountId, () => this.sendLocked(opportunityId, options.automatic ?? false))
  }

  private async sendLocked(opportunityId: Id, automatic: boolean): Promise<SendAction> {
    // A post its platform holds for a time is taken back before this application sends it (DEC-077): never both.
    await this.ownSchedule.release(opportunityId)
    const decision = await this.gate.authorize({ opportunityId, automatic })
    if (!decision.allowed) {
      this.applyBlock(opportunityId, decision)
      throw new SendBlockedError(decision)
    }
    // Who carries it out is decided before the attempt is written, so the audit row says how it was published.
    const executor = this.missions.executorFor(decision, automatic)
    try {
      const action = this.reserve(decision, executor === 'ai_browser' ? `${decision.authorizationBasis}; ${AI_BROWSER_BASIS}` : decision.authorizationBasis)
      this.lastHold.delete(opportunityId)
      return await this.attempt(decision, action, executor, automatic)
    } finally {
      // The ticket is single-purpose: it must not outlive the attempt, whatever happened.
      this.core.tickets.revoke(decision.ticket)
    }
  }

  /** Writes the attempt as 'sending' and marks the opportunity, atomically, before anything leaves the machine. */
  private reserve(grant: GateGrant, authorizationBasis: string): SendAction {
    const oppId = grant.opportunity.id
    return this.core.db.transaction(() => {
      if (this.store.openAction(oppId)) throw new SendBlockedError({ allowed: false, effect: 'hold', code: 'in_flight', reasons: ['A send for this item is already in progress or finished.'] })
      try {
        this.core.db
          .prepare(
            `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, completed_at, result_url, result_external_id, authorization_basis, knowledge_version_id, error)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'sending', ?, NULL, NULL, NULL, ?, ?, NULL)`
          )
          .run(grant.actionId, oppId, grant.draft.id, grant.approval.id, grant.contentHash, grant.account.id, grant.request.destination, this.store.now(), authorizationBasis, grant.draft.knowledgeVersionId)
      } catch (error) {
        if (isUniqueViolation(error)) throw new SendBlockedError({ allowed: false, effect: 'hold', code: 'in_flight', reasons: ['A send for this item is already in progress or finished.'] })
        throw error
      }
      this.store.updateOpportunity(oppId, { state: 'sending', reason: '' })
      return this.core.repos.action(grant.actionId)
    })()
  }

  private async attempt(grant: GateGrant, action: SendAction, executor: Executor, automatic: boolean): Promise<SendAction> {
    this.inFlight.add(action.id)
    this.store.notify()
    let settled = action
    try {
      await this.core.runs.track('send', { channelId: grant.channel.id, productId: grant.opportunity.productId }, async () => {
        const outcome = await this.attempts.publish(grant, action, executor, automatic)
        const problem = await this.attempts.loginProblem(grant, outcome)
        settled = this.settle(grant, outcome, problem)
        return { status: outcome.kind === 'confirmed' ? ('ok' as const) : ('failed' as const), summary: describeOutcome(grant, outcome) }
      })
    } finally {
      this.inFlight.delete(action.id)
      this.store.notify()
    }
    return settled
  }

  /** Writes what the attempt came to, on the send and on the item together, then tells whoever depends on it. */
  private settle(grant: GateGrant, outcome: AttemptOutcome, problem: LoginProblem | null): SendAction {
    const now = this.store.now()
    this.core.db.transaction(() => {
      if (outcome.kind === 'confirmed') this.recordConfirmed(grant, outcome, now)
      else if (outcome.kind === 'failed') this.recordFailed(grant, outcome, problem, now)
      else this.recordUnknown(grant, outcome)
    })()
    if (outcome.kind === 'confirmed') markVerified(this.core, grant.channel.id, grant.opportunity.kind === 'standalone', outcome.url || outcome.externalId)
    if (problem) this.watch.suspendAfterFailedSend(grant.channel, problem)
    const level = outcome.kind === 'confirmed' ? 'info' : 'warn'
    this.core.log.log(level, 'send', describeOutcome(grant, outcome), grant.channel.id)
    return this.core.repos.action(grant.actionId)
  }

  private recordConfirmed(grant: GateGrant, outcome: ConfirmedOutcome, now: string): void {
    this.core.db
      .prepare("UPDATE send_actions SET state = 'confirmed', completed_at = ?, result_url = ?, result_external_id = ?, error = NULL WHERE id = ?")
      .run(now, outcome.url || null, outcome.externalId || null, grant.actionId)
    this.keepPlace(grant.actionId, outcome.location)
    this.store.updateOpportunity(grant.opportunity.id, { state: 'confirmed', reason: '' })
  }

  private recordFailed(grant: GateGrant, outcome: FailedOutcome, problem: LoginProblem | null, now: string): void {
    const oppId = grant.opportunity.id
    const shown = shownToOwner(outcome)
    this.core.db.prepare("UPDATE send_actions SET state = 'failed', completed_at = ?, error = ? WHERE id = ?").run(now, shown, grant.actionId)
    if (problem) {
      // Nothing was submitted and the content is unchanged, so the approval stays; the account is what needs the owner.
      const what = problem === 'captcha' ? 'is waiting for a CAPTCHA' : 'is signed out'
      this.store.updateOpportunity(oppId, { state: 'ready', reason: `Sending is paused: account "${grant.account.label}" ${what}. Fix it, then press Send.` })
    } else if (outcome.hold) {
      // Nothing was submitted and the content is unchanged: the approval stays, the owner may press Send again.
      this.store.updateOpportunity(oppId, { state: 'ready', reason: `Not sent: ${shown} The approval is kept; press Send to try again.` })
    } else {
      this.review.returnToReview(oppId, `Sending failed: ${shown} Review it before trying again.`, { settlingAttempt: true })
    }
  }

  private recordUnknown(grant: GateGrant, outcome: UnknownOutcome): void {
    const shown = shownToOwner(outcome)
    this.core.db.prepare("UPDATE send_actions SET state = 'unknown', completed_at = NULL, error = ? WHERE id = ?").run(shown, grant.actionId)
    this.keepPlace(grant.actionId, outcome.location)
    this.store.updateOpportunity(grant.opportunity.id, { state: 'unknown_result', reason: `${shown} No new attempt is possible until this is reconciled with the platform.` })
  }

  /** What became of the place of a send that may be out (REQ-003): kept on the send, so its result shows it. Nothing when no place applied. */
  private keepPlace(actionId: string, location: LocationOutcome | undefined): void {
    if (!location) return
    this.core.db
      .prepare('UPDATE send_actions SET location_state = ?, location_place = ?, location_note = ? WHERE id = ?')
      .run(location.attached ? 'attached' : 'not_attached', location.place, location.attached ? null : location.reason, actionId)
  }

  /** Applies what a blocked gate decision means for the item. 'hold' leaves it untouched. */
  private applyBlock(opportunityId: Id, decision: GateBlock): void {
    const reason = decision.reasons.join(' ')
    const opp = this.store.requireOpportunity(opportunityId)
    if (decision.effect === 'hold') {
      if (this.lastHold.get(opportunityId) !== decision.code) {
        this.lastHold.set(opportunityId, decision.code)
        this.core.log.info('send', `Send not allowed (${decision.code}): ${reason}`, opp.channelId)
      }
      return
    }
    if (SEND_LOCKED_STATES.includes(opp.state)) return
    if (decision.effect === 'review') {
      if (decision.thread) this.refreshThread(opp.channelId, decision.thread)
      this.review.returnToReview(opportunityId, reason)
    } else {
      this.core.db.transaction(() => {
        this.store.invalidateApprovals(opportunityId, reason)
        this.store.updateOpportunity(opportunityId, { state: 'cancelled', reason })
      })()
    }
    this.core.log.warn('send', `Send stopped (${decision.code}): ${reason}`, opp.channelId)
    this.store.notify()
  }

  /** The thread changed since the draft: store the new text so the owner reviews the reply against it. */
  private refreshThread(channelId: Id, thread: NonNullable<GateBlock['thread']>): void {
    try {
      const channel = this.store.requireChannel(channelId)
      this.ingestor.refreshThread(channel, this.core.repos.account(channel.accountId), thread)
    } catch (error) {
      this.core.log.warn('send', `Could not store the changed thread: ${errorMessage(error)}`, channelId)
    }
  }

  // ───────────── reconciliation ─────────────

  reconcile(opportunityId: Id): Promise<SendAction | null> {
    return this.reconciliation.reconcile(opportunityId)
  }

  reconcileAllUnknown(): Promise<number> {
    return this.reconciliation.reconcileAllUnknown()
  }

  // ───────────── the owner settles an unknown result ─────────────

  /**
   * The owner looked at the platform themselves. Without this an unreachable platform check (login expired, site
   * down) would lock the item forever. 'published' records the send as confirmed by the owner; 'not_published'
   * closes the attempt as failed and returns the item to review: a new attempt needs a fresh approval.
   */
  async resolveUnknown(opportunityId: Id, outcome: OwnerVerdict, url?: string): Promise<SendAction> {
    const opp = this.store.requireOpportunity(opportunityId)
    const channel = this.store.requireChannel(opp.channelId)
    const link = url?.trim() || null
    if (outcome !== 'published' && outcome !== 'not_published') throw new ApiError('invalid_input', 'The outcome must be "published" or "not_published".')
    if (link && !isHttpUrl(link)) throw new ApiError('invalid_input', 'The link must be a full http(s) address.')

    return this.locks.run(channel.accountId, async () => this.reconciliation.settleByOwner(opp, outcome, link))
  }

  // ───────────── scheduled standalone publications ─────────────

  /**
   * The posts a platform publishes at their time by itself (DEC-077): what it holds is looked at (published ones are recorded, changed ones are
   * taken back), then the approved posts far enough ahead are handed over. The look runs with automation paused too: the pause takes them back.
   */
  async keepOwnSchedules(): Promise<number> {
    await this.ownSchedule.look()
    return this.ownSchedule.handOver()
  }

  /** What the schedule is waiting for: the planned times of the approved items that will go out by themselves, and whether something is being sent now (DEC-054). */
  awaited(): { dueTimes: string[]; sending: boolean } {
    const dueTimes = (this.core.db.prepare("SELECT scheduled_at AS at FROM opportunities WHERE state = 'ready' AND scheduled_at IS NOT NULL ORDER BY scheduled_at").all() as { at: string }[]).map((row) => row.at)
    const sending = (this.core.db.prepare("SELECT COUNT(*) AS n FROM opportunities WHERE state = 'sending'").get() as { n: number }).n > 0
    return { dueTimes, sending }
  }

  /** Sends, without a click, the approved posts and replies whose planned time has come (see due-publications.ts for what is let through). */
  sendDuePublications(): Promise<number> {
    return this.duePublications.sendAll()
  }
}
