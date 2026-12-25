import { useId } from 'react'
import type { AngleStatus, StudioAngle } from '../../../../shared/studio'
import { angleTexts } from '../../../../shared/studio-translate'
import { clockOf } from '../../../../shared/transcripts'
import { Badge, Button } from '../../ui'
import { PlatformName } from './PlatformName'
import { ScoreMeters } from './ScoreMeters'
import { StudioTranslate } from './StudioTranslate'
import { ANGLE_FORMAT_LABEL, angleToggles, crossedFrom } from './workbench-view'

interface AngleCardProps {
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
}

/** One labelled line of the card. An empty one is left out, or, on a card of the aligned row, keeps its place with a dash. */
function AngleLine({ label, text, aligned, testId }: { label: string; text: string; aligned: boolean; testId: string }) {
  if (!text && !aligned) return null
  return (
    <p className="studio-angle-line" data-testid={testId}>
      <span className="muted small">{label}</span> {text ? <span data-no-i18n>{text}</span> : <span className="muted">—</span>}
    </p>
  )
}

/** What of the owner's material the angle is made of, each with its moment and why. */
function AngleUses({ angle }: { angle: StudioAngle }) {
  if (angle.uses.length === 0) return null
  return (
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
  )
}

/** For whom the post is, its format and platforms, what it uses, and the angles it was crossed from. */
function AngleAbout({ angle, aligned, knownPlatforms }: Pick<AngleCardProps, 'angle' | 'knownPlatforms'> & { aligned: boolean }) {
  const from = crossedFrom(angle)
  return (
    <div className="studio-angle-about">
      <AngleLine label="For whom" text={angle.audience} aligned={aligned} testId={`angle-audience-${angle.id}`} />
      <div className="studio-angle-tags">
        <Badge tone="info">{ANGLE_FORMAT_LABEL[angle.format]}</Badge>
        {angle.platforms.map((platform) => (
          <Badge key={platform}>
            <PlatformName platform={platform} knownPlatforms={knownPlatforms} />
          </Badge>
        ))}
      </div>
      <AngleUses angle={angle} />
      {from && (
        <p className="studio-angle-line muted small">
          <span>from:</span>{' '}
          <span className="studio-idea-note" data-no-i18n>
            {from}
          </span>
        </p>
      )}
    </div>
  )
}

/** How the angle suits each platform; the reason is shown when a platform is pointed at or focused. `cardId` starts the ids of the reasons. */
function AngleFit({ angle, cardId, knownPlatforms }: Pick<AngleCardProps, 'angle' | 'knownPlatforms'> & { cardId: string }) {
  if (angle.fit.length === 0) return null
  return (
    <ul className="studio-angle-fit" aria-label="Fit per platform" data-testid={`angle-fit-${angle.id}`}>
      {angle.fit.map((fit) => (
        <li key={fit.platform} tabIndex={0} className="studio-fit" aria-describedby={`${cardId}-fit-${fit.platform}`}>
          <span className="muted small">Fits</span> <PlatformName platform={fit.platform} knownPlatforms={knownPlatforms} /> <strong className="studio-fit-value">{fit.value}</strong>
          <span id={`${cardId}-fit-${fit.platform}`} role="tooltip" className="studio-meter-why" data-no-i18n>
            {fit.reason}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Keep, drop and use. A dropped angle cannot be used. */
function AngleActions({ angle, chosen, busy, onStatus, onChoose }: Pick<AngleCardProps, 'angle' | 'chosen' | 'busy' | 'onStatus' | 'onChoose'>) {
  const toggles = angleToggles(angle.status)
  return (
    <div className="studio-idea-actions">
      <Button aria-pressed={toggles.keep.pressed} variant={toggles.keep.pressed ? 'secondary' : 'ghost'} onClick={() => onStatus(toggles.keep.next)} disabled={busy} data-testid={`angle-keep-${angle.id}`}>
        {toggles.keep.label}
      </Button>
      <Button aria-pressed={toggles.drop.pressed} variant="quiet" onClick={() => onStatus(toggles.drop.next)} disabled={busy} data-testid={`angle-drop-${angle.id}`}>
        {toggles.drop.label}
      </Button>
      {angle.status !== 'dropped' && (
        <Button aria-pressed={chosen} onClick={() => onChoose(!chosen)} disabled={busy} data-testid={`angle-use-${angle.id}`}>
          {chosen ? 'Stop using it' : 'Use this angle'}
        </Button>
      )}
    </div>
  )
}

/**
 * One way to make the post, as the AI proposed it: its name, the hook (the first line the reader sees, quoted), how the post would go, for whom,
 * the format and the platforms, the four scores with their reasons, how it suits each platform, what could go wrong and what the owner must
 * provide. The owner keeps it or drops it (either press again takes it back), ticks it for a cross, and uses it for the post. "Translate" shows
 * its words in another language under the original. Nothing here writes or posts anything.
 *
 * `aligned` is the card in the row of kept angles: every section is there even when empty, so the same sections of neighbouring cards stand on
 * one line.
 */
export function AngleCard({ angle, chosen, selected, selectable, busy = false, aligned = false, knownPlatforms, onStatus, onSelect, onChoose }: AngleCardProps) {
  const id = useId()
  const dropped = angle.status === 'dropped'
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

      <AngleAbout angle={angle} aligned={aligned} knownPlatforms={knownPlatforms} />

      <div className="studio-angle-scores">
        <ScoreMeters scores={angle.scores} name="angle-score" id={angle.id} listTestId={`angle-scores-${angle.id}`} />
        <AngleFit angle={angle} cardId={id} knownPlatforms={knownPlatforms} />
      </div>

      <AngleLine label="Risks" text={angle.risks} aligned={aligned} testId={`angle-risks-${angle.id}`} />
      <AngleLine label="You need" text={angle.needs} aligned={aligned} testId={`angle-needs-${angle.id}`} />

      <StudioTranslate kind="angle" id={angle.id} fields={angleTexts(angle)} names={{ knownPlatforms, uses: angle.uses.map((use) => use.title) }} />

      <AngleActions angle={angle} chosen={chosen} busy={busy} onStatus={onStatus} onChoose={onChoose} />
    </article>
  )
}
