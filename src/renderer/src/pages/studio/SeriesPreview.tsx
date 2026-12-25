import type { StudioAngle } from '../../../../shared/studio'
import { SERIES_PROBLEM_WORDS, seriesRowKey, type SeriesChannel, type SeriesRow, type SeriesRowProblem } from '../../../../shared/studio-series'
import { Badge, Button } from '../../ui'
import { fromLocalInput, toLocalInput } from './series-view'
import { ANGLE_FORMAT_LABEL } from './workbench-view'

/** What can be done with a row, by its key (`seriesRowKey`). */
interface RowActions {
  busy: boolean
  onRowTime: (key: string, at: string) => void
  onRowRemove: (key: string) => void
}

interface PreviewRowProps extends RowActions {
  /** The id of the panel: the id of the words about the problem starts with it. */
  panelId: string
  row: SeriesRow
  problem: SeriesRowProblem | null
  angle: StudioAngle | undefined
  channel: SeriesChannel | undefined
}

/** One post that would be made: its time (which can be changed), its channel, its angle and what is wrong with it. */
function PreviewRow({ panelId, row, problem, angle, channel, busy, onRowTime, onRowRemove }: PreviewRowProps) {
  const key = seriesRowKey(row)
  const problemId = `${panelId}-${key}-problem`
  return (
    <li className={`studio-series-row${problem ? ' wrong' : ''}`} data-testid={`series-row-${key}`}>
      <input
        className="input studio-series-time"
        type="datetime-local"
        value={toLocalInput(row.at)}
        onChange={(e) => onRowTime(key, fromLocalInput(e.target.value))}
        disabled={busy}
        aria-label="Date and time"
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? problemId : undefined}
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
        <span id={problemId} className="studio-series-problem" role="alert" data-testid={`series-row-problem-${key}`}>
          {SERIES_PROBLEM_WORDS[problem]}
        </span>
      )}
    </li>
  )
}

interface SeriesPreviewProps extends RowActions {
  /** The id of the panel: the ids of the rows start with it. */
  panelId: string
  rows: readonly SeriesRow[]
  /** What stops each row, in the rows' order. */
  problems: readonly (SeriesRowProblem | null)[]
  angles: readonly StudioAngle[]
  channels: readonly SeriesChannel[]
}

/** What will be made: one row for each post, or how to get rows. */
export function SeriesPreview({ panelId, rows, problems, angles, channels, busy, onRowTime, onRowRemove }: SeriesPreviewProps) {
  return (
    <div className="studio-series-preview" data-testid="series-preview">
      <span className="field-label">What will be made</span>
      {rows.length === 0 ? (
        <p className="muted" data-testid="series-no-rows">
          Tick angles and channels to see the posts and their dates.
        </p>
      ) : (
        <ol className="studio-series-rows">
          {rows.map((row, index) => (
            <PreviewRow
              key={seriesRowKey(row)}
              panelId={panelId}
              row={row}
              problem={problems[index] ?? null}
              angle={angles.find((known) => known.id === row.angleId)}
              channel={channels.find((known) => known.id === row.channelId)}
              busy={busy}
              onRowTime={onRowTime}
              onRowRemove={onRowRemove}
            />
          ))}
        </ol>
      )}
    </div>
  )
}
