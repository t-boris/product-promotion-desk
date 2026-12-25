// The one call of an attempt that may publish: the connector's, or one mission of the AI in the account's browser. It is made only by
// `SendingFlow`, after the gate authorized the send and the attempt was written as 'sending'. The connector takes browser control itself, so
// nothing here holds control around its call.

import type { SendAction } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, TicketError, type Connector, type ConnectorContext, type PublishOutcome } from '../ports'
import type { GateGrant } from './gate'
import { isLoginError, type LoginWatch } from './login-watch'
import type { Executor, MissionPublisher, MissionResult } from './mission-publisher'
import { PLACE_LOST, PostPlaces } from './post-places'
import { placeOf, readOutcome, type AttemptOutcome } from './send-outcome'
import { errorMessage } from './util'

export type LoginProblem = 'login' | 'captcha'

interface ConnectorPair {
  connector: Connector
  ctx: ConnectorContext
}

export class SendAttempts {
  private readonly places: PostPlaces

  constructor(
    private readonly core: Core,
    private readonly missions: MissionPublisher,
    private readonly watch: LoginWatch
  ) {
    this.places = new PostPlaces(core)
  }

  /** The single connector call (or the single AI browser mission). Never throws: every way it can end is mapped to confirmed, failed or unknown. */
  async publish(grant: GateGrant, action: SendAction, executor: Executor, automatic: boolean): Promise<AttemptOutcome> {
    let pair
    try {
      pair = this.core.connectorContext(grant.channel.id)
    } catch (error) {
      return { kind: 'failed', error: errorMessage(error) } // nothing was submitted
    }
    if (executor === 'ai_browser') return this.publishWithAi(pair, grant, action, automatic)
    return this.publishWithConnector(pair, grant)
  }

  private async publishWithConnector(pair: ConnectorPair, grant: GateGrant): Promise<AttemptOutcome> {
    // Through a platform's API the place goes as the id of its Facebook place (DEC-004), found now when it is not known yet; never stops the send (DEC-001).
    // A connector that works in a browser page is given the name only, and says what it did with it (nothing, so far: the send is marked).
    const request = grant.request.location && pair.connector.api ? { ...grant.request, location: await this.places.complete(grant.request.location, grant.channel.id) } : grant.request
    try {
      const outcome: PublishOutcome = await pair.connector.publish(pair.ctx, grant.ticket, request)
      return readOutcome(outcome, request.location ?? null)
    } catch (error) {
      // A rejected ticket stops the connector before any write action: definitely not sent.
      if (error instanceof TicketError) return { kind: 'failed', error: `The send authorization was rejected: ${error.message}` }
      // Anything else may have happened after the content was submitted (including losing the browser to the user).
      const takeover = error instanceof TakeoverError ? ' You took control of the browser during the send.' : ''
      return {
        kind: 'unknown',
        error: `The connector stopped with an error, so it is not known whether the content was published: ${errorMessage(error)}.${takeover}`,
        loginLike: isLoginError(error),
        // A connector of a page in a browser puts no place on; one of an API may have sent it, and nobody can say (DEC-001: marked, never hidden).
        ...placeOf(pair.connector.api ? { attached: false, reason: PLACE_LOST } : undefined, request.location ?? null)
      }
    }
  }

  /**
   * One mission of the AI in the account's browser instead of the connector's call. The ticket `authorize` gave is for the connector's one
   * call and is revoked here, unused: the mission asks the gate for its own single-use ticket at the moment it submits. What the page shows
   * afterwards is read by the application (`findPublished`); the AI's report never confirms anything.
   */
  private async publishWithAi(pair: ConnectorPair, grant: GateGrant, action: SendAction, automatic: boolean): Promise<AttemptOutcome> {
    this.core.tickets.revoke(grant.ticket)
    let result: MissionResult
    try {
      result = await this.missions.publish(pair, grant, action.attemptedAt, automatic)
    } catch (error) {
      // Not even the mission's own bookkeeping may leave the result open to a guess: it may have been published.
      return { kind: 'unknown', error: `The AI browser stopped with an error, so it is not known whether the content was published: ${errorMessage(error)}` }
    }
    switch (result.status) {
      case 'confirmed':
        return readOutcome({ status: 'confirmed', url: result.url, externalId: result.externalId, ...(result.location ? { location: result.location } : {}) }, grant.request.location ?? null)
      case 'failed':
        return { kind: 'failed', error: result.error, note: result.note, loginLike: result.auth !== undefined }
      case 'unknown':
        return { kind: 'unknown', error: result.error, note: result.note, ...placeOf(result.location, grant.request.location ?? null) }
      case 'not_started':
        return { kind: 'failed', error: result.error, hold: true }
    }
  }

  /**
   * A send that failed like "not signed in" must not go back to review every tick: the session is checked and, if
   * it really is gone, the account is suspended so nothing is tried until the owner signs in. A check that says the
   * account is fine means the failure was something else.
   */
  async loginProblem(grant: GateGrant, outcome: AttemptOutcome): Promise<LoginProblem | null> {
    if (outcome.kind === 'confirmed' || !outcome.loginLike) return null
    let verdict
    try {
      const { connector, ctx } = this.core.connectorContext(grant.channel.id)
      verdict = await this.watch.diagnose(connector, ctx)
    } catch (error) {
      this.core.log.warn('send', `Could not check the login after a failed send: ${errorMessage(error)}`, grant.channel.id)
      return null
    }
    if (verdict === 'login' || verdict === 'captcha') return verdict
    // The connector itself said "not signed in" but the check could not run: believe the connector.
    if (verdict === 'unchecked') return /captcha/i.test(outcome.error) ? 'captcha' : 'login'
    return null
  }
}
