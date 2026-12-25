import type { ReactNode } from 'react'
import { REEL_SIZE, type PieceState, type ReelMaking, type ReelScene } from '../../../../../shared/reel'
import { Badge } from '../../../ui'
import { useDesk } from './desk'
import { MakingTrouble } from './MakingTrouble'
import { Own } from './parts'
import { ReelFrame, ReelPicture } from './ReelFrame'
import { chosenService, languageName, scenesOf } from './reel-view'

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

/** What a piece that was not begun is called: it waits for its turn, or nothing is being made now. */
type Idle = 'In the queue' | 'Not begun' | 'Waiting'

function PieceBadge({ state, idle }: { state: PieceState; idle: Idle }) {
  if (state === 'ready') return <Badge tone="good">Ready</Badge>
  if (state === 'making') return <Badge tone="info">Being made</Badge>
  if (state === 'refused') return <Badge tone="bad">Turned down</Badge>
  if (state === 'failed') return <Badge tone="bad">Failed</Badge>
  return <Badge>{idle}</Badge>
}

/** What makes a scene: this Mac when it shows the site's material, the video service when it is animated. */
function SceneMaker({ scene }: { scene: ReelScene }) {
  const { services } = useDesk()
  if (scene.kind === 'recording') return <span>screen recording, free</span>
  if (scene.kind === 'screenshot') return <span>screenshot, free</span>
  const video = chosenService(services, 'video')
  return video ? <Own>{video.label}</Own> : <span>video service</span>
}

function SceneLine({ scene, number, state, idle }: { scene: ReelScene; number: number; state: PieceState; idle: Idle }) {
  return (
    <div className="reel-line">
      <SceneThumb scene={scene}>{state === 'making' && <span className="ai-ring" aria-hidden="true" />}</SceneThumb>
      <div className="reel-grow">
        <b>{`Scene ${number}`}</b>
        <div className="muted">
          <Own>{scene.title || scene.shown}</Own> · <SceneMaker scene={scene} />
        </div>
      </div>
      <PieceBadge state={state} idle={idle} />
    </div>
  )
}

function VoiceLine({ state, idle }: { state: PieceState; idle: Idle }) {
  const { reel, services } = useDesk()
  const voice = chosenService(services, 'voice')
  const speaker = voice?.voices.find((candidate) => candidate.id === reel.voice)?.name
  return (
    <div className="reel-line">
      <div className="reel-grow">
        <b>Voice-over</b>
        <div className="muted" translate="no">
          {[[languageName(reel.language), speaker].filter(Boolean).join(', '), voice?.label].filter(Boolean).join(' · ')}
        </div>
      </div>
      <PieceBadge state={state} idle={idle} />
    </div>
  )
}

/** What is happening now; once nothing is being made, how far it got. */
function MakingHead({ making }: { making: ReelMaking }) {
  const ready = making.scenes.filter((scene) => scene.state === 'ready').length
  const count = `${ready} of ${making.scenes.length} scenes are ready`
  if (making.state !== 'running') {
    return (
      <div className="card-head">
        <h2>{count}</h2>
      </div>
    )
  }
  const assembling = making.assembly.state === 'making'
  return (
    <div className="card-head">
      <h2>{assembling ? 'Putting the video together' : 'Making the video'}</h2>
      <span className="row muted" role="status">
        <span className="ai-ring" aria-hidden="true" />
        <span>{assembling ? 'The last step' : count}</span>
      </span>
    </div>
  )
}

/** The video while it is made: every scene, the voice and the assembly on their own lines. */
export function MakingStage() {
  const { reel } = useDesk()
  const making = reel.making
  if (!making) return null
  const running = making.state === 'running'
  const idle = running ? 'In the queue' : 'Not begun'
  const stateOf = (scene: ReelScene): PieceState => making.scenes.find((candidate) => candidate.sceneId === scene.id)?.state ?? 'waiting'
  return (
    <>
      <MakingTrouble />
      <section className="card" data-testid="reel-making">
        <MakingHead making={making} />
        {running && <p className="hint">You can leave this screen: the video stays in the list of the Studio.</p>}
        <div className="rows">
          {scenesOf(reel).map((scene, i) => (
            <SceneLine key={scene.id} scene={scene} number={i + 1} state={stateOf(scene)} idle={idle} />
          ))}
          <VoiceLine state={making.voice.state} idle={idle} />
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
