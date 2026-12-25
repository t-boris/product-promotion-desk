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
import {
  IDEAS_COUNT_DEFAULT,
  IDEAS_COUNT_MAX,
  IDEAS_COUNT_MIN,
  IDEAS_PAGE_DEFAULT,
  IDEAS_PAGE_MAX,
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
  type IdeaSort,
  type IdeaSourcesView,
  type IdeaStatus,
  type IdeasMade,
  type IdeasPage,
  type IdeasPageQuery,
  type OwnerIdeaSource,
  type StudioIdea
} from '../../shared/studio'
import { translateText } from '../../shared/i18n'
import type { Id, Product } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, plainText } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { ownerLine } from '../pipeline/draft-help'
import { KeyedMutex } from '../pipeline/util'
import { AiError, type AiEngine } from '../ports'
import { ideaPrompt, readIdeas, type IdeaDraft } from './idea-prompt'
import { linkForPost, type IdeaLinks, type PostFrom } from './idea-links'
import { NOT_DELETED, SENT_ACTION, ideasByIds, ideasOfRows, insertIdea, type IdeaRow } from './idea-rows'
import { ideaSources } from './idea-sources'
import { studioKnowledge, type StudioKnowledge } from './knowledge'

type Bindable = string | number | null

/** The name of the SQL function that lowers the case of any script: SQLite's own LIKE knows only ASCII, and an idea may be in any language. */
const FOLD = 'studio_fold'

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

// Kept importable from here: the services name the links of a post by this module.
export type { IdeaLinks, PostFrom } from './idea-links'

/** What one call of the AI is asked for: new ideas, or a mix of the ideas `mix` names. */
interface IdeasAsked {
  wish: string
  count: number
  source: 'ai' | 'mix'
  parents: Id[]
  mix?: { title: string; detail: string }[]
  /** What an idea says it came from when the AI did not say. */
  fallbackNote: string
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

  private row(rawId: unknown): IdeaRow {
    const row = this.core.db.prepare('SELECT * FROM studio_ideas WHERE id = ?').get(requireText(rawId, 'The idea')) as IdeaRow | undefined
    if (!row) throw new ApiError('not_found', 'That idea is not kept any more.')
    return row
  }

  get(args: { id: Id }): StudioIdea {
    return ideasOfRows(this.core, [this.row(args?.id)])[0]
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
    const rows = this.core.db.prepare(`SELECT i.* FROM studio_ideas i WHERE ${[...where, FILTER[filter]].join(' AND ')} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...params, limit, offset) as IdeaRow[]
    return { total: counts[filter], ideas: ideasOfRows(this.core, rows), counts }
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
    return ideaSources(this.core, product.id, this.keptKeys(product.id, true))
  }

  // ───────────── the owner's actions ─────────────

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
    const id = insertIdea(this.core, product.id, { title, detail, source, sourceNote })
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
    return linkForPost(this.core, from, productId)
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

  private async ask(product: Product, request: IdeasAsked): Promise<IdeasMade> {
    const engine = await readyEngine(this.core)
    const knowledge = studioKnowledge(this.core, product.id)
    // The honesty of an idea is judged against the approved statements: without any there is nothing true to build a post on.
    if (knowledge.approved.length === 0) throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
    const answer = await this.proposed(engine, product.id, knowledge, request)
    // The owner may have added an idea while the AI worked: what is kept now decides, not what was kept when it was asked.
    const kept = this.keptKeys(product.id, false)
    const fresh = answer.ideas.filter((idea) => !kept.has(ideaTitleKey(idea.title)))
    const ids = this.core.db.transaction(() => fresh.map((idea) => insertIdea(this.core, product.id, { ...idea, source: request.source, parents: request.parents })))()
    this.core.log.info('studio', `${ids.length} idea(s) for posts were proposed${request.source === 'mix' ? ' from a mix' : ''}`)
    this.core.events.changed('studio')
    // In the order the AI gave them.
    const made = new Map(ideasByIds(this.core, ids).map((idea) => [idea.id, idea]))
    return {
      ideas: ids.flatMap((id) => made.get(id) ?? []),
      repeated: answer.repeated + (answer.ideas.length - fresh.length)
    }
  }

  /** The one call of the AI, and its answer checked against what the owner keeps. Nothing is stored here. */
  private async proposed(engine: AiEngine, productId: Id, knowledge: StudioKnowledge, request: IdeasAsked): Promise<{ ideas: IdeaDraft[]; repeated: number }> {
    const context = {
      count: request.count,
      kept: this.keptKeys(productId, false),
      platforms: [...new Set(knowledge.channels.map((channel) => channel.platform))],
      prohibited: knowledge.prohibited,
      fallbackNote: request.fallbackNote
    }
    const task = ideaPrompt({
      productId,
      knowledge,
      wish: request.wish,
      count: request.count,
      language: this.core.settings.app().language,
      mix: request.mix
    })
    try {
      return await askWithRepair(engine, task, (raw) => readIdeas(raw, context), {})
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('proposal_failed', error.message)
      throw error
    }
  }
}
