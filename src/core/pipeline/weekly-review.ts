// The weekly review of a product (DEC-057): one page a week. The application counts what went out and what the sites showed under it, against the
// product's own usual; the AI reads those numbers and the week's posts and writes what worked, what did not and ONE change to try. The owner
// accepts it, declines it or writes their own; the accepted change is given to the AI's drafts of the next two weeks as the owner's direction.
// Nothing is posted, approved or scheduled by this. An accepted change proposed by the AI may also carry steps for the plan of drafts (the content
// mix): which kind of post is prepared more often, less often or not at all on which channel, for the same two weeks (owner's answer of 2026-11-28).
import { ApiError } from '../../shared/api'
import { channelDisplayName } from '../../shared/channel-name'
import { DEFAULT_EVERY_DAYS, MIX_KINDS, moved, parsePlan, stepApplies, type PlanStep, type Rhythm } from '../../shared/mix-plan'
import type { Channel, Id, MixKind, WeeklyChange, WeeklyPost, WeeklyReviewView, WeeklyWords } from '../../shared/types'
import { CHANGE_LASTS_MS, MIN_SENDS_TO_REVIEW, USUAL_WEEKS, lastFullWeek, shiftWeeks, weekKey, weekLabel, weekNumbers, weekOfKey, type WeekNumbers, type WeekSend } from '../../shared/weekly-review'
import { readyEngine } from '../assist/gate'
import { oneLine, plainText } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { AiError, type AiEngine } from '../ports'
import { activeStrategyBrief } from './strategy'
import { KeyedMutex } from './util'
import { MAX_CHANGE, reviewHelper, type ReviewAnswer, type ReviewHelper, type ReviewInput } from './weekly-review-prompt'

export { readReview, reviewHelper, reviewPrompt, type ReviewAnswer, type ReviewHelper, type ReviewInput } from './weekly-review-prompt'

/** How many reviewed weeks the page lists under "Earlier weeks". */
const EARLIER_WEEKS = 8

type Row = Record<string, unknown>

/** A send as the review reads it from the records. */
interface SendRow extends WeekSend {
  actionId: Id
  opportunityId: Id
  draftId: Id
  url: string | null
  groupId: Id | null
}

/**
 * The change the owner accepted that is in force now, for the AI's drafts of this product: the newest accepted one whose week ended less than two
 * weeks ago. Null: none.
 */
export function directionInForce(core: Core, productId: Id): string | null {
  return changeInForce(core, productId)?.text ?? null
}

