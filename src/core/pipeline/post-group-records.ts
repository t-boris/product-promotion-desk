// The groups as they are stored (DEC-032): the wrapper with its master, and the versions that belong to it, each an ordinary standalone post.

import { ApiError } from '../../shared/api'
import { hasTopicField } from '../../shared/topic-tag'
import type { Channel, Id, Opportunity, PostGroup, PostMaster } from '../../shared/types'
import type { Core } from '../core'
import { newId, toJson } from '../db/database'
import type { FlowStore } from './store'

/**
 * Where the master came from, copied into every version made from it: a post the AI proposed from approved facts keeps the facts it stands on,
 * so a fact that is withdrawn later returns every copy of it to review, not only the first.
 */
export interface Provenance {
  knowledgeVersionId: Id | null
  usedClaimLineageIds: Id[]
  rationale: string
  author: 'ai' | 'user'
}

export const OWN_WORDS: Provenance = { knowledgeVersionId: null, usedClaimLineageIds: [], rationale: '', author: 'user' }

export type StoredGroup = PostGroup & { provenance: Provenance }

export class GroupRecords {
  constructor(
    private readonly core: Core,
    private readonly store: FlowStore
  ) {}

  require(id: Id): StoredGroup {
    const row = this.core.db.prepare('SELECT id, product_id, master_json, created_at FROM post_groups WHERE id = ?').get(id) as
      | { id: string; product_id: string; master_json: string; created_at: string }
      | undefined
    if (!row) throw new ApiError('not_found', 'This post for several channels does not exist.')
    const { provenance, ...master } = JSON.parse(row.master_json) as PostMaster & { provenance?: Provenance }
    return { id: row.id, productId: row.product_id, master, createdAt: row.created_at, provenance: provenance ?? OWN_WORDS }
  }

  insert(productId: Id, master: PostMaster, provenance: Provenance): StoredGroup {
    const id = newId()
    const createdAt = this.store.now()
    this.core.db.prepare('INSERT INTO post_groups (id, product_id, master_json, created_at) VALUES (?, ?, ?, ?)').run(id, productId, toJson({ ...master, provenance }), createdAt)
    return { id, productId, master, createdAt, provenance }
  }

  /** A version is an ordinary standalone post of one channel, written from the master and standing on the same facts. */
  addVersion(group: StoredGroup, channel: Channel, topicTag: string | null = null): void {
    const opp = this.store.createStandalone(channel, 'draft', 'Written by you, for several channels', group.id)
    // A group's master holds no choice of a Reel: that is chosen on the version of a channel that takes one.
    this.store.insertDraft(opp.id, topicTag && hasTopicField(channel.platform) ? { ...group.master, topicTag } : group.master, group.provenance)
  }

  /** The versions in the order they were made (the order the owner chose the channels in). */
  liveVersions(groupId: Id): Opportunity[] {
    const rows = this.core.db.prepare("SELECT id FROM opportunities WHERE group_id = ? AND state <> 'cancelled' ORDER BY rowid").all(groupId) as { id: string }[]
    return rows.map((r) => this.store.requireOpportunity(r.id))
  }
}
