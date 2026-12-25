import { ApiError } from '../../shared/api'
import { RESEARCH_STAGES, STUDY_LIMITS, visibleText, type NewStudy, type ResearchStudy, type StudyChanges, type StudyContext, type StudyDetail, type StudyPost, type StudyRef } from '../../shared/research'
import type { Channel, Id, IsoTime } from '../../shared/types'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId, tx } from '../db/database'
import { RequestMeter } from './requests'

const STUDIES = `
  SELECT s.id, s.product_id AS productId, q.question, q.version, s.audience, s.geography,
    s.language, s.period, s.hypothesis, s.pending_decision AS pendingDecision, s.change_condition AS changeCondition, s.stage,
    s.paused, s.new_replies AS newReplies, s.summary_version AS summaryVersion,
    s.summary_stale AS summaryStale, s.created_at AS createdAt, s.updated_at AS updatedAt
  FROM research_studies s JOIN research_questions q ON q.study_id = s.id
    AND q.version = (SELECT MAX(version) FROM research_questions WHERE study_id = s.id)
  WHERE s.product_id = ?`

function studyRow(row: unknown): ResearchStudy {
  const study = row as ResearchStudy
  return { ...study, paused: Boolean(study.paused), summaryStale: Boolean(study.summaryStale) }
}

/** A question must show something: spaces and invisible characters alone are a blank question. Wording kept from before is not re-measured. */
function questionText(value: unknown, previous?: string): string {
  const question = typeof value === 'string' ? visibleText(value) : ''
  if (!question) throw new ApiError('invalid_input', 'Write a question to start. Everything else can be added later.')
  if (question !== previous && question.length > STUDY_LIMITS.question) {
    throw new ApiError('invalid_input', `A question must be at most ${STUDY_LIMITS.question} characters.`)
  }
  return question
}

/** What a study detail shows. A line of the assumptions that shows nothing is an empty line, never an assumption of its own. */
function shownDetail(name: keyof StudyContext, value: string): string {
  return visibleText(name === 'hypothesis' ? value.split(/\r?\n/).map((line) => visibleText(line) && line).join('\n') : value)
}

function detailTooLong(name: keyof StudyContext, text: string): string | null {
  if (name === 'hypothesis') {
    return text.length > STUDY_LIMITS.hypothesis ? `The assumptions must be at most ${STUDY_LIMITS.hypothesis} characters in total.` : null
  }
  return text.length > STUDY_LIMITS.context ? `Each study detail must be at most ${STUDY_LIMITS.context} characters.` : null
}

/** Omitted fields survive a patch. Sending an empty string explicitly clears one. */
function context(input: Partial<StudyContext>, previous?: StudyContext): StudyContext {
  const field = (name: keyof StudyContext): string => {
    const value = input[name]
    const before = previous?.[name]
    if (value === undefined) return before ?? ''
    if (typeof value !== 'string') throw new ApiError('invalid_input', 'Study details must be text.')
    const text = shownDetail(name, value)
    const tooLong = text === before ? null : detailTooLong(name, text)
    if (tooLong) throw new ApiError('invalid_input', tooLong)
    return text
  }
  const hypothesis = field('hypothesis')
  if (hypothesis !== previous?.hypothesis && hypothesis.split(/\r?\n/).some((line) => line.trim().length > 240)) {
    throw new ApiError('invalid_input', 'Each assumption must be at most 240 characters.')
  }
  return {
    audience: field('audience'), geography: field('geography'), language: field('language'),
    period: field('period'), hypothesis, pendingDecision: field('pendingDecision'), changeCondition: field('changeCondition')
  }
}

/** The study's wording, stage and details with the changes in them, checked. */
function patched(study: ResearchStudy, changes: StudyChanges): { question: string; stage: ResearchStudy['stage']; fields: StudyContext } {
  const question = changes.question === undefined ? study.question : questionText(changes.question, study.question)
  const stage = changes.stage === undefined ? study.stage : changes.stage
  if (!RESEARCH_STAGES.includes(stage)) throw new ApiError('invalid_input', 'Unknown research stage.')
  return { question, stage, fields: context(changes, study) }
}

