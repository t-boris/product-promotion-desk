import { useState } from 'react'
import type { ReelVisual } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { useDesk } from './desk'
import { MadeFrom } from './OwnPicture'
import { Own } from './parts'
import { ClipEditor, type Span } from './RecordingTools'
import { FrameWords, ReelFrame, ShotPicture, VisualPicture } from './ReelFrame'
import { RecordingPlayer } from './ReelPlayer'
import { hostOf, isSiteVisual, kindOf, madeOf, markOf, recordingOf, sceneList, sceneNumbers, scenesOf, type VisualMark } from './reel-view'
import { DeleteShotSheet, stepOfVisual } from './ShotTools'
import { REEL_SIZE } from '../../../../../shared/reel'

const PICTURE_HEIGHT = 210

export function MarkBadge({ mark }: { mark: VisualMark }) {
  switch (mark) {
    case 'approved':
      return <Badge tone="good">Approved</Badge>
    case 'waits':
      return <Badge tone="warn">Waits for you</Badge>
    case 'drawing':
      return <Badge tone="info">Being made</Badge>
    case 'failed':
      return <Badge tone="bad">Failed</Badge>
    case 'removed':
      return <Badge tone="warn">Deleted</Badge>
    case 'queued':
      return <Badge>In the queue</Badge>
    default:
      return <Badge>Not made yet</Badge>
  }
}

/** What a visual looks like: the drawn picture, the screenshot, the part of the recording, or why there is none. */
export function VisualLook({ visual, height, span }: { visual: ReelVisual; height: number; span?: Span }) {
  const { reel } = useDesk()
  const mark = markOf(visual)
  const size = REEL_SIZE[reel.shape ?? '9:16']
  const step = stepOfVisual(reel.visit?.steps ?? [], visual)
  if (mark === 'removed') {
    return (
      <ReelFrame size={size} height={height}>
        <FrameWords>{visual.source === 'recording' ? 'The recording was deleted' : 'The screenshot was deleted'}</FrameWords>
      </ReelFrame>
    )
  }
  if (visual.source === 'recording' && recordingOf(reel)) return <RecordingPlayer from={span?.from ?? visual.from ?? 0} to={span?.to ?? visual.to ?? undefined} height={height} />
  if (visual.source === 'screenshot' && step) return <ShotPicture step={step} height={height} shape={reel.shape} way={visual} />
  if (mark === 'approved' || mark === 'waits') return <VisualPicture visual={visual} height={height} />
  return (
    <ReelFrame size={size} height={height}>
      <FrameWords>
        {mark === 'drawing' && <span className="ai-ring" aria-hidden="true" />}
        <span>{mark === 'drawing' ? 'Being drawn…' : mark === 'queued' ? 'Waiting' : 'No picture'}</span>
      </FrameWords>
    </ReelFrame>
  )
}

