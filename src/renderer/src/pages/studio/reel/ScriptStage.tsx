import { useState, type ReactNode } from 'react'
import { REEL_MAX_SCENES, REEL_MAX_SECONDS, ANIMATED_MIN_SECONDS, scriptSeconds, type ReelScene, type VisitStep } from '../../../../../shared/reel'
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

/** No scene is animated: the whole video is made of the site's material, without the video service. */
const ofSiteOnly = (scenes: readonly ReelScene[]): boolean => scenes.length > 0 && scenes.every((scene) => scene.kind !== 'animated')

function PartialVisitNote({ steps }: { steps: readonly VisitStep[] }) {
  const { go } = useDesk()
  return (
    <ReelNote tone="warn" title={`The script is written from ${steps.filter((step) => step.state === 'done').length} of ${steps.length} steps.`} actions={<Button onClick={() => go('visit')}>Back to the visit</Button>}>
      <p>The AI did not see the rest, so it is not in the script.</p>
    </ReelNote>
  )
}

function SiteOnlyNote({ scenes }: { scenes: readonly ReelScene[] }) {
  const shots = numbersOf(scenes, 'screenshot')
  return (
    <ReelNote title="The whole video is made of the site's material: the video service and its key are not needed.">
      <p>
        {shots.length > 0 && <span>{shots.length === 1 ? `In a screenshot only the frame moves, so scene ${numberList(shots)} looks like a slide.` : `In screenshots only the frame moves, so scenes ${numberList(shots)} look like slides.`}</span>} <span>If you add a scene that has to be animated, the video service and its key are needed. The voice-over is needed in any case.</span>
      </p>
    </ReelNote>
  )
}

function SeenSiteNote({ scenes }: { scenes: readonly ReelScene[] }) {
  const { reel, go } = useDesk()
  const shots = numbersOf(scenes, 'screenshot')
  const clips = numbersOf(scenes, 'recording')
  return (
    <ReelNote title={<><span>The script is written from what was seen on</span> <Own>{hostOf(reel.site.url)}</Own></>} actions={<Button onClick={() => go('visit')}>Open the material of the site</Button>}>
      <p>
        {shots.length > 0 && <span>{shots.length === 1 ? `Scene ${numberList(shots)} shows a screenshot as it is, only the frame moves.` : `Scenes ${numberList(shots)} show screenshots as they are, only the frame moves.`}</span>} {clips.length > 0 && <span>{clips.length === 1 ? `Scene ${numberList(clips)} is the screen recording itself.` : `Scenes ${numberList(clips)} are the screen recording itself.`}</span>}
      </p>
    </ReelNote>
  )
}

/** What the script was written from, and what follows from it. */
function BasisNote() {
  const { reel } = useDesk()
  const scenes = reel.script?.scenes ?? []
  if (reel.script?.basis === 'brief') return null
  if (reel.script?.basis === 'site_partial') return <PartialVisitNote steps={reel.visit?.steps ?? []} />
  return ofSiteOnly(scenes) ? <SiteOnlyNote scenes={scenes} /> : <SeenSiteNote scenes={scenes} />
}

/** How much of the longest video the scenes take. */
function ScriptLength({ scenes, total }: { scenes: readonly ReelScene[]; total: number }) {
  const over = total > REEL_MAX_SECONDS
  return (
    <div className={`reel-length${over ? ' over' : ''}`} aria-hidden="true">
      {scenes.map((scene) => (
        <i key={scene.id} className="on" style={{ flex: scene.seconds }} />
      ))}
      {!over && <i style={{ flex: REEL_MAX_SECONDS - total }} />}
    </div>
  )
}

/** The texts of a scene, in the order they are edited. */
const SCENE_TEXTS = [
  ['What is seen', 'shown'],
  ['What happens', 'happens'],
  ['Voice and subtitles', 'words']
] as const

function SiteBadge({ kind }: { kind: ReelScene['kind'] }) {
  if (kind === 'screenshot') return <Badge tone="info">Screenshot</Badge>
  if (kind === 'recording') return <Badge tone="info">Screen recording</Badge>
  return null
}

interface SceneFieldsProps {
  scene: ReelScene
  number: number
  /** The AI is changing the script: nothing can be typed. */
  changing: boolean
  onEdit: (patch: Partial<ReelScene>) => void
  /** A field is left: what was typed is saved. */
  onLeave: () => void
  /** The button that removes the scene, when it may be removed. */
  remove: ReactNode
}

