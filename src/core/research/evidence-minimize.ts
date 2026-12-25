// What the generic reader of channels may keep of a thread that a study guards: identities and our own words, never what strangers wrote.

import type { Channel, Id } from '../../shared/types'
import type { Core } from '../core'
import { tx } from '../db/database'
import { commentKey, findingCommentKey } from '../pipeline/people-sync'
import { FlowStore } from '../pipeline/store'
import { normalizeIdentity } from '../pipeline/util'
import { redditThreadName } from './evidence-addresses'
import { ownIdentities } from './evidence-ownership'
import { canonicalAddress } from './intake'
import { researchExcerpt } from './scrub'

/** Written by migration 428, taken by `minimizeAfterUpgrade`. */
export const MINIMIZE_REQUEST = 'research.minimize_guarded_copies'

/** A thread to be reduced; without a platform it is looked for on every channel of the product. */
export interface ThreadGuard { platform: string | null; externalId: string; url?: string }

/** One channel of the product while its copies of guarded threads are reduced. */
interface GuardedChannel {
  core: Core
  productId: Id
  channelId: Id
  /** Whether a stored post is one of the guarded threads. */
  guards: (externalId: string, url: string) => boolean
  isOwnAuthor: (author: string) => boolean
  isOwnMessage: (author: string, externalId: string) => boolean
}

interface FindingRow { id: Id; external_id: string; url: string; author: string; is_own: number }

/** The names and the root addresses under which the guarded threads may be stored on this channel. */
function guardedThreads(guards: readonly ThreadGuard[], channel: Channel): { ids: Set<string>; roots: Set<string> } {
  const ids = new Set<string>()
  const roots = new Set<string>()
  for (const guard of guards) {
    if (guard.platform !== null && guard.platform !== channel.platform) continue
    ids.add(guard.externalId)
    for (const value of [guard.externalId, guard.url ?? '']) {
      const root = channel.platform === 'reddit' && /^t3_[a-z0-9]+$/.test(value) ? `https://reddit.com/comments/${value.slice(3)}` : canonicalAddress(value)?.split('/_/')[0]
      if (root) roots.add(root)
    }
  }
  return { ids, roots }
}

/**
 * The one place that reduces what the generic reader keeps of guarded threads: the post and its comments (`discussions`, `comments`), the Feed's
 * copy and what the AI wrote about it (`findings`, `finding_comments`, `finding_images`, `finding_translations`, `finding_assists`) and what a
 * stranger said to the owner (`people_interactions`). Row identities, our own words and everything of other products and other threads stay.
 * Called when a thread is named for a study, when a linked thread is taken out of the generic reader, and once for all known guards after an
 * upgrade (migration 428).
 */
export function minimizeGuarded(core: Core, productId: Id, guards: readonly ThreadGuard[]): void {
  if (!guards.length) return
  const store = new FlowStore(core)
  for (const channel of core.repos.listChannels().filter((c) => c.productId === productId)) {
    const { ids, roots } = guardedThreads(guards, channel)
    if (!ids.size) continue
    const identities = new Set(ownIdentities(store, productId, channel))
    const ownIds = new Set([...store.confirmedExternalIds(channel.accountId), ...store.productConfirmedExternalIds(channel)])
    const isOwnAuthor = (author: string): boolean => identities.has(normalizeIdentity(author))
    const guarded: GuardedChannel = {
      core, productId, channelId: channel.id, isOwnAuthor,
      guards: (externalId, url) => ids.has(externalId) || roots.has(canonicalAddress(url)?.split('/_/')[0] ?? ''),
      isOwnMessage: (author, externalId) => isOwnAuthor(author) || ownIds.has(externalId)
    }
    reduceDiscussions(guarded)
    reduceFindings(guarded)
  }
}

/** What a stranger said stays a meeting with that person, without their words; the title stays only when the post is our own. */
function forgetWords({ core, productId }: GuardedChannel, sourceKey: string, ownPost: boolean): void {
  core.db.prepare("UPDATE people_interactions SET text = '', post_title = CASE WHEN ? THEN post_title ELSE '' END WHERE product_id = ? AND source_key = ?")
    .run(Number(ownPost), productId, sourceKey)
}

// ───────────── posts and comments of the channel ─────────────

function reduceDiscussions(channel: GuardedChannel): void {
  const { db } = channel.core
  const discussions = db.prepare('SELECT id, external_id, url, author FROM discussions WHERE channel_id = ?')
    .all(channel.channelId) as { id: Id; external_id: string; url: string; author: string }[]
  for (const discussion of discussions.filter((d) => channel.guards(d.external_id, d.url))) {
    const ownPost = channel.isOwnMessage(discussion.author, discussion.external_id)
    if (!ownPost) {
      const body = db.prepare('SELECT title, body FROM discussions WHERE id = ?').get(discussion.id) as { title: string; body: string }
      db.prepare('UPDATE discussions SET title = ?, body = ? WHERE id = ?').run(researchExcerpt(body.title), researchExcerpt(body.body), discussion.id)
    }
    const comments = db.prepare('SELECT id, external_id, author, body FROM comments WHERE discussion_id = ?')
      .all(discussion.id) as { id: Id; external_id: string; author: string; body: string }[]
    for (const comment of comments.filter((item) => !channel.isOwnMessage(item.author, item.external_id))) {
      db.prepare('UPDATE comments SET is_own = 0, body = ? WHERE id = ?').run(researchExcerpt(comment.body), comment.id)
      forgetWords(channel, commentKey(channel.channelId, comment.external_id), ownPost)
    }
  }
}

