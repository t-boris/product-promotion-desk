import { useId, useState } from 'react'
import type { StudioAngle, StudioMaterial, StudioSessionDetail } from '../../../../shared/studio'
import {
  SERIES_PROBLEM_WORDS,
  SERIES_RHYTHM_DEFAULT,
  needsMedia,
  planSeries,
  seriesAttachments,
  seriesRowKey,
  seriesRowProblems,
  sessionFiles,
  tomorrowOf,
  usedFiles,
  type SeriesChannel,
  type SeriesRhythm,
  type SeriesRow,
  type SeriesRowProblem
} from '../../../../shared/studio-series'
import type { Blocked } from '../../assist/block'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, ErrorNote, Field, Hint, Loading } from '../../ui'
import { scheduleHint } from '../review/schedule-words'
import { RHYTHM_OPTIONS, SERIES_DRAFTS_NOTE, defaultAngleIds, defaultChannelIds, fromLocalInput, makeLabel, makeOffReason, previewRows, seriesAngles, toLocalInput } from './series-view'
import { platformName } from './studio-view'
import { ANGLE_FORMAT_LABEL } from './workbench-view'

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
}: {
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
}) {
  const id = useId()
  const off = makeOffReason({ angleCount: angleIds.length, channelCount: channelIds.length, rows, problems })
  return (
    <section className="card studio-series" aria-labelledby={`${id}-title`} data-testid="series-panel">
      <h3 id={`${id}-title`}>Plan a series</h3>
      <p className="hint">Several posts from this session, laid on dates. The AI writes each one for its channel; you read, change and approve them in Posts.</p>

      <div className="studio-series-group" role="group" aria-labelledby={`${id}-angles`}>
        <span id={`${id}-angles`} className="field-label">
          Angles (2 to 10)
        </span>
        {angles.map((angle) => (
          <label key={angle.id} className="studio-series-pick">
            <input type="checkbox" checked={angleIds.includes(angle.id)} onChange={() => onAngle(angle.id)} disabled={busy} data-testid={`series-angle-${angle.id}`} />
            <span data-no-i18n>{angle.title}</span>
            <Badge tone="info">{ANGLE_FORMAT_LABEL[angle.format]}</Badge>
          </label>
        ))}
      </div>

      <div className="studio-series-group" role="group" aria-labelledby={`${id}-channels`}>
        <span id={`${id}-channels`} className="field-label">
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
            <input type="checkbox" checked={channelIds.includes(channel.id)} onChange={() => onChannel(channel.id)} disabled={busy} data-testid={`series-channel-${channel.id}`} />
            <span data-no-i18n>{channel.name}</span>
            <span className="muted small" data-no-i18n={knownPlatforms.some((known) => known.platform === channel.platform) ? undefined : true}>
              {platformName(channel.platform, knownPlatforms)}
            </span>
            <span className="muted small" data-no-i18n>
              {channel.language}
            </span>
          </label>
        ))}
      </div>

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

      <div className="studio-series-preview" data-testid="series-preview">
        <span className="field-label">What will be made</span>
        {rows.length === 0 ? (
          <p className="muted" data-testid="series-no-rows">
            Tick angles and channels to see the posts and their dates.
          </p>
        ) : (
          <ol className="studio-series-rows">
            {rows.map((row, index) => {
              const key = seriesRowKey(row)
              const angle = angles.find((known) => known.id === row.angleId)
              const channel = channels.find((known) => known.id === row.channelId)
              const problem = problems[index] ?? null
              return (
                <li key={key} className={`studio-series-row${problem ? ' wrong' : ''}`} data-testid={`series-row-${key}`}>
                  <input
                    className="input studio-series-time"
                    type="datetime-local"
                    value={toLocalInput(row.at)}
                    onChange={(e) => onRowTime(key, fromLocalInput(e.target.value))}
                    disabled={busy}
                    aria-label="Date and time"
                    aria-invalid={problem ? true : undefined}
                    aria-describedby={problem ? `${id}-${key}-problem` : undefined}
                    data-testid={`series-row-time-${key}`}
                  />
                  <span className="studio-series-cell" data-no-i18n>
                    {channel?.name ?? ''}
                  </span>
                  <span className="studio-series-cell studio-series-angle" data-no-i18n>
                    {angle?.title ?? ''}
                  </span>
                  {angle && <Badge>{ANGLE_FORMAT_LABEL[angle.format]}</Badge>}
                  <Button variant="quiet" onClick={() => onRowRemove(key)} disabled={busy} data-testid={`series-row-remove-${key}`}>
                    Remove
                  </Button>
                  {problem && (
                    <span id={`${id}-${key}-problem`} className="studio-series-problem" role="alert" data-testid={`series-row-problem-${key}`}>
                      {SERIES_PROBLEM_WORDS[problem]}
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
        )}
      </div>

      <Hint data-testid="series-note">
        <span>{SERIES_DRAFTS_NOTE}</span> <span>{scheduleHint(false)}</span>
      </Hint>
      {blocked && (
        <Hint tone="warn" data-testid="series-blocked">
          {blocked.text} <a href={blocked.fix.href}>{blocked.fix.label}</a>
        </Hint>
      )}
      <ErrorNote error={error} />
      <div className="studio-series-actions">
        <Button variant="primary" icon="sparkles" onClick={onMake} disabled={busy || blocked !== null || off !== null || rows.length === 0} data-testid="series-make">
          {busy ? 'Starting…' : makeLabel(rows.length)}
        </Button>
        <Button onClick={onCancel} disabled={busy} data-testid="series-cancel">
          Cancel
        </Button>
        {off && rows.length > 0 && (
          <span className="muted small" role="status" data-testid="series-off">
            {off}
          </span>
        )}
      </div>
    </section>
  )
}

const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((known) => known !== id) : [...ids, id])

/**
 * The panel of a new series for a session: it reads the channels, lays the posts on dates as the choices change, and on "Make N drafts" hands
 * the rows to the core, which writes the drafts one after another (their progress is the list of series under the panel).
 */
export function SeriesPanel({
  session,
  materials,
  knownPlatforms,
  blocked,
  onMade,
  onCancel
}: {
  session: StudioSessionDetail
  materials: readonly StudioMaterial[]
  knownPlatforms: readonly { platform: string; label: string }[]
  blocked: Blocked | null
  onMade: () => void
  onCancel: () => void
}) {
  const options = useQuery('studio.series.options', { sessionId: session.id }, [])
  const angles = seriesAngles(session)
  const channels = options.data?.channels ?? []
  const [angleIds, setAngleIds] = useState(() => defaultAngleIds(session))
  // Until the owner ticks a channel, the ticked ones are those the ticked angles name.
  const [ownChannelIds, setChannelIds] = useState<string[] | null>(null)
  const [rhythm, setRhythm] = useState<SeriesRhythm>(SERIES_RHYTHM_DEFAULT)
  const [firstDay, setFirstDay] = useState(() => tomorrowOf(new Date()))
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [removed, setRemoved] = useState<string[]>([])

  const live = angleIds.filter((angleId) => angles.some((angle) => angle.id === angleId))
  const ticked = angles.filter((angle) => live.includes(angle.id))
  const channelIds = (ownChannelIds ?? defaultChannelIds(channels, ticked)).filter((channelId) => channels.some((channel) => channel.id === channelId))
  const now = new Date()
  // The angles go out in the order the session shows them, whatever order they were ticked in.
  const plan = planSeries({ angleIds: ticked.map((angle) => angle.id), channels: channels.filter((channel) => channelIds.includes(channel.id)), rhythm, firstDay, now })
  const rows = previewRows(plan, edits, removed)
  const files = sessionFiles(materials)
  const lacksMedia = (row: SeriesRow): boolean => {
    const platform = channels.find((channel) => channel.id === row.channelId)?.platform ?? ''
    return needsMedia(platform) && seriesAttachments(platform, usedFiles(angles.find((angle) => angle.id === row.angleId)?.uses ?? [], materials), files).length === 0
  }
  const problems = seriesRowProblems(rows, channels, now, lacksMedia)

  // A change of what is planned lays the posts anew: the times set by hand and the removed rows were about the plan before it.
  const replan = (): void => {
    setEdits({})
    setRemoved([])
  }
  const [make, making] = useAction(async () => {
    await call('studio.series.make', { sessionId: session.id, rhythm, firstDay, rows })
    onMade()
  })

  return (
    <SeriesPanelView
      angles={angles}
      angleIds={live}
      channels={channels}
      channelIds={channelIds}
      rhythm={rhythm}
      firstDay={firstDay}
      rows={rows}
      problems={problems}
      knownPlatforms={knownPlatforms}
      loading={options.loading}
      busy={making.busy}
      blocked={blocked}
      error={options.error ?? making.error}
      onAngle={(angleId) => {
        setAngleIds(toggled(live, angleId))
        replan()
      }}
      onChannel={(channelId) => {
        setChannelIds(toggled(channelIds, channelId))
        replan()
      }}
      onRhythm={(next) => {
        setRhythm(next)
        replan()
      }}
      onFirstDay={(day) => {
        setFirstDay(day)
        replan()
      }}
      onRowTime={(key, at) => setEdits((known) => ({ ...known, [key]: at }))}
      onRowRemove={(key) => setRemoved((known) => [...known, key])}
      onMake={() => void make()}
      onCancel={onCancel}
    />
  )
}
