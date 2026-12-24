import type { ReelShape } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button } from '../../../ui'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { KeptPart, ReelFrame, ReelPicture, ShotPicture } from './ReelFrame'
import { ReelSheet } from './ReelSheet'
import { hostOf, keptPart, recordingOf, shotsOf } from './reel-view'
import { REEL_SIZE } from '../../../../../shared/reel'

/** Another shape after the site was captured: what stays of its material, and the choice between the crop and another visit. */
export function ShapeChangeSheet({ shape, onClose }: { shape: ReelShape; onClose: () => void }) {
  const { reel, act, askVisit, busy } = useDesk()
  const recording = recordingOf(reel)
  const visit = reel.visit
  if (!visit) return null
  const changing = shape !== reel.shape
  return (
    <ReelSheet
      wide
      title={changing ? `Change the shape to ${shape}?` : `What stays in ${shape}`}
      onClose={onClose}
      testId="reel-shape-sheet"
      actions={
        <>
          <Button onClick={onClose}>{changing ? 'Keep the shape' : 'Close'}</Button>
          <Button
            onClick={() => {
              onClose()
              askVisit(shape)
            }}
          >
            Capture again…
          </Button>
          {changing && (
            <Button
              variant="primary"
              disabled={busy}
              onClick={() => {
                void act(() => call('reels.shape', { id: reel.id, shape }))
                onClose()
              }}
              data-testid="reel-shape-crop"
            >
              Keep it, cropped
            </Button>
          )}
        </>
      }
    >
      <p>
        <span>The material from</span> <Own>{hostOf(reel.site.url)}</Own> <span>{`was captured in ${visit.shape}. In ${shape} only the bright part stays:`}</span>
      </p>
      <div className="reel-mini">
        {shotsOf(visit).flatMap((step) => {
          // Every scene that shows a screenshot moves the frame over it in its own way, and that says what stays; one that is not used is cut in the middle.
          const used = reel.visuals.filter((visual) => visual.source === 'screenshot' && visual.shotStep === step.n && visual.sceneIds.length > 0)
          return (used.length > 0 ? used : [null]).map((visual) => (
            <div key={visual?.id ?? step.n}>
              <ShotPicture step={step} height={190} shape={shape} way={visual ?? undefined} />
              <Own>{step.title}</Own>
            </div>
          ))
        })}
        {recording && (
          <div>
            <ReelPicture file={{ kind: 'recording' }} stamp={`${visit.startedAt}:${recording.seconds}:${recording.cuts.length}`} size={recording} height={190} name="" kept={keptPart(recording, shape)} />
            <span>Screen recording</span>
          </div>
        )}
        {shotsOf(visit).length === 0 && !recording && (
          <ReelFrame size={REEL_SIZE[visit.shape]} height={190}>
            <KeptPart part={keptPart(REEL_SIZE[visit.shape], shape)} />
          </ReelFrame>
        )}
      </div>
      <ReelNote title={`The site can be captured again in ${shape}.`}>
        <p>The AI repeats the whole visit: your consent is needed again, and, if the site asks, the sign-in and the permission to send the form.</p>
      </ReelNote>
      {changing && <p className="hint">The script stays. The pictures and the material of the site stay too, cropped, and need your approval again.</p>}
    </ReelSheet>
  )
}
