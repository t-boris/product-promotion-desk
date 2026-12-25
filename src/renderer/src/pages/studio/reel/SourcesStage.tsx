import type { Reel, ReelVisual, VisualSource } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Button, SegmentedControl } from '../../../ui'
import { useDesk } from './desk'
import { OwnPicture } from './OwnPicture'
import { DraftField, StageFoot } from './parts'
import { ClipEditor } from './RecordingTools'
import { RecordingPlayer } from './ReelPlayer'
import { KIND_NAME, isSiteVisual, planBlock, recordingOf, sceneList, sceneNumbers, sceneOfVisual, shotsOf, visitSteps } from './reel-view'
import { ShotMove, ShotPicker, stepOfVisual } from './ShotTools'

const SOURCES: { value: VisualSource; label: string }[] = [
  { value: 'ai', label: 'Make with AI' },
  { value: 'own', label: 'From my pictures' },
  { value: 'screenshot', label: 'Screenshot of the site' },
  { value: 'recording', label: 'Screen recording' }
]

/** Changes one visual of the plan. */
function useVisualUpdate(visual: ReelVisual) {
  const { reel } = useDesk()
  return (patch: Omit<Parameters<typeof call<'reels.visuals.update'>>[1], 'id' | 'visualId'>) => call('reels.visuals.update', { id: reel.id, visualId: visual.id, ...patch })
}

/** The material of the site is offered while there is some, and for the visual that uses it. */
function offeredSources(reel: Reel, visual: ReelVisual): typeof SOURCES {
  const has = { ai: true, own: true, screenshot: shotsOf(reel.visit).length > 0, recording: recordingOf(reel) !== null }
  return SOURCES.filter((source) => has[source.value] || visual.source === source.value)
}

/** Where one visual comes from, and what that source asks for. */
function SourceRow({ visual }: { visual: ReelVisual }) {
  const { reel, act, save, busy } = useDesk()
  const update = useVisualUpdate(visual)
  return (
    <div className="reel-plan-row" data-testid="reel-source-row">
      <div>
        <b translate="no">{visual.name}</b>
        <div className="muted">{`${KIND_NAME[visual.kind]} · ${sceneList(sceneNumbers(reel, visual.sceneIds))}`}</div>
      </div>
      <div className="stack">
        <SegmentedControl label="Where it comes from" name={`reel-source-${visual.id}`} options={offeredSources(reel, visual)} value={visual.source} onChange={(source) => void act(() => update({ source }))} disabled={busy} testIdPrefix="reel-source-" />
        {visual.source === 'ai' && <DraftField label="Description" rows={3} value={visual.description} problem={visual.state === 'empty' ? visual.problem : null} onSave={(description) => save(() => update({ description }))} testId="reel-description" />}
        {visual.source === 'own' && <OwnPicture visual={visual} />}
        {visual.source === 'screenshot' && <ShotSource visual={visual} />}
        {visual.source === 'recording' && <RecordingSource visual={visual} />}
      </div>
    </div>
  )
}

/** A screenshot of the site: which one, and how the frame moves over it. */
function ShotSource({ visual }: { visual: ReelVisual }) {
  const { reel, act, busy } = useDesk()
  const update = useVisualUpdate(visual)
  return (
    <>
      <ShotPicker chosen={visual.shotStep} disabled={busy} onChoose={(shotStep) => void act(() => update({ shotStep }))} />
      <ShotMove name={visual.id} step={stepOfVisual(visitSteps(reel), visual)} move={visual.move} focus={visual.focus} disabled={busy} onMove={(move) => void act(() => update({ move }))} onFocus={(focus) => void act(() => update({ focus }))} />
      <p className="hint">The screenshot itself does not change: the text and the buttons stay exact. This Mac adds the movement when it puts the video together, without the video service and free.</p>
    </>
  )
}

/** A part of the screen recording, as long as the scene it is shown in. */
function RecordingSource({ visual }: { visual: ReelVisual }) {
  const { reel } = useDesk()
  const scene = sceneOfVisual(reel, visual)
  if (!recordingOf(reel) || !scene) return <p className="hint warn">There is no recording any more. Capture the site again, or choose another source.</p>
  return <Clip visual={visual} scene={sceneNumbers(reel, visual.sceneIds)[0]} seconds={scene.seconds} />
}

function Clip({ visual, scene, seconds }: { visual: ReelVisual; scene: number; seconds: number }) {
  const { act, busy } = useDesk()
  const update = useVisualUpdate(visual)
  const span = { from: visual.from ?? 0, to: visual.to ?? seconds }
  return (
    <div className="reel-rec-choice">
      <RecordingPlayer from={span.from} to={span.to} height={260} />
      <ClipEditor scene={scene} seconds={seconds} span={span} disabled={busy} onChange={(next) => void act(() => update(next))} />
    </div>
  )
}

/** The first page of the visuals: where each of them comes from. Nothing is drawn before the owner asks for it. */
export function SourcesStage({ onReady }: { /** Everything is chosen and nothing has to be drawn, or drawing has begun: the cards are shown. */ onReady: () => void }) {
  const { reel, act, busy } = useDesk()
  const block = planBlock(reel.visuals)
  const drawn = reel.visuals.some((visual) => !isSiteVisual(visual) && visual.state === 'empty')
  const prepare = async (): Promise<void> => {
    if (!drawn || (await act(() => call('reels.visuals.prepare', { id: reel.id })))) onReady()
  }
  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2>What the video needs</h2>
          <span className="muted">{`Visuals in the script: ${reel.visuals.length}`}</span>
        </div>
        <div className="rows">
          {reel.visuals.map((visual) => (
            <SourceRow key={visual.id} visual={visual} />
          ))}
        </div>
      </section>
      <StageFoot
        bad={block !== null}
        says={
          block ? (
            <>
              <span>{block.before}</span> <span translate="no">{block.name}</span> {block.after && <span>{block.after}</span>}
            </>
          ) : (
            `The visuals are made in ${reel.shape ?? '9:16'}. The paid video service is not used at this stage.`
          )
        }
      >
        <Button variant="primary" icon={drawn ? 'sparkles' : undefined} disabled={busy || block !== null} onClick={() => void prepare()} data-testid="reel-prepare">
          {drawn ? 'Prepare the visuals' : 'To the visuals'}
        </Button>
      </StageFoot>
    </>
  )
}
