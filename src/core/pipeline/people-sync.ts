// Fills the people of a product from what the application has read already: the comments of its channels (the inbox's replies and mentions are
// stored among them) and the comments the AI read under posts in the browser. A person is met when they turn to the owner: a comment under the
// owner's own post, an answer to the owner, the owner named. Somebody who wrote under a stranger's post in a community the product only watches
// did nothing with the owner and is not added. Everything is derived from those tables and handed to the
// PeopleBook, which keeps each meeting once: so the same code is the live path (after a check of a channel) and the filling of the history (once,
// when the application starts), and running it twice changes nothing.
//
// What is read, and how it is named:
//  1. `comments` of the product's channels that are not the product's own. A comment is an answer to the owner (`reply`) when the inbox listed it as one
//     (its Feed item has the source `reply_to_me`) or when the comment it answers is the product's own; a `mention` when the inbox listed it as one;
//     otherwise a `comment`, which is kept only under the owner's own post: a post whose author is a login of the product, or one the product itself
//     sent (its id on the platform is that of a confirmed send, the way `Ingestor.ownMarks` knows the product's words when the author's name does
//     not say it). Its key is the channel and the platform's id of the comment.
//  2. `finding_comments`: what the AI read under a post. Those rows are written anew at every reading, so the key is made of what stays the same: the
//     channel, the post's own key, and the comment's address, or its author and words when it has none. A comment is a `reply` when the comment above
//     it in the thread was written by a login of the product; any other comment is kept only under a post marked as the owner's own
//     (`findings.is_own`). The author of the post itself is not added: nothing says the post was meant for the owner.
//  3. Nothing else: an item of the inbox is stored as a comment (`Ingestor.ingestInbox`), so (1) covers replies and mentions.
//
// A login of the product is never a person. A comment marked as the product's own after it was read (an identity learned late) loses its meeting, and
// its author with it when nothing else is known of them.
//
// How much is read: the first run for a product reads everything; after it only what was seen or stored since the run before (`last_seen_at` of a
// comment, `created_at` of a comment the AI read). The marks are kept in memory: the application reads everything once at each start, in pieces, so
// whatever a mark missed (a clock set back, an account added, a post learned to be the owner's own after its comments were passed over) is put right then.

import { noteProblem } from '../../shared/problems'
import type { InteractionKind } from '../../shared/people'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import type { Meeting, PeopleBook } from './people-book'
import { errorMessage, normalizeIdentity, sha256 } from './util'

/** Rows handed to the book in one transaction. A piece of this size takes a few tens of milliseconds, so the first filling never holds the application long. */
const CHUNK = 1000
/** Posts whose comments are read in one piece. */
const FINDINGS_CHUNK = 100

interface CommentRow {
  rid: number
  channel_id: Id
  external_id: string
  author: string
  body: string
  url: string
  posted_at: string | null
  first_seen_at: string
  is_own: number
  post_title: string
  post_author: string
  /** 1 when the post is one the product itself sent. */
  post_sent: number
  source: string | null
  to_own: number
}

interface FindingRow {
  id: Id
  channel_id: Id
  external_id: string
  title: string
  url: string
  is_own: number
  platform: string
}

interface FindingCommentRow {
  depth: number
  author: string
  text: string
  url: string
  created_at: string
}

interface Marks {
  comments: string
  findings: string
}

export const commentKey = (channelId: Id, externalId: string): string => `c:${channelId}:${externalId}`

/** The key of a comment the AI read: the same at every reading of the post, though the stored row is not. */
export function findingCommentKey(channelId: Id, postKey: string, comment: { url: string; author: string; text: string }): string {
  const own = comment.url.trim() !== '' ? comment.url.trim() : `${comment.author.trim().toLowerCase()}\n${comment.text.trim()}`
  return `f:${channelId}:${sha256(`${postKey}\n${own}`).slice(0, 32)}`
}

function commentKind(row: CommentRow): InteractionKind {
  if (row.source === 'mention') return 'mention'
  return row.source === 'reply_to_me' || row.to_own === 1 ? 'reply' : 'comment'
}

