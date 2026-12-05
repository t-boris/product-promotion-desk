// The ideas a product keeps for its posts (DEC-103, the Studio). An idea comes from the AI, from the owner's own hand, from a mix of ideas the owner
// chose, or from what the application already knows (a theme of the Feed, the audience's words, a date ahead, a note). The owner stars it, rejects
// it, edits it, mixes it and makes a post from it. The AI only proposes: it keeps ideas as `new`, and nothing here writes, approves or posts a post.
//
// Decisions kept here:
//  - A rejected idea stays as a row: it tells the AI what the owner does not want, and the owner can bring it back.
//  - Two ideas are the same when their titles are, whatever the case, the spacing and the punctuation. The AI's repeat of an idea that is kept and
//    not rejected is left out; the owner's own repeat is refused with the reason.
//  - "Make a post" composes nothing: the post form is told the idea, and the post saved there is linked to it (`forPost`). A post for several
//    channels is one post of the idea, however many versions it has; a deleted post no longer counts.
//  - The list can grow long, so it is searched, narrowed, ordered and cut into pages in SQL, like the People.

import { ApiError } from '../../shared/api'
import { channelDisplayName } from '../../shared/channel-name'
import {
  IDEAS_COUNT_DEFAULT,
  IDEAS_COUNT_MAX,
  IDEAS_COUNT_MIN,
  IDEAS_PAGE_DEFAULT,
  IDEAS_PAGE_MAX,
  IDEA_SCORE_KEYS,
  IDEA_SOURCES,
  IDEA_STATUSES,
  MAX_IDEA_DETAIL,
  MAX_IDEA_SOURCE_NOTE,
  MAX_IDEA_TITLE,
  MAX_IDEA_WISH,
  MIX_COUNT_DEFAULT,
  MIX_COUNT_MAX,
  MIX_MAX,
  MIX_MIN,
  OWNER_IDEA_SOURCES,
  ideaTitleKey,
  type IdeaCounts,
  type IdeaFilter,
  type IdeaPost,
  type IdeaScores,
  type IdeaSort,
  type IdeaSource,
  type IdeaSourceItem,
  type IdeaSourcesView,
  type IdeaStatus,
  type IdeasMade,
  type IdeasPage,
  type IdeasPageQuery,
  type OwnerIdeaSource,
  type StudioIdea
} from '../../shared/studio'
import { translateText } from '../../shared/i18n'
import { resultsOf, type IdeaPostVersion } from '../../shared/studio-series'
import type { Id, OpportunityState, Product } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, isRecord, plainText } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { ownerLine } from '../pipeline/draft-help'
import { KeyedMutex } from '../pipeline/util'
import { AiError } from '../ports'
import { ideaPrompt, readIdeas, type IdeaDraft } from './idea-prompt'
import { studioKnowledge } from './knowledge'
import { audienceQuestionsOf, datesAheadOf, feedThemesOf, notesOf } from './material'

type Row = Record<string, unknown>
type Bindable = string | number | null

/** The name of the SQL function that lowers the case of any script: SQLite's own LIKE knows only ASCII, and an idea may be in any language. */
const FOLD = 'studio_fold'
/** How many items of each kind the board offers as ideas with one press. */
const SOURCE_ITEMS = 20

const NOT_DELETED = "o.state <> 'cancelled'"
/** The send of a post that was published: where its numbers are kept. */
const SENT_ACTION = "(SELECT x.id FROM send_actions x WHERE x.opportunity_id = o.id AND x.state = 'confirmed' ORDER BY x.completed_at DESC, x.rowid DESC LIMIT 1)"
/** What the sent posts of an idea brought, for the order of the board: `sum` is an SQL expression over the send `a`. */
const brought = (sum: string): string =>
  `(SELECT ${sum} FROM studio_idea_posts l JOIN opportunities o ON o.id = l.opportunity_id JOIN send_actions a ON a.id = ${SENT_ACTION} WHERE l.idea_id = i.id AND ${NOT_DELETED})`
const HAS_POST = `EXISTS (SELECT 1 FROM studio_idea_posts l JOIN opportunities o ON o.id = l.opportunity_id WHERE l.idea_id = i.id AND ${NOT_DELETED})`

