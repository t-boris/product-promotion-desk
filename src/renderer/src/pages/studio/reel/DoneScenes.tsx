import type { ReelScene } from '../../../../../shared/reel'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { SceneThumb } from './MakingStage'
import { Own } from './parts'
import { RedoBox } from './RedoBox'

/** A scene that was made on this Mac says from what. */
function SceneSource({ kind }: { kind: ReelScene['kind'] }) {
  if (kind === 'recording') return <span className="muted">· screen recording</span>
  if (kind === 'screenshot') return <span className="muted">· screenshot</span>
  return null
}

interface DoneSceneProps {
  scene: ReelScene
  /** Its place in the video, from 1. */
  number: number
  seconds: number
  /** The box that makes it again is open under it. */
  open: boolean
  onWatch: () => void
  onOpen: () => void
  onClose: () => void
}

function DoneScene({ scene, number, seconds, open, onWatch, onOpen, onClose }: DoneSceneProps) {
  const { reel } = useDesk()
  return (
    <div data-testid="reel-done-scene">
      <div className={`reel-line${open ? ' reel-line-sel' : ''}`}>
        <SceneThumb scene={scene} />
        <div className="reel-grow">
          <b>{`Scene ${number}`}</b> <span className="muted">{`· ${Math.round(seconds * 10) / 10} s`}</span> <SceneSource kind={scene.kind} />
          <div className="muted">
            <Own>{scene.title || scene.shown}</Own>
          </div>
        </div>
        <Button variant="quiet" onClick={onWatch}>
          Watch
        </Button>
        {!open && (
          <Button disabled={reel.redo?.state === 'making' || reel.redo?.state === 'compare'} onClick={onOpen} data-testid={`reel-redo-${number}`}>
            Make again
          </Button>
        )}
      </div>
      {open && (
        <div className="reel-redo">
          <RedoBox key={scene.id} scene={scene} number={number} onClose={onClose} />
        </div>
      )}
    </div>
  )
}

/** The scenes of the finished video: each can be watched, and one at a time can be made again. `parts`: how long each lasts in the video. */
export function DoneScenes({ scenes, parts, chosen, onChoose, onWatch }: { scenes: readonly ReelScene[]; parts: readonly number[]; chosen: string | null; onChoose: (sceneId: string | null) => void; /** Plays the video from this second. */ onWatch: (at: number) => void }) {
  const startOf = (index: number): number => parts.slice(0, index).reduce((sum, seconds) => sum + seconds, 0)
  return (
    <section className="card">
      <div className="card-head">
        <h2>Scenes</h2>
        <span className="muted">One can be made again</span>
      </div>
      <div className="rows">
        {scenes.map((scene, i) => (
          <DoneScene key={scene.id} scene={scene} number={i + 1} seconds={parts[i] ?? 0} open={chosen === scene.id} onWatch={() => onWatch(startOf(i))} onOpen={() => onChoose(scene.id)} onClose={() => onChoose(null)} />
        ))}
      </div>
    </section>
  )
}
