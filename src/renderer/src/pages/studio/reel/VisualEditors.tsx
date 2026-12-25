import type { Reel, ReelVisual } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { ClipEditor, type Span } from './RecordingTools'
import { sceneNumbers, sceneOfVisual } from './reel-view'

/** The part of the recording a visual shows, as it is saved; a visual without one takes the length of its scene. */
export const savedPart = (reel: Reel, visual: ReelVisual): Span => ({ from: visual.from ?? 0, to: visual.to ?? sceneOfVisual(reel, visual)?.seconds ?? 0 })

/** Another part of the recording for a visual. */
export function PartEditor({ visual, span, onSpan, onClose }: { visual: ReelVisual; /** The part chosen now; null until the owner moved something. */ span: Span | null; onSpan: (span: Span) => void; onClose: () => void }) {
  const { reel, act, busy } = useDesk()
  const current = span ?? savedPart(reel, visual)
  const take = (): void => void act(() => call('reels.visuals.update', { id: reel.id, visualId: visual.id, ...current })).then((done) => done && onClose())
  return (
    <>
      <ClipEditor scene={sceneNumbers(reel, visual.sceneIds)[0]} seconds={sceneOfVisual(reel, visual)?.seconds ?? 0} span={current} onChange={onSpan} disabled={busy} />
      <p className="hint">A new part needs your approval again.</p>
      <div className="row">
        <Button variant="primary" disabled={busy || span === null} onClick={take}>
          Take this part
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  )
}

/** What to change in a drawn picture, said to the AI. */
export function RemarkEditor({ visual, remark, onRemark, onClose }: { visual: ReelVisual; remark: string; onRemark: (remark: string) => void; onClose: () => void }) {
  const { reel, act, busy } = useDesk()
  const redraw = async (): Promise<void> => {
    if (!(await act(() => call('reels.visuals.redraw', { id: reel.id, visualId: visual.id, remark: remark.trim() })))) return
    onRemark('')
    onClose()
  }
  return (
    <>
      <label className="field">
        <span className="field-label">What to change</span>
        <textarea className="input" value={remark} onChange={(event) => onRemark(event.target.value)} data-testid="reel-visual-remark" />
        <span className="hint">Only this visual changes.</span>
      </label>
      <div className="row">
        <Button
          variant="primary"
          icon="sparkles"
          disabled={busy || remark.trim() === ''}
          onClick={() => void redraw()}
          data-testid="reel-redraw"
        >
          Change with AI
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  )
}
