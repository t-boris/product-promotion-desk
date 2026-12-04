// What the application already knows about a product that an idea for a post can grow from, read as it is stored: the themes of the Feed with the
// idea the AI gave for each, the audience's own questions and objections, the dates ahead, and the owner's notes no post was written from. The
// Studio's knowledge gives them to the AI, and the Ideas board offers each as an idea with one press. Nothing here asks the AI.

import { daysUntil } from '../../shared/seasonal'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { eventsAhead } from '../pipeline/seasonal'

export interface FeedThemeMaterial {
  name: string
  summary: string
  idea: string
}

/**
 * The themes of the product's Feed analyses, the newest analysis first; a theme named in several analyses (one channel, all channels, another period)
 * is taken once, from the newest. An analysis that cannot be read is passed over.
 */
export function feedThemesOf(core: Core, productId: Id): FeedThemeMaterial[] {
  const rows = core.db.prepare('SELECT result_json FROM feed_analyses WHERE product_id = ? ORDER BY created_at DESC, rowid DESC').all(productId) as { result_json: string }[]
  const seen = new Set<string>()
  const themes: FeedThemeMaterial[] = []
  for (const row of rows) {
    let stored: unknown
    try {
      stored = JSON.parse(row.result_json)
    } catch {
      continue
    }
    const list = (stored as { themes?: unknown } | null)?.themes
    if (!Array.isArray(list)) continue
    for (const entry of list as Record<string, unknown>[]) {
      const name = typeof entry?.name === 'string' ? entry.name.trim() : ''
      const key = name.toLowerCase()
      if (name === '' || seen.has(key)) continue
      seen.add(key)
      themes.push({
        name,
        summary: typeof entry.summary === 'string' ? entry.summary : '',
        idea: typeof entry.idea === 'string' ? entry.idea : ''
      })
    }
  }
  return themes
}

export interface AudienceWordMaterial {
  kind: string
  text: string
}

/** What the audience asks and objects to, in its own words: the entries said in the most posts first. The owner's hidden ones are left out. */
export function audienceQuestionsOf(core: Core, productId: Id, limit: number): AudienceWordMaterial[] {
  return core.db
    .prepare(
      `SELECT w.kind, w.text, COUNT(p.finding_id) AS n FROM audience_words w LEFT JOIN audience_word_posts p ON p.word_id = w.id
       WHERE w.product_id = ? AND w.hidden = 0 AND w.kind IN ('question', 'objection') GROUP BY w.id ORDER BY n DESC, w.updated_at DESC, w.rowid DESC LIMIT ?`
    )
    .all(productId, limit)
    .map((r) => ({
      kind: (r as { kind: string }).kind,
      text: (r as { text: string }).text
    }))
}

export interface DateMaterial {
  key: string
  name: string
  /** The local day, "2026-12-24". */
  day: string
  /** Whole days from today; 0 is today. */
  inDays: number
}

const localDayOf = (ms: number): string => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The dates of the product's calendars and the owner's own dates that are ahead, the nearest first; those the owner skipped are left out. */
export function datesAheadOf(core: Core, productId: Id): DateMaterial[] {
  const nowMs = core.clock.now().getTime()
  const skipped = new Set((core.db.prepare('SELECT event_key FROM seasonal_skipped WHERE product_id = ?').all(productId) as { event_key: string }[]).map((r) => r.event_key))
  return eventsAhead(core, productId, nowMs)
    .filter((event) => !skipped.has(event.key))
    .sort((a, b) => a.atMs - b.atMs)
    .map((event) => ({
      key: event.key,
      name: event.name,
      day: localDayOf(event.atMs),
      inDays: daysUntil(event.atMs, nowMs)
    }))
}

export interface NoteMaterial {
  id: Id
  text: string
  /** A post was written from it already. */
  used: boolean
}

/** The owner's notes about what they did, the newest first. */
export function notesOf(core: Core, productId: Id): NoteMaterial[] {
  const rows = core.db.prepare('SELECT id, text, used_in_opportunity_id FROM product_updates WHERE product_id = ? ORDER BY created_at DESC, rowid DESC').all(productId) as {
    id: string
    text: string
    used_in_opportunity_id: string | null
  }[]
  return rows.map((r) => ({
    id: r.id,
    text: r.text,
    used: r.used_in_opportunity_id !== null
  }))
}
