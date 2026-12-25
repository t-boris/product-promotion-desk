// The leading proposal of a product: the one next step the assistant names, prepared by itself at most once a local day (REQ-001, REQ-002).
import type { AssistantMemory, AssistantProposal, AssistantView } from '../../shared/assistant'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId, parseJson } from '../db/database'
import { localDayKey } from '../pipeline/scheduler-timing'
import { readProposal, type ProposalAnswer } from './answers'
import { factsKey, type Fact } from './facts'
import { openSteps, proposalTask } from './prompts'
import type { AssistantStore, MessageData } from './store'
import type { AssistantRequest, AssistantWorkspace } from './workspace'

/** Written by the program for a product nobody has described: there is nothing for the AI to think about yet (REQ-002). */
const DESCRIBE: AssistantProposal = {
  step: 'describe', title: 'Tell me what the product is and who pays for it',
  reason: 'The product has no description yet, so every next step would be a guess.',
  question: 'What do you sell, and who pays for it? I can read your website.', picks: [], where: 'setup/sources'
}

/** What a request for a proposal was made from. */
interface Asked {
  productId: Id
  facts: Fact[]
  /** The key of the facts: the product is thought over again when it changes. */
  key: string
  setAside: { step: string; title: string }[]
  /** What the assistant remembered when it was asked. */
  given: AssistantMemory[]
}

export class LeadingProposals {
  private readonly core: Core
  private readonly store: AssistantStore

  constructor(private readonly work: AssistantWorkspace) {
    this.core = work.core
    this.store = work.store
  }

  /** The owner opened the product. */
  open(productId: Id): AssistantView {
    const state = this.store.product(productId)
    // A computer that does not hold the work shows what is there.
    if (state.state === 'waiting' || !this.core.acceptsNewWork()) return this.store.view(productId)
    const facts = this.work.facts(productId)
    const described = Boolean(this.core.repos.product(productId).description?.trim())
    const asksToDescribe = this.asksToDescribe(productId, state.proposalId)
    if (!described) return this.openUndescribed(productId, facts, asksToDescribe)
    const today = localDayKey(this.core.clock.now())
    if (state.factsKey === factsKey(facts) && !asksToDescribe && state.state !== 'none') return this.store.view(productId)
    if (state.preparedOn === today) return this.openAgainToday(productId, asksToDescribe)
    this.store.setProduct(productId, { preparedOn: today, ...(asksToDescribe ? { proposalId: null } : {}) })
    return this.prepare(productId, facts, 'first')
  }

  /** Whether the current proposal is the program's own question about a missing description. */
  private asksToDescribe(productId: Id, proposalId: Id | null): boolean {
    if (!proposalId) return false
    return parseJson<MessageData>(this.store.row(productId, proposalId)?.data, {}).proposal?.step === 'describe'
  }

  private openUndescribed(productId: Id, facts: Fact[], asksToDescribe: boolean): AssistantView {
    const refused = this.store.setAside(productId, facts).some((item) => item.step === 'describe')
    if (asksToDescribe || refused) return this.store.view(productId)
    const id = this.store.add(productId, { role: 'assistant', kind: 'first', data: { program: true, proposal: DESCRIBE, basedOn: ['product.description'] } })
    this.store.setProduct(productId, { state: 'ready', proposalId: id, error: null })
    return this.work.changed(productId)
  }

  /** The saved proposal stays; only the question about a description that now exists has had its answer. */
  private openAgainToday(productId: Id, asksToDescribe: boolean): AssistantView {
    if (!asksToDescribe) return this.store.view(productId)
    this.store.setProduct(productId, { state: 'none', proposalId: null })
    return this.work.changed(productId)
  }

  private prepare(productId: Id, facts: Fact[], why: 'first' | 'next'): AssistantView {
    const setAside = this.store.setAside(productId, facts)
    const key = factsKey(facts)
    // Every kind of step is put aside: there is nothing to ask the AI for.
    if (!openSteps(setAside).length) {
      this.store.setProduct(productId, { state: 'nothing', proposalId: null, factsKey: key, error: null })
      return this.work.changed(productId)
    }
    // The facts are taken as thought over from here on: a request the closing application cut off is not repeated by itself either.
    this.store.setProduct(productId, { state: 'waiting', factsKey: key, error: null })
    const asked: Asked = { productId, facts, key, setAside, given: this.store.memory(productId) }
    this.work.ask(`${productId}:proposal`, {
      prepare: () => this.request(asked, why),
      apply: (answer) => this.keep(asked, answer),
      fail: (reason, stopped) => this.failed(productId, reason, !stopped)
    })
    return this.work.changed(productId)
  }

  private request({ productId, facts, setAside }: Asked, why: 'first' | 'next'): ReturnType<AssistantRequest<ProposalAnswer>['prepare']> {
    const offered = this.store.improvements(productId)
    return {
      task: proposalTask({ productId, facts, history: this.store.history(productId).slice(-12), setAside, terms: this.store.terms(productId), offered, language: this.core.settings.app().language, next: why === 'next' }),
      read: readProposal(facts, setAside, this.store.terms(productId), offered)
    }
  }

  private keep({ productId, key, given }: Asked, answer: ProposalAnswer): void {
    if (answer.nothing) {
      this.store.setProduct(productId, { state: 'nothing', proposalId: null, factsKey: key, error: null, unseen: 1 })
      return
    }
    const id = this.store.add(productId, { role: 'assistant', kind: 'first', data: { proposal: answer.proposal, basedOn: answer.basedOn, terms: answer.terms, improvement: answer.improvement, check: answer.check ? { term: answer.check, skipped: false } : null } })
    this.store.taught(answer.terms, answer.check)
    if (this.store.hideForgotten(productId, id, this.store.gone(productId, given))) {
      this.store.setProduct(productId, { state: 'none', proposalId: null, factsKey: null, error: null })
      return
    }
    this.store.setProduct(productId, { state: 'ready', proposalId: id, factsKey: key, error: null })
    this.work.notify(productId, id, 'new proposal', answer.proposal.title, 'overview')
  }

  failed(productId: Id, reason: string, tell = true): void {
    this.store.setProduct(productId, { state: 'failed', error: reason, unseen: 1 })
    if (tell) this.work.notify(productId, newId(), 'the proposal is not ready, you are needed', reason, 'overview')
  }

  /** A press: Retry after a failure, or "suggest the next step" when nothing is prepared. */
  propose(productId: Id): AssistantView {
    if (this.store.product(productId).state === 'waiting') return this.store.view(productId)
    return this.prepare(productId, this.work.facts(productId), 'next')
  }

  notNow(productId: Id, proposalId: Id): AssistantView {
    const state = this.store.product(productId)
    const row = state.proposalId === proposalId && state.state !== 'waiting' ? this.store.row(productId, proposalId) : undefined
    const data = parseJson<MessageData>(row?.data, {})
    if (!data.proposal) return this.store.view(productId)
    const facts = this.work.facts(productId)
    this.store.putAside(productId, proposalId, data.proposal, data.basedOn ?? [], facts)
    this.store.setProduct(productId, { proposalId: null })
    return this.prepare(productId, facts, 'next')
  }
}
