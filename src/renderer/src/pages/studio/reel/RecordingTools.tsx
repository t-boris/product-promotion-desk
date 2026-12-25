import { useEffect, useId, useState } from 'react'
import type { Reel, ReelRecording, VisitStep } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { useDesk } from './desk'
import { ReelNote } from './parts'
import { RecordingPlayer } from './ReelPlayer'
import { ReelSheet } from './ReelSheet'
import { clock, readClock, recordingOf, sceneList, sceneNumbers, upperFirst } from './reel-view'

export interface Span {
  from: number
  to: number
}

const percent = (part: number): string => `${Math.min(100, Math.max(0, part * 100))}%`

/** The recording as a line: its steps, the places where something was cut out, and the chosen part (`drop` is a part to delete). */
export function Track({ steps, seconds, cuts = [], span, drop = false }: { steps: readonly VisitStep[]; seconds: number; cuts?: readonly number[]; span?: Span; drop?: boolean }) {
  const parts = steps.flatMap((step) => (step.from === null || step.to === null || step.to - step.from < 0.05 ? [] : [{ n: step.n, from: step.from, to: step.to }]))
  return (
    <div className="reel-track" aria-hidden="true">
      {parts.map((part) => (
        <i key={part.n} style={{ left: percent(part.from / seconds), width: `calc(${percent((part.to - part.from) / seconds)} - 2px)` }}>
          {`Step ${part.n}`}
        </i>
      ))}
      {cuts.map((at) => (
        <span key={at} className="reel-cut" style={{ left: percent(at / seconds) }} />
      ))}
      {span && <span className={`reel-range${drop ? ' drop' : ''}`} style={{ left: percent(span.from / seconds), width: percent((span.to - span.from) / seconds) }} />}
    </div>
  )
}

/** A moment of the recording typed as "0:28"; what is typed wrong is put back when the field is left. */
function MomentField({ label, value, onChange, disabled, testId }: { label: string; value: number; onChange: (seconds: number) => void; disabled?: boolean; testId?: string }) {
  const id = useId()
  const [typed, setTyped] = useState<string | null>(null)
  useEffect(() => setTyped(null), [value])
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="input"
        value={typed ?? clock(value)}
        disabled={disabled}
        inputMode="numeric"
        onChange={(event) => {
          setTyped(event.target.value)
          const seconds = readClock(event.target.value)
          if (seconds !== null && seconds !== Math.round(value)) onChange(seconds)
        }}
        onBlur={() => setTyped(null)}
        data-testid={testId}
      />
    </div>
  )
}

/** The part of the recording a scene shows: as long as the scene, so moving one end moves the other. */
export function ClipEditor({ scene, seconds, span, onChange, disabled }: { /** The number of the scene. */ scene: number; seconds: number; span: Span; onChange: (span: Span) => void; disabled?: boolean }) {
  const { reel } = useDesk()
  const recording = recordingOf(reel)
  if (!recording) return null
  const long = Math.min(seconds, recording.seconds)
  const place = (from: number): void => {
    const start = Math.min(Math.max(0, from), Math.max(0, recording.seconds - long))
    onChange({ from: start, to: start + long })
  }
  return (
    <div className="stack">
      <div className="field">
        <span className="field-label">{`Part for scene ${scene}`}</span>
        <Track steps={reel.visit?.steps ?? []} seconds={recording.seconds} cuts={recording.cuts} span={span} />
        <input className="reel-slider" type="range" min={0} max={Math.max(0, recording.seconds - long)} step={0.5} value={span.from} disabled={disabled} onChange={(event) => place(Number(event.target.value))} aria-label={`Where the part for scene ${scene} starts`} aria-valuetext={`${clock(span.from)}–${clock(span.to)}`} />
      </div>
      <div className="reel-times">
        <MomentField label="Start" value={span.from} onChange={place} disabled={disabled} testId="reel-clip-from" />
        <MomentField label="End" value={span.to} onChange={(to) => place(to - long)} disabled={disabled} testId="reel-clip-to" />
      </div>
      <p className="hint">{`Scene ${scene} lasts ${seconds} s. The recording is put in as it is, without the video service.`}</p>
    </div>
  )
}

/** What the AI engine read while it was on the site is out of reach, and every deletion says so. */
export const CannotTakeBack = () => <p className="hint warn">What the AI engine already got during the visit cannot be taken back.</p>

export type RecordingMode = 'look' | 'cut'

