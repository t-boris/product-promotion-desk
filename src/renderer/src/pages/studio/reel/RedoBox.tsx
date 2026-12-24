import { useState } from 'react'
import { REEL_SIZE, type ReelScene } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { ConfirmMakeSheet } from './ConfirmMakeSheet'
import { useDesk } from './desk'
import { ReelNote, Working } from './parts'
import { ClipEditor, type Span } from './RecordingTools'
import { RecordingPlayer, TakePlayer } from './ReelPlayer'
import { isApproved } from './reel-view'
import { ShotMove, ShotPicker } from './ShotTools'

/** Two versions of a scene side by side: the owner says which one stays in the video. */
function Versions({ number }: { number: number }) {
  const { reel, act, busy } = useDesk()
  const redo = reel.redo
  if (!redo?.newTakeId) return null
  const size = REEL_SIZE[reel.shape ?? '9:16']
  const seconds = (id: string): number => reel.takes.find((take) => take.id === id)?.seconds ?? 1
  const choose = (takeId: string) => void act(() => call('reels.chooseTake', { id: reel.id, sceneId: redo.sceneId, takeId }))
  const { previousTakeId, newTakeId } = redo
  const inVideo = <Badge tone="info">In the video</Badge>
  return (
    <div className="stack" data-testid="reel-versions">
      <p>
        <b>{`The new version of scene ${number} is ready.`}</b> <span>Which one stays in the video?</span>
      </p>
      <div className="reel-versions">
        <div>
          <TakePlayer takeId={previousTakeId} seconds={seconds(previousTakeId)} size={size} height={190} />
          <span className="row">
            <span>Previous version</span> {reel.current[redo.sceneId] === previousTakeId && inVideo}
          </span>
          <Button disabled={busy} onClick={() => choose(previousTakeId)} data-testid="reel-take-previous">
            Keep the previous one
          </Button>
        </div>
        <div>
          <TakePlayer takeId={newTakeId} seconds={seconds(newTakeId)} size={size} height={190} />
          <span className="row">
            <span>New version</span> {reel.current[redo.sceneId] === newTakeId && inVideo}
          </span>
          <Button variant="primary" disabled={busy} onClick={() => choose(newTakeId)} data-testid="reel-take-new">
            Take the new one
          </Button>
        </div>
      </div>
      <p className="hint">The other version is kept too. The voice and the subtitles are the same in both. Putting the video together again is free.</p>
    </div>
  )
}

/** One scene of a finished video made again: a paid one with a remark, one of the site's material another way and free. */
export function RedoBox({ scene, number, onClose }: { scene: ReelScene; number: number; onClose: () => void }) {
  const { reel, act, go, busy } = useDesk()
  const redo = reel.redo?.sceneId === scene.id ? reel.redo : null
  const visual = reel.visuals.find((candidate) => candidate.sceneIds.includes(scene.id) && candidate.source === scene.kind)
  const [remark, setRemark] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [move, setMove] = useState(visual?.move ?? 'in')
  const [focus, setFocus] = useState(visual?.focus ?? { x: 0.5, y: 0.5 })
  const [shot, setShot] = useState(visual?.shotStep ?? null)
  const [span, setSpan] = useState<Span>({ from: visual?.from ?? 0, to: visual?.to ?? scene.seconds })
  if (redo?.state === 'making') {
    return <Working>{scene.kind === 'animated' ? `Making scene ${number} again. The other scenes do not change.` : scene.kind === 'recording' ? `Making scene ${number} with the new part of the recording. It is free, and the other scenes do not change.` : `Making scene ${number} with the new movement of the frame. It is free, and the other scenes do not change.`}</Working>
  }
  if (redo?.state === 'compare') return <Versions number={number} />
  const cancel = <Button onClick={onClose}>Cancel</Button>
  const failed = redo?.state === 'failed' && (
    <ReelNote tone="bad" title="The scene could not be made again.">
      <p>
        <span>{redo.problem}</span> <span>The previous version stays in the video.</span>
      </p>
    </ReelNote>
  )
  if (scene.kind === 'recording') {
    return (
      <div className="stack">
        {failed}
        <div className="reel-rec-choice">
          <RecordingPlayer from={span.from} to={span.to} height={260} />
          <ClipEditor scene={number} seconds={scene.seconds} span={span} onChange={setSpan} disabled={busy} />
        </div>
        <p className="hint">Watch the part before you approve it. The video service is not used, nothing is paid.</p>
        <div className="row">
          <Button variant="primary" disabled={busy} onClick={() => void act(() => call('reels.redoLocal', { id: reel.id, sceneId: scene.id, ...span }))} data-testid="reel-redo-local">
            Approve the part and make the scene
          </Button>
          {cancel}
        </div>
      </div>
    )
  }
  if (scene.kind === 'screenshot') {
    const approved = reel.visuals.flatMap((candidate) => (candidate.source === 'screenshot' && candidate.shotStep !== null && isApproved(candidate) ? [candidate.shotStep] : []))
    const step = reel.visit?.steps.find((candidate) => candidate.n === shot && candidate.shot && !candidate.shotRemoved) ?? null
    return (
      <div className="stack">
        {failed}
        <ShotPicker chosen={shot} only={approved} disabled={busy} onChoose={setShot} />
        <ShotMove name={`redo-${scene.id}`} step={step} move={move} focus={focus} disabled={busy} onMove={setMove} onFocus={setFocus} />
        <p className="hint">Here are the screenshots you approved. Another one has to be approved at the visuals stage first.</p>
        <p className="hint">The screenshot itself does not change. The video service is not used, nothing is paid.</p>
        <div className="row">
          <Button variant="primary" disabled={busy || step === null} onClick={() => step && void act(() => call('reels.redoLocal', { id: reel.id, sceneId: scene.id, move, focus, shotStep: step.n }))} data-testid="reel-redo-local">
            Make it again, free
          </Button>
          <Button onClick={() => go('visuals')}>Approve another screenshot</Button>
          {cancel}
        </div>
      </div>
    )
  }
  return (
    <div className="stack">
      {failed}
      <label className="field">
        <span className="field-label">{`What to change in scene ${number}`}</span>
        <textarea className="input" value={remark} onChange={(event) => setRemark(event.target.value)} data-testid="reel-redo-remark" />
        <span className="hint">The words of the scene stay. To change them, edit the script and approve it again.</span>
      </label>
      <div className="row">
        <Button variant="primary" disabled={busy || remark.trim() === ''} onClick={() => setConfirming(true)} data-testid="reel-redo">
          {failed ? 'Try again…' : 'Make the scene again…'}
        </Button>
        {cancel}
      </div>
      {confirming && <ConfirmMakeSheet scope={{ kind: 'scene', sceneId: scene.id, remark: remark.trim() }} onClose={() => setConfirming(false)} />}
    </div>
  )
}
