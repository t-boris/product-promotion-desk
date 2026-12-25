import { useId } from 'react'
import type { StudioAngle, StudioSessionDetail } from '../../../../shared/studio'
import type { SeriesChannel, SeriesRhythm, SeriesRow, SeriesRowProblem } from '../../../../shared/studio-series'
import type { Blocked } from '../../assist/block'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Hint } from '../../ui'
import { scheduleHint } from '../review/schedule-words'
import { AnglePicks, ChannelPicks, SeriesWhen } from './SeriesChoices'
import { SeriesPreview } from './SeriesPreview'
import { SERIES_DRAFTS_NOTE, makeLabel, makeOffReason } from './series-view'
import { useSeriesPlan } from './useSeriesPlan'

interface SeriesPanelViewProps {
  /** The angles a series can be made of. */
  angles: readonly StudioAngle[]
  angleIds: readonly string[]
  channels: readonly SeriesChannel[]
  channelIds: readonly string[]
  rhythm: SeriesRhythm
  firstDay: string
  rows: readonly SeriesRow[]
  /** What stops each row, in the rows' order. */
  problems: readonly (SeriesRowProblem | null)[]
  knownPlatforms: readonly { platform: string; label: string }[]
  /** The channels are being read. */
  loading?: boolean
  /** The series is being kept. */
  busy?: boolean
  blocked?: Blocked | null
  error?: string | null
  onAngle: (angleId: string) => void
  onChannel: (channelId: string) => void
  onRhythm: (rhythm: SeriesRhythm) => void
  onFirstDay: (day: string) => void
  onRowTime: (key: string, at: string) => void
  onRowRemove: (key: string) => void
  onMake: () => void
  onCancel: () => void
}

interface SeriesActionsProps {
  rowCount: number
  /** Why the drafts cannot be made yet, or null. */
  off: string | null
  busy: boolean
  blocked: Blocked | null
  onMake: () => void
  onCancel: () => void
}

/** "Make N drafts" and Cancel. Why the drafts cannot be made is said once there are rows to make them of. */
function SeriesActions({ rowCount, off, busy, blocked, onMake, onCancel }: SeriesActionsProps) {
  return (
    <div className="studio-series-actions">
      <Button variant="primary" icon="sparkles" onClick={onMake} disabled={busy || blocked !== null || off !== null || rowCount === 0} data-testid="series-make">
        {busy ? 'Starting…' : makeLabel(rowCount)}
      </Button>
      <Button onClick={onCancel} disabled={busy} data-testid="series-cancel">
        Cancel
      </Button>
      {off && rowCount > 0 && (
        <span className="muted small" role="status" data-testid="series-off">
          {off}
        </span>
      )}
    </div>
  )
}

/**
 * The panel of a new series as it is drawn: which angles, which channels, how often and from which day, and under them the preview: one row for
 * each post that would be made, with its time, its channel and its angle. A row's time can be changed and a row can be removed; nothing is made
 * until "Make N drafts" is pressed, and what is made then are drafts. It holds nothing: the container below keeps the choices.
 */
export function SeriesPanelView({
  angles,
  angleIds,
  channels,
  channelIds,
  rhythm,
  firstDay,
  rows,
  problems,
  knownPlatforms,
  loading = false,
  busy = false,
  blocked = null,
  error = null,
  onAngle,
  onChannel,
  onRhythm,
  onFirstDay,
  onRowTime,
  onRowRemove,
  onMake,
  onCancel
}: SeriesPanelViewProps) {
  const id = useId()
  const off = makeOffReason({ angleCount: angleIds.length, channelCount: channelIds.length, rows, problems })
  return (
    <section className="card studio-series" aria-labelledby={`${id}-title`} data-testid="series-panel">
      <h3 id={`${id}-title`}>Plan a series</h3>
      <p className="hint">Several posts from this session, laid on dates. The AI writes each one for its channel; you read, change and approve them in Posts.</p>

      <AnglePicks labelId={`${id}-angles`} angles={angles} ticked={angleIds} busy={busy} onAngle={onAngle} />
      <ChannelPicks labelId={`${id}-channels`} channels={channels} ticked={channelIds} knownPlatforms={knownPlatforms} loading={loading} busy={busy} onChannel={onChannel} />
      <SeriesWhen rhythm={rhythm} firstDay={firstDay} busy={busy} onRhythm={onRhythm} onFirstDay={onFirstDay} />
      <SeriesPreview panelId={id} rows={rows} problems={problems} angles={angles} channels={channels} busy={busy} onRowTime={onRowTime} onRowRemove={onRowRemove} />

      <Hint data-testid="series-note">
        <span>{SERIES_DRAFTS_NOTE}</span> <span>{scheduleHint(false)}</span>
      </Hint>
      {blocked && (
        <Hint tone="warn" data-testid="series-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      <ErrorNote error={error} />
      <SeriesActions rowCount={rows.length} off={off} busy={busy} blocked={blocked} onMake={onMake} onCancel={onCancel} />
    </section>
  )
}

/**
 * The panel of a new series for a session: it reads the channels, lays the posts on dates as the choices change, and on "Make N drafts" hands
 * the rows to the core, which writes the drafts one after another (their progress is the list of series under the panel).
 */
export function SeriesPanel({
  session,
  knownPlatforms,
  blocked,
  onMade,
  onCancel
}: {
  session: StudioSessionDetail
  knownPlatforms: readonly { platform: string; label: string }[]
  blocked: Blocked | null
  onMade: () => void
  onCancel: () => void
}) {
  const plan = useSeriesPlan(session)
  const [make, making] = useAction(async () => {
    await call('studio.series.make', { sessionId: session.id, rhythm: plan.rhythm, firstDay: plan.firstDay, rows: plan.rows })
    onMade()
  })

  return (
    <SeriesPanelView
      angles={plan.angles}
      angleIds={plan.angleIds}
      channels={plan.channels}
      channelIds={plan.channelIds}
      rhythm={plan.rhythm}
      firstDay={plan.firstDay}
      rows={plan.rows}
      problems={plan.problems}
      knownPlatforms={knownPlatforms}
      loading={plan.loading}
      busy={making.busy}
      blocked={blocked}
      error={plan.error ?? making.error}
      onAngle={plan.toggleAngle}
      onChannel={plan.toggleChannel}
      onRhythm={plan.changeRhythm}
      onFirstDay={plan.changeFirstDay}
      onRowTime={plan.setRowTime}
      onRowRemove={plan.removeRow}
      onMake={() => void make()}
      onCancel={onCancel}
    />
  )
}
