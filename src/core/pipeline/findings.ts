// SQL access for the findings of the AI triage (DEC-040): one row per post of a channel that was judged, by its title first and, when it was relevant,
// by reading it. A finding is not work to approve: it carries no draft, no approval and no send. The only link to the work of the owner is
// `opportunity_id`, set when a post was worth a reply and its ordinary `new_post` opportunity was opened (or was there already).
//
// The posts as the Feed shows them are here; the rest is kept by subject: the judging of posts (finding-verdicts.ts), what the AI saw of them in the browser
// (finding-watched.ts), the owner's own posts (finding-own-posts.ts) and the pictures (finding-images.ts).

import { ApiError } from '../../shared/api'
import type { Account, Channel, Finding, FindingCard, FindingComment, FindingCounts, FindingLabel, FindingPicture, FindingTag, Id } from '../../shared/types'
import type { WatchItem } from '../browser-agent/watch'
import type { Core } from '../core'
import type { Db } from '../db/database'
import type { RemoteDiscussion } from '../ports'
import { mapFinding } from '../repos'
import { FindingImages } from './finding-images'
import { OwnPostFindings } from './finding-own-posts'
import { FindingVerdicts, type ReadSettlement } from './finding-verdicts'
import { WatchedFindings } from './finding-watched'

export { MAX_ATTEMPTS, POST_GONE, SKIP_KEEP_DAYS, UNJUDGED_RELATION, UNREADABLE_RELATION, type ReadSettlement } from './finding-verdicts'

type Row = Record<string, unknown>
type Bindable = string | number | null

export const DEFAULT_LIST_LIMIT = 100
export const MAX_LIST_LIMIT = 300

const LABELS: readonly FindingLabel[] = ['reply', 'notice', 'skip']

export interface FindingFilter {
  productId: Id
  channelId?: Id
  labels?: FindingLabel[]
  limit?: number
}

export class FindingStore {
  private readonly verdicts: FindingVerdicts
  private readonly watched: WatchedFindings
  private readonly ownPosts: OwnPostFindings
  private readonly images: FindingImages

  constructor(private readonly core: Core) {
    this.verdicts = new FindingVerdicts(core)
    this.images = new FindingImages(core)
    this.watched = new WatchedFindings(core, this.images)
    this.ownPosts = new OwnPostFindings(core)
  }

  private get db(): Db {
    return this.core.db
  }

  private now(): string {
    return this.core.clock.now().toISOString()
  }

  /** Tells every connected UI that findings (listed with the Feed) changed. There is no scope of their own (DEC-040): the Feed listens to this one. */
  notify(): void {
    this.core.events.changed('opportunities')
  }

  // ───────────── what the API shows ─────────────

  /** One finding by its id; refused when it is not there. */
  get(id: Id): Finding {
    const row = this.db.prepare('SELECT * FROM findings WHERE id = ?').get(id) as Record<string, unknown> | undefined
    if (!row) throw new ApiError('not_found', 'The post was not found. It may have been removed.')
    return mapFinding(row)
  }

  /**
   * The posts the AI noted (a notice or a reply) that the application first saw from `from` up to (not including) `to`, the newest first, at most `limit`, and how
   * many there are in all. Posts judged not relevant are not among them. These are the posts the analysis of the Feed is made of.
   */
  notedBetween(productId: Id, channelId: Id | null, from: string, to: string, limit: number): { findings: Finding[]; total: number } {
    const where = `product_id = ? AND label IN ('reply', 'notice') AND created_at >= ? AND created_at < ?${channelId !== null ? ' AND channel_id = ?' : ''}`
    const args: Bindable[] = [productId, from, to, ...(channelId !== null ? [channelId] : [])]
    const rows = this.db.prepare(`SELECT * FROM findings WHERE ${where} ORDER BY created_at DESC, id LIMIT ?`).all(...args, limit) as Row[]
    const total = (this.db.prepare(`SELECT COUNT(*) AS n FROM findings WHERE ${where}`).get(...args) as { n: number }).n
    return { findings: rows.map(mapFinding), total }
  }

