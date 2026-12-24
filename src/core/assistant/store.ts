// The rows of the assistant: conversation, leading proposal, set-aside proposals, cards and memory of each product.
import type {
  AssistantCard, AssistantImprovement, AssistantMemory, AssistantMessage, AssistantProposal, AssistantTerm, AssistantView, AssistantWhere, SearchSummary, StudyCard, TaughtTerm, TermState
} from '../../shared/assistant'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId, parseJson, tx } from '../db/database'
import { factHash, memoryFact, type Fact } from './facts'
import { plain, repeats } from './words'

/** What a message holds besides its text. */
export interface MessageData {
  program?: boolean
  question?: string
  picks?: string[]
  where?: AssistantWhere | null
  proposal?: AssistantProposal
  /** The facts a proposal rests on. */
  basedOn?: string[]
  summary?: SearchSummary
  terms?: TaughtTerm[]
  check?: AssistantMessage['check']
  checked?: AssistantMessage['checked']
  improvement?: AssistantImprovement | null
  /** What the owner had open when they wrote it. */
  place?: string
}
interface Row {
  id: Id
  role: 'owner' | 'assistant'
  kind: 'text' | 'first' | 'summary'
  body: string
  data: string
  status: 'done' | 'waiting' | 'failed'
  error: string | null
  replyTo: Id | null
  forgotten: number
  createdAt: string
  setAside: number
}
export interface ProductRow {
  state: AssistantView['proposalState']
  proposalId: Id | null
  factsKey: string | null
  preparedOn: string | null
  error: string | null
  unseen: number
}

/** The conversation the window shows; older messages stay stored. */
const SHOWN = 300
/** Two checks have at least this many messages of the conversation between them, the owner's included. */
const CHECK_EVERY = 8

export class AssistantStore {
  constructor(private readonly core: Core) {}

  private now(): string {
    return this.core.clock.now().toISOString()
  }

  product(productId: Id): ProductRow {
    this.core.db.prepare('INSERT OR IGNORE INTO assistant_products (product_id) VALUES (?)').run(productId)
    return this.core.db.prepare('SELECT state, proposal_id AS proposalId, facts_key AS factsKey, prepared_on AS preparedOn, error, unseen FROM assistant_products WHERE product_id = ?').get(productId) as ProductRow
  }
  setProduct(productId: Id, fields: Partial<ProductRow>): void {
    const next = { ...this.product(productId), ...fields }
    this.core.db.prepare(`UPDATE assistant_products SET state = @state, proposal_id = @proposalId, facts_key = @factsKey, prepared_on = @preparedOn, error = @error, unseen = @unseen
      WHERE product_id = @productId`).run({ ...next, productId })
  }

  rows(productId: Id): Row[] {
    return this.core.db.prepare(`SELECT m.id, m.role, m.kind, m.body, m.data_json AS data, m.status, m.error, m.reply_to AS replyTo, m.forgotten, m.created_at AS createdAt,
      EXISTS (SELECT 1 FROM assistant_set_aside s WHERE s.message_id = m.id) AS setAside FROM assistant_messages m WHERE m.product_id = ? ORDER BY m.rowid`).all(productId) as Row[]
  }
  row(productId: Id, id: Id): Row | undefined {
    return this.rows(productId).find((row) => row.id === id)
  }

