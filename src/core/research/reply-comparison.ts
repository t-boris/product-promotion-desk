// What changed in a linked thread since it was read last: new, edited and vanished messages, and the stories they touch. Omissions from an
// incomplete read never count as deletions.

import type { Id, IsoTime } from '../../shared/types'
import { tx } from '../db/database'
import { commentBodyHash } from '../pipeline/hash'
import { normalizeIdentity } from '../pipeline/util'
import type { RemoteComment } from '../ports'
import { canonicalAddress, ResearchRead } from './intake'
import { MESSAGE_SELECT, respondentKey, threadRespondentKey, unknownAuthor, type MessageRow, type ReplyServices, type ThreadRead } from './reply-rows'
import { publicAddress } from './search-reader'

export interface IncomingMessage {
  messageExternalId: string
  parentExternalId: string | null
  authorKey: string
  storyKey: string | null
  isOwn: boolean
  url: string
  postedAt: IsoTime | null
  contentHash: string
  rawBody: ResearchRead<string>
  existing?: MessageRow
  /** New, edited, read again after being unavailable, or moved to another story: what it says must be extracted again. */
  changed: boolean
}

/** Whether a message is another one than the stored: other words, back after being unavailable, another side, another address. */
export const differs = (existing: MessageRow, message: IncomingMessage): boolean =>
  existing.contentHash !== message.contentHash || existing.state !== 'active' || Boolean(existing.isOwn) !== message.isOwn || existing.url !== message.url

function commentUrl(threadUrl: string, comment: RemoteComment): string {
  const direct = publicAddress(comment.url)
  const base = canonicalAddress(threadUrl)
  const fallbackId = comment.externalId.replace(/^t1_/i, '')
  const expected = base ? `${base}/_/${fallbackId.toLowerCase()}` : null
  if (direct && canonicalAddress(direct) === expected) return direct
  if (expected) return expected
  const derived = `${threadUrl.replace(/\/$/, '')}/_/${fallbackId}`
  return publicAddress(derived) ?? canonicalAddress(comment.url) ?? derived
}

/** The messages of the same respondents in the other linked threads of the study: parts of the same stories. */
interface MessagesElsewhere {
  byStory: ReadonlyMap<string, MessageRow[]>
  /** Those of them that can still be opened. */
  active: ReadonlySet<Id>
}

export class ThreadComparison {
  readonly incoming: IncomingMessage[] = []
  readonly seenIds = new Set<string>()
  /** Stories whose messages changed, or whose extraction still waits. */
  readonly dirtyStories = new Set<string>()
  /** Messages kept as a buyer's and now known to be the product's own. */
  readonly reclassifiedOwn: Set<string>
  readonly deleted = new Set<string>()
  /** Left out by a complete read. */
  readonly omitted = new Set<string>()
  addedBuyerMessages = 0
  anyChanged = false
  readonly incomplete: boolean
  private readonly existingByExternal: ReadonlyMap<string, MessageRow>

  constructor(
    private readonly services: ReplyServices,
    private readonly read: ThreadRead,
    readonly existingRows: readonly MessageRow[],
    readonly elsewhere: MessagesElsewhere
  ) {
    this.incomplete = ResearchRead.open(read.sealed).incomplete === true
    this.existingByExternal = new Map(existingRows.map((m) => [m.messageExternalId, m]))
    this.reclassifiedOwn = this.knownAsOwnNow()
  }

  compare(): this {
    for (const message of this.existingRows) {
      if (this.reclassifiedOwn.has(message.messageExternalId)) this.touch(message.storyKey)
    }
    for (const comment of ResearchRead.open(this.read.sealed).comments) {
      if (!comment.externalId || this.seenIds.has(comment.externalId) || this.read.removedCommentIds.has(comment.externalId)) continue
      this.seenIds.add(comment.externalId)
      const message = this.incomingMessage(comment)
      this.incoming.push(message)
      this.note(message)
    }
    this.noteMissing()
    return this
  }

  /** The stored author key lets us recognize a formerly unknown product login even in an incomplete read that omits some of its messages. */
  private knownAsOwnNow(): Set<string> {
    const { study, row, own } = this.read
    const ownBuyerKeys = new Set([...own.identities].flatMap((identity) =>
      [respondentKey(study.id, identity), threadRespondentKey(study.id, row.externalId, identity)]))
    return new Set(this.existingRows.filter((message) =>
      !message.isOwn && (ownBuyerKeys.has(message.authorKey) || own.resultIds.has(message.messageExternalId)))
      .map((message) => message.messageExternalId))
  }

  private incomingMessage(comment: RemoteComment): IncomingMessage {
    const url = commentUrl(this.read.row.url, comment)
    const existing = this.existingByExternal.get(comment.externalId)
    const isOwn = this.isOwn(comment, url, existing)
    const hash = commentBodyHash(comment.body)
    const authorKey = isOwn ? 'own' : this.buyerKey(comment, existing)
    const storyKey = isOwn ? null : authorKey
    return {
      messageExternalId: comment.externalId,
      parentExternalId: comment.parentExternalId,
      authorKey,
      storyKey,
      isOwn,
      url,
      postedAt: comment.postedAt,
      contentHash: hash,
      rawBody: ResearchRead.seal(comment.body),
      existing,
      changed: !existing || existing.contentHash !== hash || existing.state !== 'active' || existing.storyKey !== storyKey
    }
  }

