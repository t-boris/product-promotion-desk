// The base of the SQL access of the discussion → draft → approval → sending flow (store.ts): one opportunity, channel, discussion or comment by its id or by the
// platform's, and the list of opportunities.

import { ApiError } from '../../shared/api'
import type { Channel, Comment, Discussion, Id, Opportunity, OpportunityKind, OpportunitySource, OpportunityState } from '../../shared/types'
import type { Core } from '../core'
import type { Db } from '../db/database'
import { mapComment, mapDiscussion, mapOpportunity } from '../repos'
import { isPostTarget, parentOf } from './reply-target'

export type Row = Record<string, unknown>
export type Bindable = string | number | null

export interface OpportunityFilter {
  channelId?: Id
  productId?: Id
  kind?: OpportunityKind
  source?: OpportunitySource
  states?: OpportunityState[]
  /**
   * Leaves out the answers the owner made from a post of the Feed (`finding_id` set). They are decided and sent in the reply window of their post, so they
   * are never a card to decide, a count of what waits, or an item of the Inbox.
   */
  withoutFeedAnswers?: boolean
  limit?: number
}

/**
 * The `column = ?` parts of an UPDATE and their values, in the order of `columns`. A value the patch leaves out (undefined) is not touched; null is written.
 */
export function changedColumns(columns: readonly (readonly [column: string, value: Bindable | undefined])[]): { sets: string[]; values: Bindable[] } {
  const sets: string[] = []
  const values: Bindable[] = []
  for (const [column, value] of columns) {
    if (value === undefined) continue
    sets.push(`${column} = ?`)
    values.push(value)
  }
  return { sets, values }
}

export class RecordStore {
  constructor(readonly core: Core) {}

  get db(): Db {
    return this.core.db
  }

  now(): string {
    return this.core.clock.now().toISOString()
  }

  /** Tells every connected UI that opportunity-related data (and the attention list built from it) changed. */
  notify(): void {
    this.core.events.changed('opportunities', 'attention')
  }

  // ───────────── lookups ─────────────

  requireOpportunity(id: Id): Opportunity {
    const row = this.db.prepare('SELECT * FROM opportunities WHERE id = ?').get(id) as Row | undefined
    if (!row) throw new ApiError('not_found', `Opportunity not found: ${id}`)
    return mapOpportunity(row)
  }

  requireChannel(id: Id): Channel {
    try {
      return this.core.repos.channel(id)
    } catch {
      throw new ApiError('not_found', `Channel not found: ${id}`)
    }
  }

  opportunityForComment(commentId: Id): Opportunity | null {
    const row = this.db.prepare('SELECT * FROM opportunities WHERE comment_id = ?').get(commentId) as Row | undefined
    return row ? mapOpportunity(row) : null
  }

  /** The one opportunity a new post has (the database keeps it to one), or null. */
  opportunityForPost(discussionId: Id): Opportunity | null {
    const row = this.db.prepare("SELECT * FROM opportunities WHERE discussion_id = ? AND source = 'new_post'").get(discussionId) as Row | undefined
    return row ? mapOpportunity(row) : null
  }

  discussion(id: Id): Discussion | null {
    const row = this.db.prepare('SELECT * FROM discussions WHERE id = ?').get(id) as Row | undefined
    return row ? mapDiscussion(row) : null
  }

  discussionByExternalId(channelId: Id, externalId: string): Discussion | null {
    const row = this.db.prepare('SELECT * FROM discussions WHERE channel_id = ? AND external_id = ?').get(channelId, externalId) as Row | undefined
    return row ? mapDiscussion(row) : null
  }

  /** The post a reply to a new post answers (it has no comment), or null for any other opportunity or a post that is no longer stored. */
  postOf(opp: Opportunity): Discussion | null {
    if (!isPostTarget(opp) || !opp.discussionId) return null
    return this.discussion(opp.discussionId)
  }

  /** The platform id the reply of `opp` is sent under: its comment's, or its post's own (a top-level comment); null when there is nothing to answer. */
  replyParentOf(opp: Opportunity): { externalId: string } | null {
    return parentOf({ comment: opp.commentId ? this.comment(opp.commentId) : null, post: this.postOf(opp) })
  }

  commentByExternalId(channelId: Id, externalId: string): Comment | null {
    const row = this.db.prepare('SELECT * FROM comments WHERE channel_id = ? AND external_id = ?').get(channelId, externalId) as Row | undefined
    return row ? mapComment(row) : null
  }

  comment(id: Id): Comment | null {
    const row = this.db.prepare('SELECT * FROM comments WHERE id = ?').get(id) as Row | undefined
    return row ? mapComment(row) : null
  }

  /** The account's own comment directly under `parentExternalId`, if one is stored. */
  ownReplyUnder(channelId: Id, parentExternalId: string): Comment | null {
    const row = this.db
      .prepare('SELECT * FROM comments WHERE channel_id = ? AND parent_external_id = ? AND is_own = 1 LIMIT 1')
      .get(channelId, parentExternalId) as Row | undefined
    return row ? mapComment(row) : null
  }

  /** Where the content of `opp` is published: the comment's current address for replies, the post's for a reply to a new post, the channel for posts. */
  resolveDestination(opp: Opportunity, channel: Channel): string {
    if (opp.kind === 'reply' && opp.commentId) {
      const comment = this.comment(opp.commentId)
      if (comment?.url) return comment.url
      return opp.destination
    }
    if (isPostTarget(opp)) return this.postOf(opp)?.url || opp.destination
    return channel.url
  }

  list(filter: OpportunityFilter = {}): Opportunity[] {
    const where: string[] = []
    const params: Bindable[] = []
    if (filter.channelId) {
      where.push('channel_id = ?')
      params.push(filter.channelId)
    }
    if (filter.productId) {
      where.push('product_id = ?')
      params.push(filter.productId)
    }
    if (filter.source) {
      where.push('source = ?')
      params.push(filter.source)
    }
    if (filter.kind) {
      where.push('kind = ?')
      params.push(filter.kind)
    }
    if (filter.states && filter.states.length > 0) {
      where.push(`state IN (${filter.states.map(() => '?').join(', ')})`)
      params.push(...filter.states)
    }
    if (filter.withoutFeedAnswers) where.push('finding_id IS NULL')
    const sql = `SELECT * FROM opportunities ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC, rowid DESC LIMIT ?`
    return (this.db.prepare(sql).all(...params, filter.limit ?? 300) as Row[]).map(mapOpportunity)
  }
}
