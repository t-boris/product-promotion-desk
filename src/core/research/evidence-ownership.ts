// What the application already knows about an address before it becomes a record: whether it is a message of the product itself, whether its
// original was seen removed, and which story of the study a message belongs to.

import type { Channel, Id } from '../../shared/types'
import type { Core } from '../core'
import { FlowStore } from '../pipeline/store'
import { normalizeIdentity } from '../pipeline/util'
import { canonicalAddress } from './intake'

interface StoredMessage { url: string; author: string; externalId: string; channelId: Id }

const holdsAddress = (rows: readonly { url: string }[], address: string): boolean => rows.some((row) => canonicalAddress(row.url) === address)

/** The names under which the product itself writes on the platform of the channel. */
export function ownIdentities(store: FlowStore, productId: Id, channel: Channel): string[] {
  return store.productAccounts(productId, channel.accountId).filter((account) => account.platform === channel.platform)
    .map((account) => normalizeIdentity(account.identity)).filter(Boolean)
}

function sentByProduct(core: Core, productId: Id, address: string): boolean {
  const confirmed = core.db.prepare(`SELECT a.result_url AS url FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
      WHERE o.product_id = ? AND a.state = 'confirmed' AND a.result_url IS NOT NULL`).all(productId) as { url: string }[]
  return holdsAddress(confirmed, address)
}

/** A comment is marked as our own when it is read; the mark is believed only while an account or a sending of the product stands behind it. */
function ownComment(core: Core, productId: Id, address: string): boolean {
  const comments = core.db.prepare(`SELECT m.url, m.author, m.external_id AS externalId, m.channel_id AS channelId
      FROM comments m JOIN channels c ON c.id = m.channel_id WHERE c.product_id = ? AND m.is_own = 1`).all(productId) as StoredMessage[]
  return comments.filter((item) => canonicalAddress(item.url) === address).some((comment) => {
    const channel = core.repos.channel(comment.channelId)
    const store = new FlowStore(core)
    return ownIdentities(store, productId, channel).includes(normalizeIdentity(comment.author)) ||
      store.confirmedExternalIds(channel.accountId).has(comment.externalId) || store.productConfirmedExternalIds(channel).has(comment.externalId)
  })
}

function ownPost(core: Core, productId: Id, address: string): boolean {
  const posts = core.db.prepare(`SELECT d.url, d.author, d.external_id AS externalId, d.channel_id AS channelId
      FROM discussions d JOIN channels c ON c.id = d.channel_id WHERE c.product_id = ?`).all(productId) as StoredMessage[]
  return posts.filter((item) => canonicalAddress(item.url) === address).some((post) => {
    const channel = core.repos.channel(post.channelId)
    const store = new FlowStore(core)
    return ownIdentities(store, productId, channel).includes(normalizeIdentity(post.author)) || store.productConfirmedExternalIds(channel).has(post.externalId)
  })
}

/** A message or a whole thread that research itself recognised as the product's own. */
function ownInResearch(core: Core, productId: Id, address: string): boolean {
  const messages = core.db.prepare(`SELECT m.url FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id
      WHERE s.product_id = ? AND m.is_own = 1`).all(productId) as { url: string }[]
  if (holdsAddress(messages, address)) return true
  const threads = core.db.prepare(`SELECT l.url FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id
      WHERE s.product_id = ? AND l.original_is_own = 1`).all(productId) as { url: string }[]
  return holdsAddress(threads, address)
}

export function knownOwn(core: Core, productId: Id, address: string): boolean {
  if (core.db.prepare("SELECT 1 FROM research_source_observations WHERE product_id = ? AND address = ? AND kind = 'own'").get(productId, address)) return true
  return sentByProduct(core, productId, address) || ownComment(core, productId, address) || ownPost(core, productId, address) || ownInResearch(core, productId, address)
}

export function knownRemoved(core: Core, productId: Id, address: string): boolean {
  const root = address.split('/_/')[0]
  if (core.db.prepare("SELECT 1 FROM research_source_observations WHERE product_id = ? AND address IN (?, ?) AND kind = 'removed'").get(productId, address, root)) return true
  const messages = core.db.prepare(`SELECT m.url FROM research_thread_messages m JOIN research_studies s ON s.id = m.study_id
      WHERE s.product_id = ? AND m.state = 'deleted'`).all(productId) as { url: string }[]
  if (holdsAddress(messages, address)) return true
  const threads = core.db.prepare(`SELECT l.url FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id
      WHERE s.product_id = ? AND l.thread_state = 'removed'`).all(productId) as { url: string }[]
  return threads.some((thread) => {
    const root = canonicalAddress(thread.url)
    return root !== null && (root === address || address.startsWith(`${root}/_/`))
  })
}

/** The story a message of a linked thread was grouped into. */
export function messageAlias(core: Core, studyId: Id, address: string): Id | undefined {
  const rows = core.db.prepare(`SELECT url, evidence_id AS evidenceId FROM research_thread_messages
      WHERE study_id = ? AND is_own = 0 AND evidence_id IS NOT NULL ORDER BY first_seen_at, id`).all(studyId) as { url: string; evidenceId: Id }[]
  return rows.find((m) => canonicalAddress(m.url) === address)?.evidenceId
}