  add(productId: Id, message: { role: Row['role']; kind?: Row['kind']; body?: string; data?: MessageData; status?: Row['status']; replyTo?: Id | null; studyId?: Id | null }): Id {
    const id = newId()
    this.core.db.prepare(`INSERT INTO assistant_messages (id, product_id, study_id, role, kind, body, data_json, status, reply_to, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, productId, message.studyId ?? null, message.role, message.kind ?? 'text', message.body ?? '', JSON.stringify(message.data ?? {}), message.status ?? 'done', message.replyTo ?? null, this.now())
    if (message.role === 'assistant' && (message.status ?? 'done') === 'done') this.setProduct(productId, { unseen: 1 })
    return id
  }
  /** Writes the outcome of a waiting message; one deleted meanwhile (with its study or product) stays gone. */
  settle(productId: Id, id: Id, fields: { status: Row['status']; body?: string; data?: MessageData; error?: string | null }): void {
    const row = this.row(productId, id)
    if (!row) return
    this.core.db.prepare('UPDATE assistant_messages SET status = ?, body = ?, data_json = ?, error = ? WHERE id = ?')
      .run(fields.status, fields.body ?? row.body, fields.data ? JSON.stringify(fields.data) : row.data, fields.error ?? null, id)
    if (fields.status !== 'waiting') this.setProduct(productId, { unseen: 1 })
  }

  // ───────────── cards ─────────────

  /** The newest version replaces an open one. */
  addCard(productId: Id, messageId: Id, card: StudyCard): void {
    this.core.db.prepare("UPDATE assistant_cards SET state = 'replaced' WHERE product_id = ? AND state = 'open'").run(productId)
    this.core.db.prepare('INSERT INTO assistant_cards (id, product_id, message_id, card_json) VALUES (?, ?, ?, ?)').run(newId(), productId, messageId, JSON.stringify(card))
  }
  cards(productId: Id): (AssistantCard & { messageId: Id })[] {
    return (this.core.db.prepare('SELECT id, message_id AS messageId, card_json AS card, state, study_id AS studyId FROM assistant_cards WHERE product_id = ? ORDER BY rowid').all(productId) as
      { id: Id; messageId: Id; card: string; state: AssistantCard['state']; studyId: Id | null }[]).map((row) => ({ ...row, card: JSON.parse(row.card) as StudyCard }))
  }
  cardCreated(id: Id, studyId: Id): void {
    this.core.db.prepare("UPDATE assistant_cards SET state = 'created', study_id = ? WHERE id = ?").run(studyId, id)
  }
  /** The card the conversation is working on; one whose message is forgotten is no longer given to the AI. */
  openCard(productId: Id): StudyCard | null {
    const hidden = new Set(this.rows(productId).filter((row) => row.forgotten).map((row) => row.id))
    return this.cards(productId).find((card) => card.state === 'open' && !hidden.has(card.messageId))?.card ?? null
  }

  // ───────────── proposals put aside ─────────────

  putAside(productId: Id, messageId: Id, proposal: AssistantProposal, basedOn: string[], facts: Fact[]): void {
    // The facts it rested on may be gone by now (a deleted study): then it waits for a change in what is known instead of for nothing.
    const behind = facts.filter((fact) => basedOn.includes(fact.id))
    const hashes = Object.fromEntries((behind.length ? behind : facts).map((fact) => [fact.id, factHash(fact)]))
    this.core.db.prepare('INSERT OR IGNORE INTO assistant_set_aside (message_id, product_id, step, title, facts_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(messageId, productId, proposal.step, proposal.title, JSON.stringify(hashes), this.now())
  }
  /** The proposals still put aside: every fact behind them is as it was. The title of a forgotten one is not given out. */
  setAside(productId: Id, facts: Fact[]): { step: string; title: string }[] {
    const now = new Map(facts.map((fact) => [fact.id, factHash(fact)]))
    return (this.core.db.prepare(`SELECT s.step, CASE WHEN m.forgotten = 1 THEN '' ELSE s.title END AS title, s.facts_json AS facts FROM assistant_set_aside s
      JOIN assistant_messages m ON m.id = s.message_id WHERE s.product_id = ? ORDER BY s.rowid`).all(productId) as { step: string; title: string; facts: string }[])
      .filter((row) => {
        const behind = Object.entries(parseJson<Record<string, string>>(row.facts, {}))
        return behind.length > 0 && behind.every(([id, hash]) => now.get(id) === hash)
      })
      .map(({ step, title }) => ({ step, title }))
  }

  // ───────────── memory ─────────────

  memory(productId: Id): AssistantMemory[] {
    const sources = this.core.db.prepare(`SELECT l.memory_id AS memoryId, m.id FROM assistant_memory_messages l JOIN assistant_messages m ON m.id = l.message_id
      WHERE m.product_id = ? AND m.role = 'owner' ORDER BY m.rowid`).all(productId) as { memoryId: Id; id: Id }[]
    return (this.core.db.prepare('SELECT id, entry AS text, created_at AS createdAt, changed_at AS changedAt FROM assistant_memory WHERE product_id = ? ORDER BY rowid').all(productId) as Omit<AssistantMemory, 'sources'>[])
      .map((entry) => ({ ...entry, sources: sources.filter((source) => source.memoryId === entry.id).map((source) => source.id) }))
  }
  /** Keeps what the owner said. A fact already kept only gains the message as one more source. */
  remember(productId: Id, entries: string[], sourceId: Id): void {
    for (const text of entries) {
      const known = this.memory(productId).find((entry) => plain(entry.text) === plain(text))
      const id = known?.id ?? newId()
      if (!known) this.core.db.prepare('INSERT INTO assistant_memory (id, product_id, entry, created_at) VALUES (?, ?, ?, ?)').run(id, productId, text, this.now())
      this.link(id, sourceId)
    }
  }
  link(memoryId: Id, messageId: Id): void {
    this.core.db.prepare('INSERT OR IGNORE INTO assistant_memory_messages (memory_id, message_id) SELECT id, ? FROM assistant_memory WHERE id = ?').run(messageId, memoryId)
  }
  change(productId: Id, id: Id, text: string): void {
    this.core.db.prepare('UPDATE assistant_memory SET entry = ?, changed_at = ? WHERE id = ? AND product_id = ?').run(text, this.now(), id, productId)
  }
  /**
   * Deletes the entry and hides from the AI every message it stands in, as a whole: those it was taken from, the replies to them, the replies
   * that relied on it, and any other message that repeats it. The owner still reads them.
   */
  forget(productId: Id, id: Id): void {
    tx(this.core.db, () => {
      const entry = this.memory(productId).find((item) => item.id === id)
      if (!entry) return
      const linked = new Set((this.core.db.prepare('SELECT message_id AS id FROM assistant_memory_messages WHERE memory_id = ?').all(id) as { id: Id }[]).map((row) => row.id))
      const holds = this.holds(productId)
      const hidden = this.rows(productId).filter((row) => linked.has(row.id) || (row.replyTo !== null && linked.has(row.replyTo)) || holds(row, entry))
      for (const row of hidden) this.hide(row.id)
      this.core.db.prepare('DELETE FROM assistant_memory WHERE id = ?').run(id)
      const current = this.product(productId)
      // A proposal under way stays under way: `hideForgotten` looks at it when it comes.
      if (hidden.some((row) => row.id === current.proposalId)) this.setProduct(productId, { proposalId: null, factsKey: null, ...(current.state === 'waiting' ? {} : { state: 'none' }) })
    })
  }
  hide(messageId: Id): void {
    this.core.db.prepare('UPDATE assistant_messages SET forgotten = 1 WHERE id = ?').run(messageId)
  }
  /** Tells whether a message holds an entry: it rests on it, or its words or its card repeat it. */
  private holds(productId: Id): (row: Row, entry: AssistantMemory) => boolean {
    const cards = new Map(this.cards(productId).map(({ messageId, card }) => [messageId, JSON.stringify(card)]))
    return (row, entry) => Boolean(parseJson<MessageData>(row.data, {}).basedOn?.includes(memoryFact(entry.id))) || repeats(`${said(row)}\n${cards.get(row.id) ?? ''}`, entry.text)
  }
  /** Of the entries a request was given, those the owner had the assistant forget since. */
  gone(productId: Id, given: AssistantMemory[]): AssistantMemory[] {
    const kept = new Set(this.memory(productId).map((entry) => entry.id))
    return given.filter((entry) => !kept.has(entry.id))
  }
  /** Hides an answer that was being written while an entry it holds was forgotten: `forget` could not see it yet. */
  hideForgotten(productId: Id, messageId: Id, gone: AssistantMemory[], used: Id[] = []): boolean {
    const row = this.row(productId, messageId)
    const holds = this.holds(productId)
    if (!row || !gone.some((entry) => used.includes(entry.id) || holds(row, entry))) return false
    this.hide(messageId)
    return true
  }

  // ───────────── the terms the owner is taught ─────────────

  /** With a product, no term is due while one of its last messages was a check: the owner works here, the checks come in between. */
  terms(productId?: Id): AssistantTerm[] {
    // The message being written is not one of those between two checks.
    const checkedLately = productId !== undefined && this.rows(productId).filter((row) => row.status !== 'waiting').slice(-CHECK_EVERY).some((row) => parseJson<MessageData>(row.data, {}).check)
    return (this.core.db.prepare(`SELECT term_key AS key, term, definition, state, explained_at AS explainedAt, checked_at AS checkedAt, state = 'explained' AND reminders > 0 AS due
      FROM assistant_terms ORDER BY rowid`).all() as (Omit<AssistantTerm, 'due'> & { due: number })[]).map((row) => ({ ...row, due: row.due === 1 && !checkedLately }))
  }
  /** Counts what a message taught. A check that was asked waits for the term to come up again before the next one, answered or not. */
  taught(terms: TaughtTerm[], check: string | null = null): void {
    for (const { term, definition, lesson } of terms) {
      if (!lesson) this.core.db.prepare('UPDATE assistant_terms SET reminders = reminders + 1 WHERE term_key = ?').run(plain(term))
      else this.core.db.prepare(`INSERT INTO assistant_terms (term_key, term, definition, explained_at) VALUES (?, ?, ?, ?)
        ON CONFLICT (term_key) DO UPDATE SET definition = excluded.definition, state = 'explained', reminders = 0, explained_at = excluded.explained_at, checked_at = NULL`)
        .run(plain(term), term, definition, this.now())
    }
    if (check) this.core.db.prepare('UPDATE assistant_terms SET reminders = 0 WHERE term_key = ?').run(plain(check))
  }
  setTerm(key: string, state: TermState | null, checked = false): void {
    if (state === null) this.core.db.prepare('DELETE FROM assistant_terms WHERE term_key = ?').run(key)
    else this.core.db.prepare('UPDATE assistant_terms SET state = ?, reminders = 0, checked_at = ? WHERE term_key = ?').run(state, checked ? this.now() : null, key)
  }
  /** The check the owner's message `ownerId` answers: the question of the message right before it. */
  pendingCheck(productId: Id, ownerId: Id): { term: string; question: string } | null {
    const rows = this.rows(productId).filter((row) => row.status === 'done')
    const before = rows[rows.findIndex((row) => row.id === ownerId) - 1]
    const data = parseJson<MessageData>(before?.data, {})
    return data.check && !data.check.skipped && !before?.forgotten ? { term: data.check.term, question: data.question ?? data.proposal?.question ?? '' } : null
  }

  /** The text of the conversation for the AI, without what was forgotten, failed or is still waiting. */
  history(productId: Id, before?: Id): { role: Row['role']; text: string }[] {
    const rows = this.rows(productId)
    const end = before ? rows.findIndex((row) => row.id === before) : -1
    return (end < 0 ? rows : rows.slice(0, end)).filter((row) => !row.forgotten && row.status === 'done').slice(-30).map((row) => ({ role: row.role, text: said(row).slice(0, 2500) })).filter((line) => line.text)
  }

  /** The proposals to improve the application already offered in this conversation, however long ago. */
  improvements(productId: Id): AssistantImprovement[] {
    return this.rows(productId).flatMap((row) => (row.forgotten ? [] : parseJson<MessageData>(row.data, {}).improvement ?? []))
  }

  /** The last judgement of this condition that rests on stories; a forgotten message gives none. */
  lastJudgement(productId: Id, studyId: Id, condition: string): SearchSummary['judgement'] {
    return this.rows(productId).filter((row) => row.kind === 'summary' && row.status === 'done' && !row.forgotten)
      .map((row) => parseJson<MessageData>(row.data, {}).summary)
      .findLast((summary) => summary?.studyId === studyId && summary.judgement?.condition === condition && summary.judgement.text !== '')?.judgement ?? null
  }

  /** The end of a search is told once. */
  takeSearch(key: string, studyId: Id): boolean {
    return this.core.db.prepare('INSERT OR IGNORE INTO assistant_searches (search_key, study_id) VALUES (?, ?)').run(key, studyId).changes > 0
  }

  view(productId: Id): AssistantView {
    const state = this.product(productId)
    const cards = new Map(this.cards(productId).map(({ messageId, ...card }) => [messageId, card]))
    const messages = this.rows(productId).slice(-SHOWN).map((row): AssistantMessage => {
      const data = parseJson<MessageData>(row.data, {})
      return {
        id: row.id, role: row.role, kind: row.kind, body: row.body, status: row.status, error: row.error, program: data.program ?? false, forgotten: row.forgotten === 1,
        createdAt: row.createdAt, question: data.question ?? data.proposal?.question ?? '', picks: data.picks ?? data.proposal?.picks ?? [], where: data.where ?? data.proposal?.where ?? null,
        proposal: data.proposal ?? null, setAside: row.setAside === 1, summary: data.summary ?? null, terms: data.terms ?? [], check: data.check ?? null, checked: data.checked ?? null, card: cards.get(row.id) ?? null, improvement: data.improvement ?? null
      }
    })
    return {
      productId, proposalState: state.state, proposal: messages.find((message) => message.id === state.proposalId) ?? null, proposalError: state.error,
      messages, memory: this.memory(productId), terms: this.terms(), unseen: state.unseen === 1
    }
  }
}

/** Everything a message says, as plain text. */
function said(row: Row): string {
  const data = parseJson<MessageData>(row.data, {})
  const summary = data.summary
  return [
    row.body, data.proposal ? `${data.proposal.title}. ${data.proposal.reason} ${data.proposal.question}` : '', data.question ?? '',
    summary ? [`Search ended in the study "${summary.question}".`, ...summary.learned.map((item) => `Learned: ${item.text}`), ...summary.early.map((item) => `Too early to believe: ${item.text}`),
      summary.judgement ? `Condition "${summary.judgement.condition}": ${summary.judgement.value}. ${summary.judgement.text}` : '', summary.recommendation, summary.reason].filter(Boolean).join(' ') : '',
    data.improvement ? `Offered a proposal to improve Promotion Desk: "${data.improvement.title}". ${data.improvement.proposal}` : '',
    ...(data.terms ?? []).filter((item) => item.lesson).map((item) => `Taught "${item.term}": ${item.lesson}`)
  ].filter(Boolean).join('\n')
}
