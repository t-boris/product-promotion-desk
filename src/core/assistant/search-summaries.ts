// The message after an ended search: what was learned, what it is too early to believe and the next step (REQ-004).
import type { AssistantMemory, AssistantView, SearchEnd, SearchSummary } from '../../shared/assistant'
import type { AnalysisResult, ResearchStudy, StudyRef } from '../../shared/research'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import type { SearchEnded } from '../services'
import { summaryTask, type SummaryInput } from './prompts'
import type { AssistantStore } from './store'
import { readSummary, type SummaryAnswer } from './summary-answer'
import type { AssistantWorkspace } from './workspace'

const MAX_SUMMARY_STORIES = 60
/** The ends of a search the owner has to do something about, as their notification says it. */
const NEEDS_OWNER: Partial<Record<SearchEnd, string>> = {
  failed: 'the search stopped and needs you', closed: 'the search stopped and needs you', limit: 'the search reached its limit and needs you',
  partial: 'part of the search did not work, you are needed'
}

export class SearchSummaries {
  private readonly core: Core
  private readonly store: AssistantStore

  constructor(private readonly work: AssistantWorkspace) {
    this.core = work.core
    this.store = work.store
  }

  searchEnded(ref: StudyRef, ended: SearchEnded): void {
    if (!this.core.db.open || !this.store.takeSearch(ended.key, ref.studyId)) return
    // Cut off by the application closing: said when it opens again; what was found then waits for Retry.
    if (this.work.closing && ended.end === 'stopped') ended = { ...ended, end: 'closed' }
    const summary = this.unread(ref, ended)
    // Without a new story there is nothing for the AI to read: the program says how the search ended and what to try.
    const read = ended.added > 0
    const id = this.store.add(ref.productId, { role: 'assistant', kind: 'summary', studyId: summary.studyId, status: read ? 'waiting' : 'done', data: { program: !read, summary } })
    if (read && !this.work.closing) {
      this.sumUp(ref, id, summary)
      return
    }
    if (!read) this.notify(ref, id, summary)
    this.core.events.changed('assistant')
  }

  /** The summary with what the program knows by itself, before the AI has read the stories. */
  private unread(ref: StudyRef, { end, added, detail }: SearchEnded): SearchSummary {
    const study = this.core.services.research!.require(ref)
    const current = this.core.services.researchAnalysis!.view(ref).current
    const summary: SearchSummary = {
      studyId: study.id, question: study.question, end, added,
      stories: current.sample.stories.evidenceIds.length, customers: this.core.services.researchCustomers!.list(ref).length,
      assumptions: current.assumptions.filter((item) => item.inCurrentQuestion).map((item) => ({ statement: item.statement, state: item.state, support: item.support.evidenceIds.length, counter: item.counter.evidenceIds.length })),
      learned: [], early: [], judgement: study.changeCondition ? { condition: study.changeCondition, value: 'too_early', text: '', stories: [] } : null,
      recommendation: '', reason: '', next: 'more', where: 'research',
      detail: end === 'stopped' ? this.stopReason(study) : detail
    }
    if (added > 0 || !summary.judgement) return summary
    return { ...summary, judgement: this.standingJudgement(ref, study, current) ?? summary.judgement }
  }

  /** The last judgement of the condition stands while its stories do. */
  private standingJudgement(ref: StudyRef, study: ResearchStudy, current: AnalysisResult): SearchSummary['judgement'] {
    const counted = new Set(current.stories.map((item) => item.evidence.id))
    const last = this.store.lastJudgement(ref.productId, study.id, study.changeCondition)
    return last?.stories.every((id) => counted.has(id)) ? last : null
  }

  /** Why a search was stopped: a search says only that it was, and the state of the study and of this computer say why. */
  private stopReason({ paused, stage }: ResearchStudy): string {
    if (paused) return 'The study is paused.'
    if (stage === 'ended') return 'The study is ended.'
    if (!this.core.acceptsNewWork()) return 'This computer cannot start work right now.'
    return 'You stopped it, or changed the question of the study while it was running.'
  }

  /** A search that brought stories or needs the owner (`unread`: why its summary failed); one that ended with nothing new, or by the owner's Stop, only waits in the panel. */
  notify(ref: StudyRef, messageId: Id, { end, added, detail, question }: SearchSummary, unread?: string): void {
    const needs = NEEDS_OWNER[end]
    if (!needs && !added && !unread) return
    this.work.notify(ref.productId, messageId, needs ?? (unread ? 'the search has ended, but its summary needs you' : 'the search has ended'), (needs ? detail : unread) ?? question, `research/${encodeURIComponent(ref.studyId)}`)
  }

  /** Has the AI read the stories of the study and fills the waiting message with what it says. */
  sumUp(ref: StudyRef, messageId: Id, summary: SearchSummary): AssistantView {
    const { productId } = ref
    const input = this.summaryInput(ref, summary)
    const given = this.store.memory(productId)
    this.work.ask(`${productId}:summary:${messageId}`, {
      prepare: () => ({ task: summaryTask(input), read: readSummary(input) }),
      apply: (answer) => this.keep(ref, messageId, summary, answer, given),
      fail: (reason, stopped) => {
        this.store.settle(productId, messageId, { status: 'failed', error: reason })
        if (!stopped) this.notify(ref, messageId, summary, reason)
      }
    })
    return this.work.changed(productId)
  }

  private summaryInput(ref: StudyRef, summary: SearchSummary): SummaryInput {
    const { productId } = ref
    const current = this.core.services.researchAnalysis!.view(ref).current
    const included = current.stories.filter((story) => story.evidence.counts)
    return {
      productId, question: summary.question, condition: summary.judgement?.condition ?? '', assumptions: summary.assumptions.map(({ statement, state }) => ({ statement, state })),
      stories: included.slice(0, MAX_SUMMARY_STORIES).map(({ evidence, payment, stances }) => ({
        id: evidence.id, summary: evidence.summary, quote: evidence.quote, region: evidence.region, payment, stances: stances.map((stance) => `${stance.statement}: ${stance.stance}`)
      })),
      total: summary.stories,
      customers: this.core.services.researchCustomers!.list(ref).map((answer) => ({ who: answer.who, text: answer.text, assumption: answer.assumption?.statement ?? null })),
      end: summary.end, facts: this.work.facts(productId), terms: this.store.terms(productId), offered: this.store.improvements(productId), language: this.core.settings.app().language
    }
  }

  private keep(ref: StudyRef, messageId: Id, summary: SearchSummary, { card, judgement, terms, improvement, ...answer }: SummaryAnswer, given: AssistantMemory[]): void {
    const { productId } = ref
    if (!this.store.row(productId, messageId)) return
    const judged = judgement && summary.judgement ? { condition: summary.judgement.condition, ...judgement } : null
    this.store.settle(productId, messageId, { status: 'done', data: { summary: { ...summary, ...answer, judgement: judged }, terms, improvement } })
    this.store.taught(terms)
    if (card) this.store.addCard(productId, messageId, card)
    this.store.hideForgotten(productId, messageId, this.store.gone(productId, given))
    this.notify(ref, messageId, summary)
  }
}
