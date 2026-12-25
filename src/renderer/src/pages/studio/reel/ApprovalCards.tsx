import { useState } from 'react'
import { scriptSeconds, type Reel, type ReelScene, type ReelVisual } from '../../../../../shared/reel'
import { Badge, Button } from '../../../ui'
import type { ApprovalStanding } from './approval'
import { useDesk } from './desk'
import { Kv, Own } from './parts'
import { DeleteRecordingSheet } from './RecordingTools'
import { SHAPE_NAME, asSentences, isApproved, isCropped, languageName, recordingOf, sceneList, sceneNumbers } from './reel-view'
import { DeleteShotSheet, stepOfVisual } from './ShotTools'
import { VisualLook } from './VisualCard'

function ApprovalBadge({ visual }: { visual: ReelVisual }) {
  return isApproved(visual) ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Not approved</Badge>
}

/** The script as it is read: what every scene shows and the words that are said in it. */
export function ScriptCard({ scenes }: { scenes: readonly ReelScene[] }) {
  const { go } = useDesk()
  return (
    <section className="card">
      <div className="card-head">
        <h2>{`Script · ${scriptSeconds(scenes)} s`}</h2>
        <Button onClick={() => go('script')}>Change</Button>
      </div>
      <div className="rows">
        {scenes.map((scene, i) => (
          <div key={scene.id} className="reel-scene-read">
            <span className="muted">{`${i + 1} · ${scene.seconds} s`}</span>
            <div className="reel-tight">
              <div translate="no">{asSentences(scene.shown, scene.happens)}</div>
              <div className="reel-said" translate="no">
                {scene.words}
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The visuals that were drawn or given by the owner, small, each with its approval. */
export function DrawnVisuals({ visuals }: { visuals: readonly ReelVisual[] }) {
  const { go } = useDesk()
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>Visuals</h2>
        <Button onClick={() => go('visuals')}>Change</Button>
      </div>
      <div className="reel-mini">
        {visuals.map((visual) => (
          <div key={visual.id}>
            <VisualLook visual={visual} height={96} />
            <Own>{visual.name}</Own>
            <ApprovalBadge visual={visual} />
          </div>
        ))}
      </div>
    </section>
  )
}

/** What can be done with the recording while it is there: cut a part out of it, or delete it. */
function RecordingActions({ onDelete }: { onDelete: () => void }) {
  const { reel, go } = useDesk()
  if (!recordingOf(reel)) return null
  return (
    <>
      <Button variant="quiet" onClick={() => go('visuals')}>
        Cut out a part…
      </Button>
      <Button variant="quiet" onClick={onDelete}>
        Delete the recording…
      </Button>
    </>
  )
}

function DeleteShotButton({ onDelete }: { onDelete: () => void }) {
  return (
    <Button variant="quiet" onClick={onDelete}>
      Delete the screenshot…
    </Button>
  )
}

/** Asks before the material is deleted: the recording as a whole, or the screenshot of one step. */
function DeleteMaterialSheet({ recorded, step, onClose }: { recorded: boolean; step: ReturnType<typeof stepOfVisual>; onClose: () => void }) {
  if (recorded) return <DeleteRecordingSheet onClose={onClose} />
  return step ? <DeleteShotSheet step={step} onClose={onClose} /> : null
}

/** One screenshot or part of the recording as it goes into the video, with the way to drop it. */
export function SiteMaterial({ visual }: { visual: ReelVisual }) {
  const { reel } = useDesk()
  const [deleting, setDeleting] = useState(false)
  const recorded = visual.source === 'recording'
  const step = stepOfVisual(reel.visit?.steps ?? [], visual)
  const scenes = sceneList(sceneNumbers(reel, visual.sceneIds))
  const cropped = isCropped(reel).site
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>{`${recorded ? 'Screen recording' : 'Screenshot'} · ${scenes}`}</h2>
        <ApprovalBadge visual={visual} />
      </div>
      <VisualLook visual={visual} height={260} />
      <p className="hint">
        <span>{recorded ? 'The recording itself is shown.' : 'As it is, only the frame moves.'}</span> {cropped && <span>The bright part of the frame stays in the video.</span>}
      </p>
      <div className="row">{recorded ? <RecordingActions onDelete={() => setDeleting(true)} /> : step && <DeleteShotButton onDelete={() => setDeleting(true)} />}</div>
      {deleting && <DeleteMaterialSheet recorded={recorded} step={step} onClose={() => setDeleting(false)} />}
    </section>
  )
}

/** The shape the video will have, and whether something of the site or of the video service's frame is cut off for it. */
function shapeText(reel: Reel, local: boolean): string {
  if (!reel.shape) return 'Not chosen'
  const cropped = isCropped(reel)
  const shape = `${SHAPE_NAME[reel.shape]}, ${reel.shape}`
  return cropped.site || (cropped.made && !local) ? `${shape}, with cropped edges` : shape
}

function VideoServiceUsed({ standing: { local, video, lack } }: { standing: ApprovalStanding }) {
  if (local) return 'Not needed for this video'
  if (!video) return 'Not chosen'
  return (
    <>
      <Own>{video.label}</Own>
      {lack === 'video_key' && <span>, no key</span>}
    </>
  )
}

function VoiceUsed({ standing: { voice, lack } }: { standing: ApprovalStanding }) {
  const { reel } = useDesk()
  if (!voice) return 'No service chosen'
  const speaker = voice.voices.find((candidate) => candidate.id === reel.voice)?.name
  return (
    <>
      <Own>{[languageName(reel.language), speaker].filter(Boolean).join(', ')}</Own>
      <div className="muted">
        <Own>{voice.label}</Own>
        {lack === 'voice_key' && <span>, no key</span>}
      </div>
    </>
  )
}

/** What the video itself will be: its shape, the services that make it, the subtitles and the music. */
export function VideoFacts({ standing }: { standing: ApprovalStanding }) {
  const { reel } = useDesk()
  return (
    <section className="card stack">
      <h2>Video</h2>
      <Kv
        rows={[
          { name: 'Shape of the video', value: shapeText(reel, standing.local) },
          { name: 'Video service', value: <VideoServiceUsed standing={standing} /> },
          { name: 'Voice-over', value: <VoiceUsed standing={standing} /> },
          { name: 'Subtitles', value: 'The same words' },
          { name: 'Music', value: 'None' }
        ]}
      />
    </section>
  )
}
