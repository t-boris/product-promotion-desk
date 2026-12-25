// Handing an approved post with a time to its platform, which publishes it at that time by itself (DEC-077). What happens to the post after that is
// looked after by `OwnSchedule`.

import { platformLabel } from '../../shared/post-format'
import type { Channel, Id } from '../../shared/types'
import type { Core } from '../core'
import type { Connector, ConnectorContext, PublishOutcome, PublishRequest } from '../ports'
import type { GateGrant, SendGate } from './gate'
import { keptNote, type Kept, type KeptPosts } from './kept-posts'
import { PLACE_LOST, PostPlaces } from './post-places'
import type { FlowStore } from './store'
import { errorMessage, type KeyedMutex } from './util'

/** A post is handed over only when its time is at least this much further than the platform's own minimum: the hand-over itself takes time. */
export const HAND_OVER_MARGIN_MS = 5 * 60_000
/** A platform that refused to take a post is not asked again about it for this long; the post goes out at its time from this application. */
const ASK_AGAIN_MS = 60 * 60_000
/** A post the gate does not let through now (a limit at its time, an account in trouble) is tried again after this long. */
const GATE_AGAIN_MS = 10 * 60_000

export interface HandOverDeps {
  core: Core
  store: FlowStore
  gate: SendGate
  /** The sending flow's lock: one account does one thing at a time. */
  locks: KeyedMutex
  /** Whether the connector itself would carry this send (not the AI browser). */
  byConnector(grant: GateGrant): boolean
}

export class PostHandOver {
  /** When a post may be offered to its platform again, by item. */
  private readonly askAgainAt = new Map<Id, number>()

  constructor(
    private readonly deps: HandOverDeps,
    private readonly posts: KeptPosts
  ) {}

  /**
   * Hands to their platforms the approved posts whose time is far enough ahead. Each passes the gate as a send would, with the limits counted
   * at the post's own time. A post the platform does not take stays with this application and goes out at its time as any other.
   */
  async run(): Promise<number> {
    const { core, store } = this.deps
    if (core.settings.getRaw('automation.paused', false)) return 0
    const nowMs = core.clock.now().getTime()
    const rows = core.db
      .prepare(
        `SELECT o.id, o.channel_id AS channel, o.scheduled_at AS at FROM opportunities o
          WHERE o.state = 'ready' AND o.kind = 'standalone' AND o.scheduled_at IS NOT NULL AND o.scheduled_at > ?
            AND NOT EXISTS (SELECT 1 FROM platform_schedules p WHERE p.opportunity_id = o.id)
          ORDER BY o.scheduled_at, o.rowid`
      )
      .all(store.now()) as { id: string; channel: string; at: string }[]
    let handed = 0
    for (const row of rows) {
      const channel = store.requireChannel(row.channel)
      if (!this.platformKeeps(channel, Date.parse(row.at) - nowMs)) continue
      if (nowMs < (this.askAgainAt.get(row.id) ?? 0)) continue
      try {
        if (await this.deps.locks.run(channel.accountId, () => this.handOne(row.id, row.at))) handed++
      } catch (error) {
        core.log.error('send', `Handing a scheduled post to its platform failed: ${errorMessage(error)}`, row.channel)
      }
    }
    return handed
  }

  /** Whether the platform of the channel keeps a post for a time that far ahead. Asked of the connector itself, without opening anything: most channels have no schedule of their own. */
  private platformKeeps(channel: Channel, ahead: number): boolean {
    const window = channel.connectorId ? this.deps.core.connectors.get(channel.connectorId)?.ownSchedule : undefined
    if (!window) return false
    return !(ahead < window.minAheadMs + HAND_OVER_MARGIN_MS || ahead > window.maxAheadMs)
  }

  private async handOne(opportunityId: Id, at: string): Promise<boolean> {
    const { core, gate } = this.deps
    if (this.posts.get(opportunityId)) return false
    const decision = await gate.authorize({ opportunityId, automatic: true, publishAt: at })
    // Whatever stops it now is the due send's to say at the post's time; nothing is changed here.
    if (!decision.allowed) {
      this.askAgainAt.set(opportunityId, core.clock.now().getTime() + GATE_AGAIN_MS)
      return false
    }
    try {
      return await this.give(decision, opportunityId, at)
    } finally {
      core.tickets.revoke(decision.ticket)
    }
  }

