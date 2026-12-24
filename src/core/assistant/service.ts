// The marketing assistant (REQ-001..REQ-006). It asks the AI without a press in two cases only: the first word of a changed product, once a
// local day, and the message after an ended search. Everything else is a press. It writes nothing but its own conversation, except the study
// the owner creates from a card.
import { ApiError } from '../../shared/api'
import { ASSISTANT_LIMITS, ASSISTANT_SCREENS, CARD_LIMITS, type AssistantPlace, type AssistantProposal, type AssistantView, type SearchSummary, type StudyCard } from '../../shared/assistant'
import { searchSources, visibleText, type SearchPlan, type StudyRef } from '../../shared/research'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { readyEngine } from '../assist/gate'
import { askWithRepair, type Parsed } from '../assist/kit'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId, parseJson, tx } from '../db/database'
import type { AppNotification, NotificationSink } from '../pipeline/attention-notify'
import { localDayKey } from '../pipeline/scheduler-timing'
import { AiError, type AiTask } from '../ports'
import type { SearchEnded } from '../services'
import { factsKey, productFacts, type Fact } from './facts'
import { chatTask, openSteps, plain, proposalTask, readChat, readProposal, readSummary, summaryTask, type SummaryInput } from './prompts'
import { improvementFile } from './improvement'
import { AssistantStore, type MessageData } from './store'

/** Written by the program for a product nobody has described: there is nothing for the AI to think about yet (REQ-002). */
const DESCRIBE: AssistantProposal = {
  step: 'describe', title: 'Tell me what the product is and who pays for it',
  reason: 'The product has no description yet, so every next step would be a guess.',
  question: 'What do you sell, and who pays for it? I can read your website.', picks: [], where: 'setup/sources'
}
const CLOSED = 'The application was closed before the answer came.'
const MAX_SUMMARY_STORIES = 60

export class Assistant {
  private readonly store: AssistantStore
  /** The requests under way: the message, or the proposal of a product, and how to stop them. */
  private readonly running = new Map<string, AbortController>()
  private closing = false
  private sink: NotificationSink | null = null
  /** Notifications made before the application could show any: a search the last closing cut off. */
  private early: AppNotification[] = []

  constructor(private readonly core: Core) {
    this.store = new AssistantStore(core)
  }

  /** What a closed application left waiting will not come: it is said, with Retry. Searches it cut off are told once. */
  recover(): void {
    this.core.db.prepare("UPDATE assistant_messages SET status = 'failed', error = ? WHERE status = 'waiting'").run(CLOSED)
    this.core.db.prepare("UPDATE assistant_products SET state = 'failed', error = ? WHERE state = 'waiting'").run(CLOSED)
    const cut = this.core.db.prepare(`SELECT r.study_id AS studyId, r.run_id AS runId, r.results, s.product_id AS productId FROM research_searches r
      JOIN research_studies s ON s.id = r.study_id WHERE r.run_id IS NOT NULL`).all() as { studyId: Id; runId: Id; results: string; productId: Id }[]
    for (const search of cut) {
      if (!parseJson<{ status: string }[]>(search.results, []).some((result) => result.status === 'pending')) continue
      this.searchEnded(search, { key: `closed:${search.runId}`, end: 'closed', added: 0, detail: null })
    }
  }

  notifyThrough(sink: NotificationSink): void {
    this.sink = sink
    for (const notification of this.early.splice(0)) sink.notify(notification)
  }
  /** One notification for one result (DEC-012), when the owner has notifications on. A press on it opens `path` of the product with the panel. */
  private notify(productId: Id, id: Id, what: string, body: string, path: string): void {
    const { notifications, language } = this.core.settings.app()
    if (!notifications) return
    const notification: AppNotification = {
      id: `assistant:${id}`, kind: 'assistant', title: `${this.core.repos.product(productId).name}: ${translateText(what, language)}`, body: translateText(body, language),
      hash: `#/${path}?product=${encodeURIComponent(productId)}&assistant=1`
    }
    if (this.sink) this.sink.notify(notification)
    else this.early.push(notification)
  }

  async shutdown(): Promise<void> {
    this.closing = true
    for (const abort of this.running.values()) abort.abort()
  }