  private isOwn(comment: RemoteComment, url: string, existing: MessageRow | undefined): boolean {
    const { own, study } = this.read
    return Boolean(existing?.isOwn) || own.identities.has(normalizeIdentity(comment.author)) || own.resultIds.has(comment.externalId) ||
      this.services.evidence.knownOwn(study.productId, canonicalAddress(url) ?? url)
  }

  private buyerKey(comment: RemoteComment, existing: MessageRow | undefined): string {
    const { study, row } = this.read
    const identity = normalizeIdentity(comment.author)
    if (!unknownAuthor(identity)) return respondentKey(study.id, identity)
    return existing && !existing.isOwn ? existing.authorKey : threadRespondentKey(study.id, row.externalId, comment.externalId)
  }

  private touch(storyKey: string | null): void {
    this.anyChanged = true
    if (storyKey) this.dirtyStories.add(storyKey)
  }

  /** What a message that was read means for the counts and for its story. Only a buyer's message has a story. */
  private note(message: IncomingMessage): void {
    const { existing, storyKey } = message
    if (!existing) {
      this.touch(storyKey)
      if (!message.isOwn) this.addedBuyerMessages += 1
    } else {
      this.noteKnown(existing, message)
    }
    if (storyKey && this.hasRecordElsewhere(storyKey, existing?.evidenceId ?? null)) this.dirtyStories.add(storyKey)
  }

  private noteKnown(existing: MessageRow, message: IncomingMessage): void {
    const { storyKey } = message
    if (!existing.isOwn && message.isOwn) this.reclassifiedOwn.add(message.messageExternalId)
    if (differs(existing, message)) {
      this.touch(storyKey)
      if (existing.storyKey !== storyKey) this.touch(existing.storyKey)
    } else if (storyKey && (!existing.evidenceId || existing.extractionPending)) {
      this.dirtyStories.add(storyKey)
    }
  }

  /** The respondent already has a story in another linked thread of the study, kept as a record of its own: the two are one story. */
  private hasRecordElsewhere(storyKey: string, evidenceId: Id | null): boolean {
    return (this.elsewhere.byStory.get(storyKey) ?? []).some((other) => other.evidenceId !== null && other.evidenceId !== evidenceId)
  }

  /** Track explicit deletions and (ONLY on complete reads) omissions. */
  private noteMissing(): void {
    for (const existing of this.existingRows) {
      const id = existing.messageExternalId
      if (this.seenIds.has(id)) continue
      if (this.read.removedCommentIds.has(id)) {
        if (existing.state === 'deleted') continue
        this.deleted.add(id)
        this.touch(existing.storyKey)
      } else if (!this.incomplete && existing.state === 'active') {
        this.omitted.add(id)
        this.touch(existing.storyKey)
      }
    }
  }
}

/**
 * Messages kept before a respondent was known across the threads of a study carry a key of this thread only. They take the respondent's
 * key now, for every author this read names, so that the messages of one person are one story wherever they stand.
 */
function rekeyRespondents({ core }: ReplyServices, { study, row, sealed }: ThreadRead): void {
  tx(core.db, () => {
    for (const identity of new Set(ResearchRead.open(sealed).comments.map((c) => normalizeIdentity(c.author)))) {
      if (unknownAuthor(identity)) continue
      const key = respondentKey(study.id, identity)
      core.db.prepare(`UPDATE research_thread_messages SET author_key = ?, story_key = CASE WHEN story_key IS NULL THEN NULL ELSE ? END
        WHERE linked_thread_id = ? AND is_own = 0 AND author_key = ?`).run(key, key, row.id, threadRespondentKey(study.id, row.externalId, identity))
    }
  })
}

function messagesElsewhere({ core }: ReplyServices, { study, row }: ThreadRead): MessagesElsewhere {
  const byStory = new Map<string, MessageRow[]>()
  for (const message of core.db.prepare(`${MESSAGE_SELECT} WHERE study_id = ? AND linked_thread_id <> ? AND is_own = 0 AND story_key IS NOT NULL ORDER BY first_seen_at, id`)
    .all(study.id, row.id) as MessageRow[]) {
    byStory.set(message.storyKey!, [...(byStory.get(message.storyKey!) ?? []), message])
  }
  const active = new Set((core.db.prepare(`SELECT m.id FROM research_thread_messages m JOIN research_linked_threads l ON l.id = m.linked_thread_id
    WHERE m.study_id = ? AND m.linked_thread_id <> ? AND m.is_own = 0 AND m.state = 'active' AND l.thread_state = 'verifiable'`).all(study.id, row.id) as { id: Id }[]).map((m) => m.id))
  return { byStory, active }
}

/** Compares a read with the messages stored for its thread. */
export function compareThread(services: ReplyServices, read: ThreadRead): ThreadComparison {
  rekeyRespondents(services, read)
  const existingRows = services.core.db.prepare(`${MESSAGE_SELECT} WHERE linked_thread_id = ? ORDER BY first_seen_at, id`).all(read.row.id) as MessageRow[]
  return new ThreadComparison(services, read, existingRows, messagesElsewhere(services, read)).compare()
}
