// Asking before something is done. The screens take these from ui.tsx.

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from './Button'
import type { IconName } from './icons'

interface ConfirmBarProps {
  question: ReactNode
  confirmLabel: string
  /** The confirming button's words while `onConfirm` runs. */
  busyLabel?: string
  cancelLabel?: string
  /** "Cancel" is a quiet button, like the quiet button this replaces. */
  quiet?: boolean
  /** `onConfirm` is running: both buttons are off, and Escape does not leave. */
  busy?: boolean
  /** The place this belongs to is working on something else: the confirming button is off, "Cancel" still leaves. */
  disabled?: boolean
  onConfirm: () => void
  onCancel: () => void
  confirmTestId?: string
  cancelTestId?: string
}

/**
 * The one way to ask before something that cannot be undone is removed (BUG-059, visual-system.md §7): the question, the confirming
 * button and "Cancel", in the place of the button that was pressed. No dialog and no system sheet, so the eye stays where the click
 * was. Focus starts on "Cancel", so a second Space or Enter never confirms by accident; Escape cancels.
 *
 * `ConfirmBar` is the three of them alone, for a place whose trigger is not a button (a menu entry). `ConfirmAction` is the button that
 * turns into it. The wrapper draws no box (`display: contents`), so the question and the buttons are items of the row the button was in.
 */
export function ConfirmBar({
  question,
  confirmLabel,
  busyLabel,
  cancelLabel = 'Cancel',
  quiet = false,
  busy = false,
  disabled = false,
  onConfirm,
  onCancel,
  confirmTestId,
  cancelTestId
}: ConfirmBarProps) {
  const askId = useId()
  return (
    <span
      className="confirm"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (!busy) onCancel()
      }}
    >
      <span id={askId} className="hint strong confirm-ask">
        {question}
      </span>
      <span className="confirm-buttons">
        <Button variant="danger" onClick={onConfirm} disabled={busy || disabled} aria-describedby={askId} data-testid={confirmTestId}>
          {busy && busyLabel ? busyLabel : confirmLabel}
        </Button>
        <Button variant={quiet ? 'quiet' : 'ghost'} autoFocus onClick={onCancel} disabled={busy} aria-describedby={askId} data-testid={cancelTestId}>
          {cancelLabel}
        </Button>
      </span>
    </span>
  )
}

/** The question of a button that asks first: whether it is asked, whether its answer is being carried out, and the focus after it (`box` holds the button). */
function useQuestion(onConfirm: () => unknown) {
  const [asking, setAsking] = useState(false)
  const [working, setWorking] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const refocus = useRef(false)
  useEffect(() => {
    if (asking || !refocus.current) return
    refocus.current = false
    box.current?.querySelector('button')?.focus()
  }, [asking])

  function cancel(): void {
    refocus.current = true
    setAsking(false)
  }

  async function confirm(): Promise<void> {
    setWorking(true)
    try {
      await onConfirm()
    } finally {
      // Whatever the result, the question closes and the trigger takes focus back (if it is still on the screen): the confirming button that
      // had it is gone.
      refocus.current = true
      setWorking(false)
      setAsking(false)
    }
  }

  return { asking, working, box, ask: () => setAsking(true), confirm, cancel }
}

interface ConfirmActionProps {
  /** The button that is pressed first. */
  label: string
  icon?: IconName
  question: ReactNode
  confirmLabel: string
  busyLabel?: string
  cancelLabel?: string
  onConfirm: () => unknown
  variant?: 'secondary' | 'ghost' | 'danger' | 'quiet'
  className?: string
  disabled?: boolean
  title?: string
  testId?: string
  confirmTestId?: string
  cancelTestId?: string
}

/**
 * A button that asks first. `onConfirm` reports its own failure (`useAction` does), so the question closes when it has settled, whatever
 * the result, and the owner reads the refusal where the screen shows errors. After "Cancel" or Escape, focus returns to the button.
 */
export function ConfirmAction({
  label,
  icon,
  question,
  confirmLabel,
  busyLabel,
  cancelLabel,
  onConfirm,
  variant = 'danger',
  className = '',
  disabled,
  title,
  testId,
  confirmTestId,
  cancelTestId
}: ConfirmActionProps) {
  const { asking, working, box, ask, confirm, cancel } = useQuestion(onConfirm)

  if (!asking) {
    return (
      <span className="confirm" ref={box}>
        <Button variant={variant} icon={icon} className={className} disabled={disabled} title={title} onClick={ask} data-testid={testId}>
          {label}
        </Button>
      </span>
    )
  }
  return (
    <ConfirmBar
      question={question}
      confirmLabel={confirmLabel}
      busyLabel={busyLabel}
      cancelLabel={cancelLabel}
      quiet={variant === 'quiet'}
      busy={working}
      disabled={disabled}
      onConfirm={() => void confirm()}
      onCancel={cancel}
      confirmTestId={confirmTestId}
      cancelTestId={cancelTestId}
    />
  )
}
