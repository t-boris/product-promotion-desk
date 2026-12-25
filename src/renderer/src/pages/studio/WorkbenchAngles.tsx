import type { ReactNode } from 'react'
import type { StudioAngle, StudioTurn } from '../../../../shared/studio'
import { turnTexts } from '../../../../shared/studio-translate'
import { StudioTranslate } from './StudioTranslate'
import { EMPTY_THREAD, NO_KEPT, threadOf } from './workbench-view'

/** Draws the card of an angle; `aligned` when the cards stand side by side and share their rows. */
export type DrawAngle = (angle: StudioAngle, aligned?: boolean) => ReactNode

/** The conversation with the AI: who said what, with the cards of the angles an answer brought inline. */
export function Thread({ turns, card }: { turns: readonly StudioTurn[]; card: DrawAngle }) {
  return (
    <div className="studio-thread" data-testid="workbench-thread">
      {turns.length === 0 && (
        <p className="muted" data-testid="workbench-empty">
          {EMPTY_THREAD}
        </p>
      )}
      {threadOf(turns).map(({ turn, mine, askLabel }) => (
        <div key={turn.id} className={`studio-turn ${mine ? 'mine' : 'theirs'}`} data-testid={`turn-${turn.id}`} data-role={turn.role}>
          <div className="studio-turn-who muted small">{mine ? 'You' : 'AI'}</div>
          <div className="studio-turn-said">
            {askLabel && <span className="badge">{askLabel}</span>}
            {turn.text && <span data-no-i18n>{turn.text}</span>}
          </div>
          {/* What the AI said can be read in another language; the owner's own words need no translation for the owner. */}
          {!mine && <StudioTranslate kind="turn" id={turn.id} fields={turnTexts(turn)} />}
          {turn.angles.length > 0 && <div className="studio-turn-angles">{turn.angles.map((angle) => card(angle))}</div>}
        </div>
      ))}
    </div>
  )
}

/** The kept angles side by side. */
export function KeptAngles({ kept, card }: { kept: readonly StudioAngle[]; card: DrawAngle }) {
  return (
    <div className="studio-kept" data-testid="workbench-kept">
      {kept.length === 0 ? (
        <p className="muted" data-testid="workbench-no-kept">
          {NO_KEPT}
        </p>
      ) : (
        <div className="studio-kept-row" role="group" aria-label="Kept angles" tabIndex={0}>
          {kept.map((angle) => card(angle, true))}
        </div>
      )}
    </div>
  )
}
