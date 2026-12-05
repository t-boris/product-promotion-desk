// The workbench of the Studio (DEC-103): a kept conversation about one idea, or about a topic the owner typed. The owner writes or presses a quick
// ask; the AI answers with a short reply and angle cards (ways to make the post, each with honest scores); the owner keeps, drops, crosses and
// chooses. Nothing here writes, approves or posts a post: "Make the post" hands the idea and the chosen angle to the post form.
//
// Decisions kept here:
//  - The engine is called once per turn (and once more to repair a wrong answer). It keeps no conversation, so the session does: the turns, the
//    angles, and a running summary the AI rewrites with every answer (session-prompt.ts says what each call is given).
//  - A turn is kept only with its answer: when the AI fails, nothing is stored and the owner's words stay in the field they were typed in.
//  - One session per idea is what `open` gives (the one worked on last); the database does not forbid more.
//  - A dropped angle stays as a row, like a rejected idea: its title tells the AI what the owner does not want.
//  - One angle at a time is chosen for the post. Choosing keeps it; dropping it clears the choice.

import { ApiError } from '../../shared/api'
import {
  ANGLE_FORMATS,
  ANGLE_STATUSES,
  CROSS_MAX,
  CROSS_MIN,
  IDEA_SCORE_KEYS,
  MAX_IDEA_WISH,
  MAX_SESSION_TEXT,
  MAX_SESSION_TOPIC,
  SESSIONS_LISTED,
  SESSION_ASKS,
  type AngleStatus,
  type IdeaScores,
  type PlatformFit,
  type SessionAsk,
  type StudioAngle,
  type StudioIdea,
  type StudioSessionDetail,
  type StudioSessionListItem,
  type StudioTurn,
  type TurnAsk
} from '../../shared/studio'
import type { Id, Product } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, isRecord } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { ownerLine } from '../pipeline/draft-help'
import { KeyedMutex } from '../pipeline/util'
import { AiError } from '../ports'
import type { StudioIdeas } from './ideas'
import type { StudioMaterials } from './session-material'
import { studioKnowledge } from './knowledge'
import { readSessionAnswer, sessionPrompt, type AngleForPrompt, type SessionAnswer, type SessionRequest } from './session-prompt'

type Row = Record<string, unknown>

const ASKS_KEPT: readonly TurnAsk[] = [...SESSION_ASKS, 'cross']

function parseList(json: unknown): string[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

/** The scores of an angle as they were stored: the four judgements, and the fit per platform. A row that cannot be read whole has plain middles. */
function parseAngleScores(json: unknown): {
  scores: IdeaScores
  fit: PlatformFit[]
} {
  const scores = {} as IdeaScores
  for (const key of IDEA_SCORE_KEYS) scores[key] = { value: 5, reason: '' }
  let fit: PlatformFit[] = []
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '{}')
    if (isRecord(value)) {
      for (const key of IDEA_SCORE_KEYS) {
        const entry = value[key]
        if (isRecord(entry) && typeof entry.value === 'number')
          scores[key] = {
            value: entry.value,
            reason: typeof entry.reason === 'string' ? entry.reason : ''
          }
      }
      if (Array.isArray(value.fit)) {
        fit = (value.fit as unknown[]).flatMap((entry) =>
          isRecord(entry) && typeof entry.platform === 'string' && typeof entry.value === 'number'
            ? [
                {
                  platform: entry.platform,
                  value: entry.value,
                  reason: typeof entry.reason === 'string' ? entry.reason : ''
                }
              ]
            : []
        )
      }
    }
  } catch {
    // The plain middles stand.
  }
  return { scores, fit }
}

/** The uses of an angle as they were stored; what cannot be read is left out. */
function parseUses(json: unknown): { materialId: string; atMs: number | null; why: string }[] {
  try {
    const value: unknown = JSON.parse(typeof json === 'string' ? json : '[]')
    if (!Array.isArray(value)) return []
    return (value as unknown[]).flatMap((entry) =>
      isRecord(entry) && typeof entry.materialId === 'string' ? [{ materialId: entry.materialId, atMs: typeof entry.atMs === 'number' ? entry.atMs : null, why: typeof entry.why === 'string' ? entry.why : '' }] : []
    )
  } catch {
    return []
  }
}

