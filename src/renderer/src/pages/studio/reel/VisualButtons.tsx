import type { ReelVisual } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { isUnwatched, markOf, visitSteps } from './reel-view'
import { stepOfVisual } from './ShotTools'

interface Ways {
  visual: ReelVisual
  /** Opens the change of the visual on its card. */
  onEdit: () => void
  /** Asks before the screenshot is deleted. */
  onDelete: () => void
  /** Opens the choice of the sources. */
  onSources: () => void
  /** Opens the cut of the whole recording. */
  onCut: () => void
}

const CHANGE_LABEL: Record<ReelVisual['source'], string> = { ai: 'Change', own: 'Change', screenshot: 'Another screenshot', recording: 'Another part' }

function ChangeButton({ visual, onEdit, onSources }: Pick<Ways, 'visual' | 'onEdit' | 'onSources'>) {
  const { busy } = useDesk()
  return (
    <Button disabled={busy} onClick={visual.source === 'screenshot' ? onSources : onEdit} data-testid="reel-visual-change">
      {CHANGE_LABEL[visual.source]}
    </Button>
  )
}

/** The way to get rid of what is on the visual, which depends on where it comes from. */
function OtherWay({ visual, onDelete, onSources, onCut }: Omit<Ways, 'onEdit'>) {
  const { reel } = useDesk()
  if (visual.source === 'screenshot') {
    if (!stepOfVisual(visitSteps(reel), visual)) return null
    return (
      <Button variant="quiet" onClick={onDelete}>
        Delete…
      </Button>
    )
  }
  if (visual.source === 'recording') {
    return (
      <Button variant="quiet" onClick={onCut}>
        Cut out…
      </Button>
    )
  }
  return (
    <Button variant="quiet" onClick={onSources}>
      Use my picture…
    </Button>
  )
}

/** What can be done with a visual in its state. */
export function VisualButtons(ways: Ways) {
  const { visual, onSources } = ways
  const { reel, act, busy } = useDesk()
  const mark = markOf(visual)
  const approve = (approved: boolean) => void act(() => call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved }))
  return (
    <div className="row">
      {mark === 'approved' && (
        <>
          <Button variant="quiet" disabled={busy} onClick={() => approve(false)}>
            Take the approval back
          </Button>
          <ChangeButton {...ways} />
        </>
      )}
      {mark === 'waits' && (
        <>
          <Button variant="secondary" disabled={busy || isUnwatched(reel, visual)} onClick={() => approve(true)} data-testid="reel-approve-visual">
            Approve
          </Button>
          <ChangeButton {...ways} />
          <OtherWay {...ways} />
        </>
      )}
      {mark === 'removed' && (
        <Button variant="secondary" onClick={onSources}>
          Choose other material
        </Button>
      )}
      {mark === 'empty' && <Button onClick={onSources}>Choose the source</Button>}
      {mark === 'failed' && (
        <>
          <Button disabled={busy} onClick={() => void act(() => call('reels.visuals.redraw', { id: reel.id, visualId: visual.id, remark: '' }))}>
            Try again
          </Button>
          <Button onClick={onSources}>Use my picture…</Button>
        </>
      )}
    </div>
  )
}
