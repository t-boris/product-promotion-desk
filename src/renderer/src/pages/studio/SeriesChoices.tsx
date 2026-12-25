import type { StudioAngle } from '../../../../shared/studio'
import type { SeriesChannel, SeriesRhythm } from '../../../../shared/studio-series'
import { Badge, Field, Loading } from '../../ui'
import { PlatformName } from './PlatformName'
import { RHYTHM_OPTIONS } from './series-view'
import { ANGLE_FORMAT_LABEL } from './workbench-view'

// What a new series is made of, as the owner chooses it: the angles, the channels, how often and from which day.

export function AnglePicks({ labelId, angles, ticked, busy, onAngle }: { labelId: string; angles: readonly StudioAngle[]; ticked: readonly string[]; busy: boolean; onAngle: (angleId: string) => void }) {
  return (
    <div className="studio-series-group" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="field-label">
        Angles (2 to 10)
      </span>
      {angles.map((angle) => (
        <label key={angle.id} className="studio-series-pick">
          <input type="checkbox" checked={ticked.includes(angle.id)} onChange={() => onAngle(angle.id)} disabled={busy} data-testid={`series-angle-${angle.id}`} />
          <span data-no-i18n>{angle.title}</span>
          <Badge tone="info">{ANGLE_FORMAT_LABEL[angle.format]}</Badge>
        </label>
      ))}
    </div>
  )
}

interface ChannelPicksProps {
  labelId: string
  channels: readonly SeriesChannel[]
  ticked: readonly string[]
  knownPlatforms: readonly { platform: string; label: string }[]
  /** The channels are being read. */
  loading: boolean
  busy: boolean
  onChannel: (channelId: string) => void
}

export function ChannelPicks({ labelId, channels, ticked, knownPlatforms, loading, busy, onChannel }: ChannelPicksProps) {
  return (
    <div className="studio-series-group" role="group" aria-labelledby={labelId}>
      <span id={labelId} className="field-label">
        Channels
      </span>
      {loading && <Loading what="Reading the channels" />}
      {!loading && channels.length === 0 && (
        <p className="muted" data-testid="series-no-channels">
          This product has no channel that can take posts yet.
        </p>
      )}
      {channels.map((channel) => (
        <label key={channel.id} className="studio-series-pick">
          <input type="checkbox" checked={ticked.includes(channel.id)} onChange={() => onChannel(channel.id)} disabled={busy} data-testid={`series-channel-${channel.id}`} />
          <span data-no-i18n>{channel.name}</span>
          <PlatformName platform={channel.platform} knownPlatforms={knownPlatforms} className="muted small" />
          <span className="muted small" data-no-i18n>
            {channel.language}
          </span>
        </label>
      ))}
    </div>
  )
}

export function SeriesWhen({ rhythm, firstDay, busy, onRhythm, onFirstDay }: { rhythm: SeriesRhythm; firstDay: string; busy: boolean; onRhythm: (rhythm: SeriesRhythm) => void; onFirstDay: (day: string) => void }) {
  return (
    <div className="studio-series-when">
      <Field label="How often">
        <select className="input" value={rhythm} onChange={(e) => onRhythm(e.target.value as SeriesRhythm)} disabled={busy} data-testid="series-rhythm">
          {RHYTHM_OPTIONS.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="First day">
        <input className="input" type="date" value={firstDay} onChange={(e) => onFirstDay(e.target.value)} disabled={busy} data-testid="series-first-day" />
      </Field>
    </div>
  )
}
