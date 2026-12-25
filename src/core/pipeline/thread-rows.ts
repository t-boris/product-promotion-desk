// The rows of the discussions and comments a connector read: how a thread is written to the database (I-4). What is made of it (whose words they are, what
// is queued) is decided in ingest.ts.

import type { Comment, Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { RemoteComment, RemoteDiscussion } from '../ports'
import { commentBodyHash } from './hash'
import { postHash } from './reply-target'

/** What is stored of a text of a thread: the text as it is, or less of it when it is a third party's in a research study (DEC-066). */
export type KeepText = (text: string, isOwn: boolean) => string

/** The stored discussion a comment is written under, and how it is written there. */
export interface CommentPlace {
  channelId: Id
  discussionId: Id
  /** Stored as part of the baseline: never queued. */
  baseline: boolean
  now: string
  keep: KeepText
}

/** What the platform says of a hidden comment, as it is stored; null when it does not say. */
const hiddenMark = (hidden: boolean | undefined): number | null => (hidden === undefined ? null : hidden ? 1 : 0)

export class ThreadRows {
  constructor(private readonly core: Core) {}

  /** `created`: first time this channel sees the post. `changed`: its title, text or address is not what was stored. */
  upsertDiscussion(channelId: Id, d: RemoteDiscussion, now: string): { id: Id; created: boolean; changed: boolean } {
    const row = this.core.db.prepare('SELECT id, url, title, body FROM discussions WHERE channel_id = ? AND external_id = ?').get(channelId, d.externalId) as
      | { id: string; url: string; title: string; body: string }
      | undefined
    if (row) {
      this.core.db.prepare('UPDATE discussions SET url = ?, title = ?, author = ?, body = ?, last_seen_at = ? WHERE id = ?').run(d.url, d.title, d.author, d.body, now, row.id)
      return { id: row.id, created: false, changed: row.url !== d.url || postHash(row) !== postHash(d) }
    }
    return { id: this.insertDiscussion(channelId, d, now), created: true, changed: false }
  }

  /** `posted_at` is kept for every discussion that is stored from now on (DEC-040); a row stored before keeps none. */
  insertDiscussion(channelId: Id, d: Pick<RemoteDiscussion, 'externalId' | 'url' | 'title' | 'author' | 'body' | 'postedAt'>, now: string): Id {
    const id = newId()
    this.core.db
      .prepare('INSERT INTO discussions (id, channel_id, external_id, url, title, author, body, posted_at, selected, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)')
      .run(id, channelId, d.externalId, d.url, d.title, d.author, d.body, d.postedAt, now, now)
    return id
  }

  insertComment(c: RemoteComment, isOwn: boolean, { channelId, discussionId, baseline, now, keep }: CommentPlace): Comment {
    const id = newId()
    this.core.db
      .prepare(
        `INSERT INTO comments (id, discussion_id, channel_id, external_id, parent_external_id, author, body, url, posted_at, baseline, is_own, hidden, content_hash, first_seen_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, discussionId, channelId, c.externalId, c.parentExternalId, c.author, keep(c.body, isOwn), c.url, c.postedAt, baseline ? 1 : 0, isOwn ? 1 : 0, c.hidden ? 1 : 0, commentBodyHash(c.body), now, now)
    return this.core.repos.comment(id)
  }

  /** Writes a comment read again over its row. Returns true when its body or its address changed. */
  updateComment(existing: Comment, c: RemoteComment, owned: boolean, { now, keep }: Pick<CommentPlace, 'now' | 'keep'>): boolean {
    const hash = commentBodyHash(c.body)
    this.core.db
      // What the platform says of a hidden comment replaces what is kept; a platform that does not say leaves it as it is.
      .prepare('UPDATE comments SET last_seen_at = ?, body = ?, content_hash = ?, url = ?, is_own = ?, hidden = COALESCE(?, hidden) WHERE id = ?')
      .run(now, keep(c.body, owned), hash, c.url, owned ? 1 : 0, hiddenMark(c.hidden), existing.id)
    return hash !== existing.contentHash || c.url !== existing.url
  }
}
