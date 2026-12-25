// The repair of the site's address on versions written before 0.129.1, run at start.

import type { Id, PostMaster } from '../../shared/types'
import type { Core } from '../core'
import { toJson } from '../db/database'
import type { GroupLinks } from './post-group-links'
import type { ReviewFlow } from './review'
import type { FlowStore } from './store'
import { errorMessage } from './util'

interface GroupRow {
  id: string
  product_id: string
  master_json: string
}

/**
 * Before 0.129.1 the form gave every version of a picture post the site's address tagged for the first channel ticked, and a picture post has no field
 * to change it. One object is one run: the addresses of a product are worked out once in it.
 */
export class SiteLinkRepair {
  private readonly known = new Map<Id, Set<string>>()

  constructor(
    private readonly core: Core,
    private readonly store: FlowStore,
    private readonly review: Pick<ReviewFlow, 'saveDraft'>,
    private readonly links: GroupLinks
  ) {}

  /** How many versions were given their own link. */
  async run(): Promise<number> {
    // The groups' shared link first: a master that holds one channel's address would call every other version changed by hand, and "Also post to…" would copy it.
    this.clearSharedChannelLinks()
    // Versions nobody approved yet (being written, or waiting for the approval); an approved one is never changed under the owner.
    const rows = this.core.db
      .prepare("SELECT id FROM opportunities WHERE group_id IS NOT NULL AND kind = 'standalone' AND state IN ('draft', 'awaiting_approval')")
      .all() as { id: string }[]
    let fixed = 0
    for (const { id } of rows) {
      try {
        if (await this.giveOwnLink(id)) fixed += 1
      } catch (error) {
        // One version that cannot be saved (its picture is gone, it changed meanwhile) does not stop the others; it is tried again at the next start.
        this.core.log.warn('pipeline', `A post version could not be given its own site link: ${errorMessage(error)}`)
      }
    }
    return fixed
  }

  private clearSharedChannelLinks(): void {
    const groups = this.core.db
      .prepare("SELECT g.id, g.product_id, g.master_json FROM post_groups g JOIN products p ON p.id = g.product_id WHERE json_extract(g.master_json, '$.link') IS NOT NULL")
      .all() as GroupRow[]
    for (const row of groups) {
      try {
        this.clearSharedLink(row)
      } catch (error) {
        this.core.log.warn('pipeline', `A post's shared link could not be cleared: ${errorMessage(error)}`)
      }
    }
  }

  /** A shared link the owner wrote stays; only an address tagged for one channel is taken off the master. */
  private clearSharedLink(row: GroupRow): void {
    const master = JSON.parse(row.master_json) as PostMaster
    if (!master.link || !this.tagged(row.product_id).has(master.link)) return
    this.core.db.prepare('UPDATE post_groups SET master_json = ? WHERE id = ?').run(toJson({ ...master, link: null }), row.id)
  }

  /** Whether the version carried another channel's address and has its own now. */
  private async giveOwnLink(id: Id): Promise<boolean> {
    const opp = this.store.requireOpportunity(id)
    const draft = this.core.repos.latestDraft(id)
    if (!draft || draft.link === null || this.core.repos.activeApproval(draft.id) || !this.tagged(opp.productId).has(draft.link)) return false
    const own = this.links.ofChannel(opp.productId, this.store.requireChannel(opp.channelId))
    if (own === null || own === draft.link) return false
    await this.review.saveDraft(id, { title: draft.title, text: draft.text, link: own, attachments: draft.attachments, markup: draft.markup }, { author: draft.author, expectDraftId: draft.id })
    // The line that says what last happened to it (a send that failed) still holds: only the address changed.
    if (opp.reason) this.store.updateOpportunity(id, { reason: opp.reason })
    this.core.log.info('pipeline', `Post version ${id} was given its own channel's site link in place of another channel's`)
    return true
  }

  private tagged(productId: Id): Set<string> {
    const kept = this.known.get(productId)
    if (kept) return kept
    const links = this.links.tagged(productId)
    this.known.set(productId, links)
    return links
  }
}
