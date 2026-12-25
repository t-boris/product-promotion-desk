// The owner's own published posts among the findings (B4, DEC-099): they are registered from what was sent, and the look in the browser goes back to them
// for new comments.

import type { Account, Channel, Draft, Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { canonicalWatchUrl, OWN_POST_WATCH_DAYS } from '../browser-agent/watch'
import type { Core } from '../core'
import { newId, type Db } from '../db/database'
import { MAX_STORED_AUTHOR, MAX_STORED_TITLE } from './finding-limits'

/** What an own post is called in the Feed: its title, or the first line of its text that says something. */
function ownPostTitle(draft: Draft | null): string {
  const firstLine = (draft?.text ?? '').split('\n').map((l) => l.trim()).find((l) => l !== '') ?? ''
  return oneLine(draft?.title?.trim() || firstLine || 'Your post', MAX_STORED_TITLE)
}

export class OwnPostFindings {
  constructor(private readonly core: Core) {}

  private get db(): Db {
    return this.core.db
  }

  /**
   * Registers recent confirmed standalone posts published on this channel (with a known `result_url` on the channel's hosts) as own findings
   * (`is_own = 1`) so browser watching checks them first for new comments and shows them at the top of Feed (B4, DEC-099).
   */
  syncOwnPublished(channel: Channel, account: Account, hosts: readonly string[], windowDays = OWN_POST_WATCH_DAYS): number {
    const since = new Date(this.core.clock.now().getTime() - windowDays * 86_400_000).toISOString()
    const rows = this.db
      .prepare(
        `SELECT o.id AS opp_id, a.result_url AS url, COALESCE(a.completed_at, a.attempted_at) AS at
           FROM send_actions a
           JOIN opportunities o ON o.id = a.opportunity_id
          WHERE o.channel_id = ? AND o.kind = 'standalone' AND a.state = 'confirmed'
            AND a.result_url IS NOT NULL AND a.result_url <> ''
            AND COALESCE(a.completed_at, a.attempted_at) >= ?
          ORDER BY COALESCE(a.completed_at, a.attempted_at) DESC
          LIMIT 20`
      )
      .all(channel.id, since) as { opp_id: Id; url: string; at: string }[]
    if (rows.length === 0) return 0
    const author = oneLine(account.identity ?? account.label, MAX_STORED_AUTHOR)
    let added = 0
    this.db.transaction(() => {
      for (const row of rows) {
        const url = canonicalWatchUrl(row.url, [...hosts])
        if (!url) continue
        const title = ownPostTitle(this.core.repos.latestDraft(row.opp_id))
        const info = this.db
          .prepare(
            `INSERT INTO findings (id, product_id, channel_id, external_id, title, url, author, posted_at, stage, label, relation, about, thread, reply_to, suggested_comment, analysis, topics_json, read_at, is_own, first_look, opportunity_id, seen_at, starred_at, reply_count, score, stats_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'read', 'notice', 'Your own post — watching for new comments.', '', '', '', '', '', '[]', NULL, 1, 0, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)
             ON CONFLICT (channel_id, external_id) DO UPDATE SET is_own = 1`
          )
          .run(newId(), channel.productId, channel.id, url, title, url, author, row.at, row.at, row.at)
        if (info.changes > 0) added += 1
      }
    })()
    return added
  }

  /**
   * Recent own posts of this channel (`is_own = 1`) that should be checked first in browser watch for new comments (B4, DEC-099):
   * never read yet, or last read before `recheckBefore`.
   */
  ownPostsToWatch(channelId: Id, limit: number, since: string, recheckBefore: string): { url: string; title: string }[] {
    return this.db
      .prepare(
        `SELECT external_id AS url, title FROM findings
          WHERE channel_id = ? AND is_own = 1 AND label = 'notice' AND created_at >= ?
            AND (read_at IS NULL OR read_at < ?)
          ORDER BY (read_at IS NULL) DESC, COALESCE(read_at, created_at) ASC, created_at DESC LIMIT ?`
      )
      .all(channelId, since, recheckBefore, limit) as { url: string; title: string }[]
  }
}