const sameContext = (fields: StudyContext, study: ResearchStudy): boolean =>
  Object.entries(fields).every(([key, value]) => study[key as keyof StudyContext] === value)

export class ResearchStudies {
  private readonly meters = new Map<Id, RequestMeter>()

  constructor(private readonly core: Core) {}

  private product(id: Id): Id {
    const productId = requireText(id, 'The product')
    return found(() => this.core.repos.product(productId), 'The product').id
  }

  list(productId: Id): ResearchStudy[] {
    return this.core.db.prepare(`${STUDIES} ORDER BY s.updated_at DESC, s.rowid DESC`).all(this.product(productId)).map(studyRow)
  }

  /** Resolve every child operation through this pair, including callbacks from background jobs. */
  require(ref: StudyRef): ResearchStudy {
    const row = this.core.db.prepare(`${STUDIES} AND s.id = ?`).get(requireText(ref.productId, 'The product'), requireText(ref.studyId, 'The study'))
    if (!row) throw new ApiError('not_found', 'Study not found in this product.')
    return studyRow(row)
  }

  requireChannel(ref: StudyRef, id: Id): Channel {
    const study = this.require(ref)
    const channel = found(() => this.core.repos.channel(id), 'The channel')
    if (channel.productId !== study.productId) throw new ApiError('not_found', 'Channel not found in this product.')
    return channel
  }

  /** Call at dispatch, even for work queued before a pause. A running job retains its original question version. */
  startJob<T>(ref: StudyRef, work: (study: ResearchStudy) => T): T {
    const study = this.require(ref)
    if (study.paused || study.stage === 'ended') throw new ApiError('invalid_state', 'Resume the study before starting new work.')
    if (!this.core.acceptsNewWork()) throw new ApiError('invalid_state', 'This computer cannot start work right now.')
    return work(study)
  }

  /**
   * One AI request of the study. Every research service sends its requests through here: it starts only while the study takes new work, and
   * while a continued research runs in the study it is counted against that run's limit and refused past it (DEC-079).
   */
  request<T>(ref: StudyRef, run: () => Promise<T>): Promise<T> {
    return this.startJob(ref, (study) => {
      this.meters.get(study.id)?.take()
      return run()
    })
  }

  /** Counts the AI requests of the study from now until `release`: one continued research at a time. */
  meter(studyId: Id, limit: number): { meter: RequestMeter; release: () => void } {
    if (this.meters.has(studyId)) throw new ApiError('invalid_state', 'The research is already being continued.')
    const meter = new RequestMeter(limit)
    this.meters.set(studyId, meter)
    return { meter, release: () => { if (this.meters.get(studyId) === meter) this.meters.delete(studyId) } }
  }

  get(ref: StudyRef): StudyDetail {
    const study = this.require(ref)
    const history = this.core.db.prepare(
      'SELECT version, question, created_at AS createdAt FROM research_questions WHERE study_id = ? ORDER BY version DESC'
    ).all(study.id) as StudyDetail['history']
    const scheduledPosts = this.core.db.prepare(`
      SELECT o.id AS opportunityId, o.scheduled_at AS scheduledAt, o.state, c.target, a.label AS account
      FROM research_posts p JOIN opportunities o ON o.id = p.opportunity_id
      JOIN channels c ON c.id = o.channel_id AND c.product_id = o.product_id
      JOIN accounts a ON a.id = c.account_id
      WHERE p.study_id = ? AND o.product_id = ? AND o.scheduled_at IS NOT NULL
        AND o.state NOT IN ('cancelled', 'confirmed', 'sending', 'unknown_result')
      ORDER BY o.scheduled_at, o.id`).all(study.id, study.productId) as StudyPost[]
    return { ...study, history, scheduledPosts }
  }

  private changed(ref: StudyRef): StudyDetail {
    const detail = this.get(ref)
    this.core.events.changed('research')
    return detail
  }

  private appendQuestion(id: Id, version: number, question: string, now: IsoTime): void {
    this.core.db.prepare('INSERT INTO research_questions (study_id, version, question, created_at) VALUES (?, ?, ?, ?)').run(id, version, question, now)
  }