/** The comments of a channel told apart: meetings with people, and the keys of the product's own words, which are nobody's meeting. */
function sortComments(rows: readonly CommentRow[], platform: string, own: Set<string>): { meetings: Meeting[]; ours: string[] } {
  const meetings: Meeting[] = []
  const ours: string[] = []
  for (const row of rows) {
    const key = commentKey(row.channel_id, row.external_id)
    if (row.is_own === 1 || own.has(normalizeIdentity(row.author))) {
      ours.push(key)
      continue
    }
    const kind = commentKind(row)
    // A person is met when they turn to the owner: under the owner's own post, in an answer to the owner, or by naming the owner. Somebody
    // who wrote under a stranger's post in a community the product only watches did nothing with the owner, and is not added. The owner's own
    // post is one a login of the product wrote, or one the product sent (a Page's post may carry the Page's name, which is no login's identity).
    if (kind === 'comment' && row.post_sent !== 1 && !own.has(normalizeIdentity(row.post_author))) continue
    meetings.push({ platform, handle: row.author, kind, channelId: row.channel_id, at: row.posted_at ?? row.first_seen_at, url: row.url, postTitle: row.post_title, text: row.body, sourceKey: key })
  }
  return { meetings, ours }
}

/** The meetings in the comments the AI read under one post, given in the order they stand on the page. */
function threadMeetings(finding: FindingRow, comments: readonly FindingCommentRow[], own: Set<string>): Meeting[] {
  const meetings: Meeting[] = []
  // Whether the comment above each depth was the product's own: an answer to it is an answer to the owner.
  const ownAt: boolean[] = []
  for (const row of comments) {
    const depth = Math.max(0, row.depth)
    const isOwn = own.has(normalizeIdentity(row.author))
    const toOwn = depth > 0 && ownAt[depth - 1] === true
    ownAt.length = depth
    ownAt[depth] = isOwn
    if (isOwn) continue
    // The same rule as for the comments a connector reads: under the owner's own post, or in an answer to the owner.
    if (!toOwn && finding.is_own !== 1) continue
    meetings.push({
      platform: finding.platform,
      handle: row.author,
      kind: toOwn ? 'reply' : 'comment',
      channelId: finding.channel_id,
      at: row.created_at,
      url: row.url.trim() !== '' ? row.url : finding.url,
      postTitle: finding.title,
      text: row.text,
      sourceKey: findingCommentKey(finding.channel_id, finding.external_id, row)
    })
  }
  return meetings
}

export class PeopleSync {
  private readonly marks = new Map<Id, Marks>()

  constructor(
    private readonly core: Core,
    private readonly book: PeopleBook
  ) {}

  /**
   * Adds what was read since the last run for this product (everything, the first time). Returns how many meetings were added. Never throws: a failure
   * here must not fail the check of a channel that called it, so it is written to the log and the next run reads the same ground again.
   */
  syncProduct(productId: Id): number {
    const release = this.book.hold()
    try {
      let added = 0
      for (const count of this.steps(productId, false)) added += count
      return added
    } catch (error) {
      this.failed(productId, error)
      return 0
    } finally {
      release()
    }
  }

  /**
   * Reads everything of every product again, in pieces, giving way to the rest of the application between them (`stop` ends it early). Run once when the
   * application starts: it fills the people from the history the first time, and afterwards finds nothing new and repairs what a mark could have missed.
   * Never throws.
   */
  async syncAll(stop: () => boolean = () => false): Promise<number> {
    let added = 0
    try {
      if (stop()) return 0
      this.book.repairKeys()
      const products = this.core.db.prepare('SELECT id FROM products').all() as { id: Id }[]
      for (const product of products) {
        const finished = await this.refill(product.id, stop, (count) => {
          added += count
        })
        if (!finished) return added
      }
      if (added > 0) this.core.log.info('people', `${added} meeting(s) with people were added from what was read before`)
    } catch (error) {
      this.failed(null, error)
    }
    return added
  }

  /** Reads everything of one product again, a piece at a time. False when `stop` ended it; a failure is logged, and the other products go on. */
  private async refill(productId: Id, stop: () => boolean, onAdded: (count: number) => void): Promise<boolean> {
    const release = this.book.hold()
    try {
      const steps = this.steps(productId, true)
      while (!stop()) {
        const step = steps.next()
        if (step.done) return true
        onAdded(step.value)
        // The window stays alive while thousands of comments are gone through.
        await this.core.sleep(0)
      }
      return false
    } catch (error) {
      this.failed(productId, error)
      return true
    } finally {
      // Unless the application is closing: then nobody listens, and the database may be closed already.
      if (!stop()) release()
    }
  }

