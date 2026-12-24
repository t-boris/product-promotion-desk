import { useState, type ReactNode } from 'react'
import { REEL_SIZE, type PieceState, type ReelScene } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { ConfirmMakeSheet } from './ConfirmMakeSheet'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { ReelFrame, ReelPicture } from './ReelFrame'
import { chosenService, languageName, sceneList, sceneNumbers, scenesOf } from './reel-view'
import { SETTINGS_HREF } from './VoiceFields'

/** A frame of a scene as it is in the video now; an empty one while there is none. */
export function SceneThumb({ scene, height = 72, children }: { scene: ReelScene; height?: number; children?: ReactNode }) {
  const { reel } = useDesk()
  const size = REEL_SIZE[reel.shape ?? '9:16']
  const takeId = reel.current[scene.id]
  if (takeId) return <ReelPicture file={{ kind: 'take', takeId }} stamp={takeId} size={size} height={height} name={scene.title} />
  return (
    <ReelFrame size={size} height={height}>
      {children && <span className="reel-over">{children}</span>}
    </ReelFrame>
  )
}

function PieceBadge({ state, idle }: { state: PieceState; idle: 'In the queue' | 'Not begun' | 'Waiting' }) {
  if (state === 'ready') return <Badge tone="good">Ready</Badge>
  if (state === 'making') return <Badge tone="info">Being made</Badge>
  if (state === 'refused') return <Badge tone="bad">Turned down</Badge>
  if (state === 'failed') return <Badge tone="bad">Failed</Badge>
  return <Badge>{idle}</Badge>
}

/** What went wrong, what is kept, and the way on. Nothing is repeated for money without another confirmation. */
function Trouble() {
  const { reel, services, act, go, busy } = useDesk()
  const [confirming, setConfirming] = useState(false)
  const making = reel.making
  if (!making || making.state !== 'failed') return null
  const voice = chosenService(services, 'voice')
  const video = chosenService(services, 'video')
  const refused = making.scenes.find((scene) => scene.state === 'refused')
  const failed = making.scenes.find((scene) => scene.state === 'failed')
  const left = making.scenes.filter((scene) => scene.state !== 'ready')
  const numbers = sceneNumbers(
    reel,
    left.map((scene) => scene.sceneId)
  )
  const all = making.scenes.every((scene) => scene.state === 'ready')
  const back = <Button onClick={() => go('approval')}>Back to the approval</Button>
  const settings = (
    <a className="btn" href={SETTINGS_HREF}>
      Open the voice settings
    </a>
  )
  let note: ReactNode
  if (making.assembly.state === 'failed') {
    note = (
      <ReelNote
        tone="bad"
        title="The scenes are ready, but the video could not be put together."
        actions={
          <Button variant="primary" disabled={busy} onClick={() => void act(() => call('reels.assemble', { id: reel.id }))} data-testid="reel-assemble">
            Put together again, free
          </Button>
        }
      >
        <p>
          <span>{making.assembly.problem}</span> <span>All scenes, the screenshots, the recording and the voice-over are kept: putting them together again happens on this Mac and costs nothing.</span>
        </p>
      </ReelNote>
    )
  } else if (making.voice.state === 'refused') {
    const number = making.voice.sceneId ? sceneNumbers(reel, [making.voice.sceneId])[0] : undefined
    note = (
      <ReelNote tone="bad" title={number ? `${voice?.label ?? 'The voice service'} refused to voice scene ${number}.` : `${voice?.label ?? 'The voice service'} refused to voice the script.`} actions={<><Button variant="primary" onClick={() => go('script')}>Change the words</Button>{settings}</>}>
        <p>
          <span>The reason given by the service:</span> <span>{making.voice.problem}</span> <span>All scenes and visuals are kept. After you change the words, the script needs your approval again.</span>
        </p>
      </ReelNote>
    )
  } else if (making.voice.state === 'failed') {
    note = (
      <ReelNote tone="bad" title={all ? 'The scenes are ready, but the voice-over was not made.' : 'The voice-over was not made.'} actions={<><Button variant="primary" disabled={busy} onClick={() => setConfirming(true)} data-testid="reel-again">Make the voice-over again…</Button>{settings}</>}>
        <p>
          <span>{making.voice.problem}</span> <span>{all ? 'The script, the visuals and all scenes are kept and need not be paid for again.' : 'The voice-over is made before the scenes, so no scene was paid for. The script and the visuals are kept.'}</span> <span>The video is not put together without a voice-over.</span>
        </p>
      </ReelNote>
    )
  } else if (refused) {
    note = (
      <ReelNote tone="bad" title={`${video?.label ?? 'The video service'} refused to make scene ${sceneNumbers(reel, [refused.sceneId])[0]}.`} actions={<><Button variant="primary" onClick={() => go('visuals')}>Change the visual</Button>{back}</>}>
        <p>
          <span>The reason given by the service:</span> <span>{refused.problem}</span> <span>The other scenes, the voice-over, the script and the visuals are kept.</span>
        </p>
      </ReelNote>
    )
  } else {
    note = (
      <ReelNote tone="bad" title={failed ? `The video was not made: scene ${sceneNumbers(reel, [failed.sceneId])[0]} failed.` : 'The video was not made.'} actions={<><Button variant="primary" disabled={busy} onClick={() => setConfirming(true)} data-testid="reel-again">{numbers.length > 0 ? `Make ${sceneList(numbers)} again…` : 'Try again…'}</Button>{back}</>}>
        <p>
          <span>{failed?.problem}</span> <span>The script, the visuals, the material of the site, the voice-over and the finished scenes are kept. The service may have charged for the failed attempt.</span>
        </p>
      </ReelNote>
    )
  }
  return (
    <>
      {note}
      {confirming && <ConfirmMakeSheet scope={{ kind: 'video' }} onClose={() => setConfirming(false)} />}
    </>
  )
}

