import { REEL_SIZE, type ReelShape, type ReelVisit, type VisitStep } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { KeptPart, ReelFrame, ReelPicture, ShotPicture } from './ReelFrame'
import { ReelSheet } from './ReelSheet'
import { hostOf, keptPart, recordingOf, shotsOf } from './reel-view'

/** The choice between the crop and another visit. */
function ShapeActions({ shape, changing, onClose }: { shape: ReelShape; changing: boolean; onClose: () => void }) {
  const { reel, act, askVisit, busy } = useDesk()
  const captureAgain = (): void => {
    onClose()
    askVisit(shape)
  }
  const crop = (): void => {
    void act(() => call('reels.shape', { id: reel.id, shape }))
    onClose()
  }
  return (
    <>
      <Button onClick={onClose}>{changing ? 'Keep the shape' : 'Close'}</Button>
      <Button onClick={captureAgain}>Capture again…</Button>
      {changing && (
        <Button variant="primary" disabled={busy} onClick={crop} data-testid="reel-shape-crop">
          Keep it, cropped
        </Button>
      )}
    </>
  )
}

/**
 * One screenshot in the other shape. Every scene that shows it moves the frame over it in its own way, and that says what stays; one that is not used
 * is cut in the middle.
 */
function KeptShot({ step, shape }: { step: VisitStep; shape: ReelShape }) {
  const { reel } = useDesk()
  const used = reel.visuals.filter((visual) => visual.source === 'screenshot' && visual.shotStep === step.n && visual.sceneIds.length > 0)
  return (used.length > 0 ? used : [null]).map((visual) => (
    <div key={visual?.id ?? step.n}>
      <ShotPicture step={step} height={190} shape={shape} way={visual ?? undefined} />
      <Own>{step.title}</Own>
    </div>
  ))
}

/** The captured material with the part that stays marked; an empty frame when nothing was captured. */
function KeptMaterial({ visit, shape }: { visit: ReelVisit; shape: ReelShape }) {
  const { reel } = useDesk()
  const recording = recordingOf(reel)
  const shots = shotsOf(visit)
  return (
    <div className="reel-mini">
      {shots.map((step) => (
        <KeptShot key={step.n} step={step} shape={shape} />
      ))}
      {recording && (
        <div>
          <ReelPicture file={{ kind: 'recording' }} stamp={`${visit.startedAt}:${recording.seconds}:${recording.cuts.length}`} size={recording} height={190} name="" kept={keptPart(recording, shape)} />
          <span>Screen recording</span>
        </div>
      )}
      {shots.length === 0 && !recording && (
        <ReelFrame size={REEL_SIZE[visit.shape]} height={190}>
          <KeptPart part={keptPart(REEL_SIZE[visit.shape], shape)} />
        </ReelFrame>
      )}
    </div>
  )
}

/** Another shape after the site was captured: what stays of its material, and the choice between the crop and another visit. */
export function ShapeChangeSheet({ shape, onClose }: { shape: ReelShape; onClose: () => void }) {
  const { reel } = useDesk()
  const visit = reel.visit
  if (!visit) return null
  const changing = shape !== reel.shape
  return (
    <ReelSheet wide title={changing ? `Change the shape to ${shape}?` : `What stays in ${shape}`} onClose={onClose} testId="reel-shape-sheet" actions={<ShapeActions shape={shape} changing={changing} onClose={onClose} />}>
      <p>
        <span>The material from</span> <Own>{hostOf(reel.site.url)}</Own> <span>{`was captured in ${visit.shape}. In ${shape} only the bright part stays:`}</span>
      </p>
      <KeptMaterial visit={visit} shape={shape} />
      <ReelNote title={`The site can be captured again in ${shape}.`}>
        <p>The AI repeats the whole visit: your consent is needed again, and, if the site asks, the sign-in and the permission to send the form.</p>
      </ReelNote>
      {changing && <p className="hint">The script stays. The pictures and the material of the site stay too, cropped, and need your approval again.</p>}
    </ReelSheet>
  )
}