/** The scenes that show a part of the recording, by their numbers. */
const recordingScenes = (reel: Reel): number[] =>
  sceneNumbers(
    reel,
    reel.visuals.filter((visual) => visual.source === 'recording').flatMap((visual) => visual.sceneIds)
  )

/** A part that can be cut out: it lies inside the recording, and something is left after it. */
const canCut = (span: Span, seconds: number): boolean => span.from >= 0 && span.to > span.from && span.to <= seconds + 0.5 && span.to - span.from < seconds - 0.5

/** In place of a deleted recording: which scenes need other material, and where to get it. */
function RecordingGone({ onReplace }: { onReplace: () => void }) {
  const { reel, busy, askVisit } = useDesk()
  const users = recordingScenes(reel)
  return (
    <section className="card reel-sel">
      <div className="card-head">
        <h2>The whole screen recording</h2>
      </div>
      <ReelNote
        tone="warn"
        title="The screen recording was deleted and will not be in the video."
        actions={
          <>
            {users.length > 0 && (
              <Button variant="primary" onClick={onReplace}>
                Choose other material
              </Button>
            )}
            <Button disabled={busy} onClick={() => askVisit()}>
              Capture the site again…
            </Button>
          </>
        }
      >
        <p>
          {users.length > 0 && <span>{`${upperFirst(sceneList(users))} ${users.length === 1 ? 'needs' : 'need'} other material: a screenshot or a picture.`}</span>} <span>The screenshots of the site are still here.</span>
        </p>
      </ReelNote>
    </section>
  )
}

/** The choice of a part to cut out for good. */
function RecordingCut({ recording, span, onSpan, onCut, onCancel }: { recording: ReelRecording; span: Span; onSpan: (span: Span) => void; onCut: () => void; onCancel: () => void }) {
  const { reel, busy } = useDesk()
  const valid = canCut(span, recording.seconds)
  return (
    <div className="stack">
      <div className="field">
        <span className="field-label">What to cut out</span>
        <Track steps={reel.visit?.steps ?? []} seconds={recording.seconds} cuts={recording.cuts} span={span} drop />
      </div>
      <div className="reel-times">
        <MomentField label="Start" value={span.from} onChange={(from) => onSpan({ from, to: Math.max(span.to, Math.min(from + 1, recording.seconds)) })} testId="reel-cut-from" />
        <MomentField label="End" value={span.to} onChange={(to) => onSpan({ from: Math.min(span.from, Math.max(0, to - 1)), to })} testId="reel-cut-to" />
      </div>
      <p className="hint">The part is deleted from this Mac. The rest of the recording can be used, but there will be a visible jump where it was cut.</p>
      <CannotTakeBack />
      {!valid && <p className="hint bad">Choose a part inside the recording. To drop all of it, delete the whole recording.</p>}
      <div className="row">
        <Button variant="danger" disabled={busy || !valid} onClick={onCut} data-testid="reel-cut-yes">{`Delete the part ${clock(span.from)}–${clock(span.to)}`}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  )
}

/** What the owner should look for while watching, or where the cuts already are. */
function RecordingAdvice({ recording }: { recording: ReelRecording }) {
  const { reel } = useDesk()
  if (recording.cuts.length > 0) {
    return (
      <>
        <Track steps={reel.visit?.steps ?? []} seconds={recording.seconds} cuts={recording.cuts} />
        <p className="hint">{recording.approvedAt ? 'A red line is a place of a cut: there will be a visible jump.' : 'A red line is a place of a cut: there will be a visible jump. The rest of the recording needs your approval.'}</p>
      </>
    )
  }
  return (
    <>
      <p>Watch the whole recording. The application does not look for personal data itself: cut such a part out, or delete the whole recording.</p>
      <p className="hint">Typing a password does not get into the recording.</p>
    </>
  )
}

/** The decision about the recording: approve it, cut a part out, or delete it. */
function RecordingReview({ recording, dropped, onCut, onDelete }: { recording: ReelRecording; /** What was cut out last. */ dropped: Span | null; onCut: () => void; onDelete: () => void }) {
  const { reel, act, busy } = useDesk()
  const approve = (approved: boolean): void => void act(() => call('reels.recording.approve', { id: reel.id, approved }))
  return (
    <div className="stack">
      {dropped && (
        <ReelNote tone="good" title={`The part ${clock(dropped.from)}–${clock(dropped.to)} was deleted.`}>
          <p>It will not be in the video.</p>
        </ReelNote>
      )}
      <RecordingAdvice recording={recording} />
      <div className="row">
        {recording.approvedAt ? (
          <Button variant="quiet" disabled={busy} onClick={() => approve(false)}>
            Take the approval back
          </Button>
        ) : (
          <Button variant="secondary" disabled={busy} onClick={() => approve(true)} data-testid="reel-recording-approve">
            Approve the recording
          </Button>
        )}
        <Button onClick={onCut} data-testid="reel-cut">
          {recording.cuts.length > 0 ? 'Cut out more…' : 'Cut out a part…'}
        </Button>
        <Button variant="danger" disabled={busy} onClick={onDelete} data-testid="reel-recording-delete">
          Delete the whole recording…
        </Button>
      </div>
    </div>
  )
}

