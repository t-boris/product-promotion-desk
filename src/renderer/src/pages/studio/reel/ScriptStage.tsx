import { useState } from 'react'
import { REEL_MAX_SCENES, REEL_MAX_SECONDS, ANIMATED_MIN_SECONDS, scriptSeconds, type ReelScene } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Badge, Button } from '../../../ui'
import { useDesk } from './desk'
import { Own, ReelNote, StageFoot, Working } from './parts'
import { ShapePicker } from './ShapePicker'
import { VoiceFields } from './VoiceFields'
import { hostOf, numberList, numbersOf, sceneTooLong, scriptBlock } from './reel-view'
import { useDraft } from './use-draft'

/** The seconds of a scene, as typed; an empty or wrong field stays as it is until it is a number. */
function SecondsField({ scene, wrong, disabled, onChange, onBlur }: { scene: ReelScene; wrong: boolean; disabled: boolean; onChange: (seconds: number) => void; onBlur: () => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <label className="field">
      <span className="field-label">Seconds</span>
      <input
        className={`input${wrong ? ' reel-invalid' : ''}`}
        inputMode="decimal"
        value={typed ?? String(scene.seconds)}
        disabled={disabled}
        aria-invalid={wrong || undefined}
        onChange={(event) => {
          setTyped(event.target.value)
          const seconds = Number(event.target.value.replace(',', '.'))
          if (event.target.value.trim() !== '' && Number.isFinite(seconds) && seconds > 0) onChange(seconds)
        }}
        onBlur={() => {
          setTyped(null)
          onBlur()
        }}
        data-testid="reel-seconds"
      />
    </label>
  )
}

/** What the script was written from, and what follows from it. */
function BasisNote() {
  const { reel, go } = useDesk()
  const scenes = reel.script?.scenes ?? []
  const host = <Own>{hostOf(reel.site.url)}</Own>
  const shots = numbersOf(scenes, 'screenshot')
  const clips = numbersOf(scenes, 'recording')
  if (reel.script?.basis === 'brief') return null
  if (reel.script?.basis === 'site_partial') {
    const steps = reel.visit?.steps ?? []
    return (
      <ReelNote tone="warn" title={`The script is written from ${steps.filter((step) => step.state === 'done').length} of ${steps.length} steps.`} actions={<Button onClick={() => go('visit')}>Back to the visit</Button>}>
        <p>The AI did not see the rest, so it is not in the script.</p>
      </ReelNote>
    )
  }
  if (scenes.length > 0 && scenes.every((scene) => scene.kind !== 'animated')) {
    return (
      <ReelNote title="The whole video is made of the site's material: the video service and its key are not needed.">
        <p>
          {shots.length > 0 && <span>{shots.length === 1 ? `In a screenshot only the frame moves, so scene ${numberList(shots)} looks like a slide.` : `In screenshots only the frame moves, so scenes ${numberList(shots)} look like slides.`}</span>} <span>If you add a scene that has to be animated, the video service and its key are needed. The voice-over is needed in any case.</span>
        </p>
      </ReelNote>
    )
  }
  return (
    <ReelNote title={<><span>The script is written from what was seen on</span> {host}</>} actions={<Button onClick={() => go('visit')}>Open the material of the site</Button>}>
      <p>
        {shots.length > 0 && <span>{shots.length === 1 ? `Scene ${numberList(shots)} shows a screenshot as it is, only the frame moves.` : `Scenes ${numberList(shots)} show screenshots as they are, only the frame moves.`}</span>} {clips.length > 0 && <span>{clips.length === 1 ? `Scene ${numberList(clips)} is the screen recording itself.` : `Scenes ${numberList(clips)} are the screen recording itself.`}</span>}
      </p>
    </ReelNote>
  )
}