const FILTER: Record<IdeaFilter, string> = {
  new: "i.status = 'new'",
  starred: "i.status = 'starred'",
  used: HAS_POST,
  rejected: "i.status = 'rejected'",
  all: "i.status <> 'rejected'"
}

// An idea nothing scored (the owner's own, a Feed theme) stands after the scored ones, the newest first among themselves.
const ORDER: Record<IdeaSort, string> = {
  newest: 'i.created_at DESC, i.rowid DESC',
  appeal: "COALESCE(json_extract(i.scores_json, '$.appeal.value'), 0) DESC, i.created_at DESC, i.rowid DESC",
  honesty: "COALESCE(json_extract(i.scores_json, '$.honesty.value'), 0) DESC, i.created_at DESC, i.rowid DESC",
  // The ideas with a sent post first: the most likes and comments, then the most views; an idea nothing was sent from stands after them.
  results: `${brought('COUNT(*)')} > 0 DESC, ${brought('COALESCE(SUM(COALESCE(a.likes, 0) + COALESCE(a.comments, 0)), 0)')} DESC, ${brought('COALESCE(SUM(COALESCE(a.views, 0)), 0)')} DESC, i.created_at DESC, i.rowid DESC`
}

const wholeNumber = (value: unknown, fallback: number, min: number, max: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback)

