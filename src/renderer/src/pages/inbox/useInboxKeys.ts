import { useEffect } from 'react'
import { isForList } from '../list-keys'
import { moveSelection } from './inbox-groups'
import type { InboxDecisions } from './useInboxDecisions'

const isMainKey = (event: KeyboardEvent): boolean => (event.metaKey || event.ctrlKey) && event.key === 'Enter'

/** One down or one up the list; null for every other key. */
function arrowStep(key: string): 1 | -1 | null {
  if (key === 'ArrowDown') return 1
  return key === 'ArrowUp' ? -1 : null
}

/** Cmd+Enter (Ctrl+Enter) presses the filled button of the action bar, when it can be pressed. */
function pressMainButton(event: KeyboardEvent): void {
  const primary = document.querySelector<HTMLButtonElement>('[data-testid="inbox-primary"]')
  if (!primary || primary.disabled) return
  event.preventDefault()
  primary.click()
}

/** The arrow keys walk the list and Cmd+Enter presses the filled button, while the Decide segment is shown (`active`). */
export function useInboxKeys(active: boolean, { latest, select }: Pick<InboxDecisions, 'latest' | 'select'>): void {
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      if (isMainKey(event)) {
        pressMainButton(event)
        return
      }
      const step = arrowStep(event.key)
      if (step === null) return
      // Only from the list, or with nothing focused: a focused button or link of the detail keeps its own keys.
      if (!isForList(event, '[data-testid="inbox-list"]')) return
      const next = moveSelection(latest.current.order, latest.current.selectedId, step)
      if (next === null) return
      event.preventDefault()
      select(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
