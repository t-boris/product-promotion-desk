// The marketing assistant (REQ-001..REQ-006). It asks the AI without a press in two cases only: the first word of a changed product, once a
// local day, and the message after an ended search. Everything else is a press. It writes nothing but its own conversation, except the study
// the owner creates from a card.
import { ApiError } from '../../shared/api'
import { ASSISTANT_LIMITS, ASSISTANT_SCREENS, CARD_LIMITS, type AssistantMemory, type AssistantPlace, type AssistantView, type StudyCard } from '../../shared/assistant'
import { searchSources, visibleText, type SearchPlan, type StudyRef } from '../../shared/research'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { parseJson, tx } from '../db/database'
import type { NotificationSink } from '../pipeline/attention-notify'
import { localDayKey } from '../pipeline/scheduler-timing'
import type { SearchEnded } from '../services'
import { readChat, type ChatAnswer } from './answers'
import { improvementFile } from './improvement'
import { LeadingProposals } from './leading-proposals'
import { chatTask, type PendingCheck } from './prompts'
import { SearchSummaries } from './search-summaries'
import type { AssistantStore, MessageData } from './store'
import { plain, repeats } from './words'
import { AssistantWorkspace, type AssistantRequest } from './workspace'

const CLOSED = 'The application was closed before the answer came.'
/** The button under a knowledge check. Its words are an answer that needs no judging. */
const FORGOT = 'I do not remember'

/** One message of the owner and the answer to it. */
interface Exchange {
  productId: Id
  ownerId: Id
  answerId: Id
  /** The knowledge check the message answers. */
  pending: PendingCheck | null
  /** What the assistant remembered when the question was asked. */
  given: AssistantMemory[]
}

export class Assistant {
  private readonly work: AssistantWorkspace
  private readonly store: AssistantStore
  private readonly proposals: LeadingProposals
  private readonly summaries: SearchSummaries

  constructor(private readonly core: Core) {
    this.work = new AssistantWorkspace(core)
    this.store = this.work.store
    this.proposals = new LeadingProposals(this.work)
    this.summaries = new SearchSummaries(this.work)
  }

  /** What a closed application left waiting will not come: it is said once, with a notification for background work and with Retry. */
  recover(): void {
    const cut = this.core.db.prepare(`SELECT r.study_id AS studyId, r.run_id AS runId, r.results, s.product_id AS productId FROM research_searches r
      JOIN research_studies s ON s.id = r.study_id WHERE r.run_id IS NOT NULL`).all() as { studyId: Id; runId: Id; results: string; productId: Id }[]
    for (const search of cut) {
      if (!parseJson<{ status: string }[]>(search.results, []).some((result) => result.status === 'pending')) continue
      this.summaries.searchEnded(search, { key: `closed:${search.runId}`, end: 'closed', added: 0, detail: null })
    }
    const waiting = this.core.db.prepare("SELECT id, product_id AS productId, data_json AS data FROM assistant_messages WHERE status = 'waiting'").all() as { id: Id; productId: Id; data: string }[]
    for (const { id, productId, data } of waiting) {
      this.store.settle(productId, id, { status: 'failed', error: CLOSED })
      const { summary } = parseJson<MessageData>(data, {})
      if (summary) this.summaries.notify({ productId, studyId: summary.studyId }, id, summary, CLOSED)
    }
    for (const { productId } of this.core.db.prepare("SELECT product_id AS productId FROM assistant_products WHERE state = 'waiting'").all() as { productId: Id }[]) this.proposals.failed(productId, CLOSED)
  }

  notifyThrough(sink: NotificationSink): void {
    this.work.notifyThrough(sink)
  }

  async shutdown(): Promise<void> {
    this.work.shutdown()
  }