  private product(raw: Id): Id {
    const id = requireText(raw, 'The product')
    return found(() => this.core.repos.product(id), 'The product').id
  }
  private facts(productId: Id): Fact[] {
    return productFacts(this.core, productId, this.store.memory(productId))
  }
  private changed(productId: Id): AssistantView {
    this.core.events.changed('assistant')
    return this.store.view(productId)
  }

  view(productId: Id): AssistantView {
    return this.store.view(this.product(productId))
  }
  seen(raw: Id): AssistantView {
    const productId = this.product(raw)
    if (!this.store.product(productId).unseen) return this.store.view(productId)
    this.store.setProduct(productId, { unseen: 0 })
    return this.changed(productId)
  }

  /**
   * Runs one request in the background. `apply` writes the answer and `fail` the reason; both are skipped once the application closes, and what was
   * waiting is then found by `recover`. Nothing is repeated by itself.
   */
  private ask<T>(key: string, task: () => { task: AiTask; read: (raw: unknown) => Parsed<T> }, apply: (value: T) => void, fail: (reason: string, stopped: boolean) => void): void {
    const abort = new AbortController()
    this.running.set(key, abort)
    void (async () => {
      let done: () => void
      try {
        if (!this.core.acceptsNewWork()) throw new ApiError('invalid_state', 'This computer cannot start work right now.')
        const engine = await readyEngine(this.core)
        const { task: asked, read } = task()
        const value = await askWithRepair(engine, asked, read, { signal: abort.signal })
        if (abort.signal.aborted) throw new AiError('cancelled', 'cancelled')
        done = () => apply(value)
      } catch (error) {
        const stopped = abort.signal.aborted || (error instanceof AiError && error.kind === 'cancelled')
        const reason = stopped ? 'You stopped the assistant.' : error instanceof ApiError || error instanceof AiError ? error.message : 'The assistant could not answer.'
        if (!stopped) this.core.log.warn('assistant', `The assistant could not answer: ${reason}`)
        done = () => fail(reason, stopped)
      }
      if (this.running.get(key) === abort) this.running.delete(key)
      if (this.closing || !this.core.db.open) return
      try {
        tx(this.core.db, done)
      } catch (error) {
        // The product was deleted while the AI worked: there is no conversation to write to.
        this.core.log.warn('assistant', `An answer could not be kept: ${error instanceof Error ? error.message : String(error)}`)
      }
      this.core.events.changed('assistant')
    })()
  }

  stop(raw: Id): AssistantView {
    const productId = this.product(raw)
    for (const [key, abort] of this.running) if (key.startsWith(`${productId}:`)) abort.abort()
    return this.store.view(productId)
  }

  // ───────────── the leading proposal ─────────────

  /** The owner opened the product. */
  open(raw: Id): AssistantView {
    const productId = this.product(raw)
    const state = this.store.product(productId)
    // A computer that does not hold the work shows what is there.
    if (state.state === 'waiting' || !this.core.acceptsNewWork()) return this.store.view(productId)
    const facts = this.facts(productId)
    const described = Boolean(this.core.repos.product(productId).description?.trim())
    const current = state.proposalId ? parseJson<MessageData>(this.store.row(productId, state.proposalId)?.data, {}).proposal : undefined
    if (!described) {
      const refused = this.store.setAside(productId, facts).some((item) => item.step === 'describe')
      if (current?.step === 'describe' || refused) return this.store.view(productId)
      return this.describe(productId)
    }
    const today = localDayKey(this.core.clock.now())
    const key = factsKey(facts)
    if (state.factsKey === key && current?.step !== 'describe' && state.state !== 'none') return this.store.view(productId)
    if (state.preparedOn === today) {
      // The saved proposal stays; only the question about a description that now exists has had its answer.
      if (current?.step !== 'describe') return this.store.view(productId)
      this.store.setProduct(productId, { state: 'none', proposalId: null })
      return this.changed(productId)
    }
    this.store.setProduct(productId, { preparedOn: today, ...(current?.step === 'describe' ? { proposalId: null } : {}) })
    return this.prepare(productId, facts, 'first')
  }