function parseList(json: unknown): string[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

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

/** What a new post says it was made from: an idea, a session of the workbench, the angle chosen there. Each is an id, or absent. */
export interface PostFrom {
  ideaId?: unknown
  sessionId?: unknown
  angleId?: unknown
  /** The picture or video the AI suggested with the post, as it was kept when the post was written. */
  suggestionId?: unknown
}

/** What links a post to its idea when the post is saved. Implemented here; the handlers that create a post call it through `core.services.studio`. */
export interface IdeaLinks {
  /**
   * Checks what a new post names before the post is made, and returns what records the link once it is: the ids of the post's versions go in.
   * Null when the post names nothing, or only things that are no longer kept (the post is the owner's work and is saved all the same). An idea or
   * a session of another product is refused. A post made in a session on a topic keeps the topic as an idea, so there is something to remember it on.
   */
  forPost(from: PostFrom, productId: Id): ((opportunityIds: Id[]) => void) | null
}

export class StudioIdeas implements IdeaLinks {
  /** One request to the AI at a time for a product: two at once would propose the same ideas twice. */
  private readonly locks = new KeyedMutex()

  constructor(private readonly core: Core) {
    core.db.function(FOLD, { deterministic: true }, (text: unknown) => (typeof text === 'string' ? text.toLowerCase() : ''))
  }

  // ───────────── reading ─────────────

  private product(raw: unknown): Product {
    const id = requireText(raw, 'The product')
    return found(() => this.core.repos.product(id), 'The product')
  }

  private row(rawId: unknown): Row {
    const row = this.core.db.prepare('SELECT * FROM studio_ideas WHERE id = ?').get(requireText(rawId, 'The idea')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That idea is not kept any more.')
    return row
  }

  /** The rows as ideas, each with its posts and, for a mix, the ideas it was made of that are still kept. */
  private ideas(rows: Row[]): StudioIdea[] {
    const ids = rows.map((r) => r.id as string)
    const marks = (list: readonly string[]): string => list.map(() => '?').join(',')

    const posts = new Map<string, Map<string, IdeaPost>>()
    if (ids.length > 0) {
      const channelName = new Map(this.core.repos.listChannels().map((channel) => [channel.id, channelDisplayName(channel)]))
      const linked = this.core.db
        .prepare(
          `SELECT l.idea_id, o.id, COALESCE(o.group_id, o.id) AS post, o.channel_id, o.state, o.scheduled_at, d.title, d.text, g.title AS angle,
             a.completed_at AS sent_at, a.likes, a.comments, a.views, a.numbers_read_at
           FROM studio_idea_posts l JOIN opportunities o ON o.id = l.opportunity_id
           LEFT JOIN drafts d ON d.id = (SELECT x.id FROM drafts x WHERE x.opportunity_id = o.id ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1)
           LEFT JOIN studio_angles g ON g.id = l.angle_id
           LEFT JOIN send_actions a ON a.id = ${SENT_ACTION}
           WHERE l.idea_id IN (${marks(ids)}) AND ${NOT_DELETED} ORDER BY o.created_at, o.rowid`
        )
        .all(...ids) as Row[]
      for (const r of linked) {
        const ofIdea = posts.get(r.idea_id as string) ?? new Map<string, IdeaPost>()
        posts.set(r.idea_id as string, ofIdea)
        const read = typeof r.numbers_read_at === 'string' && (r.likes !== null || r.comments !== null || r.views !== null)
        const version: IdeaPostVersion = {
          opportunityId: r.id as string,
          channel: channelName.get(r.channel_id as string) ?? '',
          angle: (r.angle as string | null) ?? null,
          state: r.state as OpportunityState,
          scheduledAt: (r.scheduled_at as string | null) ?? null,
          sentAt: (r.sent_at as string | null) ?? null,
          numbers: read ? { likes: (r.likes as number | null) ?? null, comments: (r.comments as number | null) ?? null, views: (r.views as number | null) ?? null } : null
        }
        // The versions of a post for several channels are one post: the first one stands for it, and each is listed under it.
        const known = ofIdea.get(r.post as string)
        if (known) {
          known.versions.push(version)
          continue
        }
        const title = typeof r.title === 'string' && r.title.trim() !== '' ? r.title : typeof r.text === 'string' ? r.text : ''
        ofIdea.set(r.post as string, {
          opportunityId: r.id as string,
          title: plainText(title, MAX_IDEA_TITLE),
          versions: [version]
        })
      }
    }

    const parentIds = [...new Set(rows.flatMap((r) => parseList(r.parents_json)))]
    const parentTitle = new Map<string, string>()
    if (parentIds.length > 0) {
      for (const r of this.core.db.prepare(`SELECT id, title FROM studio_ideas WHERE id IN (${marks(parentIds)})`).all(...parentIds) as { id: string; title: string }[]) parentTitle.set(r.id, r.title)
    }

    return rows.map((r) => ({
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
      posts: [...(posts.get(r.id as string)?.values() ?? [])],
      results: resultsOf([...(posts.get(r.id as string)?.values() ?? [])]),
      createdAt: r.created_at as string,
      updatedAt: r.updated_at as string
    }))
  }

  get(args: { id: Id }): StudioIdea {
    return this.ideas([this.row(args?.id)])[0]
  }

  /** One page of a product's ideas. `counts` say how many each chip would show under the same search. */
  page(args: IdeasPageQuery): IdeasPage {
    const product = this.product(args?.productId)
    const limit = wholeNumber(args.limit, IDEAS_PAGE_DEFAULT, 1, IDEAS_PAGE_MAX)
    const offset = wholeNumber(args.offset, 0, 0, Number.MAX_SAFE_INTEGER)
    const where: string[] = ['i.product_id = ?']
    const params: Bindable[] = [product.id]
    const query = typeof args.query === 'string' ? args.query.trim().toLowerCase() : ''
    if (query !== '') {
      where.push(`${FOLD}(i.title || char(10) || i.detail || char(10) || i.source_note) LIKE ? ESCAPE '\\'`)
      params.push(`%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)
    }
    const counted = this.core.db
      .prepare(`SELECT ${(Object.keys(FILTER) as IdeaFilter[]).map((filter) => `COALESCE(SUM(${FILTER[filter]}), 0) AS n_${filter}`).join(', ')} FROM studio_ideas i WHERE ${where.join(' AND ')}`)
      .get(...params) as Record<string, number>
    const counts: IdeaCounts = {
      new: counted.n_new,
      starred: counted.n_starred,
      used: counted.n_used,
      rejected: counted.n_rejected,
      all: counted.n_all
    }
    const filter: IdeaFilter = typeof args.status === 'string' && args.status in FILTER ? args.status : 'all'
    const order = ORDER[typeof args.sort === 'string' && args.sort in ORDER ? args.sort : 'newest']
    const rows = this.core.db.prepare(`SELECT i.* FROM studio_ideas i WHERE ${[...where, FILTER[filter]].join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset) as Row[]
    return { total: counts[filter], ideas: this.ideas(rows), counts }
  }

  /** The title keys of a product's ideas: all of them, or only those the owner did not reject. */
  private keptKeys(productId: Id, withRejected: boolean, except?: Id): Set<string> {
    const rows = this.core.db.prepare(`SELECT id, title FROM studio_ideas WHERE product_id = ?${withRejected ? '' : " AND status <> 'rejected'"}`).all(productId) as { id: string; title: string }[]
    return new Set(rows.filter((r) => r.id !== except).map((r) => ideaTitleKey(r.title)))
  }

  /**
   * What the application already knows that can become an idea with one press: the themes of the Feed that carry an idea, the audience's questions
   * and objections, the dates ahead, the owner's notes no post was written from. An item that is already an idea (kept or rejected) is not offered.
   */
  sources(args: { productId: Id }): IdeaSourcesView {
    const product = this.product(args?.productId)
    const taken = this.keptKeys(product.id, true)
    const items: IdeaSourceItem[] = []
    const counts = { feed: 0, words: 0, dates: 0, notes: 0 }
    const offer = (item: IdeaSourceItem): void => {
      const key = ideaTitleKey(item.title)
      if (item.title === '' || taken.has(key) || counts[item.kind] >= SOURCE_ITEMS) return
      taken.add(key)
      counts[item.kind] += 1
      items.push(item)
    }
    for (const theme of feedThemesOf(this.core, product.id)) {
      if (theme.idea.trim() === '') continue
      offer({
        kind: 'feed',
        key: `feed:${ideaTitleKey(theme.name)}`,
        title: plainText(theme.name, MAX_IDEA_TITLE),
        detail: plainText(theme.idea, MAX_IDEA_DETAIL),
        sourceNote: plainText(theme.name, MAX_IDEA_SOURCE_NOTE)
      })
    }
    for (const word of audienceQuestionsOf(this.core, product.id, SOURCE_ITEMS * 2)) {
      const title = plainText(word.text, MAX_IDEA_TITLE)
      // The whole of what was said is kept beside a title that had to be cut.
      offer({
        kind: 'words',
        key: `words:${ideaTitleKey(word.text)}`,
        title,
        detail: title.endsWith('…') ? plainText(word.text, MAX_IDEA_DETAIL) : '',
        sourceNote: plainText(word.text, MAX_IDEA_SOURCE_NOTE)
      })
    }
    for (const date of datesAheadOf(this.core, product.id)) {
      // The day is part of the name: a full moon comes every month, and each one is its own occasion.
      const title = plainText(`${date.name}, ${date.day}`, MAX_IDEA_TITLE)
      offer({
        kind: 'dates',
        key: `dates:${date.key}`,
        title,
        detail: '',
        sourceNote: title
      })
    }
    for (const note of notesOf(this.core, product.id)) {
      if (note.used) continue
      const title = plainText(note.text, MAX_IDEA_TITLE)
      offer({
        kind: 'notes',
        key: `notes:${note.id}`,
        title,
        detail: title.endsWith('…') ? plainText(note.text, MAX_IDEA_DETAIL) : '',
        sourceNote: ''
      })
    }
    return { counts, items }
  }

  // ───────────── the owner's actions ─────────────

  private insert(
    productId: Id,
    idea: {
      title: string
      detail: string
      source: IdeaSource
      sourceNote: string
      parents?: Id[]
      scores?: IdeaScores | null
      platforms?: string[]
    }
  ): Id {
    const id = newId()
    const now = this.core.clock.now().toISOString()
    this.core.db
      .prepare("INSERT INTO studio_ideas (id, product_id, title, detail, source, source_note, parents_json, scores_json, platforms_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)")
      .run(id, productId, idea.title, idea.detail, idea.source, idea.sourceNote, JSON.stringify(idea.parents ?? []), idea.scores ? JSON.stringify(idea.scores) : null, JSON.stringify(idea.platforms ?? []), now, now)
    return id
  }

  private title(raw: unknown): string {
    if (typeof raw !== 'string' || raw.trim() === '') throw new ApiError('invalid_input', 'Give the idea a title.')
    const title = plainText(raw, 10_000)
    if (title.length > MAX_IDEA_TITLE) throw new ApiError('invalid_input', `The title of an idea is at most ${MAX_IDEA_TITLE} characters. Put the rest into what the post would say.`)
    return title
  }

  private detail(raw: unknown): string {
    if (raw === undefined || raw === null) return ''
    if (typeof raw !== 'string') throw new ApiError('invalid_input', 'What the post would say must be text.')
    const detail = plainText(raw, 10_000)
    if (detail.length > MAX_IDEA_DETAIL) throw new ApiError('invalid_input', `What the post would say is at most ${MAX_IDEA_DETAIL} characters. Shorten it.`)
    return detail
  }

  /** The owner's own idea, or one of the items the board offers, kept as an idea. */
  add(args: { productId: Id; title: string; detail?: string; source?: OwnerIdeaSource; sourceNote?: string }): StudioIdea {
    const product = this.product(args?.productId)
    const title = this.title(args.title)
    const detail = this.detail(args.detail)
    const source: OwnerIdeaSource = OWNER_IDEA_SOURCES.find((s) => s === args.source) ?? 'owner'
    if (args.source !== undefined && args.source !== source) throw new ApiError('invalid_input', "An idea you add is your own, or comes from the Feed, the audience's words or a date ahead.")
    const sourceNote = typeof args.sourceNote === 'string' ? plainText(args.sourceNote, MAX_IDEA_SOURCE_NOTE) : ''
    if (this.keptKeys(product.id, false).has(ideaTitleKey(title))) throw new ApiError('invalid_input', 'You already keep an idea with this title.')
    const id = this.insert(product.id, { title, detail, source, sourceNote })
    this.core.events.changed('studio')
    return this.get({ id })
  }

  /** The owner changes the words of an idea, or what they said about it: a star, a rejection, or either taken back (`new`). */
  update(args: { id: Id; title?: string; detail?: string; status?: IdeaStatus }): StudioIdea {
    const row = this.row(args?.id)
    const title = args.title === undefined ? (row.title as string) : this.title(args.title)
    const detail = args.detail === undefined ? (row.detail as string) : this.detail(args.detail)
    if (args.status !== undefined && !IDEA_STATUSES.includes(args.status)) throw new ApiError('invalid_input', 'An idea is new, starred or rejected.')
    const status = args.status ?? (row.status as IdeaStatus)
    // A new title, or an idea brought back from the rejected ones, must not make two kept ideas with one title.
    const joinsKept = status !== 'rejected' && (ideaTitleKey(title) !== ideaTitleKey(row.title as string) || row.status === 'rejected')
    if (joinsKept && this.keptKeys(row.product_id as string, false, row.id as string).has(ideaTitleKey(title))) throw new ApiError('invalid_input', 'You already keep an idea with this title.')
    this.core.db.prepare('UPDATE studio_ideas SET title = ?, detail = ?, status = ?, updated_at = ? WHERE id = ?').run(title, detail, status, this.core.clock.now().toISOString(), row.id as string)
    this.core.events.changed('studio')
    return this.get({ id: row.id as string })
  }

  /** The idea is gone for good. The posts made from it stay: only their link to it goes. */
  remove(args: { id: Id }): { removed: true } {
    const row = this.row(args?.id)
    this.core.db.prepare('DELETE FROM studio_ideas WHERE id = ?').run(row.id as string)
    this.core.events.changed('studio')
    return { removed: true }
  }

  forPost(from: PostFrom, productId: Id): ((opportunityIds: Id[]) => void) | null {
    const named = (value: unknown, what: string): string | null => {
      if (value === undefined || value === null || value === '') return null
      if (typeof value !== 'string') throw new ApiError('invalid_input', `${what} of a post is named by its id.`)
      return value
    }
    const ideaId = named(from.ideaId, 'The idea')
    const sessionId = named(from.sessionId, 'The session')
    const angleId = named(from.angleId, 'The angle')
    const session =
      sessionId === null
        ? undefined
        : (this.core.db.prepare('SELECT id, product_id, idea_id, title FROM studio_sessions WHERE id = ?').get(sessionId) as
            | {
                id: string
                product_id: string
                idea_id: string | null
                title: string
              }
            | undefined)
    if (session && session.product_id !== productId) throw new ApiError('invalid_input', 'This session belongs to another product.')
    // The post names its idea; a post made in a session on an idea has that idea even when only the session is named.
    const wanted = ideaId ?? session?.idea_id ?? null
    const idea = wanted === null ? undefined : (this.core.db.prepare('SELECT id, product_id FROM studio_ideas WHERE id = ?').get(wanted) as { id: string; product_id: string } | undefined)
    if (idea && idea.product_id !== productId) throw new ApiError('invalid_input', 'This idea belongs to another product.')
    if (!idea && !session) return null
    // An angle is remembered only as an angle of that session.
    const angle = session && angleId !== null ? (this.core.db.prepare('SELECT id FROM studio_angles WHERE id = ? AND session_id = ?').get(angleId, session.id) as { id: string } | undefined) : undefined
    // A suggestion is remembered only as one of this product's; one that is gone (or another product's) is left out, and the post is saved all the same.
    const suggestionId = named(from.suggestionId, 'The suggestion')
    const suggestion = suggestionId === null ? undefined : (this.core.db.prepare('SELECT id FROM studio_suggestions WHERE id = ? AND product_id = ?').get(suggestionId, productId) as { id: string } | undefined)
    return (opportunityIds) => {
      const now = this.core.clock.now().toISOString()
      const link = this.core.db.prepare('INSERT OR IGNORE INTO studio_idea_posts (idea_id, opportunity_id, session_id, angle_id, suggestion_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      this.core.db.transaction(() => {
        const sessionNow = session ? (this.core.db.prepare('SELECT id, idea_id, title FROM studio_sessions WHERE id = ?').get(session.id) as { id: string; idea_id: string | null; title: string } | undefined) : undefined
        let target = idea && this.core.db.prepare('SELECT 1 FROM studio_ideas WHERE id = ?').get(idea.id) ? idea.id : null
        // A session on a topic has no idea to remember the post on. The topic became a post, so it is kept as the owner's idea from here on (or
        // joined to the idea they already keep under that name), and the session is a session on it.
        if (target === null && !idea && sessionNow) {
          const key = ideaTitleKey(sessionNow.title)
          const same = (this.core.db.prepare("SELECT id, title FROM studio_ideas WHERE product_id = ? AND status <> 'rejected'").all(productId) as { id: string; title: string }[]).find((row) => ideaTitleKey(row.title) === key)
          target =
            same?.id ??
            this.insert(productId, {
              title: plainText(sessionNow.title, MAX_IDEA_TITLE),
              detail: '',
              source: 'owner',
              sourceNote: ''
            })
          this.core.db.prepare('UPDATE studio_sessions SET idea_id = ? WHERE id = ?').run(target, sessionNow.id)
        }
        // The idea may have been removed while the post was being saved: then there is nothing to link.
        if (target === null) return
        const angleNow = angle && this.core.db.prepare('SELECT 1 FROM studio_angles WHERE id = ?').get(angle.id) ? angle.id : null
        const suggestionNow = suggestion && this.core.db.prepare('SELECT 1 FROM studio_suggestions WHERE id = ?').get(suggestion.id) ? suggestion.id : null
        for (const id of opportunityIds) link.run(target, id, sessionNow?.id ?? null, angleNow, suggestionNow, now)
      })()
      this.core.events.changed('studio')
    }
  }

  // ───────────── the AI proposes ─────────────

  /** The AI proposes ideas from what the application knows and from the owner's wish. They are kept as `new`; nothing else happens to them. */
  async suggest(args: { productId: Id; wish?: string; count?: number }): Promise<IdeasMade> {
    const product = this.product(args?.productId)
    const wish = ownerLine(args.wish, MAX_IDEA_WISH, 'What the ideas should be about')
    const count = wholeNumber(args.count, IDEAS_COUNT_DEFAULT, IDEAS_COUNT_MIN, IDEAS_COUNT_MAX)
    return this.locks.run(product.id, () =>
      this.ask(product, {
        wish,
        count,
        source: 'ai',
        parents: [],
        // Said in the application's language, like the note the AI writes itself.
        fallbackNote: wish !== '' ? translateText('your wish', this.core.settings.app().language) : ''
      })
    )
  }

  /** The AI proposes new ideas that combine the ones the owner chose. The chosen ideas stay as they are. */
  async mix(args: { productId: Id; ideaIds: Id[]; wish?: string; count?: number }): Promise<IdeasMade> {
    const product = this.product(args?.productId)
    const ids = Array.isArray(args.ideaIds) ? [...new Set(args.ideaIds.filter((id): id is string => typeof id === 'string' && id !== ''))] : []
    if (ids.length < MIX_MIN || ids.length > MIX_MAX) throw new ApiError('invalid_input', `Choose ${MIX_MIN} to ${MIX_MAX} ideas to mix.`)
    const chosen = ids.map((id) => this.row(id))
    if (chosen.some((row) => row.product_id !== product.id)) throw new ApiError('invalid_input', 'The ideas to mix must belong to this product.')
    const wish = ownerLine(args.wish, MAX_IDEA_WISH, 'What the mix should be like')
    const count = wholeNumber(args.count, MIX_COUNT_DEFAULT, 1, MIX_COUNT_MAX)
    const mix = chosen.map((row) => ({
      title: row.title as string,
      detail: row.detail as string
    }))
    return this.locks.run(product.id, () =>
      this.ask(product, {
        wish,
        count,
        source: 'mix',
        parents: ids,
        mix,
        fallbackNote: ''
      })
    )
  }

  private async ask(
    product: Product,
    request: {
      wish: string
      count: number
      source: 'ai' | 'mix'
      parents: Id[]
      mix?: { title: string; detail: string }[]
      fallbackNote: string
    }
  ): Promise<IdeasMade> {
    const engine = await readyEngine(this.core)
    const knowledge = studioKnowledge(this.core, product.id)
    // The honesty of an idea is judged against the approved statements: without any there is nothing true to build a post on.
    if (knowledge.approved.length === 0) throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
    const context = {
      count: request.count,
      kept: this.keptKeys(product.id, false),
      platforms: [...new Set(knowledge.channels.map((channel) => channel.platform))],
      prohibited: knowledge.prohibited,
      fallbackNote: request.fallbackNote
    }
    let answer: { ideas: IdeaDraft[]; repeated: number }
    try {
      answer = await askWithRepair(
        engine,
        ideaPrompt({
          productId: product.id,
          knowledge,
          wish: request.wish,
          count: request.count,
          language: this.core.settings.app().language,
          mix: request.mix
        }),
        (raw) => readIdeas(raw, context),
        {}
      )
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('proposal_failed', error.message)
      throw error
    }
    // The owner may have added an idea while the AI worked: what is kept now decides, not what was kept when it was asked.
    const kept = this.keptKeys(product.id, false)
    const fresh = answer.ideas.filter((idea) => !kept.has(ideaTitleKey(idea.title)))
    const ids = this.core.db.transaction(() =>
      fresh.map((idea) =>
        this.insert(product.id, {
          ...idea,
          source: request.source,
          parents: request.parents
        })
      )
    )()
    this.core.log.info('studio', `${ids.length} idea(s) for posts were proposed${request.source === 'mix' ? ' from a mix' : ''}`)
    this.core.events.changed('studio')
    // In the order the AI gave them.
    const made = new Map(this.ideas(ids.length > 0 ? (this.core.db.prepare(`SELECT * FROM studio_ideas WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids) as Row[]) : []).map((idea) => [idea.id, idea]))
    return {
      ideas: ids.flatMap((id) => made.get(id) ?? []),
      repeated: answer.repeated + (answer.ideas.length - fresh.length)
    }
  }
}