  private saveQuestionContext(id: Id, version: number, hypothesis: string): void {
    this.core.db.prepare(`INSERT INTO research_question_context (study_id, question_version, hypothesis) VALUES (?, ?, ?)
      ON CONFLICT (study_id, question_version) DO UPDATE SET hypothesis = excluded.hypothesis`).run(id, version, hypothesis)
  }

  create(input: NewStudy): StudyDetail {
    const productId = this.product(input.productId)
    const question = questionText(input.question)
    const fields = context(input)
    const id = newId()
    const now = this.core.clock.now().toISOString()
    tx(this.core.db, () => {
      this.core.db.prepare(`
        INSERT INTO research_studies (id, product_id, audience, geography, language, period, hypothesis, pending_decision, change_condition, created_at, updated_at)
        VALUES (@id, @productId, @audience, @geography, @language, @period, @hypothesis, @pendingDecision, @changeCondition, @now, @now)
      `).run({ id, productId, ...fields, now })
      this.appendQuestion(id, 1, question, now)
      this.saveQuestionContext(id, 1, fields.hypothesis)
    })
    return this.changed({ productId, studyId: id })
  }

  update(ref: StudyRef, version: number, changes: StudyChanges): StudyDetail {
    if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ApiError('invalid_input', 'Study details are missing.')
    const changed = tx(this.core.db, () => this.saveChanges(this.require(ref), version, changes))
    return changed ? this.changed(ref) : this.get(ref)
  }

  /** Writes what differs from the saved study, in the transaction of `update`. False when nothing does. */
  private saveChanges(study: ResearchStudy, version: number, changes: StudyChanges): boolean {
    if (version !== study.version) throw new ApiError('invalid_state', 'The question changed. Reopen the study to edit the latest wording.')
    const { question, stage, fields } = patched(study, changes)
    if (question === study.question && stage === study.stage && sameContext(fields, study)) return false
    const now = this.core.clock.now().toISOString()
    const assumptionsChanged = fields.hypothesis !== study.hypothesis
    // A changed assumption set must not retarget an already collected answer or linked question.
    const edited = (assumptionsChanged && this.contextUsed(study.id)) || question !== study.question
    if (edited) this.appendQuestion(study.id, version + 1, question, now)
    this.saveQuestionContext(study.id, edited ? version + 1 : version, fields.hypothesis)
    this.core.db.prepare(`
      UPDATE research_studies SET audience = @audience, geography = @geography, language = @language, period = @period,
        hypothesis = @hypothesis, pending_decision = @pendingDecision, change_condition = @changeCondition, stage = @stage, updated_at = @now,
        summary_stale = CASE WHEN @edited AND summary_version IS NOT NULL THEN 1 ELSE summary_stale END
      WHERE id = @id AND product_id = @productId
    `).run({ ...fields, stage, now, edited: Number(edited || assumptionsChanged), id: study.id, productId: study.productId })
    return true
  }

  /** Whether anything was collected, asked or decided under the study's current assumptions. */
  private contextUsed(studyId: Id): boolean {
    return Boolean(this.core.db.prepare(`
      SELECT 1 WHERE EXISTS (SELECT 1 FROM research_evidence WHERE study_id = ?)
        OR EXISTS (SELECT 1 FROM research_linked_threads WHERE study_id = ?)
        OR EXISTS (SELECT 1 FROM research_searches WHERE study_id = ? AND run_id IS NOT NULL)
        OR EXISTS (SELECT 1 FROM research_draft_versions WHERE study_id = ?)
        OR EXISTS (SELECT 1 FROM research_assumption_states WHERE study_id = ?)
    `).get(studyId, studyId, studyId, studyId, studyId))
  }

  setPaused(ref: StudyRef, paused: boolean): StudyDetail {
    const study = this.require(ref)
    if (typeof paused !== 'boolean') throw new ApiError('invalid_input', 'Choose whether to pause the study.')
    this.core.db.prepare('UPDATE research_studies SET paused = ?, updated_at = ? WHERE id = ? AND product_id = ?')
      .run(Number(paused), this.core.clock.now().toISOString(), study.id, study.productId)
    return this.changed(ref)
  }

