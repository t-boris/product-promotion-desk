import { useEffect } from 'react'
import { isForList } from '../list-keys'
import { moveSelection } from './inbox-groups'
import type { InboxDecisions } from './useInboxDecisions'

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
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        pressMainButton(event)
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      // Only from the list, or with nothing focused: a focused button or link of the detail keeps its own keys.
      if (!isForList(event, '[data-testid="inbox-list"]')) return
      const next = moveSelection(latest.current.order, latest.current.selectedId, event.key === 'ArrowDown' ? 1 : -1)
      if (next === null) return
      event.preventDefault()
      select(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
