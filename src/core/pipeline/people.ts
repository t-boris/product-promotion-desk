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
//  - Two entries that are one human on two platforms can be joined (`merged_into`). The joined entry stays as a row, as another name of the person it
//    points to: it is found by its own platform and handle, so what is read under it later goes to that person; no list shows it as a row, and the
//    person is found by any of their names. Its meetings and the owner's words move to the person. Separating gives the name back the meetings met
//    under it (`met_as`), also those that came after the join; the owner's words stay with the person they were moved to, because once two notes are
//    one text nothing says which words were whose. An id of a joined name given to get, save or remove means the person it is joined to.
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
  JOIN_CANDIDATES_MAX,
  PEOPLE_PAGE_MAX,
  PERMISSIONS,
  handleKey,
  profileUrlOf,
  type InteractionKind,
  type PeoplePage,
  type PeoplePageQuery,
  type Permission,
  type Person,
  type PersonDetail,
  type PersonFields,
  type PersonInteraction,
  type PersonName,
  type PersonOrigin
} from '../../shared/people'
import type { Id } from '../../shared/types'
import { oneLine, plainText } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { PeopleBook } from './people-book'
import { FOLD, ORDER, allOf, chosenChips, countChips, likeOf, meetingScope, peopleScope, searchWords, type Bindable } from './people-query'

type Row = Record<string, unknown>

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
  names: [],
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

const DETAIL_INTERACTIONS = 50

const wholeNumber = (value: unknown, fallback: number, min: number, max: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback)

/** The words the owner may write about any person, as an UPDATE sets them; `ownerValues` gives them in this order. */
const SET_OWNER_FIELDS = 'where_met = ?, note = ?, owed = ?, testimonial = ?, testimonial_source = ?, permission = ?, updated_at = ?'
const ownerValues = (f: PersonFields, now: string): Bindable[] => [f.where, f.note, f.owed, f.testimonial, f.testimonialSource, f.permission, now]

const lineOf = (value: unknown, max: number): string => oneLine(typeof value === 'string' ? value : '', max)
const textOf = (value: unknown, max: number): string => (typeof value === 'string' ? plainText(value, max) : '')

/** The address where a testimonial was said, or empty. */
function checkedSource(raw: unknown): string {
  const source = lineOf(raw, MAX_SOURCE)
  if (source === '') return ''
  try {
    const url = new URL(source)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('not a web address')
    return url.toString()
  } catch {
    throw new ApiError('invalid_input', 'Where they said it must be a web address (https://…), or empty.')
  }
}

/** What the owner typed about a person, cut to size and checked. */
function checkedFields(raw: Partial<PersonFields>): PersonFields {
  const handle = lineOf(raw.handle, MAX_HANDLE)
  if (handle === '') throw new ApiError('invalid_input', 'Say who it is: a name or a handle.')
  const testimonial = textOf(raw.testimonial, MAX_TESTIMONIAL)
  const testimonialSource = checkedSource(raw.testimonialSource)
  return {
    handle,
    platform: lineOf(raw.platform, 40),
    where: lineOf(raw.where, MAX_WHERE),
    note: textOf(raw.note, MAX_NOTE),
    owed: lineOf(raw.owed, MAX_OWED),
    testimonial,
    testimonialSource,
    // A permission belongs to words: without a testimonial there is nothing to permit.
    permission: testimonial === '' ? 'none' : (PERMISSIONS.find((p) => p === raw.permission) ?? 'none')
  }
}

