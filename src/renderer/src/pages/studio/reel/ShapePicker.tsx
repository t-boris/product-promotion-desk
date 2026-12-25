import { useState } from 'react'
import { REEL_SHAPES, REEL_SIZE, type ReelShape } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { SegmentedControl } from '../../../ui'
import { useDesk } from './desk'
import { SHAPE_NAME, hasSiteMaterial, isNarrow, madeShape, siteOnly } from './reel-view'
import { ShapeChangeSheet } from './ShapeChangeSheet'

/** A small outline of a shape beside its name. */
function ShapeMark({ shape }: { shape: ReelShape }) {
  const size = REEL_SIZE[shape]
  const scale = 12 / Math.max(size.width, size.height)
  return <i className="reel-shape-mark" style={{ width: Math.round(size.width * scale), height: Math.round(size.height * scale) }} aria-hidden="true" />
}

/** What the chosen shape means for the site: how its window opens, or what is cropped of what was captured. */
function ShapeHint({ captured, visiting, onShow }: { /** The shape the site was captured in; null when there is nothing of the site. */ captured: ReelShape | null; visiting: boolean; /** Shows what stays in the frame. */ onShow: (shape: ReelShape) => void }) {
  const { shape } = useDesk().reel
  if (shape === null) {
    return (
      <span className="hint bad" role="alert">
        {visiting ? 'Choose the shape: the browser window opens in it.' : 'Choose the shape: the visuals and the video are made in it.'}
      </span>
    )
  }
  if (captured === shape) return <span className="hint">The site was captured in this shape. If you change it, you will see what stays in the frame.</span>
  if (captured) {
    return (
      <span className="hint warn">
        <span>{`The site was captured in ${captured} and will be cropped.`}</span>{' '}
        <button type="button" className="reel-link" onClick={() => onShow(shape)}>
          Show what stays
        </button>
      </span>
    )
  }
  if (!visiting) return <span className="hint">The visuals and the video are made in this shape from the start.</span>
  return (
    <span className="hint">
      <span>{`The browser window opens in ${shape}.`}</span> {isNarrow(shape) && <span>In a narrow window the site may show its mobile version.</span>} <span>You can change the shape later too.</span>
    </span>
  )
}

/** The service makes only the tall and the wide shape: its scenes are cropped for the others. */
function MadeCropHint() {
  const { reel } = useDesk()
  const { shape } = reel
  if (shape === null || madeShape(shape) === shape || siteOnly(reel)) return null
  return <span className="hint warn">{`The service does not make ${shape} videos directly: the edges of the animated scenes will be cropped. You will see what stays in the frame before you approve the visuals.`}</span>
}

/**
 * The shape of the video. Before a visit it is also the shape of the browser window; once the site was captured, another shape is asked about first,
 * with what stays in the frame shown.
 */
export function ShapePicker({ visiting = false, disabled = false }: { /** The site is about to be visited: the window opens in this shape. */ visiting?: boolean; disabled?: boolean }) {
  const { reel, act, busy } = useDesk()
  /** The shape the sheet asks about, or shows what stays in when it is already chosen. */
  const [asked, setAsked] = useState<ReelShape | null>(null)
  const captured = hasSiteMaterial(reel) ? (reel.visit?.shape ?? null) : null
  const choose = (shape: ReelShape): void => {
    if (captured && shape !== captured) setAsked(shape)
    else void act(() => call('reels.shape', { id: reel.id, shape }))
  }
  return (
    <div className="field">
      <span className="field-label">Shape of the video</span>
      <SegmentedControl
        label="Shape of the video"
        name={`reel-shape-${reel.id}`}
        options={REEL_SHAPES.map((value) => ({
          value,
          label: (
            <>
              <ShapeMark shape={value} />
              <span>{SHAPE_NAME[value]}</span>
              <span>{value}</span>
            </>
          )
        }))}
        value={reel.shape ?? ('' as ReelShape)}
        onChange={choose}
        disabled={disabled || busy}
        testIdPrefix="reel-shape-"
      />
      <ShapeHint captured={captured} visiting={visiting} onShow={setAsked} />
      <MadeCropHint />
      {asked && <ShapeChangeSheet shape={asked} onClose={() => setAsked(null)} />}
    </div>
  )
}