function SceneFields({ scene, number, changing, onEdit, onLeave, remove }: SceneFieldsProps) {
  return (
    <div className="reel-scene" data-testid="reel-scene">
      <div className="reel-scene-no">
        <b>{`Scene ${number}`}</b>
        <SecondsField scene={scene} wrong={sceneTooLong(scene)} disabled={changing} onChange={(seconds) => onEdit({ seconds })} onBlur={onLeave} />
        <SiteBadge kind={scene.kind} />
        {remove}
      </div>
      {SCENE_TEXTS.map(([label, field]) => (
        <label key={field} className="field">
          <span className="field-label">{label}</span>
          <textarea className="input" value={scene[field]} disabled={changing} onChange={(event) => onEdit({ [field]: event.target.value })} onBlur={onLeave} data-testid={`reel-${field}`} />
        </label>
      ))}
    </div>
  )
}

/** The scenes with their total length; typed words go to the draft, adding and removing a scene goes to the core at once. */
function ScenesCard({ draft, changing }: { draft: ReturnType<typeof useDraft<ReelScene[]>>; changing: boolean }) {
  const { reel, act, busy } = useDesk()
  const scenes = draft.shown
  const total = scriptSeconds(scenes)
  const off = changing || busy
  const edit = (id: string, patch: Partial<ReelScene>): void => draft.change(scenes.map((scene) => (scene.id === id ? { ...scene, ...patch } : scene)))
  const add = (): void =>
    void act(() => call('reels.script.save', { id: reel.id, scenes: [...scenes, { kind: 'animated', seconds: Math.max(ANIMATED_MIN_SECONDS, Math.min(5, Math.floor(REEL_MAX_SECONDS - total))), title: '', shown: '', happens: '', words: '' }] }))
  const remove = (id: string): void => void act(() => call('reels.script.save', { id: reel.id, scenes: scenes.filter((scene) => scene.id !== id) }))
  const removeButton = (id: string): ReactNode => (
    <Button variant="quiet" className="reel-scene-remove" disabled={off} onClick={() => remove(id)}>
      Remove
    </Button>
  )
  return (
    <section className="card">
      <div className="card-head">
        <h2>Script</h2>
        <span className={total > REEL_MAX_SECONDS ? 'hint bad' : 'muted'} data-testid="reel-total">{`${Math.round(total * 10) / 10} of ${REEL_MAX_SECONDS} s`}</span>
      </div>
      <ScriptLength scenes={scenes} total={total} />
      <div className="rows">
        {scenes.map((scene, i) => (
          <SceneFields key={scene.id} scene={scene} number={i + 1} changing={changing} onEdit={(patch) => edit(scene.id, patch)} onLeave={draft.flush} remove={scenes.length > 1 && removeButton(scene.id)} />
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
  )
}

/** The script, scene by scene: the owner edits it, asks the AI to change it, and accepts it. */
export function ScriptStage() {
  const { reel, act, save, busy } = useDesk()
  const changing = reel.scriptWork === 'changing'
  const draft = useDraft<ReelScene[]>(reel.script?.scenes ?? [], (scenes) => save(() => call('reels.script.save', { id: reel.id, scenes })))
  const block = scriptBlock(draft.shown)
  const next = ofSiteOnly(draft.shown) ? 'After you accept it, the screenshots and the recording need your approval.' : 'After you accept it, the characters and the backgrounds can be prepared.'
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
        <ScenesCard draft={draft} changing={changing} />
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
      <StageFoot bad={block !== null} says={block ?? next}>
        <Button variant="primary" disabled={changing || busy || block !== null} onClick={() => void act(() => call('reels.script.accept', { id: reel.id }))} data-testid="reel-accept">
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
  const stop = (): void => void act(() => call('reels.script.stop', { id: reel.id }))
  return (
    <section className="card stack">
      <h2>Ask the AI to change it</h2>
      <textarea className="input" aria-label="What to change in the script" placeholder="For example: a shorter beginning, a warmer last phrase" value={remark} disabled={changing} onChange={(event) => setRemark(event.target.value)} data-testid="reel-remark" />
      {changing ? (
        <Working stop={{ press: stop, disabled: busy }}>The AI is changing the script…</Working>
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
