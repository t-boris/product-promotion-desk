// The one way a person gets into the people of a product by what the application read: a comment under the owner's own post, an answer to the owner, the owner named,
// a follow, a like. Every reader of a site hands what it read to this book; the book decides who the person is, keeps each meeting once and
// keeps the person's numbers (how many meetings, the first, the last). Which comments are a meeting is the reader's to decide (`PeopleSync`: not a
// comment under a stranger's post); the book keeps what it is handed.
//
// Rules kept here, for every caller:
//  - a person is the same person when the platform and the handle (without "@" or "u/", in any case) are the same; a person the owner typed by
//    hand with that platform and handle is that person and stays the owner's (`origin` 'owner'). A hand-typed person with no platform and the
//    same handle is that person too, when there is exactly one such;
//  - a login of the product is never a person, and an author that names nobody ("Somebody on Instagram", "[deleted]") is skipped;
//  - a meeting is kept once: `source_key` names what was read, and reading it again adds nothing;
//  - a name the owner joined to another person (`merged_into`) is still found by its platform and handle, and what is read under it is kept on the
//    person it was joined to, marked with the name it was met as (`met_as`), so separating the name gives it back its own meetings;
//  - a person the owner deleted stays hidden: what is read of them later is kept on the hidden row, and no list shows it;
//  - `updated_at` is the owner's last edit and is never moved here; the list is ordered by `last_seen_at`;
//  - nothing here asks the AI, and the owner's notes are not read here at all.

