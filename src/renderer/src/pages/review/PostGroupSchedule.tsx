import type { PostVersion } from '../../../../shared/types'
import { channelHref } from '../../route'
import { Button, Field } from '../../ui'
import {
  BUSY_WORD,
  groupScheduleHint,
  groupScheduleReason,
  missingSlotChannels,
  scheduleAllBlocker,
  scheduleAllLabel,
  spreadBlocker,
  spreadPartialNote,
  spreadSlotsLabel,
  type GroupState
} from './post-group'
import type { GroupSteps } from './use-group-steps'

/** The times of a group's approved versions: one time for all of them, or the next free time of each channel; and why a button is off. */
export function PostGroupSchedule({ versions, state, steps, scheduleAt, onScheduleAt }: { versions: readonly PostVersion[]; state: GroupState; steps: GroupSteps; scheduleAt: string; onScheduleAt: (at: string) => void }) {
  const scheduleBlock = scheduleAllBlocker(versions, state, scheduleAt)
  const spreadBlock = spreadBlocker(versions, state)
  const reason = groupScheduleReason(scheduleBlock, spreadBlock)
  return (
    <div className="schedule group-schedule" data-testid="group-schedule">
      <Field label="Schedule approved versions" hint={groupScheduleHint(versions)}>
        <div className="schedule-row">
          <input className="input schedule-input" type="datetime-local" value={scheduleAt} onChange={(e) => onScheduleAt(e.target.value)} disabled={state.working} data-testid="group-schedule-input" />
          <Button variant="secondary" onClick={() => void steps.scheduleAll(scheduleAt)} disabled={state.working || scheduleBlock !== null} data-testid="group-schedule-all">
            {steps.running === 'schedule' ? BUSY_WORD.schedule : scheduleAllLabel(versions)}
          </Button>
          <Button variant="secondary" onClick={() => void steps.spreadSlots()} disabled={state.working || spreadBlock !== null} data-testid="group-spread-slots">
            {steps.running === 'spread' ? BUSY_WORD.spread : spreadSlotsLabel(versions)}
          </Button>
        </div>
      </Field>
      {reason && (
        <div className="muted small" data-testid="group-schedule-reason">
          {reason}
        </div>
      )}
      <MissingSlots versions={versions} />
    </div>
  )
}

/** The channels that have no posting times yet, each with the way to add them. */
function MissingSlots({ versions }: { versions: readonly PostVersion[] }) {
  const missing = missingSlotChannels(versions)
  const partialNote = spreadPartialNote(versions)
  if (missing.length === 0) return null
  return (
    <div className="muted small group-missing-slots" data-testid="group-missing-slots">
      {partialNote && <span>{partialNote} </span>}
      {missing.map((channel, index) => (
        <span key={channel.channelId}>
          {index > 0 ? ' · ' : ''}
          <a href={channelHref(channel.channelId, 'settings')}>Add posting times for {channel.label}</a>
        </span>
      ))}
    </div>
  )
}
