// The people met while promoting a product. A person is here because the owner typed them in (DEC-066) or because the application read that they
// commented under the owner's own post, answered the owner, named the owner, follow or liked (`PeopleBook`; `origin` says which). The notes, what is owed and the testimonial are
// the owner's own on every person: kept on this computer, never given to the AI and never posted. A testimonial is kept with where it was said and
// whether its author let it be quoted. Nothing here asks the AI.
//
// The list can be thousands of rows, so it is searched, filtered, ordered and cut into pages in SQL.
//
// Decisions kept here:
//  - `updated_at` is the owner's last edit only. What the application reads moves `last_seen_at`, and the list is ordered by that; a person the
//    application never met takes the place of their last edit in that order.
//  - `owner_at` is when the owner added a person or first wrote about them (a note, something owed, a testimonial). The "people" goal counts by it.
//  - A person the application met keeps the handle and the platform the site gave: the owner edits only the owner's fields of them.
//  - Deleting a person the application met hides them (`removed_at`) and wipes what the owner wrote: the row stays so that the next reading finds the
//    same person and does not add them again. A person only the owner typed, whom the application never met, is deleted outright.
//  - Typing by hand a person the application met already (the same platform and handle) does not make a second one: that person becomes the
//    owner's (`origin` 'owner'), comes back if it was hidden, and keeps its meetings.
//  - The cap of 500 counts only the people the owner added by hand.
import { ApiError } from '../../shared/api'
import {
  INTERACTION_KINDS,
  MAX_HANDLE,
  MAX_NOTE,
  MAX_OWED,
  MAX_PEOPLE,
  MAX_SOURCE,
  MAX_TESTIMONIAL,
  MAX_WHERE,
  PEOPLE_PAGE_DEFAULT,
  PEOPLE_PAGE_MAX,
  PERMISSIONS,
  handleKey,
  profileUrlOf,
  type InteractionKind,
  type PeopleCounts,
  type PeoplePage,
  type PeoplePageQuery,
  type Permission,
  type Person,
  type PersonDetail,
  type PersonFields,
  type PersonInteraction,
  type PersonOrigin
} from '../../shared/people'
import type { Id } from '../../shared/types'
import { oneLine, plainText } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'

type Row = Record<string, unknown>
type Bindable = string | number | null

const mapPerson = (r: Row): Person => ({
  id: r.id as string,
  productId: r.product_id as string,
  handle: r.handle as string,
  platform: r.platform as string,
  where: r.where_met as string,
  note: r.note as string,
  owed: r.owed as string,
  testimonial: r.testimonial as string,
  testimonialSource: r.testimonial_source as string,
  permission: r.permission as Permission,
  origin: (r.origin === 'app' ? 'app' : 'owner') satisfies PersonOrigin,
  profileUrl: r.profile_url as string,
  firstSeenAt: (r.first_seen_at as string | null) ?? null,
  lastSeenAt: (r.last_seen_at as string | null) ?? null,
  lastKind: INTERACTION_KINDS.find((kind) => kind === r.last_kind) ?? '',
  times: r.times as number,
  follows: r.follows === 1,
  followedAt: (r.followed_at as string | null) ?? null,
  createdAt: r.created_at as string,
  updatedAt: r.updated_at as string
})

const mapInteraction = (r: Row): PersonInteraction => ({
  id: String(r.id),
  kind: r.kind as InteractionKind,
  at: r.at as string,
  url: r.url as string,
  postTitle: r.post_title as string,
  text: r.text as string,
  channelId: (r.channel_id as string | null) ?? null,
  channelName: typeof r.channel_name === 'string' && r.channel_name.trim() !== '' ? r.channel_name : ((r.channel_target as string | null) ?? ''),
  // A channel that is gone no longer says its platform: the person's own does.
  platform: (r.channel_platform as string | null) ?? (r.person_platform as string)
})

/** The name of the SQL function that lowers the case of any script: SQLite's own LIKE and lower() know only ASCII, and the owner's notes may be in any language. */
const FOLD = 'people_fold'
const DAY_MS = 24 * 60 * 60 * 1000
const DETAIL_INTERACTIONS = 50

const ORDER: Record<NonNullable<PeoplePageQuery['sort']>, string> = {
  // The latest met first; a person the application never met stands where the owner's last edit puts them.
  last: 'COALESCE(p.last_seen_at, p.updated_at) DESC, p.rowid DESC',
  times: 'p.times DESC, COALESCE(p.last_seen_at, p.updated_at) DESC, p.rowid DESC',
  // The latest newcomers first.
  first: 'COALESCE(p.first_seen_at, p.created_at) DESC, p.rowid DESC',
  name: 'p.handle_key ASC, p.rowid ASC'
}