  private describe(productId: Id): AssistantView {
    const id = this.store.add(productId, { role: 'assistant', kind: 'first', data: { program: true, proposal: DESCRIBE, basedOn: ['product.description'] } })
    this.store.setProduct(productId, { state: 'ready', proposalId: id, error: null })
    return this.changed(productId)
  }

  private prepare(productId: Id, facts: Fact[], why: 'first' | 'next'): AssistantView {
    const setAside = this.store.setAside(productId, facts)
    const key = factsKey(facts)
    // Every kind of step is put aside: there is nothing to ask the AI for.
    if (!openSteps(setAside).length) {
      this.store.setProduct(productId, { state: 'nothing', proposalId: null, factsKey: key, error: null })
      return this.changed(productId)
    }
    this.store.setProduct(productId, { state: 'waiting', error: null })
    this.ask(`${productId}:proposal`, () => ({
      task: proposalTask({ productId, facts, history: this.store.history(productId).slice(-12), setAside, terms: this.store.terms(productId), language: this.core.settings.app().language, next: why === 'next' }),
      read: readProposal(facts, setAside, this.store.terms(productId))
    }), (answer) => {
      if (answer.nothing) {
        this.store.setProduct(productId, { state: 'nothing', proposalId: null, factsKey: key, error: null, unseen: 1 })
        return
      }
      const id = this.store.add(productId, { role: 'assistant', kind: 'first', data: { proposal: answer.proposal, basedOn: answer.basedOn, terms: answer.terms, check: answer.check ? { term: answer.check, skipped: false } : null } })
      this.store.taught(answer.terms, answer.check)
      this.store.setProduct(productId, { state: 'ready', proposalId: id, factsKey: key, error: null })
      this.notify(productId, id, 'new proposal', answer.proposal.title, 'overview')
    }, (reason, stopped) => {
      this.store.setProduct(productId, { state: 'failed', factsKey: key, error: reason, unseen: 1 })
      if (!stopped) this.notify(productId, newId(), 'the proposal is not ready, you are needed', reason, 'overview')
    })
    return this.changed(productId)
  }

  /** A press: Retry after a failure, or "suggest the next step" when nothing is prepared. */
  propose(raw: Id): AssistantView {
    const productId = this.product(raw)
    if (this.store.product(productId).state === 'waiting') return this.store.view(productId)
    return this.prepare(productId, this.facts(productId), 'next')
  }

  /** Puts the proposal aside and asks for the next one, at once and outside the daily limit (DEC-008). A second press on the same proposal does nothing. */
  notNow(raw: Id, proposalId: Id): AssistantView {
    const productId = this.product(raw)
    const state = this.store.product(productId)
    const row = state.proposalId === proposalId && state.state !== 'waiting' ? this.store.row(productId, proposalId) : undefined
    const data = parseJson<MessageData>(row?.data, {})
    if (!data.proposal) return this.store.view(productId)
    const facts = this.facts(productId)
    this.store.putAside(productId, proposalId, data.proposal, data.basedOn ?? [], facts)
    this.store.setProduct(productId, { proposalId: null })
    return this.prepare(productId, facts, 'next')
  }

  // ───────────── the conversation ─────────────

  send(raw: Id, text: unknown, place: AssistantPlace): AssistantView {
    const productId = this.product(raw)
    const body = typeof text === 'string' ? visibleText(text) : ''
    if (!body) throw new ApiError('invalid_input', 'Write something to the assistant.')
    if (body.length > ASSISTANT_LIMITS.message) throw new ApiError('invalid_input', `This is too long: at most ${ASSISTANT_LIMITS.message} characters.`)
    if (this.running.has(`${productId}:chat`)) throw new ApiError('invalid_state', 'The assistant is still answering. Wait or press Stop.')
    const { ownerId, answerId } = tx(this.core.db, () => {
      const owner = this.store.add(productId, { role: 'owner', body, data: { place: this.placeText(productId, place) } })
      return { ownerId: owner, answerId: this.store.add(productId, { role: 'assistant', status: 'waiting', replyTo: owner }) }
    })
    return this.answer(productId, ownerId, answerId)
  }

