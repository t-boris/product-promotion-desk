// What a page of a product's people is asked for, as SQL: the search, the filters, the chips with their numbers, the order. `People.page` puts the
// conditions together; a person is `p` in every one of them.

import { INTERACTION_KINDS, type InteractionKind, type PeopleCounts, type PeoplePageQuery } from '../../shared/people'
import type { Id } from '../../shared/types'
import type { Clock } from '../ports'
import type { Db } from '../db/database'

export type Bindable = string | number | null

/** A piece of a WHERE clause with the values it binds, in order. */
export interface Condition {
  sql: string
  params: Bindable[]
}

/** The name of the SQL function that lowers the case of any script: SQLite's own LIKE and lower() know only ASCII, and the owner's notes may be in any language. */
export const FOLD = 'people_fold'
const DAY_MS = 24 * 60 * 60 * 1000

export const ORDER: Record<NonNullable<PeoplePageQuery['sort']>, string> = {
  // The latest met first; a person the application never met stands where the owner's last edit puts them.
  last: 'COALESCE(p.last_seen_at, p.updated_at) DESC, p.rowid DESC',
  times: 'p.times DESC, COALESCE(p.last_seen_at, p.updated_at) DESC, p.rowid DESC',
  // The latest newcomers first.
  first: 'COALESCE(p.first_seen_at, p.created_at) DESC, p.rowid DESC',
  name: 'p.handle_key ASC, p.rowid ASC'
}

const MARK: Record<NonNullable<PeoplePageQuery['mark']>, string> = { notes: "p.note <> ''", owed: "p.owed <> ''", testimonials: "p.testimonial <> ''", mine: "p.origin = 'owner'" }

export const allOf = (conditions: readonly Condition[]): Condition => ({ sql: conditions.map((c) => c.sql).join(' AND '), params: conditions.flatMap((c) => c.params) })

/** What was typed into the search, as it is compared; empty for no search. */
export const searchWords = (query: unknown): string => (typeof query === 'string' ? query.trim().toLowerCase() : '')

/** The words anywhere in a text, for LIKE with the escape character "\\". */
export const likeOf = (words: string): string => `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

/** The meetings that count: in the chosen channel, in the chosen period. Empty when neither is chosen. */
export function meetingScope(args: PeoplePageQuery, clock: Clock): Condition[] {
  const scope: Condition[] = []
  if (typeof args.channelId === 'string' && args.channelId !== '') scope.push({ sql: 'i.channel_id = ?', params: [args.channelId] })
  if (typeof args.sinceDays === 'number' && Number.isFinite(args.sinceDays) && args.sinceDays > 0) {
    scope.push({ sql: 'i.at >= ?', params: [new Date(clock.now().getTime() - args.sinceDays * DAY_MS).toISOString()] })
  }
  return scope
}

/** The person was met in this scope, in one of these ways (null: in any). */
function met(meeting: readonly Condition[], kinds: readonly InteractionKind[] | null): Condition {
  const counts = allOf([{ sql: 'i.person_id = p.id', params: [] }, ...meeting])
  return {
    sql: `EXISTS (SELECT 1 FROM people_interactions i WHERE ${counts.sql}${kinds ? ` AND i.kind IN (${kinds.map(() => '?').join(',')})` : ''})`,
    params: [...counts.params, ...(kinds ?? [])]
  }
}

/** The people the chips are counted among: under the search, the platform, the channel and the period only. */
export function peopleScope(productId: Id, args: PeoplePageQuery, meeting: readonly Condition[]): Condition[] {
  // A joined name is never a row of the list: the person it is joined to is, and is found by it.
  const scope: Condition[] = [{ sql: 'p.product_id = ? AND p.removed_at IS NULL AND p.merged_into IS NULL', params: [productId] }]
  const query = searchWords(args.query)
  if (query !== '') {
    const like = likeOf(query)
    scope.push({
      sql: `(${FOLD}(p.handle || char(10) || p.where_met || char(10) || p.note || char(10) || p.owed || char(10) || p.testimonial) LIKE ? ESCAPE '\\'
          OR EXISTS (SELECT 1 FROM people n WHERE n.product_id = p.product_id AND n.merged_into = p.id AND ${FOLD}(n.handle) LIKE ? ESCAPE '\\'))`,
      params: [like, like]
    })
  }
  if (typeof args.platform === 'string' && args.platform !== '') {
    scope.push({
      sql: '(p.platform = ? OR EXISTS (SELECT 1 FROM people n WHERE n.product_id = p.product_id AND n.merged_into = p.id AND n.platform = ?))',
      params: [args.platform, args.platform]
    })
  }
  if (meeting.length > 0) scope.push(met(meeting, null))
  return scope
}

/** What the chosen chips narrow the list to; empty when none is chosen. */
export function chosenChips(args: PeoplePageQuery, meeting: readonly Condition[]): Condition[] {
  const chosen: Condition[] = []
  const kinds = Array.isArray(args.kinds) ? INTERACTION_KINDS.filter((kind) => args.kinds?.includes(kind)) : []
  if (kinds.length > 0) chosen.push(met(meeting, kinds))
  if (typeof args.follows === 'boolean') chosen.push({ sql: `p.follows = ${args.follows ? 1 : 0}`, params: [] })
  if (args.mark && MARK[args.mark]) chosen.push({ sql: MARK[args.mark], params: [] })
  return chosen
}

/** How many people of the scope each chip would show. */
export function countChips(db: Db, scope: readonly Condition[], meeting: readonly Condition[]): PeopleCounts {
  const columns: Condition[] = [{ sql: 'COUNT(*) AS n_all', params: [] }]
  for (const kind of INTERACTION_KINDS) {
    const one = met(meeting, [kind])
    columns.push({ sql: `COALESCE(SUM(${one.sql}), 0) AS n_${kind}`, params: one.params })
  }
  for (const [mark, sql] of Object.entries(MARK)) columns.push({ sql: `COALESCE(SUM(${sql}), 0) AS n_${mark}`, params: [] })
  const where = allOf(scope)
  const counted = db.prepare(`SELECT ${columns.map((c) => c.sql).join(', ')} FROM people p WHERE ${where.sql}`).get(...columns.flatMap((c) => c.params), ...where.params) as Record<string, number>
  return {
    all: counted.n_all,
    comment: counted.n_comment,
    reply: counted.n_reply,
    mention: counted.n_mention,
    follow: counted.n_follow,
    like: counted.n_like,
    notes: counted.n_notes,
    owed: counted.n_owed,
    testimonials: counted.n_testimonials,
    mine: counted.n_mine
  }
}