import type Database from 'better-sqlite3'
import { INTERACTION_KINDS, MAX_HANDLE, MAX_INTERACTION_TEXT, PLATFORM_ROBOTS, handleKey, namesNobody, profileUrlOf, type InteractionKind } from '../../shared/people'
import type { Channel, Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import type { Core } from '../core'
import { newId, type Db } from '../db/database'
import { FlowStore } from './store'
import { normalizeIdentity, sha256 } from './util'

type Statement = Database.Statement<unknown[]>

/** Something a person did, as it was read. */
export interface Meeting {
  /** The platform of the channel it was read in. */
  platform: string
  /** The author as the site shows them: "@clay", "moon_reader", a name. */
  handle: string
  /** The address of their profile when the reader knows it; otherwise it is made from the platform and the handle where that can be done. */
  profileUrl?: string
  kind: InteractionKind
  channelId: Id | null
  /** When it happened (ISO), or when it was read if the site did not say. */
  at: string
  url: string
  postTitle: string
  text: string
  /** Names what was read, the same at every reading of it; unique within the product. */
  sourceKey: string
}

export interface FollowerHandle {
  handle: string
  profileUrl?: string
}

/** The channel a follow or a like was read through. */
export type BookChannel = Pick<Channel, 'id' | 'productId' | 'platform'>

const MAX_TITLE = 200
const MAX_URL = 1000

/** An entry whose key may need the person it turned out to be (a follow is one per person and channel, a like one per person and post). */
interface Entry extends Omit<Meeting, 'sourceKey'> {
  /** Given the entry the meeting was met as (the name), not the person it is kept on: so the key is the same before and after a join. */
  sourceKey: string | ((nameId: Id) => string)
}

interface Written {
  /** Meetings added, or named more exactly (a comment that turned out to be an answer to the owner). */
  changed: number
  /** The entry each meeting was met as (the name found by platform and handle), in order; null for an entry that was skipped. */
  names: (Id | null)[]
  /** The person each meeting is kept on: the name itself, or the person it is joined to. */
  persons: (Id | null)[]
}

export class PeopleBook {
  private readonly statements = new Map<string, Statement>()
  private held = 0
  private dirty = false

  constructor(private readonly core: Core) {}

  private get db(): Db {
    return this.core.db
  }

  /** Statements are prepared once: a first filling writes tens of thousands of rows through the same few. */
  private sql(text: string): Statement {
    let statement = this.statements.get(text)
    if (!statement) {
      statement = this.db.prepare(text)
      this.statements.set(text, statement)
    }
    return statement
  }

  // ───────────── telling the screens ─────────────

  private touched(): void {
    if (this.held > 0) this.dirty = true
    else this.core.events.changed('people')
  }

  /**
   * Holds the "people changed" event until the returned function is called, so a filling made of many batches tells the screens once, and only
   * when something changed.
   */
  hold(): () => void {
    this.held += 1
    let released = false
    return () => {
      if (released) return
      released = true
      this.held -= 1
      if (this.held === 0 && this.dirty) {
        this.dirty = false
        this.core.events.changed('people')
      }
    }
  }

  // ───────────── who is never a person ─────────────

  /** The identities of every login the product writes with, by the rule the ingest uses for its own comments (`Ingestor.ownMarks`, DEC-010). */
  ownIdentities(productId: Id): Set<string> {
    const identities = new Set(new FlowStore(this.core).productAccounts(productId, '').map((account) => normalizeIdentity(account.identity)))
    identities.delete('')
    return identities
  }

  // ───────────── meetings ─────────────

  /** Keeps one meeting. Returns whether anything was added. */
  met(productId: Id, meeting: Meeting): boolean {
    return this.metMany(productId, [meeting]) > 0
  }

  /** Keeps many meetings of one product in one transaction. Returns how many were added (or named more exactly). */
  metMany(productId: Id, meetings: readonly Meeting[]): number {
    if (meetings.length === 0) return 0
    const { changed } = this.db.transaction(() => this.write(productId, meetings))()
    if (changed > 0) this.touched()
    return changed
  }

  /**
   * The people who follow the account of a channel, as a reading of the list gave them. Each is kept as a person that follows, with one "follow"
   * meeting through this channel, dated when the application first saw it. `complete`: the reading gave the whole list, so a person who followed
   * through this channel and is not in it follows no more (the meeting stays as history). A partial reading takes nobody's follow away.
   *
   * `follows` on a person is what the latest reading that named them said. A person followed through two channels and gone from one is marked as
   * not following until the other channel's list is read again. Of a person with other names (joined entries) each name is judged by itself, and the
   * person follows while any name does.
   */
  followers(channel: BookChannel, handles: readonly FollowerHandle[], readAt: string, complete: boolean): { following: number; added: number; lost: number } {
    const result = this.db.transaction(() => {
      const at = isoOr(readAt, this.core.clock.now().toISOString())
      const entries: Entry[] = handles.map((h) => ({
        platform: channel.platform,
        handle: h.handle,
        profileUrl: h.profileUrl,
        kind: 'follow',
        channelId: channel.id,
        at,
        url: h.profileUrl || profileUrlOf(channel.platform, h.handle),
        postTitle: '',
        text: '',
        sourceKey: (nameId) => `follow:${channel.id}:${nameId}`
      }))
      const written = this.write(channel.productId, entries)
      const presentNames = new Set(written.names.filter((id): id is Id => id !== null))
      const present = new Set(written.persons.filter((id): id is Id => id !== null))
      // Each name keeps whether it follows; the person shown follows when any of their names does.
      const markName = this.sql('UPDATE people SET name_follows = 1 WHERE id = ? AND name_follows = 0')
      for (const id of presentNames) markName.run(id)
      const mark = this.sql('UPDATE people SET follows = 1, followed_at = CASE WHEN follows = 0 OR followed_at IS NULL THEN ? ELSE followed_at END WHERE id = ? AND (follows = 0 OR followed_at IS NULL)')
      let turned = 0
      for (const id of present) turned += mark.run(at, id).changes
      let lost = 0
      if (complete) {
        // Only a name that followed through this channel can be missed in its list: a person's name on another platform is not in it and loses nothing.
        const before = this.sql(
          `SELECT DISTINCT n.id AS name, i.person_id AS person FROM people_interactions i JOIN people n ON n.id = i.met_as
            WHERE i.product_id = ? AND i.channel_id = ? AND i.kind = 'follow' AND n.name_follows = 1`
        ).all(channel.productId, channel.id) as { name: Id; person: Id }[]
        const unmarkName = this.sql('UPDATE people SET name_follows = 0 WHERE id = ?')
        const gone = new Set<Id>()
        for (const row of before) {
          if (presentNames.has(row.name)) continue
          unmarkName.run(row.name)
          gone.add(row.person)
        }
        for (const id of gone) lost += this.refollow(id) === false ? 1 : 0
      }
      return { following: present.size, added: written.changed, lost, turned }
    })()
    if (result.added + result.lost + result.turned > 0) this.touched()
    return { following: result.following, added: result.added, lost: result.lost }
  }

  /** The people who liked a post, as a reading gave them: one "like" meeting per person and post. Returns how many were added. */
  liked(channel: BookChannel, post: { url: string; title: string }, handles: readonly FollowerHandle[], readAt: string): number {
    const postKey = sha256(post.url).slice(0, 32)
    const at = isoOr(readAt, this.core.clock.now().toISOString())
    const entries: Entry[] = handles.map((h) => ({
      platform: channel.platform,
      handle: h.handle,
      profileUrl: h.profileUrl,
      kind: 'like',
      channelId: channel.id,
      at,
      url: post.url,
      postTitle: post.title,
      text: '',
      sourceKey: (nameId) => `like:${nameId}:${postKey}`
    }))
    const { changed } = this.db.transaction(() => this.write(channel.productId, entries))()
    if (changed > 0) this.touched()
    return changed
  }

  /** The one writer. Runs inside the caller's transaction. */
  private write(productId: Id, entries: readonly Entry[]): Written {
    const own = this.ownIdentities(productId)
    const now = this.core.clock.now().toISOString()
    const byKey = new Map<string, { id: Id; root: Id; hasProfile: boolean }>()
    const affected = new Set<Id>()
    const names: (Id | null)[] = []
    const persons: (Id | null)[] = []
    let changed = 0

    const same = this.sql(
      `SELECT id, profile_url, merged_into FROM people WHERE product_id = ? AND platform = ? AND handle_key = ?
        ORDER BY (removed_at IS NULL) DESC, (origin = 'owner') DESC, rowid LIMIT 1`
    )
    const unplaced = this.sql("SELECT id, profile_url, merged_into FROM people WHERE product_id = ? AND platform = '' AND handle_key = ? AND removed_at IS NULL LIMIT 2")
    const addPerson = this.sql(
      `INSERT INTO people (id, product_id, handle, platform, origin, handle_key, profile_url, created_at, updated_at) VALUES (?, ?, ?, ?, 'app', ?, ?, ?, ?)`
    )
    const setProfile = this.sql("UPDATE people SET profile_url = ? WHERE id = ? AND profile_url = ''")
    // A meeting read again is left as it is, but for one thing: a comment that the inbox later showed to be an answer to the owner or a mention is named so.
    const addMeeting = this.sql(
      `INSERT INTO people_interactions (person_id, met_as, product_id, kind, channel_id, at, url, post_title, text, source_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (product_id, source_key) DO UPDATE SET kind = excluded.kind
         WHERE people_interactions.kind = 'comment' AND excluded.kind IN ('reply', 'mention')`
    )
    const holder = this.sql('SELECT person_id FROM people_interactions WHERE product_id = ? AND source_key = ?')

    for (const entry of entries) {
      const key = handleKey(entry.handle)
      if (key === '' || namesNobody(entry.handle) || own.has(key) || own.has(normalizeIdentity(entry.handle)) || !INTERACTION_KINDS.includes(entry.kind)) {
        names.push(null)
        persons.push(null)
        continue
      }
      const cacheKey = `${entry.platform}\n${key}`
      let person = byKey.get(cacheKey)
      if (!person) {
        let row = same.get(productId, entry.platform, key) as { id: Id; profile_url: string; merged_into: Id | null } | undefined
        if (!row && entry.platform !== '') {
          const loose = unplaced.all(productId, key) as { id: Id; profile_url: string; merged_into: Id | null }[]
          if (loose.length === 1) row = loose[0]
        }
        // A name joined to another person: the meeting is that person's, met as this name.
        if (row) person = { id: row.id, root: row.merged_into ?? row.id, hasProfile: row.profile_url !== '' }
        else {
          const id = newId()
          const profile = cleanUrl(entry.profileUrl) || profileUrlOf(entry.platform, entry.handle)
          addPerson.run(id, productId, oneLine(entry.handle, MAX_HANDLE), entry.platform, key, profile, now, now)
          person = { id, root: id, hasProfile: profile !== '' }
        }
        byKey.set(cacheKey, person)
      }
      if (!person.hasProfile) {
        const profile = cleanUrl(entry.profileUrl) || profileUrlOf(entry.platform, entry.handle)
        if (profile !== '') {
          setProfile.run(profile, person.id)
          person.hasProfile = true
        }
      }
      names.push(person.id)
      persons.push(person.root)
      const sourceKey = typeof entry.sourceKey === 'function' ? entry.sourceKey(person.id) : entry.sourceKey
      const info = addMeeting.run(person.root, person.id, productId, entry.kind, entry.channelId, isoOr(entry.at, now), cleanUrl(entry.url), oneLine(entry.postTitle, MAX_TITLE), oneLine(entry.text, MAX_INTERACTION_TEXT), sourceKey)
      if (info.changes > 0) {
        changed += 1
        // The meeting may be kept on another row than the one found now (a person the owner deleted and typed again): that row's numbers are the ones to count.
        const kept = holder.get(productId, sourceKey) as { person_id: Id } | undefined
        affected.add(kept?.person_id ?? person.root)
      }
    }
    this.recount(affected)
    return { changed, names, persons }
  }

  /**
   * Whether a person follows: their own name or any name joined to them does, as the last readings said. Sets it and returns it; when it turns on
   * with no date kept, `at` dates it.
   */
  refollow(personId: Id, at: string | null = null): boolean {
    const row = this.sql(
      `SELECT EXISTS (SELECT 1 FROM people n WHERE (n.id = ? OR n.merged_into = ?) AND n.name_follows = 1) AS any_name`
    ).get(personId, personId) as { any_name: number }
    const follows = row.any_name === 1
    this.sql('UPDATE people SET follows = ?, followed_at = CASE WHEN ? = 1 THEN COALESCE(followed_at, ?) ELSE followed_at END WHERE id = ?').run(follows ? 1 : 0, follows ? 1 : 0, at, personId)
    return follows
  }

  /** A person's numbers are always counted from the meetings kept, never added up: so they stay right whatever was added, renamed, moved or forgotten. */
  recount(personIds: Iterable<Id>): void {
    const update = this.sql(
      `UPDATE people SET
         times = (SELECT COUNT(*) FROM people_interactions i WHERE i.person_id = people.id),
         first_seen_at = (SELECT MIN(i.at) FROM people_interactions i WHERE i.person_id = people.id),
         last_seen_at = (SELECT MAX(i.at) FROM people_interactions i WHERE i.person_id = people.id),
         last_kind = COALESCE((SELECT i.kind FROM people_interactions i WHERE i.person_id = people.id ORDER BY i.at DESC, i.id DESC LIMIT 1), '')
       WHERE id = ?`
    )
    for (const id of personIds) update.run(id)
  }

  // ───────────── taking back what should not have been kept ─────────────

  /**
   * Forgets the meetings of these source keys: what was read turned out to be the product's own words (a comment marked as its own later). A person the
   * application added who is left with no meeting and nothing the owner wrote is removed with them; anyone else only loses the meeting.
   */
  forget(productId: Id, sourceKeys: readonly string[]): number {
    if (sourceKeys.length === 0) return 0
    const removed = this.db.transaction(() => {
      const holder = this.sql('SELECT person_id FROM people_interactions WHERE product_id = ? AND source_key = ?')
      const drop = this.sql('DELETE FROM people_interactions WHERE product_id = ? AND source_key = ?')
      const affected = new Set<Id>()
      let count = 0
      for (const key of sourceKeys) {
        const row = holder.get(productId, key) as { person_id: Id } | undefined
        if (!row) continue
        count += drop.run(productId, key).changes
        affected.add(row.person_id)
      }
      this.settle(affected)
      return count
    })()
    if (removed > 0) this.touched()
    return removed
  }

  /**
   * A login of the product that became one after its words were read (an account added later, an identity learned late) must not stay among the people:
   * every meeting of a person whose handle is an identity of the product is forgotten, and the person with them unless the owner typed or wrote about them.
   * The same goes for a platform's own robot (`PLATFORM_ROBOTS`) that was taken for a person before the application knew its name.
   */
  forgetOwn(productId: Id): number {
    const own = [...new Set([...this.ownIdentities(productId), ...PLATFORM_ROBOTS])]
    const removed = this.db.transaction(() => {
      const affected = new Set<Id>()
      let count = 0
      for (let i = 0; i < own.length; i += 200) {
        const part = own.slice(i, i + 200)
        // By the name the meetings were met as: a login's name that was joined to another person takes only its own meetings away from them.
        const rows = this.db
          .prepare(`SELECT id, merged_into FROM people WHERE product_id = ? AND (times > 0 OR merged_into IS NOT NULL) AND handle_key IN (${part.map(() => '?').join(',')})`)
          .all(productId, ...part) as { id: Id; merged_into: Id | null }[]
        for (const row of rows) {
          count += this.sql('DELETE FROM people_interactions WHERE met_as = ? OR (person_id = ? AND met_as IS NULL)').run(row.id, row.id).changes
          this.sql('UPDATE people SET name_follows = 0, followed_at = CASE WHEN merged_into IS NULL THEN NULL ELSE followed_at END WHERE id = ?').run(row.id)
          const person = row.merged_into ?? row.id
          this.refollow(person)
          affected.add(person)
        }
      }
      this.settle(affected)
      return count
    })()
    if (removed > 0) this.touched()
    return removed
  }

  /** After meetings were forgotten: the numbers are counted again, and a person nobody typed, wrote about or met any more is gone. */
  private settle(personIds: Set<Id>): void {
    this.recount(personIds)
    const orphan = this.sql(
      `DELETE FROM people WHERE id = ? AND origin = 'app' AND times = 0 AND removed_at IS NULL AND merged_into IS NULL
         AND note = '' AND owed = '' AND testimonial = '' AND where_met = ''
         AND NOT EXISTS (SELECT 1 FROM people n WHERE n.merged_into = people.id)`
    )
    for (const id of personIds) orphan.run(id)
  }

  /**
   * Gives every person the handle key the code would give. The migration filled the keys with what SQL can do (ASCII lower case); a handle in another
   * script, or with odd spacing, is repaired here. Run once when the application starts. Returns how many were repaired.
   */
  repairKeys(): number {
    const rows = this.db.prepare('SELECT id, handle, handle_key FROM people').all() as { id: Id; handle: string; handle_key: string }[]
    const wrong = rows.filter((row) => handleKey(row.handle) !== row.handle_key)
    if (wrong.length === 0) return 0
    this.db.transaction(() => {
      const fix = this.sql('UPDATE people SET handle_key = ? WHERE id = ?')
      for (const row of wrong) fix.run(handleKey(row.handle), row.id)
    })()
    return wrong.length
  }
}

/** A time as the list compares it (ISO, UTC); what cannot be read as a time becomes `fallback`. */
function isoOr(value: string | null | undefined, fallback: string): string {
  const ms = Date.parse(value ?? '')
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}

/** An address is kept only when it is a web address; anything else a page gave is dropped. */
function cleanUrl(value: string | undefined): string {
  const text = (value ?? '').trim()
  return /^https?:\/\//i.test(text) && text.length <= MAX_URL ? text : ''
}
