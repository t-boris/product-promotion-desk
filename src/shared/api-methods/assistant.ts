import type { AssistantPlace, AssistantView, TermState } from '../assistant'
import type { Id } from '../types'

/** The marketing assistant. */
export interface AssistantMethods {
  /** The marketing assistant. `view` only reads; `open` may start the one request a day without a press (DEC-003); the rest are presses. */
  'assistant.view': [{ productId: Id }, AssistantView]
  'assistant.open': [{ productId: Id }, AssistantView]
  'assistant.propose': [{ productId: Id }, AssistantView]
  'assistant.notNow': [{ productId: Id; proposalId: Id }, AssistantView]
  'assistant.send': [{ productId: Id; text: string; place: AssistantPlace }, AssistantView]
  'assistant.retry': [{ productId: Id; messageId: Id }, AssistantView]
  'assistant.stop': [{ productId: Id }, AssistantView]
  'assistant.seen': [{ productId: Id }, AssistantView]
  'assistant.card.create': [{ productId: Id; cardId: Id; start: boolean }, { studyId: Id }]
  /** Saves the proposal of a message to improve Promotion Desk as a Markdown file where the owner chooses; null when they chose nothing. */
  'assistant.improvement.save': [{ productId: Id; messageId: Id }, { path: string | null }]
  'assistant.memory.save': [{ productId: Id; id: Id; text: string }, AssistantView]
  'assistant.memory.forget': [{ productId: Id; id: Id }, AssistantView]
  /** The owner corrects what the assistant thinks they know; `null` takes the term off the list. */
  'assistant.term': [{ productId: Id; key: string; state: TermState | null }, AssistantView]
  /** Passes over a knowledge check: nothing changes in what the owner knows. */
  'assistant.skipCheck': [{ productId: Id; messageId: Id }, AssistantView]
}
