import { useState } from 'react'
import { Button, MenuItem, usePopover } from '../../ui'
import { Icon } from '../../icons'
import { localInputValue, pickedTime, scheduleChoices } from './reply-composer'

interface ScheduleMenuProps {
  label: string
  disabled?: boolean
  onPick: (at: string) => void
  variant?: 'secondary' | 'quiet'
  testId: string
}

/** The field for any other time, with the reason a time cannot be taken. */
function TimePicker({ value, onValue, now, onTake, testId }: { value: string; onValue: (value: string) => void; now: Date; onTake: (at: string) => void; testId: string }) {
  const picked = pickedTime(value, now)
  return (
    <div className="reply-schedule-pick" data-testid={`${testId}-picker`}>
      <input
        className="input"
        type="datetime-local"
        value={value}
        min={localInputValue(now)}
        aria-label="The time to send at"
        onChange={(e) => onValue(e.target.value)}
        data-testid={`${testId}-input`}
      />
      {value !== '' && !picked.ok && <span className="muted small">{picked.message}</span>}
      <Button variant="primary" disabled={!picked.ok} onClick={() => picked.ok && onTake(picked.at)} data-testid={`${testId}-go`}>
        Schedule
      </Button>
    </div>
  )
}

/** The open menu: the ready times and "Pick a time…". It is made anew at every opening, so its times are those of that moment and nothing typed before is left. */
function ScheduleOptions({ onTake, testId }: { onTake: (at: string) => void; testId: string }) {
  const [now] = useState(() => new Date())
  const [picking, setPicking] = useState(false)
  const [value, setValue] = useState('')
  return (
    <div className="menu-pop reply-schedule-pop" role="menu" data-testid={`${testId}-menu`}>
      {scheduleChoices(now).map((choice) => (
        <MenuItem key={choice.id} onClick={() => onTake(choice.at)} data-testid={`${testId}-${choice.id}`}>
          {choice.label}
        </MenuItem>
      ))}
      {!picking ? (
        <MenuItem onClick={() => setPicking(true)} data-testid={`${testId}-pick`}>
          Pick a time…
        </MenuItem>
      ) : (
        <TimePicker value={value} onValue={setValue} now={now} onTake={onTake} testId={testId} />
      )}
    </div>
  )
}

/**
 * "Schedule ▾" of the reply window: three times the owner can take with one press (in an hour, this evening, tomorrow morning) and "Pick a time…" for any
 * other. A press on a time calls `onPick` with it and closes the menu; nothing is decided here beyond that. The times are worked out when the menu opens,
 * so "this evening" is never offered after seven.
 */
export function ScheduleMenu({ label, disabled, onPick, variant = 'secondary', testId }: ScheduleMenuProps) {
  const { open, setOpen, box } = usePopover()
  const take = (at: string): void => {
    setOpen(false)
    onPick(at)
  }
  return (
    <div className="menu" ref={box}>
      <Button variant={variant} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} disabled={disabled} data-testid={testId}>
        {label}
        <Icon name="chevronDown" small />
      </Button>
      {open && <ScheduleOptions onTake={take} testId={testId} />}
    </div>
  )
}
