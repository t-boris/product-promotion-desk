import { useState, type ReactNode } from 'react'
import { REEL_SIZE, type ReelVisual } from '../../../../../shared/reel'
import { Badge } from '../../../ui'
import { useDesk } from './desk'
import { MadeFrom } from './OwnPicture'
import { Own } from './parts'
import type { Span } from './RecordingTools'
import { FrameWords, ReelFrame, ShotPicture, VisualPicture } from './ReelFrame'
import { RecordingPlayer } from './ReelPlayer'
import { hostOf, isSiteVisual, isUnwatched, kindOf, madeOf, markOf, recordingOf, sceneList, sceneNumbers, visitSteps, type VisualMark } from './reel-view'
import { DeleteShotSheet, stepOfVisual } from './ShotTools'
import { VisualButtons } from './VisualButtons'
import { PartEditor, RemarkEditor, savedPart } from './VisualEditors'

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

/** The frame of the video with words in place of a picture. */
function EmptyLook({ height, children }: { height: number; children: ReactNode }) {
  const { reel } = useDesk()
  return (
    <ReelFrame size={REEL_SIZE[reel.shape ?? '9:16']} height={height}>
      <FrameWords>{children}</FrameWords>
    </ReelFrame>
  )
}

const NO_PICTURE: Partial<Record<VisualMark, string>> = { drawing: 'Being drawn…', queued: 'Waiting' }

/** A visual that has no picture yet, or got none. */
function NotMadeLook({ mark, height }: { mark: VisualMark; height: number }) {
  return (
    <EmptyLook height={height}>
      {mark === 'drawing' && <span className="ai-ring" aria-hidden="true" />}
      <span>{NO_PICTURE[mark] ?? 'No picture'}</span>
    </EmptyLook>
  )
}

/** A part of the recording; a side of it that was not chosen yet is that end of the recording. */
const PartLook = ({ part, height }: { part: Pick<ReelVisual, 'from' | 'to'>; height: number }) => <RecordingPlayer from={part.from ?? 0} to={part.to ?? undefined} height={height} />

/** What a visual looks like: the drawn picture, the screenshot, the part of the recording, or why there is none. */
export function VisualLook({ visual, height, span }: { visual: ReelVisual; height: number; span?: Span }) {
  const { reel } = useDesk()
  const mark = markOf(visual)
  if (mark === 'removed') return <EmptyLook height={height}>{visual.source === 'recording' ? 'The recording was deleted' : 'The screenshot was deleted'}</EmptyLook>
  if (visual.source === 'recording' && recordingOf(reel)) return <PartLook part={span ?? visual} height={height} />
  const step = stepOfVisual(visitSteps(reel), visual)
  if (visual.source === 'screenshot' && step) return <ShotPicture step={step} height={height} shape={reel.shape} way={visual} />
  if (mark === 'approved' || mark === 'waits') return <VisualPicture visual={visual} height={height} />
  return <NotMadeLook mark={mark} height={height} />
}

/** What the owner checks in the material of the site before it is approved. */
const checkWords = (visual: ReelVisual, unwatched: boolean): string => {
  if (unwatched) return 'First watch the whole recording below and approve it: there must be no personal data in it.'
  return visual.source === 'recording' ? 'Watch the part of the recording this scene shows.' : 'If there is personal data in the screenshot, delete it.'
}

/** What happens to the material of the site: it is cropped at most, and never sent to the video service. */
function SiteNotes({ visual }: { visual: ReelVisual }) {
  const { reel } = useDesk()
  const cropped = reel.visit !== null && reel.shape !== null && reel.visit.shape !== reel.shape
  return (
    <>
      <p className="hint">
        {cropped && <span>{`Captured in ${reel.visit?.shape}: in ${reel.shape} the bright part stays.`}</span>} <span>{visual.source === 'recording' ? 'The recording is not sent to the video service.' : 'The screenshot does not change, only the frame moves. It is not sent to the video service.'}</span>
      </p>
      {markOf(visual) === 'waits' && <p className="hint warn">{checkWords(visual, isUnwatched(reel, visual))}</p>}
    </>
  )
}

/** What the owner should know about a visual in its state. */
function VisualNotes({ visual }: { visual: ReelVisual }) {
  const { reel } = useDesk()
  const mark = markOf(visual)
  return (
    <>
      {visual.source === 'own' && mark !== 'queued' && mark !== 'removed' && <MadeFrom visual={visual} />}
      {isSiteVisual(visual) && mark !== 'removed' && <SiteNotes visual={visual} />}
      {mark === 'removed' && (
        <p className="hint warn">
          {visual.source !== 'recording' && <span>The file and the description of the step were deleted from this Mac.</span>} <span>{`Other material is needed for ${sceneList(sceneNumbers(reel, visual.sceneIds))}.`}</span>
        </p>
      )}
      {mark === 'failed' && (
        <p className="hint bad">
          <span>{visual.problem ?? 'The engine gave no picture.'}</span> <span>The other visuals are kept.</span>
        </p>
      )}
    </>
  )
}

/** One visual of the video: the owner approves it, changes it, or takes another source. */
export function VisualCard({ visual, onSources, onCut }: { visual: ReelVisual; /** Opens the choice of the sources. */ onSources: () => void; /** Opens the cut of the whole recording. */ onCut: () => void }) {
  const { reel } = useDesk()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [remark, setRemark] = useState('')
  const [span, setSpan] = useState<Span | null>(null)
  const step = stepOfVisual(visitSteps(reel), visual)
  const recorded = visual.source === 'recording'
  const close = (): void => {
    setEditing(false)
    setSpan(null)
  }
  const editor = recorded ? <PartEditor visual={visual} span={span} onSpan={setSpan} onClose={close} /> : <RemarkEditor visual={visual} remark={remark} onRemark={setRemark} onClose={close} />
  return (
    <article className={`card reel-visual${editing ? ' reel-sel' : ''}`} data-testid="reel-visual">
      <div className="reel-pic">
        <VisualLook visual={visual} height={PICTURE_HEIGHT} span={editing && recorded ? (span ?? savedPart(reel, visual)) : undefined} />
      </div>
      <div className="row reel-between">
        <h3 translate="no">{visual.name}</h3>
        <MarkBadge mark={markOf(visual)} />
      </div>
      <p className="muted">
        <span>{`${kindOf(visual)} · ${sceneList(sceneNumbers(reel, visual.sceneIds))} · ${madeOf(visual)}`}</span> {isSiteVisual(visual) && <Own>{hostOf(reel.site.url)}</Own>}
      </p>
      <VisualNotes visual={visual} />
      {editing ? editor : <VisualButtons visual={visual} onEdit={() => setEditing(true)} onDelete={() => setDeleting(true)} onSources={onSources} onCut={onCut} />}
      {deleting && step && <DeleteShotSheet step={step} onClose={() => setDeleting(false)} />}
    </article>
  )
}