/** The video while it is made: every scene, the voice and the assembly on their own lines. */
export function MakingStage() {
  const { reel, services } = useDesk()
  const making = reel.making
  if (!making) return null
  const scenes = scenesOf(reel)
  const running = making.state === 'running'
  const ready = making.scenes.filter((scene) => scene.state === 'ready').length
  const count = `${ready} of ${making.scenes.length} scenes are ready`
  const assembling = running && making.assembly.state === 'making'
  const voice = chosenService(services, 'voice')
  const video = chosenService(services, 'video')
  const speaker = voice?.voices.find((candidate) => candidate.id === reel.voice)?.name
  return (
    <>
      <Trouble />
      <section className="card" data-testid="reel-making">
        <div className="card-head">
          <h2>{assembling ? 'Putting the video together' : running ? 'Making the video' : count}</h2>
          {running && (
            <span className="row muted" role="status">
              <span className="ai-ring" aria-hidden="true" />
              <span>{assembling ? 'The last step' : count}</span>
            </span>
          )}
        </div>
        {running && <p className="hint">You can leave this screen: the video stays in the list of the Studio.</p>}
        <div className="rows">
          {scenes.map((scene, i) => {
            const piece = making.scenes.find((candidate) => candidate.sceneId === scene.id)
            const state = piece?.state ?? 'waiting'
            return (
              <div key={scene.id} className="reel-line">
                <SceneThumb scene={scene}>{state === 'making' && <span className="ai-ring" aria-hidden="true" />}</SceneThumb>
                <div className="reel-grow">
                  <b>{`Scene ${i + 1}`}</b>
                  <div className="muted">
                    <Own>{scene.title || scene.shown}</Own> · {scene.kind === 'recording' ? <span>screen recording, free</span> : scene.kind === 'screenshot' ? <span>screenshot, free</span> : video ? <Own>{video.label}</Own> : <span>video service</span>}
                  </div>
                </div>
                <PieceBadge state={state} idle={running ? 'In the queue' : 'Not begun'} />
              </div>
            )
          })}
          <div className="reel-line">
            <div className="reel-grow">
              <b>Voice-over</b>
              <div className="muted" translate="no">
                {[[languageName(reel.language), speaker].filter(Boolean).join(', '), voice?.label].filter(Boolean).join(' · ')}
              </div>
            </div>
            <PieceBadge state={making.voice.state} idle={running ? 'In the queue' : 'Not begun'} />
          </div>
          <div className="reel-line">
            <div className="reel-grow">
              <b>Subtitles and putting together</b>
              <div className="muted">Here the screenshots get their movement too. On this Mac, free</div>
            </div>
            <PieceBadge state={making.assembly.state} idle="Waiting" />
          </div>
        </div>
      </section>
    </>
  )
}
