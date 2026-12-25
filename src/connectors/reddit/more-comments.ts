// The bookkeeping of expanding "load more" stubs: which ids are still to be asked for, what was delivered, and what stayed unread.
// It makes no request itself; `RedditApi.expandMore` asks and hands every answer over.

import type { RemoteComment } from '../../core/ports'
import type { MappedComments } from './mapping'

/** An id of a post or a comment, without its prefix. */
export const POST_ID = /^[a-z0-9]{1,12}$/i

/** Ids that one request of /api/morechildren.json may name. */
const BATCH_SIZE = 100

const bareId = (fullname: string): string => fullname.replace(/^t1_/, '')

/** One expansion of a thread's stubs. What `strict` changes is said at `RedditApi.expandMore`. */
export class MoreCommentsReading {
  private readonly out: MappedComments = { comments: [], moreIds: [], removedIds: [], skipped: 0, incomplete: false }
  private readonly removed = new Set<string>()
  /** Ids (without prefix) that an answer accounted for, as a comment or as a removed one. */
  private readonly delivered = new Set<string>()
  private pending: string[]

  constructor(
    moreIds: string[],
    private readonly strict: boolean
  ) {
    const unique = [...new Set(moreIds)]
    this.pending = unique.filter((id) => POST_ID.test(id))
    if (this.pending.length < unique.length) this.out.incomplete = true // ids that cannot be requested at all
  }

  get hasPending(): boolean {
    return this.pending.length > 0
  }

  nextBatch(): string[] {
    return this.pending.splice(0, BATCH_SIZE)
  }

  /** The request for `batch` failed: its ids were not read and must stay visible as unread. */
  putBack(batch: string[]): void {
    this.pending.unshift(...batch)
  }

  /** The answer to the request for `batch`. */
  take(batch: string[], mapped: MappedComments): void {
    if (mapped.incomplete) this.out.incomplete = true
    this.out.skipped += mapped.skipped
    for (const id of mapped.removedIds) this.noteRemoved(id)
    if (this.strict) this.takeStrictly(batch, mapped)
    else {
      this.out.comments.push(...mapped.comments)
      this.pending.push(...mapped.moreIds.filter((id) => POST_ID.test(id)))
    }
  }

  result(): MappedComments {
    this.out.moreIds = this.pending
    if (this.pending.length > 0) this.out.incomplete = true
    if (this.strict) this.out.comments = this.out.comments.filter((comment) => !this.removed.has(comment.externalId))
    return this.out
  }

  private noteRemoved(id: string): void {
    if (!this.removed.has(id)) {
      this.removed.add(id)
      this.out.removedIds.push(id)
    }
    this.delivered.add(bareId(id))
  }

  private takeStrictly(batch: string[], mapped: MappedComments): void {
    for (const comment of mapped.comments) this.putLatest(comment)
    if (mapped.moreIds.some((id) => !POST_ID.test(id))) this.out.incomplete = true
    // A successful response may silently omit requested IDs. Retry missing IDs
    // within the existing request budget, retaining every unaccounted-for ID.
    const asked = [...this.pending, ...batch, ...mapped.moreIds.filter((id) => POST_ID.test(id))]
    this.pending = [...new Set(asked)].filter((id) => !this.delivered.has(id))
  }

  /** A comment delivered twice is kept in its later version, at its first place. */
  private putLatest(comment: RemoteComment): void {
    const prior = this.out.comments.findIndex((item) => item.externalId === comment.externalId)
    if (prior >= 0) this.out.comments[prior] = comment
    else this.out.comments.push(comment)
    this.delivered.add(bareId(comment.externalId))
  }
}
