// How the people book writes down what was read: which entry of the people an author is (one kept already, or a new one), and the meeting itself, once
// for each `sourceKey`. The rules it follows are the ones listed in `people-book.ts`, which is the only caller.

import type Database from 'better-sqlite3'
import { INTERACTION_KINDS, MAX_HANDLE, MAX_INTERACTION_TEXT, handleKey, namesNobody, profileUrlOf, type InteractionKind } from '../../shared/people'
import type { Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import type { Core } from '../core'
import { newId, type Db } from '../db/database'
import { normalizeIdentity } from './util'

type Statement = Database.Statement<unknown[]>
export type SqlStatements = (text: string) => Statement

/** Statements are prepared once: a first filling writes tens of thousands of rows through the same few. */
export function preparedOnce(db: Db): SqlStatements {
  const statements = new Map<string, Statement>()
  return (text) => {
    let statement = statements.get(text)
    if (!statement) {
      statement = db.prepare(text)
      statements.set(text, statement)
    }
    return statement
  }
}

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

const MAX_TITLE = 200
const MAX_URL = 1000

/** An entry whose key may need the person it turned out to be (a follow is one per person and channel, a like one per person and post). */
export interface Entry extends Omit<Meeting, 'sourceKey'> {
  /** Given the entry the meeting was met as (the name), not the person it is kept on: so the key is the same before and after a join. */
  sourceKey: string | ((nameId: Id) => string)
}

export interface Written {
  /** Meetings added, or named more exactly (a comment that turned out to be an answer to the owner). */
  changed: number
  /** The entry each meeting was met as (the name found by platform and handle), in order; null for an entry that was skipped. */
  names: (Id | null)[]
  /** The person each meeting is kept on: the name itself, or the person it is joined to. */
  persons: (Id | null)[]
  /** The people whose meetings changed: their numbers are to be counted again. */
  affected: Set<Id>
}

/** An author as the people know them: the entry of their name, and the person it is joined to (itself when it is joined to nobody). */
interface KnownName {
  id: Id
  root: Id
  hasProfile: boolean
}

interface NameRow {
  id: Id
  profile_url: string
  merged_into: Id | null
}

/** Whether the entry names a person at all: not nobody, not a login of the product, and a kind of meeting that is kept. */
function namesPerson(entry: Entry, own: Set<string>): boolean {
  const key = handleKey(entry.handle)
  if (key === '' || namesNobody(entry.handle)) return false
  return !own.has(key) && !own.has(normalizeIdentity(entry.handle)) && INTERACTION_KINDS.includes(entry.kind)
}

const profileOf = (entry: Entry): string => cleanUrl(entry.profileUrl) || profileUrlOf(entry.platform, entry.handle)

export class MeetingWriter {
  constructor(
    private readonly core: Core,
    private readonly sql: SqlStatements
  ) {}

  /** Writes the meetings of one product; `own` are the identities of its logins. Runs inside the caller's transaction, who counts the numbers after it. */
  write(productId: Id, own: Set<string>, entries: readonly Entry[]): Written {
    const now = this.core.clock.now().toISOString()
    const known = new Map<string, KnownName>()
    const written: Written = { changed: 0, names: [], persons: [], affected: new Set() }
    for (const entry of entries) {
      if (!namesPerson(entry, own)) {
        written.names.push(null)
        written.persons.push(null)
        continue
      }
      const cacheKey = `${entry.platform}\n${handleKey(entry.handle)}`
      const name = known.get(cacheKey) ?? this.stored(productId, entry) ?? this.added(productId, entry, now)
      known.set(cacheKey, name)
      this.completeProfile(name, entry)
      written.names.push(name.id)
      written.persons.push(name.root)
      const holder = this.keep(productId, entry, name, now)
      if (holder === null) continue
      written.changed += 1
      written.affected.add(holder)
    }
    return written
  }

  /** The author among the people kept already; null when they are new. */
  private stored(productId: Id, entry: Entry): KnownName | null {
    const key = handleKey(entry.handle)
    let row = this.sql(
      `SELECT id, profile_url, merged_into FROM people WHERE product_id = ? AND platform = ? AND handle_key = ?
        ORDER BY (removed_at IS NULL) DESC, (origin = 'owner') DESC, rowid LIMIT 1`
    ).get(productId, entry.platform, key) as NameRow | undefined
    if (!row && entry.platform !== '') {
      const loose = this.sql("SELECT id, profile_url, merged_into FROM people WHERE product_id = ? AND platform = '' AND handle_key = ? AND removed_at IS NULL LIMIT 2").all(productId, key) as NameRow[]
      if (loose.length === 1) row = loose[0]
    }
    // A name joined to another person: the meeting is that person's, met as this name.
    return row ? { id: row.id, root: row.merged_into ?? row.id, hasProfile: row.profile_url !== '' } : null
  }

  private added(productId: Id, entry: Entry, now: string): KnownName {
    const id = newId()
    const profile = profileOf(entry)
    this.sql(
      `INSERT INTO people (id, product_id, handle, platform, origin, handle_key, profile_url, created_at, updated_at) VALUES (?, ?, ?, ?, 'app', ?, ?, ?, ?)`
    ).run(id, productId, oneLine(entry.handle, MAX_HANDLE), entry.platform, handleKey(entry.handle), profile, now, now)
    return { id, root: id, hasProfile: profile !== '' }
  }

  /** The address of the profile is taken from the first entry that has one. */
  private completeProfile(name: KnownName, entry: Entry): void {
    if (name.hasProfile) return
    const profile = profileOf(entry)
    if (profile === '') return
    this.sql("UPDATE people SET profile_url = ? WHERE id = ? AND profile_url = ''").run(profile, name.id)
    name.hasProfile = true
  }

  /** Keeps the meeting. Returns the person it is kept on when that added or changed anything, null when it was there as it is. */
  private keep(productId: Id, entry: Entry, name: KnownName, now: string): Id | null {
    const sourceKey = typeof entry.sourceKey === 'function' ? entry.sourceKey(name.id) : entry.sourceKey
    // A meeting read again is left as it is, but for one thing: a comment that the inbox later showed to be an answer to the owner or a mention is named so.
    const info = this.sql(
      `INSERT INTO people_interactions (person_id, met_as, product_id, kind, channel_id, at, url, post_title, text, source_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (product_id, source_key) DO UPDATE SET kind = excluded.kind
         WHERE people_interactions.kind = 'comment' AND excluded.kind IN ('reply', 'mention')`
    ).run(name.root, name.id, productId, entry.kind, entry.channelId, isoOr(entry.at, now), cleanUrl(entry.url), oneLine(entry.postTitle, MAX_TITLE), oneLine(entry.text, MAX_INTERACTION_TEXT), sourceKey)
    if (info.changes === 0) return null
    // The meeting may be kept on another row than the one found now (a person the owner deleted and typed again): that row's numbers are the ones to count.
    const kept = this.sql('SELECT person_id FROM people_interactions WHERE product_id = ? AND source_key = ?').get(productId, sourceKey) as { person_id: Id } | undefined
    return kept?.person_id ?? name.root
  }
}

/** A time as the list compares it (ISO, UTC); what cannot be read as a time becomes `fallback`. */
export function isoOr(value: string | null | undefined, fallback: string): string {
  const ms = Date.parse(value ?? '')
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fallback
}

/** An address is kept only when it is a web address; anything else a page gave is dropped. */
function cleanUrl(value: string | undefined): string {
  const text = (value ?? '').trim()
  return /^https?:\/\//i.test(text) && text.length <= MAX_URL ? text : ''
}
