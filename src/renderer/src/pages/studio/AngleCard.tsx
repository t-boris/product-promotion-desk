import { useId } from 'react'
import type { AngleStatus, StudioAngle } from '../../../../shared/studio'
import { angleTexts } from '../../../../shared/studio-translate'
import { clockOf } from '../../../../shared/transcripts'
import { Badge, Button } from '../../ui'
import { ScoreMeters } from './ScoreMeters'
import { StudioTranslate } from './StudioTranslate'
import { platformName } from './studio-view'
import { ANGLE_FORMAT_LABEL, angleToggles, crossedFrom } from './workbench-view'

/**
 * One way to make the post, as the AI proposed it: its name, the hook (the first line the reader sees, quoted), how the post would go, for whom,
 * the format and the platforms, the four scores with their reasons, how it suits each platform, what could go wrong and what the owner must
 * provide. The owner keeps it or drops it (either press again takes it back), ticks it for a cross, and uses it for the post. "Translate" shows
 * its words in another language under the original. Nothing here writes or posts anything.
 *
 * `aligned` is the card in the row of kept angles: every section is there even when empty, so the same sections of neighbouring cards stand on
 * one line.
 */
export function AngleCard({
  angle,
  chosen,
  selected,
  selectable,
  busy = false,
  aligned = false,
  knownPlatforms,
  onStatus,
  onSelect,
  onChoose
}: {
  angle: StudioAngle
  /** It is the angle the post is made from. */
  chosen: boolean
  selected: boolean
  /** Its tick box can be pressed (three angles at most go into one cross). */
  selectable: boolean
  busy?: boolean
  aligned?: boolean
  knownPlatforms: readonly { platform: string; label: string }[]
  onStatus: (status: AngleStatus) => void
  onSelect: () => void
  /** Use this angle for the post, or stop using it (`false`). */
  onChoose: (use: boolean) => void
}) {
  const id = useId()
  const toggles = angleToggles(angle.status)
  const dropped = angle.status === 'dropped'
  const from = crossedFrom(angle)
  const named = (platform: string): boolean => knownPlatforms.some((known) => known.platform === platform)
  const line = (label: string, text: string, testId: string) =>
    text || aligned ? (
      <p className="studio-angle-line" data-testid={`${testId}-${angle.id}`}>
        <span className="muted small">{label}</span> {text ? <span data-no-i18n>{text}</span> : <span className="muted">—</span>}
      </p>
    ) : null
  return (
    <article
      className={`card studio-angle${aligned ? ' aligned' : ''}${dropped ? ' dropped' : ''}${chosen ? ' chosen' : ''}${selected ? ' selected' : ''}`}
      aria-labelledby={`${id}-title`}
      data-testid={`angle-${angle.id}`}
      data-status={angle.status}
    >
      <div className="studio-angle-head">
        {!dropped && <input type="checkbox" checked={selected} disabled={!selectable || busy} onChange={onSelect} aria-label="Select for crossing" aria-describedby={`${id}-title`} data-testid={`angle-select-${angle.id}`} />}
        <h4 id={`${id}-title`} className="studio-angle-title" data-no-i18n>
          {angle.title}
        </h4>
        {chosen && <Badge tone="good">Chosen</Badge>}
      </div>

      <blockquote className="studio-angle-hook" data-no-i18n data-testid={`angle-hook-${angle.id}`}>
        {`“${angle.hook}”`}
      </blockquote>

      <p className="studio-angle-sketch" data-no-i18n>
        {angle.sketch}
      </p>

      <div className="studio-angle-about">
        {line('For whom', angle.audience, 'angle-audience')}
        <div className="studio-angle-tags">
          <Badge tone="info">{ANGLE_FORMAT_LABEL[angle.format]}</Badge>
          {angle.platforms.map((platform) => (
            <Badge key={platform}>
              <span data-no-i18n={named(platform) ? undefined : true}>{platformName(platform, knownPlatforms)}</span>
            </Badge>
          ))}
        </div>
        {angle.uses.length > 0 && (
          <ul className="studio-angle-uses" aria-label="What of your material it uses" data-testid={`angle-uses-${angle.id}`}>
            {angle.uses.map((use) => (
              <li key={`${use.materialId}:${use.atMs}`} className="studio-angle-line muted small">
                <span>Uses:</span> <span data-no-i18n={use.title === 'a note' ? undefined : true}>{use.title}</span>
                {use.atMs !== null && (
                  <>
                    {' '}
                    <span>at</span> <span data-no-i18n>{clockOf(use.atMs)}</span>
                  </>
                )}
                {use.why && (
                  <>
                    {' — '}
                    <span data-no-i18n>{use.why}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {from && (
          <p className="studio-angle-line muted small">
            <span>from:</span>{' '}
            <span className="studio-idea-note" data-no-i18n>
              {from}
            </span>
          </p>
        )}
      </div>

      <div className="studio-angle-scores">
        <ScoreMeters scores={angle.scores} name="angle-score" id={angle.id} listTestId={`angle-scores-${angle.id}`} />
        {angle.fit.length > 0 && (
          <ul className="studio-angle-fit" aria-label="Fit per platform" data-testid={`angle-fit-${angle.id}`}>
            {angle.fit.map((fit) => (
              <li key={fit.platform} tabIndex={0} className="studio-fit" aria-describedby={`${id}-fit-${fit.platform}`}>
                <span className="muted small">Fits</span> <span data-no-i18n={named(fit.platform) ? undefined : true}>{platformName(fit.platform, knownPlatforms)}</span> <strong className="studio-fit-value">{fit.value}</strong>
                <span id={`${id}-fit-${fit.platform}`} role="tooltip" className="studio-meter-why" data-no-i18n>
                  {fit.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {line('Risks', angle.risks, 'angle-risks')}
      {line('You need', angle.needs, 'angle-needs')}

      <StudioTranslate kind="angle" id={angle.id} fields={angleTexts(angle)} names={{ knownPlatforms, uses: angle.uses.map((use) => use.title) }} />

      <div className="studio-idea-actions">
        <Button aria-pressed={toggles.keep.pressed} variant={toggles.keep.pressed ? 'secondary' : 'ghost'} onClick={() => onStatus(toggles.keep.next)} disabled={busy} data-testid={`angle-keep-${angle.id}`}>
          {toggles.keep.label}
        </Button>
        <Button aria-pressed={toggles.drop.pressed} variant="quiet" onClick={() => onStatus(toggles.drop.next)} disabled={busy} data-testid={`angle-drop-${angle.id}`}>
          {toggles.drop.label}
        </Button>
        {!dropped && (
          <Button aria-pressed={chosen} onClick={() => onChoose(!chosen)} disabled={busy} data-testid={`angle-use-${angle.id}`}>
            {chosen ? 'Stop using it' : 'Use this angle'}
          </Button>
        )}
      </div>
    </article>
  )
}