/** The script, scene by scene: the owner edits it, asks the AI to change it, and accepts it. */
export function ScriptStage() {
  const { reel, act, save, busy } = useDesk()
  const changing = reel.scriptWork === 'changing'
  const draft = useDraft<ReelScene[]>(reel.script?.scenes ?? [], (scenes) => save(() => call('reels.script.save', { id: reel.id, scenes })))
  const scenes = draft.shown
  const total = scriptSeconds(scenes)
  const block = scriptBlock(scenes)
  const over = total > REEL_MAX_SECONDS
  const edit = (id: string, patch: Partial<ReelScene>): void => draft.change(scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)))
  const add = (): void =>
    void act(() => call('reels.script.save', { id: reel.id, scenes: [...scenes, { kind: 'animated', seconds: Math.max(ANIMATED_MIN_SECONDS, Math.min(5, Math.floor(REEL_MAX_SECONDS - total))), title: '', shown: '', happens: '', words: '' }] }))
  const remove = (id: string): void => void act(() => call('reels.script.save', { id: reel.id, scenes: scenes.filter((scene) => scene.id !== id) }))
  const off = changing || busy
  const local = scenes.length > 0 && scenes.every((scene) => scene.kind !== 'animated')
  return (
    <>
      <BasisNote />
      {reel.scriptProblem && !changing && (
        <ReelNote tone="bad" title="The script was not changed.">
          <p>
            <span>{reel.scriptProblem}</span> <span>The script stays as it was.</span>
          </p>
        </ReelNote>
      )}
      <div className="reel-with-side">
        <section className="card">
          <div className="card-head">
            <h2>Script</h2>
            <span className={over ? 'hint bad' : 'muted'} data-testid="reel-total">{`${Math.round(total * 10) / 10} of ${REEL_MAX_SECONDS} s`}</span>
          </div>
          <div className={`reel-length${over ? ' over' : ''}`} aria-hidden="true">
            {scenes.map((scene) => (
              <i key={scene.id} className="on" style={{ flex: scene.seconds }} />
            ))}
            {!over && <i style={{ flex: REEL_MAX_SECONDS - total }} />}
          </div>
          <div className="rows">
            {scenes.map((scene, i) => (
              <div key={scene.id} className="reel-scene" data-testid="reel-scene">
                <div className="reel-scene-no">
                  <b>{`Scene ${i + 1}`}</b>
                  <SecondsField scene={scene} wrong={sceneTooLong(scene)} disabled={changing} onChange={(seconds) => edit(scene.id, { seconds })} onBlur={draft.flush} />
                  {scene.kind === 'screenshot' ? <Badge tone="info">Screenshot</Badge> : scene.kind === 'recording' ? <Badge tone="info">Screen recording</Badge> : null}
                  {scenes.length > 1 && <Button variant="quiet" className="reel-scene-remove" disabled={off} onClick={() => remove(scene.id)}>
                      Remove
                    </Button>}
                </div>
                {(
                  [
                    ['What is seen', 'shown'],
                    ['What happens', 'happens'],
                    ['Voice and subtitles', 'words']
                  ] as const
                ).map(([label, field]) => (
                  <label key={field} className="field">
                    <span className="field-label">{label}</span>
                    <textarea className="input" value={scene[field]} disabled={changing} onChange={(event) => edit(scene.id, { [field]: event.target.value })} onBlur={draft.flush} data-testid={`reel-${field}`} />
                  </label>
                ))}
              </div>
            ))}
            {scenes.length < REEL_MAX_SCENES && (
              <div>
                <Button icon="plus" disabled={off || total + ANIMATED_MIN_SECONDS > REEL_MAX_SECONDS} onClick={add} data-testid="reel-add-scene">
                  Add a scene
                </Button>
              </div>
            )}
          </div>
        </section>
        <aside className="stack">
          <AskChange changing={changing} />
          <section className="card stack">
            <h2>Voice and shape</h2>
            <ShapePicker disabled={changing} />
            <VoiceFields disabled={changing} />
            <p className="hint">The voice and the subtitles use the same words. Before your approval they are sent nowhere for the voice-over.</p>
          </section>
        </aside>
      </div>
      <StageFoot bad={block !== null} says={block ?? (local ? 'After you accept it, the screenshots and the recording need your approval.' : 'After you accept it, the characters and the backgrounds can be prepared.')}>
        <Button variant="primary" disabled={off || block !== null} onClick={() => void act(() => call('reels.script.accept', { id: reel.id }))} data-testid="reel-accept">
          Accept the script
        </Button>
      </StageFoot>
    </>
  )
}

function AskChange({ changing }: { changing: boolean }) {
  const { reel, act, busy } = useDesk()
  const [remark, setRemark] = useState('')
  const send = async (): Promise<void> => {
    if (await act(() => call('reels.script.change', { id: reel.id, remark: remark.trim() }))) setRemark('')
  }
  return (
    <section className="card stack">
      <h2>Ask the AI to change it</h2>
      <textarea className="input" aria-label="What to change in the script" placeholder="For example: a shorter beginning, a warmer last phrase" value={remark} disabled={changing} onChange={(event) => setRemark(event.target.value)} data-testid="reel-remark" />
      {changing ? (
        <Working stop={{ press: () => void act(() => call('reels.script.stop', { id: reel.id })), disabled: busy }}>The AI is changing the script…</Working>
      ) : (
        <div className="row">
          <Button variant="secondary" icon="sparkles" disabled={busy || remark.trim() === ''} onClick={() => void send()} data-testid="reel-change">
            Change with AI
          </Button>
        </div>
      )}
    </section>
  )
}