  /** Gives the platform a post the gate let through. True when the platform has it. */
  private async give(grant: GateGrant, opportunityId: Id, at: string): Promise<boolean> {
    const { core } = this.deps
    // The item may have moved while the gate looked: the time handed over is the time it has now.
    if (grant.opportunity.scheduledAt !== at || !this.deps.byConnector(grant)) return false
    const pair = core.connectorContext(grant.channel.id)
    if (!pair.connector.ownSchedule) return false
    const asked: PublishRequest = { ...grant.request, publishAt: at }
    // A post the platform is not given to keep goes out from this application at its time: it is not asked about again.
    if (pair.connector.ownSchedule.takes?.(asked) === false) {
      this.askAgainAt.set(opportunityId, Date.parse(at))
      return false
    }
    // The place goes with the post the platform keeps, as the id of its Facebook place (DEC-004), found now when it is not known yet.
    const place = asked.location && pair.connector.api ? await new PostPlaces(core).complete(asked.location, grant.channel.id) : null
    const request: PublishRequest = place ? { ...asked, location: place } : asked
    // Written before anything leaves the machine: from here on no send of this item can start without asking the platform first.
    this.posts.add(grant, request, at)
    const outcome = await this.publish(pair, grant, opportunityId, request)
    return this.settle(grant, opportunityId, at, outcome)
  }

  /** The hand-over itself. An error of the connector is an unknown outcome: the platform may have the post. */
  private async publish(pair: { connector: Connector; ctx: ConnectorContext }, grant: GateGrant, opportunityId: Id, request: PublishRequest): Promise<PublishOutcome> {
    let outcome: PublishOutcome
    let threw = false
    try {
      outcome = await pair.connector.publish(pair.ctx, grant.ticket, request)
    } catch (error) {
      threw = true
      outcome = { status: 'unknown', error: errorMessage(error) }
    }
    // What became of the place is known at the hand-over: kept with the request, and written on the send when the platform has published the post.
    if (request.location && outcome.status !== 'failed') {
      const reason = threw ? PLACE_LOST : 'this way of publishing puts no place on a post.'
      this.posts.setPlaced(opportunityId, request, outcome.location ?? { attached: false, place: request.location.name, reason })
    }
    return outcome
  }

  /** Acts on the platform's answer. True when the platform has the post: to publish at its time, or published already. */
  private settle(grant: GateGrant, opportunityId: Id, at: string, outcome: PublishOutcome): boolean {
    const { core, store } = this.deps
    const label = platformLabel(grant.channel.platform)
    if (outcome.status === 'scheduled' && outcome.externalId) {
      this.posts.setExternalId(opportunityId, outcome.externalId)
      store.updateOpportunity(opportunityId, { reason: keptNote(grant.channel.platform) })
      core.log.info('send', `Post handed to ${label}'s own schedule for ${at}: ${label} publishes it at that time by itself.`, grant.channel.id)
      store.notify()
      return true
    }
    if (outcome.status === 'confirmed') {
      // Asked to keep it, the platform published it: that is what happened, and it is recorded as such.
      this.posts.recordPublished(this.posts.get(opportunityId) as Kept, outcome.url, outcome.externalId)
      return true
    }
    if (outcome.status === 'failed') {
      this.posts.forget(opportunityId)
      this.askAgainAt.set(opportunityId, core.clock.now().getTime() + ASK_AGAIN_MS)
      core.log.warn('send', `${label} did not take the post on its own schedule (${outcome.error}). It goes out at its time from this application.`, grant.channel.id)
      return false
    }
    // No answer, or an answer that says nothing: the row stays without an id, and the next look asks the platform what it holds.
    const kept = this.posts.get(opportunityId)
    if (kept) this.posts.note(kept, `It is not known whether ${label} took a post on its schedule: ${outcome.status === 'unknown' ? outcome.error : 'its answer was not understood'}`)
    return false
  }
}
