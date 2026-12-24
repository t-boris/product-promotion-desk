// The marketing assistant (marketing-assistant, REQ-001..REQ-006): one conversation per product, one leading proposal, a study card the owner
// turns into a study, the message after a search, and what the assistant remembers. It only reads and proposes: every creation is a press.
import type { PreferredPlace } from './search-places'
import type { Id, IsoTime } from './types'

/** The order in which a product is thought through. `describe` comes before all of them: the product has no description yet. */
export const ASSISTANT_STEPS = ['describe', 'who', 'pain', 'proof', 'offer', 'where', 'measure'] as const
export type AssistantStep = (typeof ASSISTANT_STEPS)[number]

/** The screens a step can be carried out on: the address after `#/`, its name in the menu, and what the AI is told it is for. */
export const ASSISTANT_SCREENS = [
  { id: 'research', label: 'Research', purpose: 'studies of buyers: a question, a search for public stories, customer answers, conclusions' },
  { id: 'outreach', label: 'Work with companies', purpose: 'testing an offer with companies by letters: a criterion, who to write to, letters the owner sends, answers, trials and orders' },
  { id: 'setup/sources', label: 'Setup', purpose: 'the product description, website and documents' },
  { id: 'setup/passport', label: 'Passport', purpose: 'approved statements about the product: benefits, proof, limits' },
  { id: 'setup/positioning', label: 'Positioning', purpose: 'who the product is for and what is offered to them' },
  { id: 'setup/strategy', label: 'Strategy', purpose: 'the promotion strategy' },
  { id: 'setup/goal', label: 'Goal', purpose: 'the goal and the numbers that show success' },
  { id: 'channels', label: 'Channels', purpose: 'the places where the product speaks' },
  { id: 'accounts', label: 'Accounts', purpose: 'the accounts that publish' },
  { id: 'studio', label: 'Studio', purpose: 'ideas for posts' },
  { id: 'posts', label: 'Posts', purpose: 'writing, scheduling and reviewing posts' },
  { id: 'feed', label: 'Feed', purpose: 'reading and answering conversations in the channels' },
  { id: 'people', label: 'People', purpose: 'people met in the channels' },
  { id: 'overview', label: 'Overview', purpose: 'the results of posts and channels' }
] as const
export type AssistantScreen = (typeof ASSISTANT_SCREENS)[number]['id']
/** Where a step is done: a screen of the application, or `none` when it has no screen for it. */
export type AssistantWhere = AssistantScreen | 'none'

export interface AssistantProposal {
  step: AssistantStep
  title: string
  reason: string
  question: string
  picks: string[]
  where: AssistantWhere
}

/** A study as the conversation prepared it. Nothing exists until the owner presses a button of the card. */
export interface StudyCard {
  question: string
  assumptions: string[]
  preferred: PreferredPlace[]
  excluded: string[]
  condition: string
  audience: string
  geography: string
  language: string
  period: string
  phrases: string[]
}
export const CARD_LIMITS = { assumptions: 8, requests: 80 } as const

export interface AssistantCard {
  id: Id
  /** `replaced`: a newer version of the card exists. `created`: the study exists, or existed (`studyId` is null once it was deleted). */
  state: 'open' | 'replaced' | 'created'
  studyId: Id | null
  card: StudyCard
}

/** How a search ended. `read`: with new stories; `empty`: without; `partial`: one of its sources gave nothing because it did not work. */
export type SearchEnd = 'read' | 'empty' | 'partial' | 'stopped' | 'limit' | 'failed' | 'closed'
export type SummaryNext = 'customers' | 'more' | 'decision' | 'study' | 'outside'
/** Something said about the stories, with the stories it rests on. */
export interface SummaryPoint {
  text: string
  stories: Id[]
}
export interface SearchSummary {
  studyId: Id
  question: string
  end: SearchEnd
  /** Counted by the program when the search ended, by the rules of the Research screen. */
  added: number
  stories: number
  customers: number
  assumptions: { statement: string; state: string; support: number; counter: number }[]
  learned: SummaryPoint[]
  early: SummaryPoint[]
  /** The condition as saved in the study when the search ended; null when it was empty. */
  judgement: (SummaryPoint & { condition: string; value: 'met' | 'not_met' | 'too_early' }) | null
  recommendation: string
  reason: string
  next: SummaryNext
  where: AssistantWhere
  /** What the search said of a step that failed or left something out. */
  detail: string | null
}

