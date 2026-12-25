// The posts the platforms hold for the owner (`platform_schedules`): what was handed over, what is known of it, and the record of a post that went out.
// Nothing here asks a platform: `PostHandOver` gives the posts and `OwnSchedule` looks after them.

import { platformLabel } from '../../shared/post-format'
import type { LocationOutcome } from '../../shared/post-location'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import type { PublishRequest } from '../ports'
import { newId } from '../db/database'
import type { GateGrant } from './gate'
import { SEND_LOCKED_STATES, type FlowStore } from './store'
import { errorMessage, isGone } from './util'

export const keptNote = (platform: string): string =>
  `${platformLabel(platform)} keeps this post and publishes it at its time, even with this Mac off. Change or cancel it here and it is taken back first.`

export interface Kept {
  opportunityId: Id
  channelId: Id
  accountId: Id
  draftId: Id
  approvalId: Id
  contentHash: string
  destination: string
  authorizationBasis: string
  knowledgeVersionId: Id | null
  request: PublishRequest
  externalId: string | null
  publishAt: string
  handedAt: string
  problem: string | null
}

interface Row {
  opportunity_id: string
  channel_id: string
  account_id: string
  draft_id: string
  approval_id: string
  content_hash: string
  destination: string
  authorization_basis: string
  knowledge_version_id: string | null
  request_json: string
  external_id: string | null
  publish_at: string
  handed_at: string
  problem: string | null
}

const map = (row: Row): Kept => ({
  opportunityId: row.opportunity_id,
  channelId: row.channel_id,
  accountId: row.account_id,
  draftId: row.draft_id,
  approvalId: row.approval_id,
  contentHash: row.content_hash,
  destination: row.destination,
  authorizationBasis: row.authorization_basis,
  knowledgeVersionId: row.knowledge_version_id,
  request: JSON.parse(row.request_json) as PublishRequest,
  externalId: row.external_id,
  publishAt: row.publish_at,
  handedAt: row.handed_at,
  problem: row.problem
})

export interface KeptPostsDeps {
  core: Core
  store: FlowStore
  /** A published post is the proof that the channel can publish. */
  markVerified(channelId: Id, standalone: boolean, reference: string): void
}

export class KeptPosts {
  constructor(private readonly deps: KeptPostsDeps) {}

  private get db() {
    return this.deps.core.db
  }

  /** What a platform holds for this item, if anything. */
  get(opportunityId: Id): Kept | null {
    const row = this.db.prepare('SELECT * FROM platform_schedules WHERE opportunity_id = ?').get(opportunityId) as Row | undefined
    return row ? map(row) : null
  }

  /** Writes down that the approved post is being handed over to be published at this time. */
  add(grant: GateGrant, request: PublishRequest, at: string): void {
    this.db
      .prepare(
        `INSERT INTO platform_schedules (opportunity_id, channel_id, account_id, draft_id, approval_id, content_hash, destination, authorization_basis, knowledge_version_id, request_json, external_id, publish_at, handed_at, problem)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)`
      )
      .run(grant.opportunity.id, grant.channel.id, grant.account.id, grant.draft.id, grant.approval.id, grant.contentHash, request.destination, grant.authorizationBasis, grant.draft.knowledgeVersionId, JSON.stringify(request), at, this.deps.store.now())
  }

  /** What became of the place of the post, kept with the request and written on the send when the platform has published the post. */
  setPlaced(opportunityId: Id, request: PublishRequest, placed: LocationOutcome): void {
    this.db.prepare('UPDATE platform_schedules SET request_json = ? WHERE opportunity_id = ?').run(JSON.stringify({ ...request, placed }), opportunityId)
  }

  setExternalId(opportunityId: Id, externalId: string): void {
    this.db.prepare('UPDATE platform_schedules SET external_id = ? WHERE opportunity_id = ?').run(externalId, opportunityId)
  }

  forget(opportunityId: Id): void {
    this.db.prepare('DELETE FROM platform_schedules WHERE opportunity_id = ?').run(opportunityId)
  }

  /** Keeps what went wrong with a kept post, and says it once, not at every look: in the log, and on the item where the owner reads it. */
  note(kept: Kept, problem: string): void {
    if (kept.problem === problem) return
    this.db.prepare('UPDATE platform_schedules SET problem = ? WHERE opportunity_id = ?').run(problem, kept.opportunityId)
    this.deps.core.log.error('send', problem, kept.channelId)
    try {
      if (!SEND_LOCKED_STATES.includes(this.deps.store.requireOpportunity(kept.opportunityId).state)) this.deps.store.updateOpportunity(kept.opportunityId, { reason: problem })
    } catch (error) {
      // The item itself was deleted: the log line is what is left.
      if (!isGone(error)) this.deps.core.log.warn('send', `The problem was not written on the post: ${errorMessage(error)}`, kept.channelId)
    }
    this.deps.store.notify()
  }

  label(channelId: Id): string {
    try {
      return platformLabel(this.deps.store.requireChannel(channelId).platform)
    } catch {
      return 'The platform'
    }
  }

  /** Writes the send the platform made: a confirmed attempt at the post's own time, and the item as published. */
  recordPublished(kept: Kept, url: string, externalId: string, reason = ''): void {
    const { core, store } = this.deps
    const label = this.label(kept.channelId)
    let recorded = false
    const placed = (kept.request as PublishRequest & { placed?: LocationOutcome }).placed
    try {
      core.db.transaction(() => {
        core.db
          .prepare(
            `INSERT INTO send_actions (id, opportunity_id, draft_id, approval_id, content_hash, account_id, destination, state, attempted_at, completed_at, result_url, result_external_id, authorization_basis, knowledge_version_id, error, location_state, location_place, location_note)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
          )
          .run(
            newId(),
            kept.opportunityId,
            kept.draftId,
            kept.approvalId,
            kept.contentHash,
            kept.accountId,
            kept.destination,
            kept.publishAt,
            store.now(),
            url || null,
            externalId || null,
            `${kept.authorizationBasis}; published by ${label} at the time it was given`,
            kept.knowledgeVersionId,
            placed ? (placed.attached ? 'attached' : 'not_attached') : null,
            placed?.place ?? null,
            placed && !placed.attached ? placed.reason : null
          )
        store.updateOpportunity(kept.opportunityId, { state: 'confirmed', reason })
        this.forget(kept.opportunityId)
      })()
      recorded = true
    } catch (error) {
      // The item was deleted here after the platform took it, or already has a send of its own: the platform published it all the same.
      this.forget(kept.opportunityId)
      core.log.error('send', `${label} published a post it kept for ${kept.publishAt}${url ? ` (${url})` : ''}, and it could not be recorded as sent: ${errorMessage(error)}`, kept.channelId)
    }
    if (recorded) {
      this.deps.markVerified(kept.channelId, true, url || externalId)
      core.log.info('send', `Post published by ${label} at its time${url ? ` (${url})` : ''}`, kept.channelId)
    }
    store.notify()
  }
}
