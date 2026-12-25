import { useEffect, useRef } from 'react'
import type { AnalysisStory } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { SELECTION_KEYS, selectionAfterKey, type SelectionKey } from '../../list-selection'
import { useListSelection } from '../../use-list-selection'
import { selectionAfterDismiss } from '../inbox/inbox-groups'
import type { AnswerLists } from './useAnswerLists'

/** The test id of the column with the stories: the keys below work only while the focus is in it. */
export const ANSWERS_LIST = 'research-answers-list'

/** True while the key goes to a field the owner is typing in: the arrow keys then belong to the caret. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
}

const hasModifier = (event: KeyboardEvent): boolean => event.metaKey || event.ctrlKey || event.altKey || event.shiftKey

/** True for a key that walks the stories: pressed alone, inside the list, and not used by something else already. */
function walksStories(event: KeyboardEvent): boolean {
  if (!SELECTION_KEYS.includes(event.key) || event.defaultPrevented || hasModifier(event) || isEditable(event.target)) return false
  return Boolean((event.target as HTMLElement | null)?.closest?.(`[data-testid="${ANSWERS_LIST}"]`))
}

function focusStory(id: Id): void {
  const rows = document.querySelectorAll<HTMLElement>(`[data-testid="${ANSWERS_LIST}"] [data-testid="research-answer-row"]`)
  for (const row of rows) if (row.dataset.evidenceId === id) row.querySelector<HTMLElement>('[data-testid="research-answer-select"]')?.focus()
}

/** Up, Down, Home and End walk the stories while the focus is in the list; the focus follows the chosen row so the next key continues. */
function useAnswerKeys(order: Id[], selectedId: Id | null, select: (id: Id) => void): void {
  const latest = useRef({ order, selectedId })
  latest.current = { order, selectedId }
  const focusRow = useRef<Id | null>(null)
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!walksStories(event)) return
      const next = selectionAfterKey(latest.current.order, latest.current.selectedId, event.key as SelectionKey)
      if (next === null) return
      event.preventDefault()
      focusRow.current = next
      select(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [select])
  useEffect(() => {
    if (focusRow.current === null || focusRow.current !== selectedId) return
    focusRow.current = null
    focusStory(selectedId)
  }, [selectedId])
}

/**
 * The story beside the list is a committed choice: it stays while its row is listed, and when the row leaves (excluded under a
 * filter) the row that took its place is chosen, never the first row of a list that re-sorted under an open editor.
 */
export function useAnswerSelection(lists: AnswerLists): { selected: AnalysisStory | null; select: (id: Id) => void } {
  const listed = [lists.replies, lists.found, lists.manual, lists.excluded].flatMap((list) => list.visible)
  const order = listed.map((story) => story.evidence.id)
  const [selectedId, select] = useListSelection(order, selectionAfterDismiss)
  useAnswerKeys(order, selectedId, select)
  return { selected: listed.find((story) => story.evidence.id === selectedId) ?? null, select }
}
