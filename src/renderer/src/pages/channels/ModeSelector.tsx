import type { Channel, ChannelMode } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Card, ErrorNote } from '../../ui'
import { MODE_OPTIONS, modeBlockedReason } from './model'
import { ownPostsWhatItDoes } from './own-posts'

/** How far the app goes in this channel: one of four modes, as selectable rows of one group (the chosen one is tinted). */
export function ModeSelector({ channel }: { channel: Channel }) {
  const [setMode, state] = useAction((mode: ChannelMode) => call('channels.setMode', { channelId: channel.id, mode }))

  // A channel the app does not read through a connector has no replies, so there is no mode to choose, though the AI may watch it in the browser: one line says what it does (DEC-034, DEC-042).
  if (!channel.reads) {
    return (
      <Card title="What the app does here">
        <p className="muted" data-testid="own-posts-line">
          {ownPostsWhatItDoes(channel)}
        </p>
      </Card>
    )
  }

  return (
    <Card title="What the app does here">
      <div className="mode-options" role="radiogroup" aria-label="Channel mode">
        {MODE_OPTIONS.map((option) => (
          <ModeOption key={option.id} channel={channel} option={option} busy={state.busy} onChoose={() => void setMode(option.id)} />
        ))}
      </div>
      <ErrorNote error={state.error} />
    </Card>
  )
}

/** One mode as a row. The chosen one stays pressable even when it could not be chosen now; a blocked one says why. */
function ModeOption({ channel, option, busy, onChoose }: { channel: Channel; option: (typeof MODE_OPTIONS)[number]; busy: boolean; onChoose: () => void }) {
  const blocked = modeBlockedReason(channel, option.id)
  const selected = channel.mode === option.id
  return (
    <label className={`mode-option ${selected ? 'selected' : ''} ${blocked ? 'blocked' : ''}`} data-testid={`mode-${option.id}`}>
      <input type="radio" name={`mode-${channel.id}`} checked={selected} disabled={busy || (blocked !== null && !selected)} onChange={onChoose} />
      <span>
        <strong>{option.label}</strong>
        <span className="muted small mode-summary">{option.summary}</span>
        {blocked && !selected && <span className="small mode-blocked">Not available: {blocked}</span>}
      </span>
    </label>
  )
}
