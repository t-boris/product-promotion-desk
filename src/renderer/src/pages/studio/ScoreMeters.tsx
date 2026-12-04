import { useId } from 'react'
import type { IdeaScores } from '../../../../shared/studio'
import { metersOf } from './studio-view'

/**
 * The four scores the AI gives an idea or an angle, as small labelled meters. The one line of why behind each is shown while the meter is pointed
 * at or focused (each is reachable with Tab). Clickbait is a warning when it is high and is never drawn as good. Nothing for what nothing judged.
 */
export function ScoreMeters({ scores, name, id, listTestId }: { scores: IdeaScores | null; /** The start of each meter's test id: `<name>-<score>-<id>`. */ name: string; id: string; listTestId: string }) {
  const own = useId()
  const meters = metersOf(scores)
  if (meters.length === 0) return null
  return (
    <ul className="studio-meters" aria-label="Scores" data-testid={listTestId}>
      {meters.map((meter) => (
        <li key={meter.key} className={`studio-meter tone-${meter.tone}`} tabIndex={0} aria-describedby={meter.reason ? `${own}-${meter.key}` : undefined} data-testid={`${name}-${meter.key}-${id}`}>
          <span className="studio-meter-label">{meter.label}</span>
          <span className="studio-meter-track" aria-hidden="true">
            <span className="studio-meter-fill" style={{ width: `${meter.percent}%` }} />
          </span>
          <span className="studio-meter-value">{meter.value}</span>
          {meter.warning && <span className="studio-meter-warning">{meter.warning}</span>}
          {meter.reason && (
            <span id={`${own}-${meter.key}`} role="tooltip" className="studio-meter-why" data-no-i18n>
              {meter.reason}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}
