import { useEffect, useId, useRef, type ReactNode } from 'react'
import { nextFocus } from '../../../pictures/picture-viewer'

/** A sheet over the page: a question the owner answers before anything goes on. Escape and a press beside it close it, and Tab stays inside. */
export function ReelSheet({ title, wide = false, actions, onClose, testId, children }: { title: string; wide?: boolean; actions: ReactNode; onClose: () => void; testId?: string; children: ReactNode }) {
  const id = useId()
  const root = useRef<HTMLDivElement | null>(null)
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.focus()
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close.current()
      } else if (event.key === 'Tab') {
        const places = [...(root.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled])') ?? [])]
        const next = nextFocus(places.length, places.indexOf(document.activeElement as HTMLElement), event.shiftKey)
        event.preventDefault()
        event.stopPropagation()
        if (next >= 0) places[next].focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      before?.focus()
    }
  }, [])
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal reel-sheet${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`} tabIndex={-1} ref={root} data-testid={testId}>
        <h2 id={`${id}-title`}>{title}</h2>
        {children}
        <div className="row modal-actions">{actions}</div>
      </div>
    </div>
  )
}