const MARK: Record<NonNullable<PeoplePageQuery['mark']>, string> = { notes: "p.note <> ''", owed: "p.owed <> ''", testimonials: "p.testimonial <> ''", mine: "p.origin = 'owner'" }

const wholeNumber = (value: unknown, fallback: number, min: number, max: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback)

export class People {
  constructor(private readonly core: Core) {
    core.db.function(FOLD, { deterministic: true }, (text: unknown) => (typeof text === 'string' ? text.toLowerCase() : ''))
  }

  /** The first 500 of a product's people, the latest met first: for the screen that still shows the list whole. */
  list(args: { productId: Id }): Person[] {
    return this.page({ productId: args.productId, limit: MAX_PEOPLE }, MAX_PEOPLE).people
  }

  /**
   * One page of a product's people. `counts` say how many each chip would show under the same search, platform, channel and period, whatever kinds,
   * follows and mark are chosen now. A channel or a period keeps only the people met there or then, so a person the owner typed and nobody met is
   * not among them.
   */
  page(args: PeoplePageQuery, maxLimit = PEOPLE_PAGE_MAX): PeoplePage {
    const product = found(() => this.core.repos.product(requireText(args.productId, 'The product')), 'The product')
    const limit = wholeNumber(args.limit, PEOPLE_PAGE_DEFAULT, 1, maxLimit)
    const offset = wholeNumber(args.offset, 0, 0, Number.MAX_SAFE_INTEGER)

    // A meeting that counts: in the chosen channel, in the chosen period, and (for a kind) of that kind.
    const meetWhere: string[] = ['i.person_id = p.id']
    const meetParams: Bindable[] = []
    if (typeof args.channelId === 'string' && args.channelId !== '') {
      meetWhere.push('i.channel_id = ?')
      meetParams.push(args.channelId)
    }
    if (typeof args.sinceDays === 'number' && Number.isFinite(args.sinceDays) && args.sinceDays > 0) {
      meetWhere.push('i.at >= ?')
      meetParams.push(new Date(this.core.clock.now().getTime() - args.sinceDays * DAY_MS).toISOString())
    }
    const met = (kinds: readonly InteractionKind[] | null): { sql: string; params: Bindable[] } => ({
      sql: `EXISTS (SELECT 1 FROM people_interactions i WHERE ${meetWhere.join(' AND ')}${kinds ? ` AND i.kind IN (${kinds.map(() => '?').join(',')})` : ''})`,
      params: [...meetParams, ...(kinds ?? [])]
    })

    const where: string[] = ['p.product_id = ?', 'p.removed_at IS NULL']
    const params: Bindable[] = [product.id]
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
    if (query !== '') {
      where.push(`${FOLD}(p.handle || char(10) || p.where_met || char(10) || p.note || char(10) || p.owed || char(10) || p.testimonial) LIKE ? ESCAPE '\\'`)
      params.push(`%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    }
    if (typeof args.platform === 'string' && args.platform !== '') {
      where.push('p.platform = ?')
      params.push(args.platform)
    }
    if (meetParams.length > 0) {
      const any = met(null)
      where.push(any.sql)
      params.push(...any.params)
    }

    // The chips: counted under the search, the platform, the channel and the period only.
    const countSql: string[] = ['COUNT(*) AS n_all']
    const countParams: Bindable[] = []
    for (const kind of INTERACTION_KINDS) {
      const one = met([kind])
      countSql.push(`COALESCE(SUM(${one.sql}), 0) AS n_${kind}`)
      countParams.push(...one.params)
    }
    for (const [mark, sql] of Object.entries(MARK)) countSql.push(`COALESCE(SUM(${sql}), 0) AS n_${mark}`)
    const counted = this.core.db.prepare(`SELECT ${countSql.join(', ')} FROM people p WHERE ${where.join(' AND ')}`).get(...countParams, ...params) as Record<string, number>
    const counts: PeopleCounts = {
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

    // The list: the same, narrowed by the chips that are chosen.
    const kinds = Array.isArray(args.kinds) ? INTERACTION_KINDS.filter((kind) => args.kinds?.includes(kind)) : []
    if (kinds.length > 0) {
      const some = met(kinds)
      where.push(some.sql)
      params.push(...some.params)
    }
    if (typeof args.follows === 'boolean') where.push(`p.follows = ${args.follows ? 1 : 0}`)
    if (args.mark && MARK[args.mark]) where.push(MARK[args.mark])
    const narrowed = kinds.length > 0 || typeof args.follows === 'boolean' || Boolean(args.mark && MARK[args.mark])
    const total = narrowed ? (this.core.db.prepare(`SELECT COUNT(*) AS n FROM people p WHERE ${where.join(' AND ')}`).get(...params) as { n: number }).n : counts.all
    const order = ORDER[args.sort && ORDER[args.sort] ? args.sort : 'last']
    const rows = this.core.db.prepare(`SELECT p.* FROM people p WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset) as Row[]
    const platforms = (this.core.db.prepare("SELECT DISTINCT platform FROM people WHERE product_id = ? AND removed_at IS NULL AND platform <> '' ORDER BY platform").all(product.id) as { platform: string }[]).map((r) => r.platform)
    return { total, people: rows.map(mapPerson), counts, platforms }
  }

  private row(id: Id): Row {
    const row = this.core.db.prepare('SELECT * FROM people WHERE id = ? AND removed_at IS NULL').get(requireText(id, 'The person')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That person is not kept any more.')
    return row
  }

  /** One person with the newest meetings. */
  get(args: { id: Id }): PersonDetail {
    const person = mapPerson(this.row(args.id))
    const { total, interactions } = this.interactions({ id: person.id, offset: 0, limit: DETAIL_INTERACTIONS })
    return { person, interactions, interactionsTotal: total }
  }

  /** The meetings with a person, the newest first, a page at a time. */
  interactions(args: { id: Id; offset?: number; limit?: number }): { total: number; interactions: PersonInteraction[] } {
    const person = this.row(args.id)
    const limit = wholeNumber(args.limit, DETAIL_INTERACTIONS, 1, PEOPLE_PAGE_MAX)
    const offset = wholeNumber(args.offset, 0, 0, Number.MAX_SAFE_INTEGER)
    const rows = this.core.db
      .prepare(
        `SELECT i.*, ch.name AS channel_name, ch.target AS channel_target, ch.platform AS channel_platform, ? AS person_platform
           FROM people_interactions i LEFT JOIN channels ch ON ch.id = i.channel_id
          WHERE i.person_id = ? ORDER BY i.at DESC, i.id DESC LIMIT ? OFFSET ?`
      )
      .all(person.platform as string, person.id as string, limit, offset) as Row[]
    const total = (this.core.db.prepare('SELECT COUNT(*) AS n FROM people_interactions WHERE person_id = ?').get(person.id as string) as { n: number }).n
    return { total, interactions: rows.map(mapInteraction) }
  }

  private fields(raw: Partial<PersonFields>): PersonFields {
    const text = (value: unknown, max: number): string => (typeof value === 'string' ? plainText(value, max) : '')
    const handle = oneLine(typeof raw.handle === 'string' ? raw.handle : '', MAX_HANDLE)
    if (handle === '') throw new ApiError('invalid_input', 'Say who it is: a name or a handle.')
    const permission = PERMISSIONS.find((p) => p === raw.permission) ?? 'none'
    const testimonial = text(raw.testimonial, MAX_TESTIMONIAL)
    let source = oneLine(typeof raw.testimonialSource === 'string' ? raw.testimonialSource : '', MAX_SOURCE)
    if (source !== '') {
      try {
        const url = new URL(source)
        if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('not a web address')
        source = url.toString()
      } catch {
        throw new ApiError('invalid_input', 'Where they said it must be a web address (https://…), or empty.')
      }
    }
    return {
      handle,
      platform: oneLine(typeof raw.platform === 'string' ? raw.platform : '', 40),
      where: oneLine(typeof raw.where === 'string' ? raw.where : '', MAX_WHERE),
      note: text(raw.note, MAX_NOTE),
      owed: oneLine(typeof raw.owed === 'string' ? raw.owed : '', MAX_OWED),
      testimonial,
      testimonialSource: source,
      // A permission belongs to words: without a testimonial there is nothing to permit.
      permission: testimonial === '' ? 'none' : permission
    }
  }

  /**
   * Adds a person by the owner's hand (no id) or changes one. Of a person the application met, only the owner's fields change: the handle and the platform
   * are what the site says.
   */
  save(args: { productId: Id; id?: Id | null } & Partial<PersonFields>): Person {
    const product = found(() => this.core.repos.product(requireText(args.productId, 'The product')), 'The product')
    const db = this.core.db
    const now = this.core.clock.now().toISOString()
    let id = args.id ?? null
    const ownerFields = 'where_met = ?, note = ?, owed = ?, testimonial = ?, testimonial_source = ?, permission = ?, updated_at = ?'
    // The day the owner first wrote about a person stays that day.
    const written = (f: PersonFields): number => (f.note !== '' || f.owed !== '' || f.testimonial !== '' ? 1 : 0)
    db.transaction(() => {
      if (id) {
        const row = db.prepare('SELECT product_id, origin, handle, platform FROM people WHERE id = ? AND removed_at IS NULL').get(id) as { product_id: Id; origin: string; handle: string; platform: string } | undefined
        if (!row || row.product_id !== product.id) throw new ApiError('not_found', 'That person is not kept any more.')
        if (row.origin === 'app') {
          const f = this.fields({ ...args, handle: row.handle, platform: row.platform })
          db.prepare(`UPDATE people SET ${ownerFields}, owner_at = CASE WHEN ? THEN COALESCE(owner_at, ?) ELSE owner_at END WHERE id = ?`).run(f.where, f.note, f.owed, f.testimonial, f.testimonialSource, f.permission, now, written(f), now, id)
        } else {
          const f = this.fields(args)
          // The profile's address follows the handle the owner typed until the application has met the person: then the site's own stands.
          db.prepare(`UPDATE people SET handle = ?, platform = ?, handle_key = ?, profile_url = CASE WHEN times = 0 THEN ? ELSE profile_url END, ${ownerFields} WHERE id = ?`).run(
            f.handle,
            f.platform,
            handleKey(f.handle),
            profileUrlOf(f.platform, f.handle),
            f.where,
            f.note,
            f.owed,
            f.testimonial,
            f.testimonialSource,
            f.permission,
            now,
            id
          )
        }
        return
      }
      const f = this.fields(args)
      const count = (db.prepare("SELECT COUNT(*) AS n FROM people WHERE product_id = ? AND origin = 'owner' AND removed_at IS NULL").get(product.id) as { n: number }).n
      if (count >= MAX_PEOPLE) throw new ApiError('invalid_state', `A product keeps at most ${MAX_PEOPLE} people added by hand. Delete one first.`)
      const key = handleKey(f.handle)
      // Somebody the application met already (shown or hidden) is the same person: no second row is made.
      const met = f.platform === '' ? undefined : (db.prepare("SELECT id FROM people WHERE product_id = ? AND platform = ? AND handle_key = ? AND (origin = 'app' OR removed_at IS NOT NULL) ORDER BY (removed_at IS NULL) DESC, rowid LIMIT 1").get(product.id, f.platform, key) as { id: Id } | undefined)
      if (met) {
        id = met.id
        db.prepare(`UPDATE people SET handle = ?, origin = 'owner', removed_at = NULL, owner_at = COALESCE(owner_at, ?), ${ownerFields} WHERE id = ?`).run(f.handle, now, f.where, f.note, f.owed, f.testimonial, f.testimonialSource, f.permission, now, id)
        return
      }
      id = newId()
      db.prepare(
        `INSERT INTO people (id, product_id, handle, platform, where_met, note, owed, testimonial, testimonial_source, permission, origin, handle_key, profile_url, owner_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?)`
      ).run(id, product.id, f.handle, f.platform, f.where, f.note, f.owed, f.testimonial, f.testimonialSource, f.permission, key, profileUrlOf(f.platform, f.handle), now, now, now)
    })()
    // The goal's count is listed with the product; the list of people has a scope of its own.
    this.core.events.changed('products', 'people')
    return mapPerson(db.prepare('SELECT * FROM people WHERE id = ?').get(id) as Row)
  }

  /**
   * Deletes a person. One the application met is hidden instead and loses what the owner wrote: were the row deleted, the next reading of the same
   * comments would add the person again. One only the owner typed is deleted outright.
   */
  remove(args: { id: Id }): { removed: true } {
    const row = this.row(args.id)
    if (row.origin === 'app' || (row.times as number) > 0) {
      this.core.db
        .prepare("UPDATE people SET removed_at = ?, where_met = '', note = '', owed = '', testimonial = '', testimonial_source = '', permission = 'none' WHERE id = ?")
        .run(this.core.clock.now().toISOString(), row.id as string)
    } else {
      this.core.db.prepare('DELETE FROM people WHERE id = ?').run(row.id as string)
    }
    this.core.events.changed('products', 'people')
    return { removed: true }
  }
}
