import { useState } from 'react'
import { REEL_SIZE, type FrameMove, type ReelRedo, type ReelScene, type ReelVisual } from '../../../../../shared/reel'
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

/** What is being done while a scene is made again. */
function makingWords(scene: ReelScene, number: number): string {
  if (scene.kind === 'animated') return `Making scene ${number} again. The other scenes do not change.`
  if (scene.kind === 'recording') return `Making scene ${number} with the new part of the recording. It is free, and the other scenes do not change.`
  return `Making scene ${number} with the new movement of the frame. It is free, and the other scenes do not change.`
}

/** What every form of a scene made again is given. */
interface RedoProps {
  scene: ReelScene
  number: number
  /** The last attempt at this scene; null when there was none. */
  redo: ReelRedo | null
  onClose: () => void
}

function RedoFailed({ redo }: { redo: ReelRedo | null }) {
  if (redo?.state !== 'failed') return null
  return (
    <ReelNote tone="bad" title="The scene could not be made again.">
      <p>
        <span>{redo.problem}</span> <span>The previous version stays in the video.</span>
      </p>
    </ReelNote>
  )
}

function RedoRecording({ scene, number, redo, onClose, span, onSpan }: RedoProps & { span: Span; onSpan: (span: Span) => void }) {
  const { reel, act, busy } = useDesk()
  return (
    <div className="stack">
      <RedoFailed redo={redo} />
      <div className="reel-rec-choice">
        <RecordingPlayer from={span.from} to={span.to} height={260} />
        <ClipEditor scene={number} seconds={scene.seconds} span={span} onChange={onSpan} disabled={busy} />
      </div>
      <p className="hint">Watch the part before you approve it. The video service is not used, nothing is paid.</p>
      <div className="row">
        <Button variant="primary" disabled={busy} onClick={() => void act(() => call('reels.redoLocal', { id: reel.id, sceneId: scene.id, ...span }))} data-testid="reel-redo-local">
          Approve the part and make the scene
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

/** The screenshot a scene shows, and how the frame moves over it. */
interface ShotWay {
  shot: number | null
  move: FrameMove
  focus: ReelVisual['focus']
}

function RedoScreenshot({ scene, redo, onClose, way, onWay }: RedoProps & { way: ShotWay; onWay: (change: Partial<ShotWay>) => void }) {
  const { reel, act, go, busy } = useDesk()
  const { shot, move, focus } = way
  const approved = reel.visuals.flatMap((candidate) => (candidate.source === 'screenshot' && candidate.shotStep !== null && isApproved(candidate) ? [candidate.shotStep] : []))
  const step = reel.visit?.steps.find((candidate) => candidate.n === shot && candidate.shot && !candidate.shotRemoved) ?? null
  return (
    <div className="stack">
      <RedoFailed redo={redo} />
      <ShotPicker chosen={shot} only={approved} disabled={busy} onChoose={(chosen) => onWay({ shot: chosen })} />
      <ShotMove name={`redo-${scene.id}`} step={step} move={move} focus={focus} disabled={busy} onMove={(next) => onWay({ move: next })} onFocus={(next) => onWay({ focus: next })} />
      <p className="hint">Here are the screenshots you approved. Another one has to be approved at the visuals stage first.</p>
      <p className="hint">The screenshot itself does not change. The video service is not used, nothing is paid.</p>
      <div className="row">
        <Button variant="primary" disabled={busy || step === null} onClick={() => step && void act(() => call('reels.redoLocal', { id: reel.id, sceneId: scene.id, move, focus, shotStep: step.n }))} data-testid="reel-redo-local">
          Make it again, free
        </Button>
        <Button onClick={() => go('visuals')}>Approve another screenshot</Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

/** A scene the video service makes: it is paid for, so the price is confirmed first. */
function RedoAnimated({ number, redo, onClose, remark, onRemark, onAsk }: Omit<RedoProps, 'scene'> & { remark: string; onRemark: (remark: string) => void; /** Opens the question about the price. */ onAsk: () => void }) {
  const { busy } = useDesk()
  return (
    <>
      <RedoFailed redo={redo} />
      <label className="field">
        <span className="field-label">{`What to change in scene ${number}`}</span>
        <textarea className="input" value={remark} onChange={(event) => onRemark(event.target.value)} data-testid="reel-redo-remark" />
        <span className="hint">The words of the scene stay. To change them, edit the script and approve it again.</span>
      </label>
      <div className="row">
        <Button variant="primary" disabled={busy || remark.trim() === ''} onClick={onAsk} data-testid="reel-redo">
          {redo?.state === 'failed' ? 'Try again…' : 'Make the scene again…'}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </>
  )
}

/** The screenshot, the movement and the part of the recording as they are in the video now: the choice starts from them. */
const wayOf = (visual: ReelVisual | undefined): ShotWay => ({ shot: visual?.shotStep ?? null, move: visual?.move ?? 'in', focus: visual?.focus ?? { x: 0.5, y: 0.5 } })
const spanOf = (visual: ReelVisual | undefined, scene: ReelScene): Span => ({ from: visual?.from ?? 0, to: visual?.to ?? scene.seconds })

/** One scene of a finished video made again: a paid one with a remark, one of the site's material another way and free. */
export function RedoBox({ scene, number, onClose }: { scene: ReelScene; number: number; onClose: () => void }) {
  const { reel } = useDesk()
  const redo = reel.redo?.sceneId === scene.id ? reel.redo : null
  const visual = reel.visuals.find((candidate) => candidate.sceneIds.includes(scene.id) && candidate.source === scene.kind)
  // What was typed and chosen is held here, not in the forms: it is still there when an attempt failed.
  const [remark, setRemark] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [way, setWay] = useState(wayOf(visual))
  const [span, setSpan] = useState(spanOf(visual, scene))
  if (redo?.state === 'making') return <Working>{makingWords(scene, number)}</Working>
  if (redo?.state === 'compare') return <Versions number={number} />
  const shared: RedoProps = { scene, number, redo, onClose }
  if (scene.kind === 'recording') return <RedoRecording {...shared} span={span} onSpan={setSpan} />
  if (scene.kind === 'screenshot') return <RedoScreenshot {...shared} way={way} onWay={(change) => setWay((now) => ({ ...now, ...change }))} />
  return (
    <div className="stack">
      <RedoAnimated {...shared} remark={remark} onRemark={setRemark} onAsk={() => setConfirming(true)} />
      {confirming && <ConfirmMakeSheet scope={{ kind: 'scene', sceneId: scene.id, remark: remark.trim() }} onClose={() => setConfirming(false)} />}
    </div>
  )
}
