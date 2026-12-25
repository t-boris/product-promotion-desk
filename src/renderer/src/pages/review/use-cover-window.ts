import { useEffect, useRef, type RefObject } from 'react'
import { nextFocus } from '../../pictures/picture-viewer'

/** Tab moves the focus among the controls of the window and never out of it, as in the picture viewer. */
function moveFocusInside(root: HTMLElement | null, back: boolean): void {
  const places = [...(root?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])') ?? [])]
  const next = nextFocus(places.length, places.indexOf(document.activeElement as HTMLElement), back)
  if (next >= 0) places[next].focus()
}

/**
 * The keyboard of the window where a cover is chosen: it takes the focus once, when it opens; Escape closes it, whatever `onClose` is at that moment;
 * Tab stays inside it. `openNow` says whether the window is still open, for work that ends after it was closed.
 */
export function useCoverWindow(onClose: () => void): { root: RefObject<HTMLDivElement | null>; openNow: RefObject<boolean> } {
  const root = useRef<HTMLDivElement | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  const openNow = useRef(true)
  useEffect(() => {
    openNow.current = true
    root.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') close.current()
      else moveFocusInside(root.current, event.shiftKey)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      openNow.current = false
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])
  return { root, openNow }
}