/** The accepted change in force now with the steps it makes in the plan of drafts, and when it stops. Null: none. */
export function changeInForce(core: Core, productId: Id): { text: string; plan: PlanStep[]; until: string } | null {
  const rows = core.db.prepare("SELECT week_key, change_text, plan_json FROM weekly_reviews WHERE product_id = ? AND change_state = 'accepted' ORDER BY week_key DESC LIMIT 3").all(productId) as { week_key: string; change_text: string; plan_json: string }[]
  const now = core.clock.now().getTime()
  for (const row of rows) {
    const start = weekOfKey(row.week_key)
    if (!start) continue
    const ended = shiftWeeks(start, 1).getTime()
    if (now >= ended && now < ended + CHANGE_LASTS_MS && row.change_text.trim() !== '') return { text: row.change_text, plan: parsePlan(parseJson(row.plan_json)), until: new Date(ended + CHANGE_LASTS_MS).toISOString() }
  }
  return null
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The owner's own setting of one kind on a channel, with the kind's usual days when it was never set. */
export function ownRhythm(channel: Channel, kind: MixKind): Rhythm {
  const setting = channel.settings.mix.find((entry) => entry.kind === kind)
  return { enabled: setting?.enabled ?? false, everyDays: setting?.everyDays ?? DEFAULT_EVERY_DAYS[kind] }
}

export class WeeklyReview {
  private readonly locks = new KeyedMutex()

  constructor(
    private readonly core: Core,
    private readonly ai: ReviewHelper = reviewHelper
  ) {}

  /** The page of a week (the week that ended last when none is named): the numbers counted now, the kept words and change, the earlier weeks. */
  get(args: { productId: Id; week?: string | null }): WeeklyReviewView {
    const { productId, start } = this.scope(args)
    return this.view(productId, start)
  }

  /** Asks the AI for the words and the change of a week that ended, and keeps them. A change the owner already decided on is not replaced. */
  async prepare(args: { productId: Id; week?: string | null }): Promise<WeeklyReviewView> {
    const { productId, start } = this.scope(args)
    return this.locks.run(`${productId}|${weekKey(start)}`, () => this.prepareLocked(productId, start))
  }

  /** The owner's answer to the change: accept the proposed one, decline it, or write their own (which is accepted as written). */
  decide(args: { productId: Id; week: string; decision: 'accept' | 'decline' | 'own'; text?: string }): WeeklyReviewView {
    const { productId, start } = this.scope(args)
    const key = weekKey(start)
    const now = this.core.clock.now().toISOString()
    const row = this.row(productId, key)
    if (args.decision === 'own') {
      const text = plainText(requireText(args.text, 'The change'), MAX_CHANGE)
      if (text === '') throw new ApiError('invalid_input', 'Write the change in a sentence.')
      if (row) this.core.db.prepare("UPDATE weekly_reviews SET change_text = ?, change_why = '', change_state = 'accepted', by_owner = 1, decided_at = ?, plan_json = '[]' WHERE id = ?").run(text, now, row.id)
      else this.core.db.prepare("INSERT INTO weekly_reviews (id, product_id, week_key, worked_json, did_not_json, change_text, change_why, change_state, by_owner, decided_at, prepared_at) VALUES (?, ?, ?, '[]', '[]', ?, '', 'accepted', 1, ?, NULL)").run(newId(), productId, key, text, now)
    } else {
      if (!row || String(row.change_text ?? '') === '') throw new ApiError('invalid_input', 'There is no proposed change for this week yet.')
      this.core.db.prepare('UPDATE weekly_reviews SET change_state = ?, decided_at = ? WHERE id = ?').run(args.decision === 'accept' ? 'accepted' : 'declined', now, row.id)
    }
    this.core.events.changed('results')
    return this.view(productId, start)
  }

  /**
   * The scheduler's part: the review of the week that ended is prepared once it is due, for every product that sent enough in it and has none
   * yet. It never throws; without a ready engine it waits for the next scan. Returns how many were prepared.
   */
  async prepareDue(stop?: () => boolean): Promise<number> {
    const week = lastFullWeek(this.core.clock.now())
    if (!week.due) return 0
    let prepared = 0
    for (const product of this.core.repos.listProducts()) {
      if (stop?.()) break
      const key = weekKey(week.start)
      if (this.row(product.id, key)?.prepared_at) continue
      if (this.failedAt.get(`${product.id}|${key}`) === this.dayOf()) continue
      const sends = this.sends(product.id, week.start)
      if (sends.filter((s) => s.sentAtMs >= week.start.getTime() && s.sentAtMs < week.end.getTime()).length < MIN_SENDS_TO_REVIEW) continue
      try {
        await this.prepare({ productId: product.id, week: key })
        prepared += 1
      } catch (error) {
        // One try a day: an engine that is not ready, or an answer that could not be read, is not asked again every scan.
        this.failedAt.set(`${product.id}|${key}`, this.dayOf())
        this.core.log.warn('results', `The review of the week was not prepared: ${error instanceof Error ? error.message : 'unknown error'}`)
      }
    }
    return prepared
  }

  private readonly failedAt = new Map<string, string>()
  private dayOf(): string {
    return this.core.clock.now().toISOString().slice(0, 10)
  }

  // ───────────── what the page is made of ─────────────

  private scope(args: { productId: Id; week?: string | null }): { productId: Id; start: Date } {
    const productId = requireText(args.productId, 'The product')
    found(() => this.core.repos.product(productId), 'The product')
    const last = lastFullWeek(this.core.clock.now())
    if (args.week === undefined || args.week === null || args.week === '') return { productId, start: last.start }
    const start = weekOfKey(args.week)
    if (!start) throw new ApiError('invalid_input', 'The week is named by the date of its Monday, like 2026-11-23.')
    if (start.getTime() > last.end.getTime()) throw new ApiError('invalid_input', 'That week has not started yet.')
    return { productId, start }
  }

  private row(productId: Id, key: string): Row | undefined {
    return this.core.db.prepare('SELECT * FROM weekly_reviews WHERE product_id = ? AND week_key = ?').get(productId, key) as Row | undefined
  }

  /** The confirmed sends of the product from the first of the weeks "usual" is made of to the end of the week after `start` (what followed). */
  private sends(productId: Id, start: Date): SendRow[] {
    const from = shiftWeeks(start, -USUAL_WEEKS).toISOString()
    const to = shiftWeeks(start, 2).toISOString()
    const rows = this.core.db
      .prepare(
        `SELECT a.id, a.opportunity_id, a.draft_id, a.completed_at, a.standing, a.likes, a.comments, a.views, a.numbers_read_at, a.result_url, o.channel_id, o.kind, o.group_id
         FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
         WHERE o.product_id = ? AND a.state = 'confirmed' AND a.completed_at >= ? AND a.completed_at < ? ORDER BY a.completed_at`
      )
      .all(productId, from, to) as Row[]
    return rows.map((r) => ({
      actionId: r.id as Id,
      opportunityId: r.opportunity_id as Id,
      draftId: r.draft_id as Id,
      url: (r.result_url as string | null) ?? null,
      groupId: (r.group_id as Id | null) ?? null,
      channelId: r.channel_id as Id,
      kind: r.kind === 'standalone' ? 'post' : 'reply',
      sentAtMs: Date.parse(r.completed_at as string),
      removed: r.standing === 'removed',
      numbers: r.numbers_read_at ? { likes: (r.likes as number | null) ?? null, comments: (r.comments as number | null) ?? null, views: (r.views as number | null) ?? null } : null
    }))
  }

  private titleOf(draftId: Id): string {
    const draft = this.core.repos.draft(draftId)
    const words = (draft.title?.trim() || draft.text.trim().split('\n')[0] || '').trim()
    return words.length > 90 ? `${words.slice(0, 89)}…` : words
  }

  private postsOf(sends: readonly SendRow[], fromMs: number, toMs: number): WeeklyPost[] {
    return sends
      .filter((s) => s.kind === 'post' && s.sentAtMs >= fromMs && s.sentAtMs < toMs)
      .map((s) => ({ actionId: s.actionId, opportunityId: s.opportunityId, channelId: s.channelId, title: this.titleOf(s.draftId), url: s.url, sentAt: new Date(s.sentAtMs).toISOString(), removed: s.removed, numbers: s.numbers, groupId: s.groupId }))
      .sort((a, b) => (b.numbers?.likes ?? -Infinity) - (a.numbers?.likes ?? -Infinity) || (b.numbers?.comments ?? -Infinity) - (a.numbers?.comments ?? -Infinity) || b.sentAt.localeCompare(a.sentAt))
  }

  private view(productId: Id, start: Date): WeeklyReviewView {
    const key = weekKey(start)
    const end = shiftWeeks(start, 1)
    const now = this.core.clock.now().getTime()
    const sends = this.sends(productId, start)
    const numbers = weekNumbers(sends, start)
    const row = this.row(productId, key)
    const words: WeeklyWords | null = row?.prepared_at ? { worked: parseList(row.worked_json), didNot: parseList(row.did_not_json), preparedAt: row.prepared_at as string } : null
    const change: WeeklyChange | null =
      row && String(row.change_text ?? '') !== ''
        ? { text: row.change_text as string, why: (row.change_why as string | null) ?? '', state: row.change_state as WeeklyChange['state'], byOwner: row.by_owner === 1, decidedAt: (row.decided_at as string | null) ?? null, plan: this.planOf(row) }
        : null
    const channels: WeeklyReviewView['channels'] = {}
    for (const c of numbers.channels) {
      const channel = this.core.repos.channel(c.channelId)
      channels[c.channelId] = { target: channelDisplayName(channel), platform: channel.platform }
    }
    const earlierRows = this.core.db.prepare('SELECT week_key, change_text, change_state FROM weekly_reviews WHERE product_id = ? AND week_key < ? ORDER BY week_key DESC LIMIT ?').all(productId, key, EARLIER_WEEKS) as { week_key: string; change_text: string; change_state: string }[]
    const earlier: WeeklyReviewView['earlier'] = earlierRows.flatMap((r) => {
      const at = weekOfKey(r.week_key)
      if (!at) return []
      // What followed an accepted change: the week after it against the week it was made from, once that week is over.
      const next = shiftWeeks(at, 1)
      const over = now >= shiftWeeks(at, 2).getTime()
      const followed = r.change_state === 'accepted' && over ? { from: weekNumbers(this.sends(productId, at), at).week, to: weekNumbers(this.sends(productId, next), next).week } : null
      return [{ week: r.week_key, label: weekLabel(at), change: r.change_text !== '' ? r.change_text : null, state: r.change_state as WeeklyChange['state'], followed }]
    })
    const newer = shiftWeeks(start, 1)
    return {
      productId,
      week: key,
      label: weekLabel(start),
      ended: now >= end.getTime(),
      numbers,
      channels,
      posts: this.postsOf(sends, start.getTime(), end.getTime()),
      tooFew: numbers.week.posts + numbers.week.replies < MIN_SENDS_TO_REVIEW,
      words,
      change,
      earlier,
      previousWeek: weekKey(shiftWeeks(start, -1)),
      nextWeek: newer.getTime() <= weekStartOfNow(this.core).getTime() ? weekKey(newer) : null
    }
  }

  /** The kept steps with the channel's name and whether each still applies to the owner's setting as it is now. A step of a removed channel is left out. */
  private planOf(row: Row): WeeklyChange['plan'] {
    const channels = new Map(this.core.repos.listChannels().map((c) => [c.id, c]))
    return parsePlan(parseJson(String(row.plan_json ?? '[]'))).flatMap((step) => {
      const channel = channels.get(step.channelId)
      return channel ? [{ ...step, target: channelDisplayName(channel), applies: stepApplies(ownRhythm(channel, step.kind), step) }] : []
    })
  }

  /** The AI's steps turned into kept ones: the channel found by its name among the product's, the days decided here; a step that would change nothing is left out. */
  private stepsFrom(productId: Id, answered: ReviewAnswer['plan']): PlanStep[] {
    const channels = this.core.repos.listChannels().filter((c) => c.productId === productId)
    const steps: PlanStep[] = []
    for (const entry of answered) {
      const wanted = entry.channel.toLowerCase()
      const channel =
        channels.find((c) => c.target === entry.channel || channelDisplayName(c) === entry.channel) ??
        channels.find((c) => c.target.toLowerCase() === wanted || channelDisplayName(c).toLowerCase() === wanted)
      if (!channel) continue
      const from = ownRhythm(channel, entry.kind)
      const to = moved(from, entry.move)
      if (to) steps.push({ channelId: channel.id, kind: entry.kind, move: entry.move, from, to })
    }
    return steps
  }

  private async prepareLocked(productId: Id, start: Date): Promise<WeeklyReviewView> {
    const key = weekKey(start)
    const end = shiftWeeks(start, 1)
    if (this.core.clock.now().getTime() < end.getTime()) throw new ApiError('invalid_input', 'This week is not over yet. Its review is prepared on Monday.')
    const sends = this.sends(productId, start)
    const numbers = weekNumbers(sends, start)
    if (numbers.week.posts + numbers.week.replies < MIN_SENDS_TO_REVIEW) throw new ApiError('too_few_posts', 'Too little went out in this week to review it.')
    const engine = await readyEngine(this.core)
    const answer = await this.ask(engine, this.inputOf(productId, start, sends, numbers))
    this.keepAnswer(productId, key, answer)
    // The log says that a review was made, never what it says.
    this.core.log.info('results', `The review of the week ${weekLabel(start)} was prepared.`)
    this.core.events.changed('results')
    return this.view(productId, start)
  }

  private async ask(engine: AiEngine, input: ReviewInput): Promise<ReviewAnswer> {
    try {
      return await this.ai.review(engine, input)
    } catch (error) {
      if (error instanceof AiError) throw new ApiError('review_failed', error.message)
      throw error
    }
  }

  /** Everything the AI is given to review the week that began at `start`. */
  private inputOf(productId: Id, start: Date, sends: readonly SendRow[], numbers: WeekNumbers): ReviewInput {
    const product = this.core.repos.product(productId)
    const channelNames: Record<Id, string> = {}
    for (const s of sends) if (!channelNames[s.channelId]) channelNames[s.channelId] = this.core.repos.channel(s.channelId).target
    const previous = this.row(productId, weekKey(shiftWeeks(start, -1)))
    return {
      productId,
      product: { name: product.name, description: product.description ?? '' },
      label: weekLabel(start),
      numbers,
      channelNames,
      posts: this.postsToRead(sends, start, channelNames),
      lastChange: previous?.change_state === 'accepted' ? String(previous.change_text ?? '') || null : null,
      drafts: this.core.repos
        .listChannels()
        .filter((c) => c.productId === productId && c.status !== 'setup')
        .map((c) => ({ channel: c.target, kinds: MIX_KINDS.map((kind) => ({ kind, ...ownRhythm(c, kind) })) })),
      strategy: activeStrategyBrief(this.core, productId)
    }
  }

  /** The posts of the week and, for comparison, of the weeks before that the sites showed numbers for: the best few are enough to tell what usually works. */
  private postsToRead(sends: readonly SendRow[], start: Date, channelNames: Record<Id, string>): ReviewInput['posts'] {
    const thisWeek = this.postsOf(sends, start.getTime(), shiftWeeks(start, 1).getTime()).slice(0, 20)
    const before = this.postsOf(sends, shiftWeeks(start, -USUAL_WEEKS).getTime(), start.getTime())
      .filter((p) => p.numbers !== null)
      .slice(0, 8)
    return [...thisWeek, ...before].map((p, i) => ({
      key: `p${i + 1}`,
      channel: channelNames[p.channelId] ?? '',
      title: oneLine(p.title, 120),
      ...(p.numbers ?? { likes: null, comments: null, views: null }),
      removed: p.removed,
      earlier: i >= thisWeek.length
    }))
  }

  /** Keeps the words and the change of a week. When the owner already answered, their decision and its text stay; only the words are made again. */
  private keepAnswer(productId: Id, key: string, answer: ReviewAnswer): void {
    const at = this.core.clock.now().toISOString()
    const plan = JSON.stringify(this.stepsFrom(productId, answer.plan))
    const row = this.row(productId, key)
    if (!row) {
      this.core.db
        .prepare("INSERT INTO weekly_reviews (id, product_id, week_key, worked_json, did_not_json, change_text, change_why, change_state, by_owner, decided_at, prepared_at, plan_json) VALUES (?, ?, ?, ?, ?, ?, ?, 'proposed', 0, NULL, ?, ?)")
        .run(newId(), productId, key, JSON.stringify(answer.worked), JSON.stringify(answer.didNot), answer.change, answer.why, at, plan)
    } else if (row.decided_at) {
      this.core.db.prepare('UPDATE weekly_reviews SET worked_json = ?, did_not_json = ?, prepared_at = ? WHERE id = ?').run(JSON.stringify(answer.worked), JSON.stringify(answer.didNot), at, row.id)
    } else {
      this.core.db
        .prepare("UPDATE weekly_reviews SET worked_json = ?, did_not_json = ?, change_text = ?, change_why = ?, change_state = 'proposed', by_owner = 0, prepared_at = ?, plan_json = ? WHERE id = ?")
        .run(JSON.stringify(answer.worked), JSON.stringify(answer.didNot), answer.change, answer.why, at, plan, row.id)
    }
  }
}

function weekStartOfNow(core: Core): Date {
  return lastFullWeek(core.clock.now()).end
}

function parseList(raw: unknown): string[] {
  try {
    const value: unknown = JSON.parse(String(raw ?? '[]'))
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
  } catch {
    return []
  }
}
