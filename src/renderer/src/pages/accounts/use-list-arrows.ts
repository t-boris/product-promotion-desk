import { useEffect, useRef } from 'react'
import { moveSelection } from '../inbox/inbox-groups'

/** True while the key goes to a field the owner is typing in: the arrow keys then belong to the caret. */
function isEditable(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element !== null && (element.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(element.tagName))
}

/** The step an arrow key asks for; null for any other key, a key with a modifier, or one something else has already used. */
function arrowStep(event: KeyboardEvent): 1 | -1 | null {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return null
  if (event.key === 'ArrowDown') return 1
  return event.key === 'ArrowUp' ? -1 : null
}

/** The arrow keys walk the list while it is on the screen (`listing`); a focused field, button or link of the detail keeps its own keys. */
export function useListArrows(listing: boolean, order: readonly string[], selectedKey: string | null, onMove: (key: string) => void): void {
  const latest = useRef({ order, selectedKey })
  latest.current = { order, selectedKey }
  useEffect(() => {
    if (!listing) return
    const onKey = (event: KeyboardEvent): void => {
      const step = arrowStep(event)
      if (step === null || isEditable(event.target)) return
      const target = event.target as HTMLElement
      if (target !== document.body && !target.closest('[data-testid="account-list"]')) return
      const next = moveSelection(latest.current.order, latest.current.selectedKey, step)
      if (next === null) return
      event.preventDefault()
      onMove(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [listing])
}
