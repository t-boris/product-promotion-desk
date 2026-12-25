// The ideas of a product as the database keeps them: how rows are read as ideas (with the posts made from each and, for a mix, the ideas it was
// made of), and how a new idea is added. What the owner may do with an idea is decided in ideas.ts.

import { channelDisplayName } from '../../shared/channel-name'
import { IDEA_SCORE_KEYS, IDEA_SOURCES, IDEA_STATUSES, MAX_IDEA_TITLE, type IdeaPost, type IdeaScores, type IdeaSource, type StudioIdea } from '../../shared/studio'
import { resultsOf, type IdeaPostVersion } from '../../shared/studio-series'
import type { Id, OpportunityState } from '../../shared/types'
import { isRecord, plainText } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { parseList } from './stored-list'

export type IdeaRow = Record<string, unknown>

export const NOT_DELETED = "o.state <> 'cancelled'"
/** The send of a post that was published: where its numbers are kept. */
export const SENT_ACTION = "(SELECT x.id FROM send_actions x WHERE x.opportunity_id = o.id AND x.state = 'confirmed' ORDER BY x.completed_at DESC, x.rowid DESC LIMIT 1)"

const marks = (list: readonly string[]): string => list.map(() => '?').join(',')

/** The four scores as they were stored, or null when the row has none that can be read whole. */
function parseScores(json: unknown): IdeaScores | null {
  if (typeof json !== 'string') return null
  try {
    const value: unknown = JSON.parse(json)
    if (!isRecord(value)) return null
    const scores = {} as IdeaScores
    for (const key of IDEA_SCORE_KEYS) {
      const entry = value[key]
      if (!isRecord(entry) || typeof entry.value !== 'number') return null
      scores[key] = {
        value: entry.value,
        reason: typeof entry.reason === 'string' ? entry.reason : ''
      }
    }
    return scores
  } catch {
    return null
  }
}

/** The numbers the site showed for a sent post, or null when none were read. */
function numbersOf(r: IdeaRow): IdeaPostVersion['numbers'] {
  const read = typeof r.numbers_read_at === 'string' && (r.likes !== null || r.comments !== null || r.views !== null)
  return read ? { likes: (r.likes as number | null) ?? null, comments: (r.comments as number | null) ?? null, views: (r.views as number | null) ?? null } : null
}

const versionOf = (r: IdeaRow, channelName: ReadonlyMap<string, string>): IdeaPostVersion => ({
  opportunityId: r.id as string,
  channel: channelName.get(r.channel_id as string) ?? '',
  angle: (r.angle as string | null) ?? null,
  state: r.state as OpportunityState,
  scheduledAt: (r.scheduled_at as string | null) ?? null,
  sentAt: (r.sent_at as string | null) ?? null,
  numbers: numbersOf(r)
})

/** The title a post is listed under: its own, or the start of its text when it has none. */
function postTitle(r: IdeaRow): string {
  if (typeof r.title === 'string' && r.title.trim() !== '') return r.title
  return typeof r.text === 'string' ? r.text : ''
}

/** The posts made from each of the ideas that were not deleted, by the idea's id and then by the post. */
function postsOf(core: Core, ids: readonly Id[]): Map<string, Map<string, IdeaPost>> {
  const posts = new Map<string, Map<string, IdeaPost>>()
  if (ids.length === 0) return posts
  const channelName = new Map(core.repos.listChannels().map((channel) => [channel.id, channelDisplayName(channel)]))
  const linked = core.db
    .prepare(
      `SELECT l.idea_id, o.id, COALESCE(o.group_id, o.id) AS post, o.channel_id, o.state, o.scheduled_at, d.title, d.text, g.title AS angle,
             a.completed_at AS sent_at, a.likes, a.comments, a.views, a.numbers_read_at
           FROM studio_idea_posts l JOIN opportunities o ON o.id = l.opportunity_id
           LEFT JOIN drafts d ON d.id = (SELECT x.id FROM drafts x WHERE x.opportunity_id = o.id ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1)
           LEFT JOIN studio_angles g ON g.id = l.angle_id
           LEFT JOIN send_actions a ON a.id = ${SENT_ACTION}
           WHERE l.idea_id IN (${marks(ids)}) AND ${NOT_DELETED} ORDER BY o.created_at, o.rowid`
    )
    .all(...ids) as IdeaRow[]
  for (const r of linked) {
    const ofIdea = posts.get(r.idea_id as string) ?? new Map<string, IdeaPost>()
    posts.set(r.idea_id as string, ofIdea)
    const version = versionOf(r, channelName)
    // The versions of a post for several channels are one post: the first one stands for it, and each is listed under it.
    const known = ofIdea.get(r.post as string)
    if (known) known.versions.push(version)
    else ofIdea.set(r.post as string, { opportunityId: r.id as string, title: plainText(postTitle(r), MAX_IDEA_TITLE), versions: [version] })
  }
  return posts
}

function titlesOf(core: Core, ids: readonly Id[]): Map<string, string> {
  if (ids.length === 0) return new Map()
  const rows = core.db.prepare(`SELECT id, title FROM studio_ideas WHERE id IN (${marks(ids)})`).all(...ids) as { id: string; title: string }[]
  return new Map(rows.map((r) => [r.id, r.title]))
}

/** The rows as ideas, each with its posts and, for a mix, the ideas it was made of that are still kept. */
export function ideasOfRows(core: Core, rows: readonly IdeaRow[]): StudioIdea[] {
  const postsByIdea = postsOf(
    core,
    rows.map((r) => r.id as string)
  )
  const parentTitle = titlesOf(core, [...new Set(rows.flatMap((r) => parseList(r.parents_json)))])
  return rows.map((r) => {
    const posts = [...(postsByIdea.get(r.id as string)?.values() ?? [])]
    return {
      id: r.id as string,
      productId: r.product_id as string,
      title: r.title as string,
      detail: r.detail as string,
      source: IDEA_SOURCES.find((source) => source === r.source) ?? 'owner',
      sourceNote: r.source_note as string,
      parents: parseList(r.parents_json).flatMap((id) => (parentTitle.has(id) ? [{ id, title: parentTitle.get(id) as string }] : [])),
      scores: parseScores(r.scores_json),
      platforms: parseList(r.platforms_json),
      status: IDEA_STATUSES.find((status) => status === r.status) ?? 'new',
      posts,
      results: resultsOf(posts),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string
    }
  })
}

/** The ideas with these ids that are still kept, in no particular order. */
export function ideasByIds(core: Core, ids: readonly Id[]): StudioIdea[] {
  if (ids.length === 0) return []
  return ideasOfRows(core, core.db.prepare(`SELECT * FROM studio_ideas WHERE id IN (${marks(ids)})`).all(...ids) as IdeaRow[])
}

export interface NewIdea {
  title: string
  detail: string
  source: IdeaSource
  sourceNote: string
  parents?: Id[]
  scores?: IdeaScores | null
  platforms?: string[]
}

/** Keeps a new idea of a product as `new` and gives its id. */
export function insertIdea(core: Core, productId: Id, idea: NewIdea): Id {
  const id = newId()
  const now = core.clock.now().toISOString()
  core.db
    .prepare("INSERT INTO studio_ideas (id, product_id, title, detail, source, source_note, parents_json, scores_json, platforms_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)")
    .run(id, productId, idea.title, idea.detail, idea.source, idea.sourceNote, JSON.stringify(idea.parents ?? []), idea.scores ? JSON.stringify(idea.scores) : null, JSON.stringify(idea.platforms ?? []), now, now)
  return id
}