  /**
   * Deletes a study for good, with everything that hangs on it: its question versions, search plan, stories with their labels and
   * corrections, conclusions, decisions, drafts, linked threads and their messages (all by the tables' own cascade). Nothing on any site
   * is touched. What the product remembers about sources apart from any study (removed originals, own messages) stays.
   * Refused while work is under way in the study, so that nothing is written for a study that is gone, and while a post of the study
   * is scheduled, so that no post is left to go out without its study.
   */
  remove(ref: StudyRef): void {
    const study = this.get(ref)
    if (this.core.aiActivity.list().some((task) => task.subject === study.id && task.status === 'running')) {
      throw new ApiError('invalid_state', 'The AI is still working on this study. Stop it or wait until it finishes, then delete the study.')
    }
    if (study.scheduledPosts.length) throw new ApiError('invalid_state', 'Cancel the scheduled posts of this study first, then delete it.')
    this.core.db.prepare('DELETE FROM research_studies WHERE id = ? AND product_id = ?').run(study.id, study.productId)
    this.core.events.changed('research')
  }

  /** Only the summariser may mark a summary current, and only for the question it actually used. */
  summaryReady(ref: StudyRef, version: number): void {
    const study = this.require(ref)
    if (version !== study.version) throw new ApiError('invalid_state', 'The summary belongs to an earlier question.')
    tx(this.core.db, () => {
      this.core.db.prepare('UPDATE research_studies SET summary_version = ?, summary_stale = 0, new_replies = 0, updated_at = ? WHERE id = ? AND product_id = ?')
        .run(version, this.core.clock.now().toISOString(), study.id, study.productId)
      this.core.db.prepare('UPDATE research_linked_threads SET new_replies = 0 WHERE study_id = ?').run(study.id)
    })
    this.core.events.changed('research')
  }

  /** The reply reader supplies only newly inserted replies, after deduplication. */
  repliesAdded(ref: StudyRef, count: number): void {
    const study = this.require(ref)
    if (!Number.isSafeInteger(count) || count < 0) throw new ApiError('invalid_input', 'Invalid reply count.')
    if (!count) return
    this.core.db.prepare(`
      UPDATE research_studies SET new_replies = new_replies + ?, updated_at = ?,
        summary_stale = CASE WHEN summary_version IS NULL THEN 0 ELSE 1 END
      WHERE id = ? AND product_id = ?
    `).run(count, this.core.clock.now().toISOString(), study.id, study.productId)
    this.core.events.changed('research')
  }

  /** Evidence was added, corrected, excluded, restored or lost its original: a summary made before no longer covers it. */
  evidenceChanged(ref: StudyRef): void {
    const study = this.require(ref)
    this.core.db.prepare(`
      UPDATE research_studies SET updated_at = ?, summary_stale = CASE WHEN summary_version IS NULL THEN summary_stale ELSE 1 END
      WHERE id = ? AND product_id = ?
    `).run(this.core.clock.now().toISOString(), study.id, study.productId)
  }

  /** Internal only. The renderer cannot associate arbitrary opportunities with a study. */
  linkPost(ref: StudyRef, opportunityId: Id): void {
    const study = this.require(ref)
    const post = found(() => this.core.repos.opportunity(opportunityId), 'The post')
    this.requireChannel(ref, post.channelId)
    if (post.productId !== study.productId) throw new ApiError('not_found', 'Post not found in this product.')
    this.core.db.prepare('INSERT INTO research_posts (study_id, opportunity_id) VALUES (?, ?)').run(study.id, post.id)
    this.core.events.changed('research')
  }

  async cancelScheduled(ref: StudyRef, opportunityId: Id, scheduledAt: IsoTime): Promise<StudyDetail> {
    const study = this.get(ref)
    const post = study.scheduledPosts.find((p) => p.opportunityId === opportunityId && p.scheduledAt === scheduledAt)
    if (!post) throw new ApiError('invalid_state', 'That send is no longer scheduled for this study at that time.')
    // Same operations as Review's Clear and the Feed reply composer's Cancel. Never send, reject or delete a draft here.
    if (this.core.repos.opportunity(post.opportunityId).findingId !== null) {
      await this.core.router.call('findings.unschedule', { opportunityId: post.opportunityId })
    } else {
      await this.core.router.call('publications.schedule', { id: post.opportunityId, at: null })
    }
    return this.changed(ref)
  }
}