  private placeText(productId: Id, place: AssistantPlace): string {
    const screen = ASSISTANT_SCREENS.find((item) => item.id.split('/')[0] === place?.screen)
    const study = place?.studyId ? this.core.services.research!.list(productId).find((item) => item.id === place.studyId) : undefined
    return `${screen ? `${screen.label}: ${screen.purpose}` : 'Another screen'}${study ? `. Open study [research.study.${study.id}]: ${study.question}` : ''}`
  }

  private answer(productId: Id, ownerId: Id, answerId: Id): AssistantView {
    const message = this.store.row(productId, ownerId)!
    const pending = this.store.pendingCheck(productId, ownerId)
    this.ask(`${productId}:chat`, () => {
      const memory = this.store.memory(productId)
      const state = this.store.product(productId)
      const proposal = state.proposalId ? this.store.row(productId, state.proposalId) : undefined
      return {
        task: chatTask({
          productId, facts: this.facts(productId), history: this.store.history(productId, ownerId), message: message.body, place: parseJson<MessageData>(message.data, {}).place ?? '',
          card: this.store.openCard(productId), proposal: proposal && !proposal.forgotten ? parseJson<MessageData>(proposal.data, {}).proposal ?? null : null,
          terms: this.store.terms(productId), pending, language: this.core.settings.app().language
        }),
        read: readChat(new Set(memory.map((entry) => entry.id)), this.store.terms(productId), pending?.term ?? null)
      }
    }, (value) => {
      this.store.settle(productId, answerId, { status: 'done', body: value.reply, data: { question: value.question, picks: value.picks, where: value.where, terms: value.terms, improvement: value.improvement,
        check: value.check ? { term: value.check, skipped: false } : null, checked: value.checked ? { term: pending!.term, remembered: value.checked === 'remembered' } : null } })
      this.store.taught(value.terms, value.check)
      for (const key of value.knows) this.store.setTerm(key, 'remembered')
      if (value.checked) this.store.setTerm(plain(pending!.term), value.checked === 'remembered' ? 'remembered' : 'repeat', true)
      if (value.card) this.store.addCard(productId, answerId, value.card)
      // Forgotten while the AI worked: neither the words nor this answer to them may bring the fact back.
      if (this.store.row(productId, ownerId)?.forgotten) {
        this.core.db.prepare('UPDATE assistant_messages SET forgotten = 1 WHERE id = ?').run(answerId)
        return
      }
      this.store.remember(productId, value.remember, ownerId)
      for (const id of value.used) this.store.link(id, answerId)
    }, (reason) => this.store.settle(productId, answerId, { status: 'failed', error: reason }))
    return this.changed(productId)
  }

  /** Asks again for an answer or a summary that failed; the owner's words were kept. */
  retry(raw: Id, messageId: Id): AssistantView {
    const productId = this.product(raw)
    const row = this.store.row(productId, messageId)
    if (!row || row.status !== 'failed') return this.store.view(productId)
    const data = parseJson<MessageData>(row.data, {})
    if (row.replyTo) {
      if (this.running.has(`${productId}:chat`)) throw new ApiError('invalid_state', 'The assistant is still answering. Wait or press Stop.')
      if (this.store.row(productId, row.replyTo)?.forgotten) throw new ApiError('invalid_state', 'You had the assistant forget this message. Write it again.')
      this.store.settle(productId, messageId, { status: 'waiting' })
      return this.answer(productId, row.replyTo, messageId)
    }
    if (!data.summary) return this.store.view(productId)
    this.store.settle(productId, messageId, { status: 'waiting' })
    return this.sumUp({ productId, studyId: data.summary.studyId }, messageId, data.summary)
  }

  // ───────────── the study card ─────────────