/** What the owner knows of a term (DEC-013): explained once, remembered at a check or by the owner's word, or due for a full lesson again. */
export type TermState = 'explained' | 'remembered' | 'repeat'

/** A marketing term in a message: a whole lesson, a short reminder, or, once remembered, its name with the definition behind a press. */
export interface TaughtTerm {
  term: string
  definition: string
  /** What it is, why it matters and how it applies to this product; empty outside a lesson. */
  lesson: string
  remembered: boolean
}

/** A term the owner has been taught, in any of their products. */
export interface AssistantTerm {
  key: string
  term: string
  definition: string
  state: TermState
  explainedAt: IsoTime
  /** When a check gave this state; null when a lesson or the owner's own choice did. */
  checkedAt: IsoTime | null
  /** The term came up again since its lesson or its last check, so a check may ask for it now. */
  due: boolean
}
/** The words of a text without case and punctuation: how a term is told from another. */
export const termKey = (text: string): string => text.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** What Promotion Desk itself lacks or does wrong for a step of the owner (REQ-008). It becomes a file on a press and goes nowhere by itself. */
export interface AssistantImprovement {
  kind: 'missing' | 'broken'
  title: string
  /** The screen it is about; null when no screen fits. */
  where: AssistantWhere | null
  problem: string
  why: string
  proposal: string
  check: string[]
  /** Who noticed it: the owner said so, or the assistant concluded it from what the application can do. */
  basis: 'owner' | 'assistant'
}

export interface AssistantMessage {
  id: Id
  role: 'owner' | 'assistant'
  kind: 'text' | 'first' | 'summary'
  body: string
  status: 'done' | 'waiting' | 'failed'
  error: string | null
  /** Written by the program, not by the AI: one of its fixed sentences. */
  program: boolean
  /** The owner had the assistant forget what is here: shown, and never given to the AI again. */
  forgotten: boolean
  createdAt: IsoTime
  question: string
  picks: string[]
  where: AssistantWhere | null
  proposal: AssistantProposal | null
  /** The proposal was put aside with "Not now". */
  setAside: boolean
  summary: SearchSummary | null
  terms: TaughtTerm[]
  /** The question of this message is a knowledge check of this term. */
  check: { term: string; skipped: boolean } | null
  /** What the owner's answer to a check showed. */
  checked: { term: string; remembered: boolean } | null
  card: AssistantCard | null
  improvement: AssistantImprovement | null
}

export interface AssistantMemory {
  id: Id
  text: string
  createdAt: IsoTime
  /** Set once the owner changed the words. */
  changedAt: IsoTime | null
  /** The messages it was taken from. */
  sources: Id[]
}
export const ASSISTANT_LIMITS = { message: 4000, memory: 400 } as const

export interface AssistantView {
  productId: Id
  /** `none`: nothing is prepared and nothing will be by itself today. `nothing`: the AI had nothing more to propose. */
  proposalState: 'ready' | 'waiting' | 'failed' | 'nothing' | 'none'
  proposal: AssistantMessage | null
  proposalError: string | null
  messages: AssistantMessage[]
  memory: AssistantMemory[]
  /** The same for every product. */
  terms: AssistantTerm[]
  /** Something new is in the conversation that the owner has not had open. */
  unseen: boolean
}

/** What the owner has open while they write. */
export interface AssistantPlace {
  screen: string
  studyId: Id | null
}
