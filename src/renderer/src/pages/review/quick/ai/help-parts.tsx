import type { KeyboardEvent, ReactNode } from 'react'
import type { Blocked } from '../../../../assist/block'
import { Hint } from '../../../../ui'
import { angleLine } from './caption-logic'

/** Why a help cannot be asked now: the AI is not ready for the product (with the link that fixes it), or the post itself gives it nothing to work on. */
export interface HelpStop {
  blocked: Blocked | null
  reason: string | null
}

export const isStopped = (stop: HelpStop): boolean => stop.blocked !== null || stop.reason !== null

/** The id of the note that says why the button is off, for its `aria-describedby`. `name` is what the note of the reason is called (`StopNote`). */
export function stopNoteId(id: string, stop: HelpStop, name = 'where'): string | undefined {
  if (stop.blocked) return `${id}-blocked`
  return stop.reason ? `${id}-${name}` : undefined
}

/** Says why the button is off: one reason at a time, the AI's own first. */
export function StopNote({ id, stop, testId, name = 'where' }: { id: string; stop: HelpStop; testId: string; name?: string }) {
  const { blocked, reason } = stop
  if (blocked) {
    return (
      <Hint tone="warn" id={`${id}-blocked`} data-testid={`${testId}-blocked`}>
        {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
      </Hint>
    )
  }
  if (!reason) return null
  return (
    <Hint id={`${id}-${name}`} data-testid={`${testId}-${name}`}>
      {reason}
    </Hint>
  )
}

/** Which angle steers the help, so the owner sees what the AI was told. */
export function AngleNote({ angle, testId }: { angle: string; testId: string }) {
  const steer = angleLine(angle)
  if (!steer) return null
  return (
    <span className="hint" data-testid={testId}>
      {steer}
    </span>
  )
}

/** A line about what the help is doing or did, said to a screen reader too. */
export function StatusLine({ testId, children }: { testId: string; children: ReactNode }) {
  return (
    <p className="hint" role="status" data-testid={testId}>
      {children}
    </p>
  )
}

/** Enter in a one-line field does what its button does. */
export const onEnter = (act: () => void) => (event: KeyboardEvent): void => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  act()
}