const RecordingHead = ({ recording }: { recording: ReelRecording }) => (
  <div className="card-head">
    <h2>The whole screen recording</h2>
    <span className="row">
      <span className="muted">{clock(recording.seconds)}</span>
      {recording.approvedAt ? <Badge tone="good">Approved</Badge> : <Badge tone="warn">Waits for you</Badge>}
    </span>
  </div>
)

/** The whole recording at review: watch it, cut a part out of it for good, approve it, or delete it. */
export function WholeRecording({ mode, onMode, onReplace }: { mode: RecordingMode; onMode: (mode: RecordingMode) => void; /** Opens the choice of other material for the scenes that used it. */ onReplace: () => void }) {
  const { reel, act } = useDesk()
  const recording = recordingOf(reel)
  const [span, setSpan] = useState<Span>({ from: 0, to: 0 })
  const [deleting, setDeleting] = useState(false)
  /** What was cut out last, said until another part is chosen. */
  const [dropped, setDropped] = useState<Span | null>(null)
  // Opened again, the choice starts from the first seconds.
  useEffect(() => {
    if (mode === 'cut' && recording) setSpan({ from: 0, to: Math.min(5, Math.floor(recording.seconds / 2)) })
  }, [mode])
  if (!reel.visit?.recording) return null
  if (!recording) return <RecordingGone onReplace={onReplace} />
  const cutting = mode === 'cut'
  const cut = async (): Promise<void> => {
    if (await act(() => call('reels.recording.cut', { id: reel.id, from: span.from, to: Math.min(span.to, recording.seconds) }))) {
      setDropped(span)
      onMode('look')
    }
  }
  const cutInstead = (): void => {
    setDeleting(false)
    onMode('cut')
  }
  return (
    <section className={`card${cutting || dropped ? ' reel-sel' : ''}`} data-testid="reel-recording">
      <RecordingHead recording={recording} />
      <div className="reel-rec-choice">
        {cutting && canCut(span, recording.seconds) ? <RecordingPlayer from={span.from} to={span.to} height={260} /> : <RecordingPlayer height={260} />}
        {cutting ? <RecordingCut recording={recording} span={span} onSpan={setSpan} onCut={() => void cut()} onCancel={() => onMode('look')} /> : <RecordingReview recording={recording} dropped={dropped} onCut={() => onMode('cut')} onDelete={() => setDeleting(true)} />}
      </div>
      {deleting && <DeleteRecordingSheet onClose={() => setDeleting(false)} onCut={cutInstead} />}
    </section>
  )
}

/** Before the whole recording is deleted: what needs a replacement, and the smaller step. */
export function DeleteRecordingSheet({ onClose, onCut }: { onClose: () => void; onCut?: () => void }) {
  const { reel, act, busy } = useDesk()
  const users = recordingScenes(reel)
  const remove = (): void => {
    void act(() => call('reels.recording.remove', { id: reel.id }))
    onClose()
  }
  return (
    <ReelSheet
      title="Delete the whole screen recording?"
      onClose={onClose}
      testId="reel-recording-sheet"
      actions={
        <>
          <Button onClick={onClose}>Cancel</Button>
          {onCut && <Button onClick={onCut}>Cut out a part…</Button>}
          <Button variant="danger" disabled={busy} onClick={remove} data-testid="reel-recording-delete-yes">
            Delete the recording
          </Button>
        </>
      }
    >
      <p>
        <span>The recording is deleted from this Mac and will not be in the video.</span> {users.length > 0 && <span>{`It is used in ${sceneList(users)}: other material will be needed there.`}</span>} <span>The screenshots stay.</span>
      </p>
      <p className="hint">If only one moment is in the way, it can be cut out and the rest kept.</p>
      <CannotTakeBack />
    </ReelSheet>
  )
}