  /** Creates the study of a card with its places and condition, in one step; a second press gives the same study. */
  create(raw: Id, cardId: Id, start: boolean): { studyId: Id } {
    const productId = this.product(raw)
    const { studyId, plan, created } = tx(this.core.db, () => {
      const saved = this.store.cards(productId).find((card) => card.id === cardId)
      if (!saved) throw new ApiError('not_found', 'This card is no longer in the conversation.')
      if (saved.state === 'created') {
        if (!saved.studyId) throw new ApiError('invalid_state', 'The study made from this card was deleted.')
        return { studyId: saved.studyId, plan: null, created: false }
      }
      if (saved.state === 'replaced') throw new ApiError('invalid_state', 'A newer version of this card is in the conversation.')
      const { card } = saved
      const study = this.core.services.research!.create({
        productId, question: card.question, audience: card.audience, geography: card.geography, language: card.language, period: card.period,
        hypothesis: card.assumptions.join('\n'), changeCondition: card.condition
      })
      const wanted = planOf(card)
      this.core.services.researchSearch!.save({ productId, studyId: study.id }, study.version, wanted)
      this.store.cardCreated(cardId, study.id)
      return { studyId: study.id, plan: wanted, created: true }
    })
    this.core.events.changed('assistant')
    if (created && start && plan && searchSources(plan).length) {
      // It runs on; how it ended is told by the study and by the message after it.
      void this.core.services.researchSearch!.run({ productId, studyId }, 1, plan, CARD_LIMITS.requests)
        .catch((error: unknown) => this.core.log.warn('assistant', `The search of a new study ended early: ${error instanceof Error ? error.message : String(error)}`))
    }
    return { studyId }
  }

  // ───────────── improving the application ─────────────

  /** Writes the proposal of a message to a file the owner chooses. */
  async saveImprovement(raw: Id, messageId: Id): Promise<{ path: string | null }> {
    const productId = this.product(raw)
    const row = this.store.row(productId, messageId)
    const { improvement } = parseJson<MessageData>(row?.data, {})
    if (!row || row.forgotten || !improvement) throw new ApiError('not_found', 'This proposal is no longer in the conversation.')
    if (!this.core.mediaTools) throw new ApiError('unavailable', 'A file cannot be saved from here.')
    const { name, text } = improvementFile(improvement, { version: this.core.appVersion, day: localDayKey(new Date(row.createdAt)), language: this.core.settings.app().language })
    return { path: await this.core.mediaTools.save({ bytes: Buffer.from(text, 'utf8') }, name) }
  }

  // ───────────── after a search ─────────────

  searchEnded(ref: StudyRef, ended: SearchEnded): void {
    if (!this.core.db.open || !this.store.takeSearch(ended.key, ref.studyId)) return
    // Cut off by the application closing: said when it opens again; what was found then waits for Retry.
    if (this.closing && ended.end === 'stopped') ended = { ...ended, end: 'closed' }
    const study = this.core.services.research!.require(ref)
    const current = this.core.services.researchAnalysis!.view(ref).current
    const summary: SearchSummary = {
      studyId: study.id, question: study.question, end: ended.end, added: ended.added,
      stories: current.sample.stories.evidenceIds.length, customers: this.core.services.researchCustomers!.list(ref).length,
      assumptions: current.assumptions.filter((item) => item.inCurrentQuestion).map((item) => ({ statement: item.statement, state: item.state, support: item.support.evidenceIds.length, counter: item.counter.evidenceIds.length })),
      learned: [], early: [], judgement: study.changeCondition ? { condition: study.changeCondition, value: 'too_early', text: '', stories: [] } : null,
      recommendation: '', reason: '', next: 'more', where: 'research', detail: ended.detail
    }
    // Without a new story there is nothing for the AI to read: the program says how the search ended and what to try.
    const read = ended.added > 0
    const id = this.store.add(ref.productId, { role: 'assistant', kind: 'summary', studyId: study.id, status: read ? 'waiting' : 'done', data: { program: !read, summary } })
    if (read && !this.closing) this.sumUp(ref, id, summary)
    else {
      if (!read) this.notifySearch(ref, id, summary)
      this.core.events.changed('assistant')
    }
  }

  /** A search that brought stories or needs the owner; one that ended with nothing new, or by the owner's Stop, only waits in the panel. */
  private notifySearch(ref: StudyRef, messageId: Id, { end, added, detail, question }: SearchSummary): void {
    const cut = end === 'failed' || end === 'closed'
    if (!cut && !added) return
    this.notify(ref.productId, messageId, cut ? 'the search stopped and needs you' : 'the search has ended', cut && detail ? detail : question, `research/${encodeURIComponent(ref.studyId)}`)
  }