  private failed(productId: Id | null, error: unknown): void {
    try {
      this.core.log.warn('people', `The people could not be filled from what was read${productId ? ` (product ${productId})` : ''}: ${errorMessage(error)}`)
    } catch (logError) {
      // The log is in the same database: when that is closed the console is what is left.
      noteProblem('people', `The people could not be filled (${errorMessage(error)}), and the log did not take it`, logError)
    }
  }

  /** One product, a piece at a time: each step is one transaction of the book and yields how many meetings it added. The marks move only when all steps ran. */
  private *steps(productId: Id, full: boolean): Generator<number, void, void> {
    const startedAt = this.core.clock.now().toISOString()
    const kept = full ? undefined : this.marks.get(productId)
    const since: Marks = kept ?? { comments: '', findings: '' }
    const own = this.book.ownIdentities(productId)
    // First the logins: one added since the last run may be among the people already.
    this.book.forgetOwn(productId)
    yield* this.comments(productId, since.comments, own)
    yield* this.findingComments(productId, since.findings, own)
    this.marks.set(productId, { comments: startedAt, findings: startedAt })
  }

  private *comments(productId: Id, since: string, own: Set<string>): Generator<number, void, void> {
    const channels = this.core.db.prepare('SELECT id, platform FROM channels WHERE product_id = ?').all(productId) as { id: Id; platform: string }[]
    const read = this.core.db.prepare(
      `SELECT c.rowid AS rid, c.channel_id, c.external_id, c.author, c.body, c.url, c.posted_at, c.first_seen_at, c.is_own,
              COALESCE(d.title, '') AS post_title, COALESCE(d.author, '') AS post_author,
              (SELECT o.source FROM opportunities o WHERE o.comment_id = c.id) AS source,
              d.id IS NOT NULL AND EXISTS (SELECT 1 FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
                                           WHERE o.product_id = ? AND a.state = 'confirmed' AND a.result_external_id = d.external_id) AS post_sent,
              c.parent_external_id IS NOT NULL AND EXISTS (SELECT 1 FROM comments p WHERE p.channel_id = c.channel_id AND p.external_id = c.parent_external_id AND p.is_own = 1) AS to_own
         FROM comments c LEFT JOIN discussions d ON d.id = c.discussion_id
        WHERE c.channel_id = ? AND c.last_seen_at >= ? AND c.rowid > ?
        ORDER BY c.rowid LIMIT ?`
    )
    for (const channel of channels) {
      let after = 0
      for (;;) {
        const rows = read.all(productId, channel.id, since, after, CHUNK) as CommentRow[]
        if (rows.length === 0) break
        after = rows[rows.length - 1].rid
        const { meetings, ours } = sortComments(rows, channel.platform, own)
        this.book.forget(productId, ours)
        yield this.book.metMany(productId, meetings)
        if (rows.length < CHUNK) break
      }
    }
  }

  private *findingComments(productId: Id, since: string, own: Set<string>): Generator<number, void, void> {
    // A reading stores all the comments of a post at one moment, so a post with one comment stored since the mark has all of them stored since.
    const findings = this.core.db
      .prepare(
        `SELECT f.id, f.channel_id, f.external_id, f.title, f.url, f.is_own, ch.platform
           FROM findings f JOIN channels ch ON ch.id = f.channel_id
          WHERE f.product_id = ? AND EXISTS (SELECT 1 FROM finding_comments fc WHERE fc.finding_id = f.id AND fc.created_at >= ?)
          ORDER BY f.rowid`
      )
      .all(productId, since) as FindingRow[]
    const thread = this.core.db.prepare('SELECT depth, author, text, url, created_at FROM finding_comments WHERE finding_id = ? ORDER BY position')
    for (let i = 0; i < findings.length; i += FINDINGS_CHUNK) {
      const meetings = findings.slice(i, i + FINDINGS_CHUNK).flatMap((finding) => threadMeetings(finding, thread.all(finding.id) as FindingCommentRow[], own))
      yield this.book.metMany(productId, meetings)
    }
  }
}