  private product(raw: Id): Id {
    const id = requireText(raw, 'The product')
    return found(() => this.core.repos.product(id), 'The product').id
  }
  private changed(productId: Id): AssistantView {
    return this.work.changed(productId)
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

  stop(raw: Id): AssistantView {
    const productId = this.product(raw)
    this.work.stop(productId)
    return this.store.view(productId)
  }

  // ───────────── the leading proposal ─────────────

  /** The owner opened the product. */
  open(raw: Id): AssistantView {
    return this.proposals.open(this.product(raw))
  }
  /** A press: Retry after a failure, or "suggest the next step" when nothing is prepared. */
  propose(raw: Id): AssistantView {
    return this.proposals.propose(this.product(raw))
  }
  /** Puts the proposal aside and asks for the next one, at once and outside the daily limit (DEC-008). A second press on the same proposal does nothing. */
  notNow(raw: Id, proposalId: Id): AssistantView {
    return this.proposals.notNow(this.product(raw), proposalId)
  }

  // ───────────── the conversation ─────────────

  send(raw: Id, text: unknown, place: AssistantPlace): AssistantView {
    const productId = this.product(raw)
    const body = typeof text === 'string' ? visibleText(text) : ''
    if (!body) throw new ApiError('invalid_input', 'Write something to the assistant.')
    if (body.length > ASSISTANT_LIMITS.message) throw new ApiError('invalid_input', `This is too long: at most ${ASSISTANT_LIMITS.message} characters.`)
    if (this.work.isRunning(`${productId}:chat`)) throw new ApiError('invalid_state', 'The assistant is still answering. Wait or press Stop.')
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
    const asked = this.store.pendingCheck(productId, ownerId)
    const pending = asked && { ...asked, forgot: [FORGOT, translateText(FORGOT, 'ru')].some((words) => plain(words) === plain(message.body)) }
    const exchange: Exchange = { productId, ownerId, answerId, pending, given: this.store.memory(productId) }
    this.work.ask(`${productId}:chat`, {
      prepare: () => this.chatRequest(exchange, message),
      apply: (value) => this.keepAnswer(exchange, value),
      fail: (reason) => this.store.settle(productId, answerId, { status: 'failed', error: reason })
    })
    return this.changed(productId)
  }

  private chatRequest({ productId, ownerId, pending }: Exchange, message: { body: string; data: string }): ReturnType<AssistantRequest<ChatAnswer>['prepare']> {
    const memory = this.store.memory(productId)
    const offered = this.store.improvements(productId)
    const state = this.store.product(productId)
    const row = state.proposalId ? this.store.row(productId, state.proposalId) : undefined
    const proposal = row && !row.forgotten ? parseJson<MessageData>(row.data, {}).proposal ?? null : null
    return {
      task: chatTask({
        productId, facts: this.work.facts(productId), history: this.store.history(productId, ownerId), message: message.body, place: parseJson<MessageData>(message.data, {}).place ?? '',
        card: this.store.openCard(productId), proposal, terms: this.store.terms(productId), pending, offered, language: this.core.settings.app().language
      }),
      read: readChat(new Set(memory.map((entry) => entry.id)), this.store.terms(productId), pending, offered)
    }
  }

  private keepAnswer({ productId, ownerId, answerId, pending, given }: Exchange, value: ChatAnswer): void {
    this.store.settle(productId, answerId, { status: 'done', body: value.reply, data: { question: value.question, picks: value.picks, where: value.where, terms: value.terms, improvement: value.improvement,
      check: value.check ? { term: value.check, skipped: false } : null, checked: value.checked ? { term: pending!.term, remembered: value.checked === 'remembered' } : null } })
    this.store.taught(value.terms, value.check)
    for (const key of value.knows) this.store.setTerm(key, 'remembered')
    if (value.checked) this.store.setTerm(plain(pending!.term), value.checked === 'remembered' ? 'remembered' : 'repeat', true)
    if (value.card) this.store.addCard(productId, answerId, value.card)
    // Forgotten while the AI worked: neither the words nor this answer to them may bring the fact back.
    if (this.store.row(productId, ownerId)?.forgotten) {
      this.store.hide(answerId)
      return
    }
    const gone = this.store.gone(productId, given)
    this.store.hideForgotten(productId, answerId, gone, value.used)
    this.store.remember(productId, value.remember.filter((text) => !gone.some((entry) => repeats(text, entry.text))), ownerId)
    for (const id of value.used) this.store.link(id, answerId)
  }

  /** Asks again for an answer or a summary that failed; the owner's words were kept. */
  retry(raw: Id, messageId: Id): AssistantView {
    const productId = this.product(raw)
    const row = this.store.row(productId, messageId)
    if (!row || row.status !== 'failed') return this.store.view(productId)
    const data = parseJson<MessageData>(row.data, {})
    if (row.replyTo) {
      if (this.work.isRunning(`${productId}:chat`)) throw new ApiError('invalid_state', 'The assistant is still answering. Wait or press Stop.')
      if (this.store.row(productId, row.replyTo)?.forgotten) throw new ApiError('invalid_state', 'You had the assistant forget this message. Write it again.')
      this.store.settle(productId, messageId, { status: 'waiting' })
      return this.answer(productId, row.replyTo, messageId)
    }
    if (!data.summary) return this.store.view(productId)
    this.store.settle(productId, messageId, { status: 'waiting' })
    return this.summaries.sumUp({ productId, studyId: data.summary.studyId }, messageId, data.summary)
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
    this.summaries.searchEnded(ref, ended)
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
