// The threads that belong to the studies of a product, and the answer to the generic reader of channels whether a thread is one of them.

import type { StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { tx } from '../db/database'
import { rootAddress } from './evidence-addresses'
import { addressGuard, minimizeGuarded } from './evidence-minimize'
import { canonicalAddress } from './intake'
import type { ResearchStudies } from './studies'

/** The product and the platform a channel belongs to: threads are guarded for both, not for one channel. */
interface Scope { productId: Id; platform: string }

export class EvidenceThreads {
  private readonly checking = new Set<{ channelId: Id; externalId: string; url: string }>()

  constructor(
    private readonly core: Core,
    private readonly studies: ResearchStudies
  ) {}

  registerThread(ref: StudyRef, input: { channelId: Id; externalId: string; url?: string }): void {
    const study = this.studies.require(ref)
    const channel = this.studies.requireChannel(ref, requireText(input.channelId, 'The channel'))
    const externalId = requireText(input.externalId, 'The thread')
    this.core.db.prepare('INSERT OR IGNORE INTO research_threads (study_id, channel_id, external_id, url, registered_at) VALUES (?, ?, ?, ?, ?)')
      .run(study.id, channel.id, externalId, typeof input.url === 'string' ? input.url.slice(0, 2000) : '', this.core.clock.now().toISOString())
    // Existing generic copies of a newly protected thread are reduced in place.
    minimizeGuarded(this.core, study.productId, [{ platform: channel.platform, externalId }])
    this.core.events.changed('research')
  }

  /** The generic copies of the thread behind a cited address are reduced in place. */
  protectAddress(productId: Id, address: string): void {
    minimizeGuarded(this.core, productId, [addressGuard(address)])
  }

  async checkThread<T>(ref: StudyRef, input: { channelId: Id; externalId: string; url: string }, read: () => Promise<T | null>, accept?: (verified: T) => void): Promise<T | null> {
    this.studies.requireChannel(ref, input.channelId)
    this.checking.add(input)
    try {
      const verified = await read()
      if (verified !== null) tx(this.core.db, () => {
        accept?.(verified)
        this.registerThread(ref, input)
      })
      return verified
    } finally {
      this.checking.delete(input)
    }
  }

  private scope(channelId: Id): Scope | undefined {
    return this.core.db.prepare('SELECT product_id AS productId, platform FROM channels WHERE id = ?').get(channelId) as Scope | undefined
  }

  guardsThread(channelId: Id, externalId: string): boolean {
    const scope = this.scope(channelId)
    if (!scope) return false
    const root = rootAddress(scope.platform, externalId)
    return this.isBeingChecked(scope, root) || this.isRegistered(scope, root) || this.isCited(scope, root)
  }

  /** Non-URL generic IDs match exactly; Reddit URL and fullname match their root. */
  private isBeingChecked({ productId, platform }: Scope, root: string): boolean {
    return [...this.checking].some((pending) =>
      (rootAddress(platform, pending.externalId) === root || rootAddress(platform, pending.url) === root) &&
      this.core.db.prepare('SELECT 1 FROM channels WHERE id = ? AND product_id = ? AND platform = ?').get(pending.channelId, productId, platform) !== undefined)
  }

  private isRegistered({ productId, platform }: Scope, root: string): boolean {
    const registered = this.core.db.prepare(`SELECT t.external_id AS externalId, t.url FROM research_threads t
      JOIN channels c ON c.id = t.channel_id JOIN research_studies s ON s.id = t.study_id WHERE s.product_id = ? AND c.platform = ?`)
      .all(productId, platform) as { externalId: string; url: string }[]
    return registered.some((row) => rootAddress(platform, row.externalId) === root || (row.url !== '' && rootAddress(platform, row.url) === root))
  }

  /** Whether the thread, or on Reddit a comment of it, is a source of a study. */
  private isCited({ productId, platform }: Scope, root: string): boolean {
    const address = canonicalAddress(root)
    if (!address) return false
    // A Reddit citation is never a guard for an unrelated platform.
    if (address.startsWith('https://reddit.com/') && platform !== 'reddit') return false
    const redditRoot = /^https:\/\/reddit\.com\/comments\/[a-z0-9]+$/.test(address)
    return this.core.db.prepare(`SELECT 1 FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
      WHERE s.product_id = ? AND (e.address = ? OR (? AND instr(e.address, ?) = 1))`).get(productId, address, Number(redditRoot), `${address}/_/`) !== undefined
  }

  isLinkedThread(channelId: Id, externalId: string): boolean {
    const scope = this.scope(channelId)
    if (!scope) return false
    const root = rootAddress(scope.platform, externalId)
    const links = this.core.db.prepare(`SELECT l.external_id AS externalId, l.url FROM research_linked_threads l
      JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ? AND json_extract(l.target_json, '$.platform') = ?`)
      .all(scope.productId, scope.platform) as { externalId: string; url: string }[]
    return links.some((row) => rootAddress(scope.platform, row.externalId) === root || rootAddress(scope.platform, row.url) === root)
  }
}
