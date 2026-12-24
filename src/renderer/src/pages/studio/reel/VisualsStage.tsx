import { useRef, useState } from 'react'
import type { VisitStep } from '../../../../../shared/reel'
import { Badge, Button } from '../../../ui'
import { useDesk } from './desk'
import { ReelNote, StageFoot } from './parts'
import { WholeRecording, type RecordingMode } from './RecordingTools'
import { FrameWords, ReelFrame, ShotPicture } from './ReelFrame'
import { isApproved, isCropped, madeShape, sceneList, sceneNumbers, startsWithSources, upperFirst } from './reel-view'
import { DeleteShotSheet } from './ShotTools'
import { SourcesStage } from './SourcesStage'
import { VisualCard } from './VisualCard'

/** Every screenshot of the site, used or not: the owner looks for personal data and deletes what must not stay. */
function AllShots() {
  const { reel } = useDesk()
  const [deleting, setDeleting] = useState<VisitStep | null>(null)
  const steps = (reel.visit?.steps ?? []).filter((step) => step.shot !== null || step.shotRemoved)
  if (steps.length === 0) return null
  return (
    <section className="card">
      <div className="card-head">
        <h2>All screenshots of the site</h2>
        <span className="muted">Deleting removes the file and the description of the step</span>
      </div>
      <p className="hint">The application does not look for personal data itself: check the screenshots and delete those that must not stay.</p>
      <div className="reel-shots">
        {steps.map((step) => {
          const users = sceneNumbers(
            reel,
            reel.visuals.filter((visual) => visual.source === 'screenshot' && visual.shotStep === step.n).flatMap((visual) => visual.sceneIds)
          )
          if (step.shotRemoved || !step.shot) {
            return (
              <div key={step.n} className="reel-tight">
                <ReelFrame size={step.shot ?? { width: 9, height: 16 }} height={190}>
                  <FrameWords>The screenshot was deleted</FrameWords>
                </ReelFrame>
                <span className="muted">{`Step ${step.n}: the description was deleted`}</span>
              </div>
            )
          }
          return (
            <div key={step.n} className="reel-tight">
              <ShotPicture step={step} height={190} />
              <span translate="no">{step.title}</span>
              <div className="row reel-between">
                {users.length > 0 ? <Badge>{upperFirst(sceneList(users))}</Badge> : <span className="muted">Not used</span>}
                <Button variant="quiet" onClick={() => setDeleting(step)} data-testid={`reel-shot-delete-${step.n}`}>
                  Delete…
                </Button>
              </div>
            </div>
          )
        })}
      </div>
      {deleting && <DeleteShotSheet step={deleting} onClose={() => setDeleting(null)} />}
    </section>
  )
}

/** The edges that the shape of the video cuts off, said before anything is approved. */
function CropNote() {
  const { reel, askVisit } = useDesk()
  const cropped = isCropped(reel)
  const shape = reel.shape
  if (shape === null || (!cropped.site && !cropped.made)) return null
  return (
    <ReelNote tone="warn" title="The edges of the frame will be cropped." actions={cropped.site && <Button onClick={() => askVisit(shape)}>Capture the site again…</Button>}>
      <p>
        {cropped.made && <span>{`The service makes scenes in ${madeShape(shape)}, and the video is ${shape}.`}</span>} {cropped.site && <span>{`The site was captured in ${reel.visit?.shape}.`}</span>} <span>The bright part stays in the frame; the subtitles are placed inside it.</span>
      </p>
    </ReelNote>
  )
}

/** The visuals: where they come from first, then the cards the owner approves one by one, with all the material of the site under them. */
export function VisualsStage() {
  const { reel, go, busy } = useDesk()
  const [sources, setSources] = useState(() => startsWithSources(reel.visuals))
  const [recording, setRecording] = useState<RecordingMode>('look')
  const whole = useRef<HTMLDivElement | null>(null)
  if (sources) return <SourcesStage onReady={() => setSources(false)} />
  const approved = reel.visuals.filter(isApproved).length
  const all = approved === reel.visuals.length && reel.visuals.length > 0
  const cut = (): void => {
    setRecording('cut')
    whole.current?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <>
      <div className="row reel-between">
        <div>
          <h2>Characters, backgrounds and the material of the site</h2>
          <p className="muted">{`Approved ${approved} of ${reel.visuals.length}. The video is made only from approved visuals.`}</p>
        </div>
        <Button onClick={() => setSources(true)} data-testid="reel-sources">
          Change the sources
        </Button>
      </div>
      <CropNote />
      <div className="reel-visuals">
        {reel.visuals.map((visual) => (
          <VisualCard key={visual.id} visual={visual} onSources={() => setSources(true)} onCut={cut} />
        ))}
      </div>
      <div ref={whole}>
        <WholeRecording mode={recording} onMode={setRecording} onReplace={() => setSources(true)} />
      </div>
      <AllShots />
      <StageFoot says={all ? 'All visuals are approved.' : 'Approve all visuals to make the video.'}>
        <Button variant={all ? 'primary' : 'ghost'} disabled={busy} onClick={() => go('approval')} data-testid="reel-to-approval">
          To the approval
        </Button>
      </StageFoot>
    </>
  )
}