// ───────────── the Feed's copies ─────────────

function reduceFindings(channel: GuardedChannel): void {
  const { db } = channel.core
  const findings = db.prepare('SELECT id, external_id, url, author, is_own FROM findings WHERE channel_id = ?').all(channel.channelId) as FindingRow[]
  for (const finding of findings.filter((f) => channel.guards(f.external_id, f.url))) {
    const ownPost = channel.isOwnMessage(finding.author, finding.external_id)
    if (ownPost) keepOwnPost(channel.core, finding.id)
    else omitPost(channel.core, finding.id)
    // An own post's analysis and explanation can still describe third-party replies.
    db.prepare("UPDATE findings SET thread = '', about = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]' WHERE id = ?").run(finding.id)
    db.prepare('DELETE FROM finding_assists WHERE finding_id = ?').run(finding.id)
    reduceFindingComments(channel, finding, ownPost)
  }
}

/** The translation of our own post stays; the strangers' comments translated with it do not. */
function keepOwnPost(core: Core, findingId: Id): void {
  core.db.prepare(`UPDATE finding_translations SET result_json = json_set(result_json, '$.comments', json('[]'))
    WHERE finding_id = ? AND json_valid(result_json) AND json_array_length(result_json, '$.comments') > 0`).run(findingId)
}

/** No previous AI prose (or the thread text) may bypass the guard. */
function omitPost(core: Core, findingId: Id): void {
  core.db.prepare(`UPDATE findings SET is_own = 0, title = CASE WHEN trim(title) = '' THEN '' ELSE '[source text omitted]' END,
    body = CASE WHEN trim(body) = '' THEN '' ELSE '[source text omitted]' END,
    relation = CASE WHEN trim(relation) = '' THEN '' ELSE '[source text omitted]' END, about = '',
    thread = '', reply_to = '', suggested_comment = '', analysis = '', topics_json = '[]' WHERE id = ?`).run(findingId)
  core.db.prepare("UPDATE finding_images SET alt = '' WHERE finding_id = ?").run(findingId)
  core.db.prepare('DELETE FROM finding_translations WHERE finding_id = ?').run(findingId)
}

function reduceFindingComments(channel: GuardedChannel, finding: FindingRow, ownPost: boolean): void {
  const { db } = channel.core
  const comments = db.prepare('SELECT id, author, text, url FROM finding_comments WHERE finding_id = ?').all(finding.id) as { id: Id; author: string; text: string; url: string }[]
  for (const comment of comments.filter((item) => !channel.isOwnAuthor(item.author))) {
    // Before the text goes: the key of a comment without an address of its own is made of that text.
    forgetWords(channel, findingCommentKey(channel.channelId, finding.external_id, comment), ownPost)
    db.prepare('UPDATE finding_comments SET text = ? WHERE id = ?').run(researchExcerpt(comment.text), comment.id)
  }
  // A comment whose text was already omitted is found by where it stands: under this post.
  const places = [...new Set([finding.url, ...comments.map((comment) => comment.url.trim())].filter((url) => url !== ''))]
  for (const url of places) {
    db.prepare(`UPDATE people_interactions SET text = '', post_title = CASE WHEN ? THEN post_title ELSE '' END
      WHERE product_id = ? AND channel_id = ? AND url = ? AND substr(source_key, 1, 2) = 'f:' AND (text <> '' OR post_title <> '')`).run(Number(ownPost), channel.productId, channel.channelId, url)
  }
}

// ───────────── after an upgrade ─────────────

/** Every thread the studies of a product guard: named for a study, linked to a question, or cited as a source. */
function knownGuards(core: Core, productId: Id): ThreadGuard[] {
  const threads = core.db.prepare(`SELECT c.platform, t.external_id AS externalId, t.url FROM research_threads t
    JOIN channels c ON c.id = t.channel_id JOIN research_studies s ON s.id = t.study_id WHERE s.product_id = ?`)
    .all(productId) as { platform: string; externalId: string; url: string }[]
  const linked = core.db.prepare(`SELECT json_extract(l.target_json, '$.platform') AS platform, l.external_id AS externalId, l.url
    FROM research_linked_threads l JOIN research_studies s ON s.id = l.study_id WHERE s.product_id = ?`)
    .all(productId) as { platform: string | null; externalId: string; url: string }[]
  const sources = core.db.prepare(`SELECT e.address FROM research_evidence e JOIN research_studies s ON s.id = e.study_id
    WHERE s.product_id = ?`).all(productId) as { address: string }[]
  return [...threads, ...linked.filter((link) => link.platform !== null), ...sources.map(({ address }) => addressGuard(address))]
}

/** The guard of a cited address: a Reddit one is known by the name of its thread, any other by itself. */
export function addressGuard(address: string): ThreadGuard {
  const thread = redditThreadName(address)
  return thread ? { platform: 'reddit', externalId: thread } : { platform: null, externalId: address }
}

export function minimizeAfterUpgrade(core: Core): void {
  const requested = core.db.prepare('SELECT 1 FROM settings WHERE key = ?').get(MINIMIZE_REQUEST)
  if (!requested) return
  tx(core.db, () => {
    const products = core.db.prepare('SELECT DISTINCT product_id AS id FROM research_studies').all() as { id: Id }[]
    for (const product of products) minimizeGuarded(core, product.id, knownGuards(core, product.id))
    core.db.prepare('DELETE FROM settings WHERE key = ?').run(MINIMIZE_REQUEST)
  })
}
