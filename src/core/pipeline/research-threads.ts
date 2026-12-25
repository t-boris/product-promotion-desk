// The threads of a research study as the generic reader of channels meets them (DEC-066, REQ-021): which they are, what is kept of their texts, and what the
// study is told of our own words and of removals in them.

import type { Channel, Id } from '../../shared/types'
import type { Core } from '../core'
import type { RemoteComment, RemoteDiscussion } from '../ports'
import { canonicalAddress } from '../research/intake'
import { researchExcerpt } from '../research/scrub'
import type { KeepText } from './thread-rows'
import { normalizeIdentity } from './util'

/** What tells the product's own words from others': who its logins are, and what its confirmed sends became on the site. */
export interface OwnMarks {
  identities: Set<string>
  resultIds: Set<string>
}

/** Whether a post or a comment was written by a login of the product, or is a confirmed send of it. */
export const isOurs = (own: OwnMarks, written: Pick<RemoteDiscussion, 'author' | 'externalId'>): boolean => own.identities.has(normalizeIdentity(written.author)) || own.resultIds.has(written.externalId)

/** What is kept of a text in a thread of a research study: our own words whole, a third party's omitted (DEC-066). */
export const ownWordsOnly: KeepText = (text, isOwn) => (isOwn ? text : researchExcerpt(text))

/** The address a comment of ours is known by in a study: on Reddit made from its id, elsewhere the one the platform gave. */
const studyAddress = (platform: string, root: string, comment: RemoteComment): string =>
  platform === 'reddit' && /^t1_[a-z0-9]+$/.test(comment.externalId) ? `${root}/_/${comment.externalId.slice(3)}` : comment.url

export class ResearchThreads {
  constructor(private readonly core: Core) {}

  /**
   * True when the thread is an owner-linked research question thread for this channel's product.
   * Linked research threads are routed away from generic full-text ingestion, opportunity creation and automatic replies (REQ-021).
   */
  isLinked(channelId: Id, threadExternalId: string): boolean {
    return this.core.services.researchEvidence?.isLinkedThread(channelId, threadExternalId) === true
  }

  /**
   * What is stored of a text of this thread. A third party's words in a thread of a research study are omitted (DEC-066); our own words, and every text of any other thread, are returned as they are. One lookup per thread.
   */
  keeper(channelId: Id, threadExternalId: string): KeepText {
    if (!this.core.services.researchEvidence?.guardsThread(channelId, threadExternalId)) return (text) => text
    return ownWordsOnly
  }

  /** Research sees the same trustworthy identity and explicit deletion markers as the generic reader. */
  observe(channel: Channel, remote: RemoteDiscussion, own: OwnMarks): boolean {
    const evidence = this.core.services.researchEvidence
    if (!evidence) return false
    if (!evidence.guardsThread(channel.id, remote.externalId) && !evidence.guardsThread(channel.id, remote.url)) return false
    const root = canonicalAddress(remote.url)
    if (!root) return true
    if (isOurs(own, remote)) evidence.observeOwnForProduct(channel.productId, root)
    for (const comment of remote.comments) {
      if (isOurs(own, comment)) evidence.observeOwnForProduct(channel.productId, studyAddress(channel.platform, root, comment))
    }
    for (const id of remote.removedCommentIds ?? []) evidence.observeRemovalForProduct(channel.productId, root, id)
    return true
  }

  /** The inbox shows a comment of ours in a guarded thread: the study is told, whether or not the thread itself could be read. */
  observeInboxComment(channel: Channel, threadExternalId: string, comment: RemoteComment, own: OwnMarks): void {
    const evidence = this.core.services.researchEvidence
    if (evidence?.guardsThread(channel.id, threadExternalId) && isOurs(own, comment)) evidence.observeOwnForProduct(channel.productId, comment.url)
  }

  /** Whether a study already knows the comment as ours, when neither its author nor its id says so. */
  knowsAsOurs(productId: Id, comment: RemoteComment): boolean {
    return this.core.services.researchEvidence?.knownOwn(productId, canonicalAddress(comment.url) ?? '') === true
  }
}