  /** The posts of these ids, for the card of the analysis (a post that is gone is left out). */
  byIds(ids: readonly Id[]): Finding[] {
    if (ids.length === 0) return []
    const out: Finding[] = []
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200)
      const rows = this.db.prepare(`SELECT * FROM findings WHERE id IN (${part.map(() => '?').join(',')})`).all(...part) as Row[]
      out.push(...rows.map(mapFinding))
    }
    return out
  }

  /** Newest post first. Findings without a label (pending, or waiting to be read) are listed only when no label is asked for. */
  list(filter: FindingFilter): FindingCard[] {
    const where = ['f.product_id = ?']
    const params: Bindable[] = [filter.productId]
    if (filter.channelId) {
      where.push('f.channel_id = ?')
      params.push(filter.channelId)
    }
    if (filter.labels && filter.labels.length > 0) {
      where.push(`f.label IN (${filter.labels.map(() => '?').join(', ')})`)
      params.push(...filter.labels)
    }
    const asked = typeof filter.limit === 'number' && Number.isFinite(filter.limit) ? Math.floor(filter.limit) : DEFAULT_LIST_LIMIT
    const limit = Math.min(MAX_LIST_LIMIT, Math.max(1, asked))
    const rows = this.db
      .prepare(
        `SELECT f.*, COALESCE(NULLIF(c.name, ''), c.target) AS channel_target, c.platform AS channel_platform
           FROM findings f JOIN channels c ON c.id = f.channel_id
          WHERE ${where.join(' AND ')}
          ORDER BY COALESCE(f.posted_at, f.created_at) DESC, f.rowid DESC LIMIT ?`
      )
      .all(...params, limit) as Row[]
    const tags = this.tagsOf(rows.map((row) => row.id as Id))
    return rows.map((row) => ({ finding: mapFinding(row), channelTarget: row.channel_target as string, channelPlatform: row.channel_platform as string, tags: tags.get(row.id as Id) ?? [] }))
  }

  /** The tags of these posts, the shortest name first; a post with none is not in the map. */
  tagsOf(ids: readonly Id[]): Map<Id, FindingTag[]> {
    const map = new Map<Id, FindingTag[]>()
    for (let i = 0; i < ids.length; i += 400) {
      const part = ids.slice(i, i + 400)
      const rows = this.db
        .prepare(
          `SELECT ft.finding_id AS finding_id, t.id AS id, t.name AS name FROM finding_tags ft JOIN tags t ON t.id = ft.tag_id
            WHERE ft.finding_id IN (${part.map(() => '?').join(',')}) ORDER BY LENGTH(t.name), t.name`
        )
        .all(...part) as { finding_id: Id; id: Id; name: string }[]
      for (const row of rows) map.set(row.finding_id, [...(map.get(row.finding_id) ?? []), { id: row.id, name: row.name }])
    }
    return map
  }

  /**
   * The counts of a product, or of one of its channels (the screen counts what it shows). "Waiting for the AI" counts only what the AI will actually
   * be given: a post of a thread that a research study guards is never judged, so it is not waiting (`waiting`, `unlabelled` and `byStage` skip it too).
   */
  counts(productId: Id, channelId?: Id): FindingCounts {
    const scope = [productId, channelId ?? null, channelId ?? null]
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(label = 'notice' AND seen_at IS NULL), 0) AS unseen,
                COALESCE(SUM(label = 'notice'), 0) AS notices,
                COALESCE(SUM(label = 'skip'), 0) AS skipped
           FROM findings WHERE product_id = ? AND (? IS NULL OR channel_id = ?)`
      )
      .get(...scope) as { unseen: number; notices: number; skipped: number }
    const unlabelled = this.db
      .prepare('SELECT channel_id AS channelId, external_id AS externalId FROM findings WHERE product_id = ? AND (? IS NULL OR channel_id = ?) AND label IS NULL')
      .all(...scope) as { channelId: Id; externalId: string }[]
    const pending = unlabelled.filter((post) => !this.core.services.researchEvidence?.guardsThread(post.channelId, post.externalId)).length
    return { unseenNotices: row.unseen, notices: row.notices, skipped: row.skipped, pending }
  }

  /** Stars a post or takes the star off. Refused when there is no such post. `updated_at` stays: a star is the owner's mark, not the AI's judgment. */
  setStarred(id: Id, starred: boolean): void {
    const changed = this.db.prepare('UPDATE findings SET starred_at = ? WHERE id = ?').run(starred ? this.now() : null, id).changes
    if (changed === 0) throw new ApiError('not_found', 'The post was not found. It may have been removed.')
  }

  /**
   * The owner looked at these. Ids that are not findings are ignored. Returns how many findings changed. `updated_at` is left alone on purpose: it is the
   * time of the judgment, and `recentJudgment` must not take the owner's looking for the engine's work.
   */
  markSeen(ids: Id[]): number {
    const now = this.now()
    let changed = 0
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500)
      changed += this.db.prepare(`UPDATE findings SET seen_at = ? WHERE seen_at IS NULL AND id IN (${chunk.map(() => '?').join(', ')})`).run(now, ...chunk).changes
    }
    return changed
  }

  /**
   * The owner asks to read these again (Mark as unread): they count as unseen once more. Ids that are not findings, and findings not seen, are left as they
   * are. Returns how many findings changed. `updated_at` is left alone for the reason `markSeen` gives.
   */
  markUnseen(ids: Id[]): number {
    let changed = 0
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500)
      changed += this.db.prepare(`UPDATE findings SET seen_at = NULL WHERE seen_at IS NOT NULL AND id IN (${chunk.map(() => '?').join(', ')})`).run(...chunk).changes
    }
    return changed
  }

  // ───────────── judging the posts a listing found (finding-verdicts.ts) ─────────────

  addPending(productId: Id, channelId: Id, post: RemoteDiscussion, firstLook: boolean): boolean {
    return this.verdicts.addPending(productId, channelId, post, firstLook)
  }

  has(channelId: Id, externalId: string): boolean {
    return this.verdicts.has(channelId, externalId)
  }

  pending(channelId: Id, limit: number): Finding[] {
    return this.verdicts.pending(channelId, limit)
  }

  waiting(channelId: Id, limit: number): Finding[] {
    return this.verdicts.waiting(channelId, limit)
  }

  listedThrough(channelId: Id): string | null {
    return this.verdicts.listedThrough(channelId)
  }

  setListedThrough(channelId: Id, iso: string): void {
    this.verdicts.setListedThrough(channelId, iso)
  }

  unlabelled(channelId: Id): number {
    return this.verdicts.unlabelled(channelId)
  }

  judgeTitle(id: Id, verdict: { relevant: boolean; why: string }): boolean {
    return this.verdicts.judgeTitle(id, verdict)
  }

  settleRead(id: Id, settlement: ReadSettlement): boolean {
    return this.verdicts.settleRead(id, settlement)
  }

  recordUnusable(ids: Id[]): Id[] {
    return this.verdicts.recordUnusable(ids)
  }

  recordUnreadable(ids: Id[]): Id[] {
    return this.verdicts.recordUnreadable(ids)
  }

  recentJudgment(sinceIso: string): boolean {
    return this.verdicts.recentJudgment(sinceIso)
  }

  pruneSkipped(): number {
    return this.verdicts.pruneSkipped()
  }

  // ───────────── what the AI saw of the posts in the browser (finding-watched.ts) ─────────────

  addWatched(productId: Id, channelId: Id, item: WatchItem, firstLook: boolean): boolean {
    return this.watched.addWatched(productId, channelId, item, firstLook)
  }

  applyRead(id: Id, item: WatchItem, now?: string): boolean {
    return this.watched.applyRead(id, item, now)
  }

  applyStats(channelId: Id, stats: readonly { url: string; replies: number | null; score: number | null }[]): number {
    return this.watched.applyStats(channelId, stats)
  }

  applyBody(channelId: Id, url: string, text: string): number {
    return this.watched.applyBody(channelId, url, text)
  }

  thread(findingId: Id): FindingComment[] {
    return this.watched.thread(findingId)
  }

  unreadPosts(channelId: Id, limit: number, since: string): { url: string; title: string }[] {
    return this.watched.unreadPosts(channelId, limit, since)
  }

  recentUrls(channelId: Id, limit: number, since: string, excludeUrls?: ReadonlySet<string>): string[] {
    return this.watched.recentUrls(channelId, limit, since, excludeUrls)
  }

  markOffered(channelId: Id, urls: string[]): void {
    this.watched.markOffered(channelId, urls)
  }

  // ───────────── the owner's own posts (finding-own-posts.ts) ─────────────

  syncOwnPublished(channel: Channel, account: Account, hosts: readonly string[], windowDays?: number): number {
    return this.ownPosts.syncOwnPublished(channel, account, hosts, windowDays)
  }

  ownPostsToWatch(channelId: Id, limit: number, since: string, recheckBefore: string): { url: string; title: string }[] {
    return this.ownPosts.ownPostsToWatch(channelId, limit, since, recheckBefore)
  }

  // ───────────── the pictures (finding-images.ts) ─────────────

  pictures(findingId: Id): FindingPicture[] {
    return this.images.of(findingId)
  }

  pictureFile(id: Id): { file: string; mime: string; position: number } | null {
    return this.images.file(id)
  }

  waitingPictures(limit: number): { id: Id; url: string }[] {
    return this.images.waiting(limit)
  }

  setPictureFile(id: Id, picture: { file: string; mime: string; bytes: number; width: number | null; height: number | null }): void {
    this.images.setFile(id, picture)
  }

  failPicture(id: Id, failure: string): void {
    this.images.fail(id, failure)
  }
}

// ───────────── the handlers' argument checks ─────────────

export function checkLabels(value: unknown): FindingLabel[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value) || value.some((l) => typeof l !== 'string' || !(LABELS as readonly string[]).includes(l))) {
    throw new ApiError('invalid_input', `labels must be a list of ${LABELS.join(', ')}.`)
  }
  return value as FindingLabel[]
}

export function checkIds(value: unknown): Id[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) throw new ApiError('invalid_input', 'ids must be a list of finding ids.')
  return value as Id[]
}
