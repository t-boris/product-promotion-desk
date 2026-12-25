// What the AI saw of a post in the account's browser (DEC-042): its verdict, what the post and its thread say, the comments, the numbers the page showed and
// the post's own text. Also which posts the next look is sent to read, and which ones it is told it judged already.

import type { FindingComment, Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { WATCH_READ_TRIES, WATCH_REPLY_PREFIX, type WatchComment, type WatchItem } from '../browser-agent/watch'
import type { Core } from '../core'
import { newId, type Db } from '../db/database'
import type { FindingImages } from './finding-images'
import { MAX_STORED_AUTHOR, MAX_STORED_TITLE } from './finding-limits'

/** Where a post was found. */
interface Place {
  productId: Id
  channelId: Id
}

/** Whether a comment is there now that was not kept before: the same words of the same author are the same comment. */
function hasNewComment(before: readonly FindingComment[], now: readonly WatchComment[]): boolean {
  const mark = (c: { author: string; text: string }): string => `${c.author.trim().toLowerCase()}\n${c.text.trim()}`
  const seen = new Set(before.map(mark))
  return now.some((c) => !seen.has(mark(c)))
}

export class WatchedFindings {
  constructor(
    private readonly core: Core,
    private readonly images: FindingImages
  ) {}

  private get db(): Db {
    return this.core.db
  }

  private now(): string {
    return this.core.clock.now().toISOString()
  }

  /**
   * Stores a post the AI looked at in the account's browser and judged there (DEC-042): its verdict is final, so a notice is `read` and a skip is `title`,
   * as the triage's own are. A post of the channel that has a finding keeps it. Returns whether a row was added. No opportunity, no draft: the finding
   * carries none.
   */
  addWatched(productId: Id, channelId: Id, item: WatchItem, firstLook: boolean): boolean {
    if (this.core.services.researchEvidence?.guardsThread(channelId, item.url)) return false
    return this.db.transaction((): boolean => {
      const now = this.now()
      const id = this.insertWatched({ productId, channelId }, item, firstLook, now)
      if (id === null) return this.updateKnown(channelId, item, now)
      this.keepRead(id, item, now)
      return true
    })()
  }

  /** The row of a post seen for the first time; null when the channel has a finding of that post already. */
  private insertWatched({ productId, channelId }: Place, item: WatchItem, firstLook: boolean, now: string): Id | null {
    const id = newId()
    const info = this.db
      .prepare(
        `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, about, thread, reply_to, suggested_comment, analysis, topics_json, read_at, is_own, first_look, opportunity_id, seen_at, starred_at, reply_count, score, stats_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (channel_id, external_id) DO NOTHING`
      )
      .run(
        id,
        productId,
        channelId,
        item.url,
        oneLine(item.title, MAX_STORED_TITLE),
        item.url,
        oneLine(item.author, MAX_STORED_AUTHOR),
        item.label === 'skip' ? 'title' : 'read',
        item.label,
        item.relation,
        item.about,
        item.thread,
        item.replyTo,
        item.comment,
        item.analysis,
        JSON.stringify(item.topics),
        item.about === '' ? null : now,
        item.own ? 1 : 0,
        firstLook ? 1 : 0,
        // A post the AI calls worth a reply starts starred: the owner's first filter ("Starred") is the posts the AI would answer.
        item.relation.startsWith(WATCH_REPLY_PREFIX) ? now : null,
        item.replies,
        item.score,
        item.replies !== null || item.score !== null ? now : null,
        now,
        now
      )
    return info.changes === 1 ? id : null
  }

  /** A post that has a finding already: what the AI read now is kept when it adds something. Returns whether there is something new for the owner. */
  private updateKnown(channelId: Id, item: WatchItem, now: string): boolean {
    // A post found before the AI read it has a verdict and nothing behind it: when the AI now read it, what it read is kept (the verdict stays).
    if (item.about === '') return false
    const existing = this.db.prepare('SELECT id, about, is_own FROM findings WHERE channel_id = ? AND external_id = ?').get(channelId, item.url) as { id: Id; about: string; is_own: number } | undefined
    if (!existing) return false
    if (existing.about === '') {
      this.applyRead(existing.id, item, now)
      return true
    }
    // B4 (DEC-099): an own post already read once is re-checked for new comments. Refresh its comments, and mark it unseen if any new comment arrived.
    if (existing.is_own !== 1 && !item.own) return false
    const isNew = hasNewComment(this.thread(existing.id), item.comments)
    this.applyRead(existing.id, { ...item, own: true }, now)
    if (isNew) this.db.prepare('UPDATE findings SET seen_at = NULL WHERE id = ?').run(existing.id)
    return isNew
  }

  /**
   * What the AI read in a post it opened: the summary, the thread, the analysis, the topics, the comments and the pictures. The verdict stays as it was, except
   * that a post the AI now calls worth a reply is one (and starts starred). A re-read replaces the comments; a picture that is kept already stays and the
   * new ones are added. Returns whether a post of that id was there.
   */
  applyRead(id: Id, item: WatchItem, now = this.now()): boolean {
    return this.db.transaction((): boolean => {
      const row = this.db.prepare('SELECT relation, channel_id AS channelId, external_id AS externalId FROM findings WHERE id = ?')
        .get(id) as { relation: string; channelId: Id; externalId: string } | undefined
      if (!row) return false
      if (this.core.services.researchEvidence?.guardsThread(row.channelId, row.externalId)) return false
      const becomesReply = item.relation.startsWith(WATCH_REPLY_PREFIX) && !row.relation.startsWith(WATCH_REPLY_PREFIX)
      this.db
        .prepare(
          `UPDATE findings SET about = ?, thread = ?, reply_to = ?, suggested_comment = ?, analysis = ?, topics_json = ?, read_at = ?, updated_at = ?,
                 relation = CASE WHEN ? THEN ? ELSE relation END, starred_at = CASE WHEN ? THEN COALESCE(starred_at, ?) ELSE starred_at END,
                 is_own = CASE WHEN ? THEN 1 ELSE is_own END,
                 reply_count = COALESCE(?, reply_count), score = COALESCE(?, score), stats_at = CASE WHEN ? OR ? THEN ? ELSE stats_at END
           WHERE id = ?`
        )
        .run(item.about, item.thread, item.replyTo, item.comment, item.analysis, JSON.stringify(item.topics), now, now, becomesReply ? 1 : 0, item.relation, becomesReply ? 1 : 0, now, item.own ? 1 : 0, item.replies, item.score, item.replies !== null ? 1 : 0, item.score !== null ? 1 : 0, now, id)
      this.db.prepare('DELETE FROM finding_comments WHERE finding_id = ?').run(id)
      this.keepRead(id, item, now)
      return true
    })()
  }

  /** What stands beside the row of a post: its comments, its pictures and its own text. */
  private keepRead(id: Id, item: WatchItem, now: string): void {
    this.saveThread(id, item.comments, now)
    this.images.save(id, item.images, now)
    this.keepBodyOf(id, item.body, now)
  }

  /** The text a page of the post gave with what the AI recorded, kept for this post (see `applyBody` for the rule). */
  private keepBodyOf(id: Id, text: string | undefined, now: string): void {
    if (text === undefined) return
    if (text === '') this.db.prepare("UPDATE findings SET body = '', body_at = ? WHERE id = ? AND body_at IS NULL").run(now, id)
    else this.db.prepare('UPDATE findings SET body = ?, body_at = ? WHERE id = ? AND (body <> ? OR body_at IS NULL)').run(text, now, id, text)
  }

  /**
   * The numbers a page showed for the posts on it (comments, score), kept for the posts of this channel that the application knows: a post is recorded once, so
   * without this its numbers would stay as they were on the day it was found. A number the page did not give is not touched. Returns how many posts changed.
   */
  applyStats(channelId: Id, stats: readonly { url: string; replies: number | null; score: number | null }[]): number {
    if (stats.length === 0) return 0
    const now = this.now()
    const update = this.db.prepare(
      `UPDATE findings SET reply_count = COALESCE(?, reply_count), score = COALESCE(?, score), stats_at = ?
        WHERE channel_id = ? AND external_id = ? AND (COALESCE(?, reply_count) IS NOT reply_count OR COALESCE(?, score) IS NOT score OR stats_at IS NULL)`
    )
    let changed = 0
    this.db.transaction(() => {
      for (const stat of stats) {
        if (stat.replies === null && stat.score === null) continue
        changed += update.run(stat.replies, stat.score, now, channelId, stat.url, stat.replies, stat.score).changes
      }
    })()
    return changed
  }

  /**
   * Keeps the post's own text a page of the post showed (the page's address is the post's own: found by the address the finding is known by). A text keeps the
   * date it was given; an empty text (a post that plainly has none of its own) is kept only while no page has given a text, so a page that was not loaded yet
   * never wipes a text that was read. Returns how many posts changed.
   */
  applyBody(channelId: Id, url: string, text: string): number {
    if (this.core.services.researchEvidence?.guardsThread(channelId, url)) return 0
    const now = this.now()
    if (text === '') return this.db.prepare("UPDATE findings SET body = '', body_at = ? WHERE channel_id = ? AND (external_id = ? OR url = ?) AND body_at IS NULL").run(now, channelId, url, url).changes
    return this.db.prepare('UPDATE findings SET body = ?, body_at = ? WHERE channel_id = ? AND (external_id = ? OR url = ?) AND (body <> ? OR body_at IS NULL)').run(text, now, channelId, url, url, text).changes
  }

  private saveThread(findingId: Id, comments: WatchComment[], now: string): void {
    const insert = this.db.prepare('INSERT INTO finding_comments (id, finding_id, position, depth, author, text, url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    comments.forEach((c, position) => insert.run(newId(), findingId, position, c.depth, c.author, c.text, c.url, now))
  }

  /** The comments the AI read under a post worth a reply, in reading order; none for a post nobody read. */
  thread(findingId: Id): FindingComment[] {
    return this.db.prepare('SELECT position, depth, author, text, url FROM finding_comments WHERE finding_id = ? ORDER BY position').all(findingId) as FindingComment[]
  }

  /**
   * Posts the AI noted and has not read: a verdict with nothing behind it. The AI is sent back to read them, a few at a time: first the ones it called worth a reply
   * and the ones the owner starred, then the ones found since `since` (the last day or two); the newest first. A post found long ago that nobody starred stays as
   * it is until the owner asks for it to be read.
   */
  unreadPosts(channelId: Id, limit: number, since: string): { url: string; title: string }[] {
    const rows = this.db
      .prepare(
        `SELECT external_id AS url, title FROM findings
          WHERE channel_id = ? AND label = 'notice' AND about = '' AND read_tries < ${WATCH_READ_TRIES} AND (relation LIKE '${WATCH_REPLY_PREFIX}%' OR starred_at IS NOT NULL OR created_at >= ?)
          ORDER BY (is_own = 1) DESC, (relation LIKE '${WATCH_REPLY_PREFIX}%' OR starred_at IS NOT NULL) DESC, created_at DESC, rowid DESC`
      )
      .all(channelId, since) as { url: string; title: string }[]
    return rows.filter((row) => !this.core.services.researchEvidence?.guardsThread(channelId, row.url)).slice(0, limit)
  }

  /**
   * The addresses of the channel's most recent findings (the ones a look in the browser is told it judged already), newest first. A post that waits to be read
   * (see `unreadPosts`, with the same `since`) or an own post scheduled for comment refresh (`excludeUrls`) is not "judged": the look is sent to it by name.
   */
  recentUrls(channelId: Id, limit: number, since: string, excludeUrls?: ReadonlySet<string>): string[] {
    const rows = this.db
      .prepare(
        `SELECT external_id AS id FROM findings
          WHERE channel_id = ? AND NOT (label = 'notice' AND about = '' AND read_tries < ${WATCH_READ_TRIES} AND (relation LIKE '${WATCH_REPLY_PREFIX}%' OR starred_at IS NOT NULL OR created_at >= ?))
          ORDER BY created_at DESC, rowid DESC LIMIT ?`
      )
      .all(channelId, since, limit) as { id: string }[]
    const urls = rows.map((row) => row.id)
    return excludeUrls && excludeUrls.size > 0 ? urls.filter((u) => !excludeUrls.has(u)) : urls
  }

  /** A look was told to read these posts: each one has been offered once more (see `WATCH_READ_TRIES`). */
  markOffered(channelId: Id, urls: string[]): void {
    const bump = this.db.prepare('UPDATE findings SET read_tries = read_tries + 1 WHERE channel_id = ? AND external_id = ?')
    for (const url of urls) bump.run(channelId, url)
  }
}