export class People {
  constructor(
    private readonly core: Core,
    private readonly book: PeopleBook
  ) {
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

    const db = this.core.db

    const meeting = meetingScope(args, this.core.clock)
    const scope = peopleScope(product.id, args, meeting)
    const counts = countChips(db, scope, meeting)

    // The list: the same, narrowed by the chips that are chosen.
    const chosen = chosenChips(args, meeting)
    const listed = allOf([...scope, ...chosen])
    const total = chosen.length > 0 ? (db.prepare(`SELECT COUNT(*) AS n FROM people p WHERE ${listed.sql}`).get(...listed.params) as { n: number }).n : counts.all
    const order = ORDER[args.sort && ORDER[args.sort] ? args.sort : 'last']
    const rows = db.prepare(`SELECT p.* FROM people p WHERE ${listed.sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...listed.params, limit, offset) as Row[]
    const platforms = (db.prepare("SELECT DISTINCT platform FROM people WHERE product_id = ? AND removed_at IS NULL AND platform <> '' ORDER BY platform").all(product.id) as { platform: string }[]).map((r) => r.platform)
    return { total, people: this.withNames(rows.map(mapPerson)), counts, platforms }
  }

  /** Fills in the other names of these people. */
  private withNames(people: Person[]): Person[] {
    const byId = new Map(people.map((person) => [person.id, person]))
    const ids = [...byId.keys()]
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200)
      const rows = this.core.db.prepare(`SELECT id, handle, platform, profile_url, merged_into FROM people WHERE merged_into IN (${part.map(() => '?').join(',')}) ORDER BY rowid`).all(...part) as Row[]
      for (const r of rows) byId.get(r.merged_into as string)?.names.push({ id: r.id as string, handle: r.handle as string, platform: r.platform as string, profileUrl: r.profile_url as string } satisfies PersonName)
    }
    return people
  }

  /** The entry of this id as it is stored, joined or not; refused when it is not kept or hidden. */
  private entry(id: Id): Row {
    const row = this.core.db.prepare('SELECT * FROM people WHERE id = ? AND removed_at IS NULL').get(requireText(id, 'The person')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That person is not kept any more.')
    return row
  }

  /** The person of this id: of a joined name, the person it is joined to. */
  private row(id: Id): Row {
    const row = this.entry(id)
    return row.merged_into ? this.entry(row.merged_into as string) : row
  }

  private person(id: Id): Person {
    return this.withNames([mapPerson(this.core.db.prepare('SELECT * FROM people WHERE id = ?').get(id) as Row)])[0]
  }

  /** One person with the newest meetings. */
  get(args: { id: Id }): PersonDetail {
    const person = this.withNames([mapPerson(this.row(args.id))])[0]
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

  /**
   * Adds a person by the owner's hand (no id) or changes one. Of a person the application met, only the owner's fields change: the handle and the platform
   * are what the site says.
   */
  save(args: { productId: Id; id?: Id | null } & Partial<PersonFields>): Person {
    const product = found(() => this.core.repos.product(requireText(args.productId, 'The product')), 'The product')
    const now = this.core.clock.now().toISOString()
    // A joined name's id means the person it is joined to.
    const id = args.id ? ((this.core.db.prepare('SELECT merged_into FROM people WHERE id = ?').get(args.id) as { merged_into: Id | null } | undefined)?.merged_into ?? args.id) : null
    const savedId = this.core.db.transaction(() => {
      if (!id) return this.add(product.id, args, now)
      this.change(product.id, id, args, now)
      return id
    })()
    // The goal's count is listed with the product; the list of people has a scope of its own.
    this.core.events.changed('products', 'people')
    return this.person(savedId)
  }

  private change(productId: Id, id: Id, raw: Partial<PersonFields>, now: string): void {
    const db = this.core.db
    const row = db.prepare('SELECT product_id, origin, handle, platform FROM people WHERE id = ? AND removed_at IS NULL').get(id) as { product_id: Id; origin: string; handle: string; platform: string } | undefined
    if (!row || row.product_id !== productId) throw new ApiError('not_found', 'That person is not kept any more.')
    if (row.origin === 'app') {
      const f = checkedFields({ ...raw, handle: row.handle, platform: row.platform })
      // The day the owner first wrote about a person stays that day.
      const written = f.note !== '' || f.owed !== '' || f.testimonial !== '' ? 1 : 0
      db.prepare(`UPDATE people SET ${SET_OWNER_FIELDS}, owner_at = CASE WHEN ? THEN COALESCE(owner_at, ?) ELSE owner_at END WHERE id = ?`).run(...ownerValues(f, now), written, now, id)
      return
    }
    const f = checkedFields(raw)
    // The profile's address follows the handle the owner typed until the application has met the person: then the site's own stands.
    db.prepare(`UPDATE people SET handle = ?, platform = ?, handle_key = ?, profile_url = CASE WHEN times = 0 THEN ? ELSE profile_url END, ${SET_OWNER_FIELDS} WHERE id = ?`).run(
      f.handle,
      f.platform,
      handleKey(f.handle),
      profileUrlOf(f.platform, f.handle),
      ...ownerValues(f, now),
      id
    )
  }

  /** Adds a person by the owner's hand, or makes the one the application met already the owner's. Returns whose entry it is. */
  private add(productId: Id, raw: Partial<PersonFields>, now: string): Id {
    const db = this.core.db
    const f = checkedFields(raw)
    const count = (db.prepare("SELECT COUNT(*) AS n FROM people WHERE product_id = ? AND origin = 'owner' AND removed_at IS NULL AND merged_into IS NULL").get(productId) as { n: number }).n
    if (count >= MAX_PEOPLE) throw new ApiError('invalid_state', `A product keeps at most ${MAX_PEOPLE} people added by hand. Delete one first.`)
    const known = this.takeOver(productId, f, now)
    if (known) return known
    const id = newId()
    db.prepare(
      `INSERT INTO people (id, product_id, handle, platform, where_met, note, owed, testimonial, testimonial_source, permission, origin, handle_key, profile_url, owner_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'owner', ?, ?, ?, ?, ?)`
    ).run(id, productId, f.handle, f.platform, f.where, f.note, f.owed, f.testimonial, f.testimonialSource, f.permission, handleKey(f.handle), profileUrlOf(f.platform, f.handle), now, now, now)
    return id
  }

  /** Somebody the application met already (shown or hidden) is the same person: they become the owner's and no second row is made. Null when nobody is. */
  private takeOver(productId: Id, f: PersonFields, now: string): Id | null {
    if (f.platform === '') return null
    const db = this.core.db
    const met = db.prepare("SELECT id, merged_into FROM people WHERE product_id = ? AND platform = ? AND handle_key = ? AND (origin = 'app' OR removed_at IS NOT NULL OR merged_into IS NOT NULL) ORDER BY (removed_at IS NULL) DESC, rowid LIMIT 1").get(productId, f.platform, handleKey(f.handle)) as { id: Id; merged_into: Id | null } | undefined
    if (!met) return null
    if (met.merged_into) {
      // The handle is a name of a person already: that person takes the owner's words and comes back, with all their names, if they were hidden.
      db.prepare(`UPDATE people SET origin = 'owner', removed_at = NULL, owner_at = COALESCE(owner_at, ?), ${SET_OWNER_FIELDS} WHERE id = ?`).run(now, ...ownerValues(f, now), met.merged_into)
      db.prepare('UPDATE people SET removed_at = NULL WHERE merged_into = ?').run(met.merged_into)
      return met.merged_into
    }
    db.prepare(`UPDATE people SET handle = ?, origin = 'owner', removed_at = NULL, owner_at = COALESCE(owner_at, ?), ${SET_OWNER_FIELDS} WHERE id = ?`).run(f.handle, now, ...ownerValues(f, now), met.id)
    return met.id
  }

  /**
   * Deletes a person. One the application met is hidden instead and loses what the owner wrote: were the row deleted, the next reading of the same
   * comments would add the person again. One only the owner typed is deleted outright.
   */
  remove(args: { id: Id }): { removed: true } {
    const row = this.row(args.id)
    const id = row.id as string
    const db = this.core.db
    db.transaction(() => {
      const names = (db.prepare('SELECT COUNT(*) AS n FROM people WHERE merged_into = ?').get(id) as { n: number }).n
      if (row.origin === 'app' || (row.times as number) > 0 || names > 0) {
        const now = this.core.clock.now().toISOString()
        db.prepare("UPDATE people SET removed_at = ?, where_met = '', note = '', owed = '', testimonial = '', testimonial_source = '', permission = 'none' WHERE id = ?").run(now, id)
        // Their other names are hidden with them and stay joined: read again, they must not come back as people of their own.
        db.prepare('UPDATE people SET removed_at = ? WHERE merged_into = ?').run(now, id)
      } else {
        db.prepare('DELETE FROM people WHERE id = ?').run(id)
      }
    })()
    this.core.events.changed('products', 'people')
    return { removed: true }
  }

  // ───────────── one human, two entries ─────────────

  /**
   * Joins the entry `id` to the person `intoId`: the same human on two platforms. `id` (and every name already joined to it) becomes another name of the kept
   * person; its meetings move there and the numbers are counted again; the person follows if either did. Of the owner's words the kept person's stand, and
   * what it lacks is taken from the joined entry; two notes become one, the joined entry's after a blank line. Nothing is posted and nobody is asked.
   */
  join(args: { id: Id; intoId: Id }): PersonDetail {
    const db = this.core.db
    const source = this.row(args.id)
    const into = this.row(args.intoId)
    if (source.id === into.id) throw new ApiError('invalid_input', args.id === args.intoId ? 'A person cannot be joined with themselves: choose somebody else.' : 'These two are one person already.')
    if (source.product_id !== into.product_id) throw new ApiError('invalid_input', 'These two people belong to different products, so they cannot be joined.')
    const from = source.id as string
    const root = into.id as string
    const now = this.core.clock.now().toISOString()
    const text = (key: string): string => (into[key] as string) || (source[key] as string)
    const bothNotes = (into.note as string) !== '' && (source.note as string) !== ''
    const note = bothNotes ? `${into.note as string}\n\n${source.note as string}`.slice(0, MAX_NOTE) : text('note')
    // A testimonial goes with where it was said and its permission: all three from the one whose words are kept.
    const words = (into.testimonial as string) !== '' ? into : source
    const earliest = (a: unknown, b: unknown): string | null => [a, b].filter((v): v is string => typeof v === 'string').sort()[0] ?? null
    db.transaction(() => {
      db.prepare('UPDATE people_interactions SET person_id = ? WHERE person_id = ?').run(root, from)
      // No chains: the names of the joined entry are names of the kept person now.
      db.prepare('UPDATE people SET merged_into = ? WHERE merged_into = ?').run(root, from)
      db.prepare(
        `UPDATE people SET where_met = ?, note = ?, owed = ?, testimonial = ?, testimonial_source = ?, permission = ?, origin = ?, owner_at = ?, followed_at = ?, updated_at = ? WHERE id = ?`
      ).run(text('where_met'), note, text('owed'), words.testimonial as string, words.testimonial_source as string, words.permission as string, into.origin === 'owner' || source.origin === 'owner' ? 'owner' : 'app', earliest(into.owner_at, source.owner_at), earliest(into.followed_at, source.followed_at), now, root)
      // The joined entry keeps what makes it findable as a name (handle, platform, profile) and whether that name follows; everything else moved.
      db.prepare(
        `UPDATE people SET merged_into = ?, times = 0, first_seen_at = NULL, last_seen_at = NULL, last_kind = '', follows = 0, followed_at = NULL,
                where_met = '', note = '', owed = '', testimonial = '', testimonial_source = '', permission = 'none' WHERE id = ?`
      ).run(root, from)
      this.book.recount([root])
      this.book.refollow(root)
    })()
    this.core.events.changed('products', 'people')
    return this.get({ id: root })
  }

  /**
   * Makes a joined name an entry of its own again. It takes back the meetings that were met under it, before the join and after, and whether it follows;
   * both are counted again. The owner's words stay with the person they were moved to.
   */
  separate(args: { id: Id }): Person {
    const db = this.core.db
    const name = db.prepare('SELECT id, merged_into, removed_at FROM people WHERE id = ?').get(requireText(args.id, 'The person')) as { id: Id; merged_into: Id | null; removed_at: string | null } | undefined
    if (!name) throw new ApiError('not_found', 'That person is not kept any more.')
    if (!name.merged_into) throw new ApiError('invalid_state', 'This person is not joined to anybody.')
    const root = name.merged_into
    if (name.removed_at !== null || (db.prepare('SELECT removed_at FROM people WHERE id = ?').get(root) as { removed_at: string | null } | undefined)?.removed_at != null) {
      throw new ApiError('invalid_state', 'The person this name was joined to was deleted, so it cannot be separated. Add the person again first.')
    }
    db.transaction(() => {
      db.prepare('UPDATE people SET merged_into = NULL WHERE id = ?').run(name.id)
      db.prepare('UPDATE people_interactions SET person_id = ? WHERE person_id = ? AND met_as = ?').run(name.id, root, name.id)
      this.book.recount([name.id, root])
      const followedAt = (db.prepare("SELECT MIN(at) AS at FROM people_interactions WHERE person_id = ? AND kind = 'follow'").get(name.id) as { at: string | null }).at
      this.book.refollow(name.id, followedAt)
      this.book.refollow(root)
    })()
    this.core.events.changed('products', 'people')
    return this.person(name.id)
  }

  /** The people an entry could be joined with, for the picker: of the same product, shown, not this one; by a handle (their own or a name's) or the latest met. */
  joinCandidates(args: { id: Id; query?: string; limit?: number }): Person[] {
    const person = this.row(args.id)
    const limit = wholeNumber(args.limit, JOIN_CANDIDATES_MAX, 1, JOIN_CANDIDATES_MAX)
    const where = ['p.product_id = ?', 'p.id <> ?', 'p.removed_at IS NULL', 'p.merged_into IS NULL']
    const params: Bindable[] = [person.product_id as string, person.id as string]
    const query = searchWords(args.query)
    if (query !== '') {
      const like = likeOf(query)
      where.push(`(${FOLD}(p.handle) LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM people n WHERE n.product_id = p.product_id AND n.merged_into = p.id AND ${FOLD}(n.handle) LIKE ? ESCAPE '\\'))`)
      params.push(like, like)
    }
    const rows = this.core.db.prepare(`SELECT p.* FROM people p WHERE ${where.join(' AND ')} ORDER BY ${ORDER.last} LIMIT ?`).all(...params, limit) as Row[]
    return this.withNames(rows.map(mapPerson))
  }
}