  private sumUp(ref: StudyRef, messageId: Id, summary: SearchSummary): AssistantView {
    const { productId } = ref
    const current = this.core.services.researchAnalysis!.view(ref).current
    const included = current.stories.filter((story) => story.evidence.counts)
    const input: SummaryInput = {
      productId, question: summary.question, condition: summary.judgement?.condition ?? '', assumptions: summary.assumptions.map(({ statement, state }) => ({ statement, state })),
      stories: included.slice(0, MAX_SUMMARY_STORIES).map(({ evidence, payment, stances }) => ({
        id: evidence.id, summary: evidence.summary, quote: evidence.quote, region: evidence.region, payment, stances: stances.map((stance) => `${stance.statement}: ${stance.stance}`)
      })),
      total: summary.stories,
      customers: this.core.services.researchCustomers!.list(ref).map((answer) => ({ who: answer.who, text: answer.text, assumption: answer.assumption?.statement ?? null })),
      facts: this.facts(productId), terms: this.store.terms(productId), language: this.core.settings.app().language
    }
    this.ask(`${productId}:summary:${messageId}`, () => ({ task: summaryTask(input), read: readSummary(input) }), ({ card, judgement, terms, ...answer }) => {
      if (!this.store.row(productId, messageId)) return
      this.store.settle(productId, messageId, { status: 'done', data: { summary: { ...summary, ...answer, judgement: judgement && summary.judgement ? { condition: summary.judgement.condition, ...judgement } : null }, terms } })
      this.store.taught(terms)
      if (card) this.store.addCard(productId, messageId, card)
      this.notifySearch(ref, messageId, summary)
    }, (reason, stopped) => {
      this.store.settle(productId, messageId, { status: 'failed', error: reason })
      if (!stopped) this.notify(productId, messageId, 'the search has ended, but its summary needs you', reason, `research/${encodeURIComponent(ref.studyId)}`)
    })
    return this.changed(productId)
  }

  // ───────────── memory ─────────────

  saveMemory(raw: Id, id: Id, text: unknown): AssistantView {
    const productId = this.product(raw)
    const entry = typeof text === 'string' ? visibleText(text) : ''
    if (!entry) throw new ApiError('invalid_input', 'Write what the assistant should remember.')
    if (entry.length > ASSISTANT_LIMITS.memory) throw new ApiError('invalid_input', `This is too long: at most ${ASSISTANT_LIMITS.memory} characters.`)
    if (!this.store.memory(productId).some((item) => item.id === id)) throw new ApiError('not_found', 'The assistant no longer remembers this.')
    this.store.change(productId, id, entry)
    return this.changed(productId)
  }
  term(raw: Id, key: unknown, state: unknown): AssistantView {
    const productId = this.product(raw)
    if (state !== null && state !== 'explained' && state !== 'remembered' && state !== 'repeat') throw new ApiError('invalid_input', 'Choose what you know about the term.')
    if (typeof key === 'string') this.store.setTerm(key, state)
    return this.changed(productId)
  }
  skipCheck(raw: Id, messageId: Id): AssistantView {
    const productId = this.product(raw)
    const data = parseJson<MessageData>(this.store.row(productId, messageId)?.data, {})
    if (data.check) this.store.settle(productId, messageId, { status: 'done', data: { ...data, check: { ...data.check, skipped: true } } })
    return this.changed(productId)
  }
  forget(raw: Id, id: Id): AssistantView {
    const productId = this.product(raw)
    this.store.forget(productId, id)
    return this.changed(productId)
  }
}

/** The search plan of a card: the public web, with the card's places. Communities and links are the owner's to add in the study. */
function planOf(card: StudyCard): SearchPlan {
  return {
    web: true, phrases: card.phrases.length ? card.phrases : [card.question.slice(0, 500)], language: card.language, period: card.period, channelIds: [], links: [],
    ...(card.preferred.length ? { preferred: card.preferred } : {}), ...(card.excluded.length ? { excluded: card.excluded } : {})
  }
}