/** One visual of the video: the owner approves it, changes it, or takes another source. */
export function VisualCard({ visual, onSources, onCut }: { visual: ReelVisual; /** Opens the choice of the sources. */ onSources: () => void; /** Opens the cut of the whole recording. */ onCut: () => void }) {
  const { reel, act, busy } = useDesk()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [remark, setRemark] = useState('')
  const [span, setSpan] = useState<Span | null>(null)
  const mark = markOf(visual)
  const numbers = sceneNumbers(reel, visual.sceneIds)
  const scene = scenesOf(reel).find((candidate) => visual.sceneIds.includes(candidate.id))
  const step = stepOfVisual(reel.visit?.steps ?? [], visual)
  const site = isSiteVisual(visual)
  const recorded = visual.source === 'recording'
  // The core approves a part of the recording only once the whole of it was looked at.
  const unwatched = recorded && !recordingOf(reel)?.approvedAt
  const cropped = site && reel.visit !== null && reel.shape !== null && reel.visit.shape !== reel.shape
  const approve = (approved: boolean) => void act(() => call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved }))
  const close = (): void => {
    setEditing(false)
    setSpan(null)
  }
  const current: Span = span ?? { from: visual.from ?? 0, to: visual.to ?? scene?.seconds ?? 0 }
  const change = (
    <Button disabled={busy} onClick={() => (visual.source === 'screenshot' ? onSources() : setEditing(true))} data-testid="reel-visual-change">
      {recorded ? 'Another part' : visual.source === 'screenshot' ? 'Another screenshot' : 'Change'}
    </Button>
  )
  return (
    <article className={`card reel-visual${editing ? ' reel-sel' : ''}`} data-testid="reel-visual">
      <div className="reel-pic">
        <VisualLook visual={visual} height={PICTURE_HEIGHT} span={editing && recorded ? current : undefined} />
      </div>
      <div className="row reel-between">
        <h3 translate="no">{visual.name}</h3>
        <MarkBadge mark={mark} />
      </div>
      <p className="muted">
        <span>{`${kindOf(visual)} · ${sceneList(numbers)} · ${madeOf(visual)}`}</span> {site && <Own>{hostOf(reel.site.url)}</Own>}
      </p>
      {visual.source === 'own' && mark !== 'queued' && mark !== 'removed' && <MadeFrom visual={visual} />}
      {site && mark !== 'removed' && (
        <>
          <p className="hint">
            {cropped && <span>{`Captured in ${reel.visit?.shape}: in ${reel.shape} the bright part stays.`}</span>} <span>{recorded ? 'The recording is not sent to the video service.' : 'The screenshot does not change, only the frame moves. It is not sent to the video service.'}</span>
          </p>
          {mark === 'waits' && <p className="hint warn">{unwatched ? 'First watch the whole recording below and approve it: there must be no personal data in it.' : recorded ? 'Watch the part of the recording this scene shows.' : 'If there is personal data in the screenshot, delete it.'}</p>}
        </>
      )}
      {mark === 'removed' && (
        <p className="hint warn">
          {!recorded && <span>The file and the description of the step were deleted from this Mac.</span>} <span>{`Other material is needed for ${sceneList(numbers)}.`}</span>
        </p>
      )}
      {mark === 'failed' && (
        <p className="hint bad">
          <span>{visual.problem ?? 'The engine gave no picture.'}</span> <span>The other visuals are kept.</span>
        </p>
      )}
      {editing ? (
        recorded ? (
          <>
            <ClipEditor scene={numbers[0]} seconds={scene?.seconds ?? 0} span={current} onChange={setSpan} disabled={busy} />
            <p className="hint">A new part needs your approval again.</p>
            <div className="row">
              <Button variant="primary" disabled={busy || span === null} onClick={() => void act(() => call('reels.visuals.update', { id: reel.id, visualId: visual.id, ...current })).then((done) => done && close())}>
                Take this part
              </Button>
              <Button onClick={close}>Cancel</Button>
            </div>
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">What to change</span>
              <textarea className="input" value={remark} onChange={(event) => setRemark(event.target.value)} data-testid="reel-visual-remark" />
              <span className="hint">Only this visual changes.</span>
            </label>
            <div className="row">
              <Button
                variant="primary"
                icon="sparkles"
                disabled={busy || remark.trim() === ''}
                onClick={() =>
                  void act(() => call('reels.visuals.redraw', { id: reel.id, visualId: visual.id, remark: remark.trim() })).then((done) => {
                    if (!done) return
                    setRemark('')
                    close()
                  })
                }
                data-testid="reel-redraw"
              >
                Change with AI
              </Button>
              <Button onClick={close}>Cancel</Button>
            </div>
          </>
        )
      ) : (
        <div className="row">
          {mark === 'approved' && (
            <>
              <Button variant="quiet" disabled={busy} onClick={() => approve(false)}>
                Take the approval back
              </Button>
              {change}
            </>
          )}
          {mark === 'waits' && (
            <>
              <Button variant="secondary" disabled={busy || unwatched} onClick={() => approve(true)} data-testid="reel-approve-visual">
                Approve
              </Button>
              {change}
              {visual.source === 'screenshot' ? (
                step && (
                  <Button variant="quiet" onClick={() => setDeleting(true)}>
                    Delete…
                  </Button>
                )
              ) : recorded ? (
                <Button variant="quiet" onClick={onCut}>
                  Cut out…
                </Button>
              ) : (
                <Button variant="quiet" onClick={onSources}>
                  Use my picture…
                </Button>
              )}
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
      )}
      {deleting && step && <DeleteShotSheet step={step} onClose={() => setDeleting(false)} />}
    </article>
  )
}
