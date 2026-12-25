import type { KeyboardEvent, MouseEvent } from 'react'
import type { FrameMove, ReelVisual, VisitStep } from '../../../../../shared/reel'
import { VISIT_WINDOW } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button, SegmentedControl } from '../../../ui'
import { useDesk } from './desk'
import { Own } from './parts'
import { CannotTakeBack } from './RecordingTools'
import { ShotPicture } from './ReelFrame'
import { ReelSheet } from './ReelSheet'
import { hostOf, sceneList, scenesOfShot, shotsOf } from './reel-view'

const MOVES: { value: FrameMove; label: string }[] = [
  { value: 'in', label: 'Closer' },
  { value: 'out', label: 'Farther' },
  { value: 'left', label: 'To the left' },
  { value: 'right', label: 'To the right' },
  { value: 'up', label: 'Upwards' },
  { value: 'down', label: 'Downwards' }
]

/** How far an arrow key moves the point, in parts of the screenshot. */
const NUDGES: Record<string, readonly [x: number, y: number] | undefined> = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }

/** A place on the screenshot, in parts of it: never outside its edges. */
const inside = (part: number): number => Math.min(1, Math.max(0, part))

/** Which screenshot of the site is shown. */
export function ShotPicker({ chosen, onChoose, disabled, only }: { chosen: number | null; onChoose: (step: number) => void; disabled?: boolean; /** The steps that may be chosen; all of them without it. */ only?: readonly number[] }) {
  const { reel } = useDesk()
  const shots = shotsOf(reel.visit).filter((step) => !only || only.includes(step.n))
  return (
    <div className="field">
      <span className="field-label">
        <span>Screenshot from</span> <Own>{hostOf(reel.site.url)}</Own>
      </span>
      {shots.length === 0 && <span className="hint warn">There are no screenshots left. Capture the site again, or choose another source.</span>}
      <div className="reel-pick">
        {shots.map((step) => (
          <button key={step.n} type="button" className={step.n === chosen ? 'on' : ''} aria-pressed={step.n === chosen} aria-label={step.title} translate="no" disabled={disabled} onClick={() => onChoose(step.n)} data-testid={`reel-shot-${step.n}`}>
            <ShotPicture step={step} height={104} />
          </button>
        ))}
      </div>
    </div>
  )
}

/** How the frame moves over a screenshot, and the point of it the frame moves to. The screenshot itself never changes. */
export function ShotMove({ name, step, move, focus, disabled, onMove, onFocus }: { name: string; step: VisitStep | null; move: FrameMove; focus: { x: number; y: number }; disabled?: boolean; onMove: (move: FrameMove) => void; onFocus: (focus: { x: number; y: number }) => void }) {
  const { reel } = useDesk()
  const size = step?.shot ?? VISIT_WINDOW[reel.visit?.shape ?? '9:16']
  const point = (event: MouseEvent<HTMLButtonElement>): void => {
    // Pressed from the keyboard there is no place on the picture: the arrows below move the point then.
    if (event.detail === 0) return
    const box = event.currentTarget.getBoundingClientRect()
    onFocus({ x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) })
  }
  const nudge = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const by = NUDGES[event.key]
    if (!by) return
    event.preventDefault()
    onFocus({ x: inside(focus.x + by[0]), y: inside(focus.y + by[1]) })
  }
  return (
    <>
      <div className="field">
        <span className="field-label">Movement of the frame</span>
        <SegmentedControl label="Movement of the frame" name={`reel-move-${name}`} options={MOVES} value={move} onChange={onMove} disabled={disabled} testIdPrefix="reel-move-" />
      </div>
      {step && (
        <div className="field">
          <span className="field-label">What the frame moves to</span>
          <button
            type="button"
            className="reel-focus"
            disabled={disabled}
            aria-label="The point the frame moves to. The arrow keys move it."
            onClick={point}
            onKeyDown={nudge}
            data-testid="reel-focus"
          >
            <ShotPicture step={step} height={size.width > size.height ? 260 : 220} />
            <span className="reel-focus-dot" style={{ left: `${focus.x * 100}%`, top: `${focus.y * 100}%` }} aria-hidden="true" />
          </button>
          <span className="hint">Press the place on the screenshot that should be seen best.</span>
        </div>
      )}
    </>
  )
}

/** Before a screenshot is deleted: what it is used in, and that it is gone for good. */
export function DeleteShotSheet({ step, onClose }: { step: VisitStep; onClose: () => void }) {
  const { reel, act, busy } = useDesk()
  const users = scenesOfShot(reel, step.n)
  const remove = (): void => {
    void act(() => call('reels.shot.remove', { id: reel.id, step: step.n }))
    onClose()
  }
  return (
    <ReelSheet
      title="Delete the screenshot?"
      onClose={onClose}
      testId="reel-shot-sheet"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" disabled={busy} onClick={remove} data-testid="reel-shot-delete-yes">
            Delete
          </Button>
        </>
      }
    >
      <div className="reel-origin">
        <ShotPicture step={step} height={150} />
        <div>
          <b translate="no">{step.title}</b>
          <p className="muted">{users.length > 0 ? `Used in ${sceneList(users)}: other material will be needed there.` : 'Not used in the video.'}</p>
        </div>
      </div>
      <p>The file of the screenshot and the description of its step are deleted from this Mac. They cannot be brought back.</p>
      <CannotTakeBack />
    </ReelSheet>
  )
}

/** The step whose screenshot a visual shows; null when it was removed or was never chosen. */
export const stepOfVisual = (steps: readonly VisitStep[], visual: Pick<ReelVisual, 'shotStep'>): VisitStep | null => steps.find((step) => step.n === visual.shotStep && step.shot !== null && !step.shotRemoved) ?? null