const forPrompt = (angle: StudioAngle): AngleForPrompt => ({
  title: angle.title,
  hook: angle.hook,
  sketch: angle.sketch,
  audience: angle.audience,
  format: angle.format,
  risks: angle.risks,
  needs: angle.needs,
  scores: angle.scores
})

/** The most text of the kept angles one writer of the post form is given. */
const KEPT_ANGLES_CHARS = 2_000

export class StudioSessions {
  /** One call of the AI at a time for a session: two answers at once would both write the summary. */
  private readonly locks = new KeyedMutex()

  constructor(
    private readonly core: Core,
    private readonly ideas: StudioIdeas,
    private readonly materials: StudioMaterials
  ) {}

  // ───────────── reading ─────────────

  private product(raw: unknown): Product {
    const id = requireText(raw, 'The product')
    return found(() => this.core.repos.product(id), 'The product')
  }

  private row(rawId: unknown): Row {
    const row = this.core.db.prepare('SELECT * FROM studio_sessions WHERE id = ?').get(requireText(rawId, 'The session')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That session is not kept any more.')
    return row
  }

  private anglesOf(sessionId: Id): StudioAngle[] {
    const rows = this.core.db.prepare('SELECT a.* FROM studio_angles a JOIN studio_turns t ON t.id = a.turn_id WHERE a.session_id = ? ORDER BY t.position DESC, a.position, a.rowid').all(sessionId) as Row[]
    const title = new Map(rows.map((r) => [r.id as string, r.title as string]))
    const material = new Map(rows.length > 0 ? this.materials.list({ sessionId }).map((item) => [item.id, item.kind === 'note' ? 'a note' : item.title] as const) : [])
    return rows.map((r) => {
      const { scores, fit } = parseAngleScores(r.scores_json)
      return {
        id: r.id as string,
        sessionId,
        turnId: r.turn_id as string,
        title: r.title as string,
        hook: r.hook as string,
        sketch: r.sketch as string,
        audience: r.audience as string,
        format: ANGLE_FORMATS.find((format) => format === r.format) ?? 'text',
        platforms: parseList(r.platforms_json),
        scores,
        fit,
        risks: r.risks as string,
        needs: r.needs as string,
        parents: parseList(r.parents_json).flatMap((id) => (title.has(id) ? [{ id, title: title.get(id) as string }] : [])),
        uses: parseUses(r.uses_json).flatMap((use) => (material.has(use.materialId) ? [{ ...use, title: material.get(use.materialId) as string }] : [])),
        status: ANGLE_STATUSES.find((status) => status === r.status) ?? 'new',
        createdAt: r.created_at as string
      }
    })
  }

  private detail(row: Row): StudioSessionDetail {
    const id = row.id as string
    const angles = this.anglesOf(id)
    const turns = (this.core.db.prepare('SELECT * FROM studio_turns WHERE session_id = ? ORDER BY position').all(id) as Row[]).map((r): StudioTurn => ({
      id: r.id as string,
      role: r.role === 'ai' ? 'ai' : 'owner',
      text: r.text as string,
      ask: ASKS_KEPT.find((ask) => ask === r.ask) ?? 'free',
      // In the order the AI gave them.
      angles: angles.filter((angle) => angle.turnId === r.id),
      createdAt: r.created_at as string
    }))
    let idea: StudioIdea | null = null
    if (typeof row.idea_id === 'string') {
      try {
        idea = this.ideas.get({ id: row.idea_id })
      } catch {
        idea = null
      }
    }
    const chosen = typeof row.chosen_angle_id === 'string' && angles.some((angle) => angle.id === row.chosen_angle_id) ? row.chosen_angle_id : null
    return {
      id,
      productId: row.product_id as string,
      ideaId: idea?.id ?? null,
      title: row.title as string,
      chosenAngleId: chosen,
      createdAt: row.created_at as string,
      updatedAt: row.updated_at as string,
      idea,
      turns,
      angles
    }
  }

  get(args: { id: Id }): StudioSessionDetail {
    return this.detail(this.row(args?.id))
  }

  /** The session an idea is developed in (the latest one), or null. Nothing is opened: an idea nobody developed has none. */
  ofIdea(args: { ideaId: Id }): StudioSessionDetail | null {
    const row = this.core.db.prepare('SELECT * FROM studio_sessions WHERE idea_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1').get(requireText(args?.ideaId, 'The idea')) as Row | undefined
    return row ? this.detail(row) : null
  }

  /**
   * The other angles the owner kept in a session, as a writer of the post form is given them: one line each (its name and its first line), the
   * chosen angle left out (the writer is told it as what the post is about). '' when there are none, or the session is another product's.
   */
  keptAngles(sessionId: unknown, productId: Id): string {
    if (typeof sessionId !== 'string' || sessionId === '') return ''
    const row = this.core.db.prepare('SELECT id, product_id, chosen_angle_id FROM studio_sessions WHERE id = ?').get(sessionId) as { id: string; product_id: string; chosen_angle_id: string | null } | undefined
    if (!row || row.product_id !== productId) return ''
    const lines: string[] = []
    let size = 0
    for (const angle of this.anglesOf(row.id)) {
      if (angle.status !== 'kept' || angle.id === row.chosen_angle_id) continue
      const line = `- ${angle.title}${angle.hook ? `: ${angle.hook}` : ''}`
      if (size + line.length > KEPT_ANGLES_CHARS) break
      lines.push(line)
      size += line.length + 1
    }
    return lines.join('\n')
  }

  list(args: { productId: Id }): StudioSessionListItem[] {
    const product = this.product(args?.productId)
    const rows = this.core.db
      .prepare(
        `SELECT s.id, s.idea_id, s.title, s.updated_at,
           (SELECT COUNT(*) FROM studio_turns t WHERE t.session_id = s.id) AS turns,
           (SELECT COUNT(*) FROM studio_angles a WHERE a.session_id = s.id AND a.status = 'kept') AS kept,
           (SELECT a.title FROM studio_angles a WHERE a.id = s.chosen_angle_id AND a.session_id = s.id) AS chosen
         FROM studio_sessions s WHERE s.product_id = ? ORDER BY s.updated_at DESC, s.rowid DESC LIMIT ?`
      )
      .all(product.id, SESSIONS_LISTED) as Row[]
    return rows.map((r) => ({
      id: r.id as string,
      ideaId: (r.idea_id as string | null) ?? null,
      title: r.title as string,
      turns: r.turns as number,
      kept: r.kept as number,
      chosen: (r.chosen as string | null) ?? null,
      updatedAt: r.updated_at as string
    }))
  }

  // ───────────── the owner's actions ─────────────

  /** The session of an idea (the one worked on last; a new one when there is none), or a new session on a topic the owner typed. */
  open(args: { productId: Id; ideaId?: Id; topic?: string }): StudioSessionDetail {
    const product = this.product(args?.productId)
    const now = this.core.clock.now().toISOString()
    if (args.ideaId !== undefined && args.ideaId !== null) {
      const idea = this.ideas.get({ id: args.ideaId })
      if (idea.productId !== product.id) throw new ApiError('invalid_input', 'This idea belongs to another product.')
      const existing = this.core.db.prepare('SELECT * FROM studio_sessions WHERE idea_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1').get(idea.id) as Row | undefined
      if (existing) return this.detail(existing)
      const id = newId()
      this.core.db.prepare('INSERT INTO studio_sessions (id, product_id, idea_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, product.id, idea.id, idea.title, now, now)
      this.core.events.changed('studio')
      return this.get({ id })
    }
    const topic = ownerLine(args.topic, MAX_SESSION_TOPIC, 'The topic')
    if (topic === '') throw new ApiError('invalid_input', 'Say what to develop: choose an idea or type a topic.')
    const id = newId()
    this.core.db.prepare('INSERT INTO studio_sessions (id, product_id, idea_id, title, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?)').run(id, product.id, topic, now, now)
    this.core.events.changed('studio')
    return this.get({ id })
  }

  private angleRow(rawId: unknown): Row {
    const row = this.core.db.prepare('SELECT * FROM studio_angles WHERE id = ?').get(requireText(rawId, 'The angle')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That angle is not kept any more.')
    return row
  }

  private touch(sessionId: Id): void {
    this.core.db.prepare('UPDATE studio_sessions SET updated_at = ? WHERE id = ?').run(this.core.clock.now().toISOString(), sessionId)
  }

  /** Keep or drop an angle, or take either back. */
  updateAngle(args: { id: Id; status: AngleStatus }): StudioSessionDetail {
    const angle = this.angleRow(args?.id)
    if (!ANGLE_STATUSES.includes(args.status)) throw new ApiError('invalid_input', 'An angle is new, kept or dropped.')
    const sessionId = angle.session_id as string
    this.core.db.transaction(() => {
      this.core.db.prepare('UPDATE studio_angles SET status = ? WHERE id = ?').run(args.status, angle.id as string)
      // A dropped angle is not the one the post is made from.
      if (args.status === 'dropped') this.core.db.prepare('UPDATE studio_sessions SET chosen_angle_id = NULL WHERE id = ? AND chosen_angle_id = ?').run(sessionId, angle.id as string)
      this.touch(sessionId)
    })()
    this.core.events.changed('studio')
    return this.get({ id: sessionId })
  }

  /** The angle the post is made from; `null` clears it. */
  choose(args: { id: Id; angleId: Id | null }): StudioSessionDetail {
    const session = this.row(args?.id)
    const sessionId = session.id as string
    if (args.angleId === null || args.angleId === undefined) {
      this.core.db.prepare('UPDATE studio_sessions SET chosen_angle_id = NULL WHERE id = ?').run(sessionId)
    } else {
      const angle = this.angleRow(args.angleId)
      if (angle.session_id !== sessionId) throw new ApiError('invalid_input', 'This angle belongs to another session.')
      this.core.db.transaction(() => {
        this.core.db.prepare("UPDATE studio_angles SET status = 'kept' WHERE id = ?").run(angle.id as string)
        this.core.db.prepare('UPDATE studio_sessions SET chosen_angle_id = ? WHERE id = ?').run(angle.id as string, sessionId)
      })()
    }
    this.touch(sessionId)
    this.core.events.changed('studio')
    return this.get({ id: sessionId })
  }

  /** One angle as its card shows it, for what reads a single card (Translate). */
  angle(args: { id: Id }): StudioAngle {
    const row = this.angleRow(args?.id)
    const angle = this.anglesOf(row.session_id as string).find((known) => known.id === row.id)
    if (!angle) throw new ApiError('not_found', 'That angle is not kept any more.')
    return angle
  }

  /** What was said in one turn, and the session it was said in. */
  turn(args: { id: Id }): { sessionId: Id; text: string } {
    const row = this.core.db.prepare('SELECT session_id, text FROM studio_turns WHERE id = ?').get(requireText(args?.id, 'The turn')) as { session_id: string; text: string } | undefined
    if (!row) throw new ApiError('not_found', 'That turn is not kept any more.')
    return { sessionId: row.session_id, text: row.text }
  }

  // ───────────── the AI answers ─────────────

  /** The owner's turn and the AI's answer to it. */
  async say(args: { id: Id; text?: string; ask?: SessionAsk }): Promise<StudioSessionDetail> {
    const session = this.row(args?.id)
    const ask: SessionAsk = args.ask === undefined ? 'free' : (SESSION_ASKS.find((known) => known === args.ask) ?? 'free')
    if (args.ask !== undefined && args.ask !== ask) throw new ApiError('invalid_input', 'That is not something the workbench can ask.')
    const text = ownerLine(args.text, MAX_SESSION_TEXT, 'What you write to the AI')
    if (ask === 'free' && text === '') throw new ApiError('invalid_input', 'Write something to the AI, or press one of the quick asks.')
    const sessionId = session.id as string
    return this.locks.run(sessionId, async () => {
      const now = this.get({ id: sessionId })
      if (ask === 'compare' && now.angles.filter((angle) => angle.status === 'kept').length < 2) throw new ApiError('invalid_input', 'Keep at least two angles to compare them.')
      return this.answer(now, { ask, text })
    })
  }

  /** The AI joins two or three angles into one new angle. */
  async cross(args: { sessionId: Id; angleIds: Id[]; wish?: string }): Promise<StudioSessionDetail> {
    const session = this.row(args?.sessionId)
    const ids = Array.isArray(args.angleIds) ? [...new Set(args.angleIds.filter((id): id is string => typeof id === 'string' && id !== ''))] : []
    if (ids.length < CROSS_MIN || ids.length > CROSS_MAX) throw new ApiError('invalid_input', `Choose ${CROSS_MIN} or ${CROSS_MAX} angles to cross.`)
    const wish = ownerLine(args.wish, MAX_IDEA_WISH, 'What the cross should be like')
    const sessionId = session.id as string
    return this.locks.run(sessionId, async () => {
      const now = this.get({ id: sessionId })
      const chosen = ids.map((id) => now.angles.find((angle) => angle.id === id))
      if (chosen.some((angle) => angle === undefined)) throw new ApiError('invalid_input', 'The angles to cross must be angles of this session.')
      return this.answer(now, {
        ask: 'cross',
        text: wish,
        cross: chosen as StudioAngle[]
      })
    })
  }

  private async answer(session: StudioSessionDetail, turn: { ask: TurnAsk; text: string; cross?: StudioAngle[] }): Promise<StudioSessionDetail> {
    const engine = await readyEngine(this.core)
    const knowledge = studioKnowledge(this.core, session.productId)
    // As for the ideas: the honesty of an angle is judged against the approved statements.
    if (knowledge.approved.length === 0) throw new ApiError('no_knowledge', 'There is no approved product knowledge yet. Approve claims in the product passport first.')
    const stored = this.core.db.prepare('SELECT summary FROM studio_sessions WHERE id = ?').get(session.id) as { summary: string }
    const platforms = [...new Set(knowledge.channels.map((channel) => channel.platform))]
    // What the owner gave the session to work from: read by the AI as data, its pictures and the frames of its videos shown.
    const material = this.materials.forPrompt(session.id)
    const request: SessionRequest = {
      productId: session.productId,
      sessionId: session.id,
      knowledge,
      idea: {
        title: session.idea?.title ?? session.title,
        detail: session.idea?.detail ?? ''
      },
      summary: stored.summary,
      turns: session.turns.map((t) => ({
        role: t.role,
        text: t.text,
        ask: t.ask,
        angles: t.angles.map((angle) => angle.title)
      })),
      kept: session.angles.filter((angle) => angle.status === 'kept').map(forPrompt),
      dropped: session.angles.filter((angle) => angle.status === 'dropped').map((angle) => angle.title),
      chosen: session.angles.find((angle) => angle.id === session.chosenAngleId)?.title ?? null,
      ask: turn.ask,
      text: turn.text,
      ...(turn.cross ? { cross: turn.cross.map(forPrompt) } : {}),
      // Read at every call: the owner may switch the application's language between two turns.
      language: this.core.settings.app().language,
      ...(material.lines.length > 0 ? { material } : {})
    }
    let answer: SessionAnswer
    try {
      answer = await askWithRepair(
        engine,
        sessionPrompt(request),
        (raw) =>
          readSessionAnswer(raw, {
            ask: turn.ask,
            platforms,
            prohibited: knowledge.prohibited,
            materialKeys: material.keys
          }),
        {}
      )
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('proposal_failed', error.message)
      throw error
    }
    // The session may have been removed with its idea's product while the AI worked: then there is nothing to add to.
    this.row(session.id)
    const now = this.core.clock.now().toISOString()
    const parents = JSON.stringify(turn.cross?.map((angle) => angle.id) ?? [])
    this.core.db.transaction(() => {
      const last = (this.core.db.prepare('SELECT COALESCE(MAX(position), 0) AS n FROM studio_turns WHERE session_id = ?').get(session.id) as { n: number }).n
      const add = this.core.db.prepare('INSERT INTO studio_turns (id, session_id, role, ask, text, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      add.run(newId(), session.id, 'owner', turn.ask, turn.text, last + 1, now)
      const aiTurn = newId()
      add.run(aiTurn, session.id, 'ai', 'free', answer.reply, last + 2, now)
      const keep = this.core.db.prepare(
        "INSERT INTO studio_angles (id, session_id, turn_id, title, hook, sketch, audience, format, platforms_json, scores_json, risks, needs, parents_json, uses_json, status, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?)"
      )
      answer.angles.forEach((angle, index) =>
        keep.run(
          newId(),
          session.id,
          aiTurn,
          angle.title,
          angle.hook,
          angle.sketch,
          angle.audience,
          angle.format,
          JSON.stringify(angle.platforms),
          JSON.stringify({ ...angle.scores, fit: angle.fit }),
          angle.risks,
          angle.needs,
          parents,
          JSON.stringify(angle.uses),
          index,
          now
        )
      )
      this.core.db.prepare('UPDATE studio_sessions SET summary = ?, updated_at = ? WHERE id = ?').run(answer.summary, now, session.id)
    })()
    this.core.log.info('studio', `The AI answered in a session of the workbench with ${answer.angles.length} angle(s)${turn.ask === 'cross' ? ' from a cross' : ''}`)
    this.core.events.changed('studio')
    return this.get({ id: session.id })
  }
}
