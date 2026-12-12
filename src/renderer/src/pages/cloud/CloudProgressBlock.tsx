import type { CloudProgress } from '../../../../shared/cloud'
import { progressOf } from './cloud-view'

/** A save to the cloud or a download of the work: how much of how much, a bar, the percent, and a line under it when the screen has one. */
export function CloudProgressBlock({ progress, note }: { progress: CloudProgress; note?: string }) {
  const { line, percent } = progressOf(progress)
  return (
    <div className="cloud-progress" data-testid="cloud-progress" data-kind={progress.kind}>
      <div className="cloud-progress-line">
        <span role="status" data-testid="cloud-progress-line">
          {line}
        </span>
        <span className="muted" data-testid="cloud-progress-percent">
          {`${percent}%`}
        </span>
      </div>
      <div
        className="progress"
        role="progressbar"
        aria-label={progress.kind === 'save' ? 'Uploading your work' : 'Downloading your work'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="progress-bar" style={{ width: `${percent}%` }} />
      </div>
      {note && <p className="hint">{note}</p>}
    </div>
  )
}
