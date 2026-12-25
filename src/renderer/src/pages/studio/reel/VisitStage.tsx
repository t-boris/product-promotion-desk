import type { ReelVisit, VisitStep } from '../../../../../shared/reel'
import { VISIT_WINDOW } from '../../../../../shared/reel'
import { call } from '../../../hooks'
import { Icon } from '../../../icons'
import { Badge, Button } from '../../../ui'
import { useDesk } from './desk'
import { Own, ReelNote } from './parts'
import { FrameWords, ReelFrame, ShotPicture } from './ReelFrame'
import { RecordingPlayer } from './ReelPlayer'
import { clock, doneSteps, frameWidth, hostOf, isNarrow, nothingCaptured, recordingOf, shortUrl, shotsOf } from './reel-view'
import { useLook } from './use-look'

const PRESS: Record<NonNullable<ReelVisit['permission']>['kind'], { title: string; about: string; allow: string }> = {
  submit: { title: 'sending a form', about: 'The next press sends a real form on the site. If you refuse, the form is not sent and the visit stops at this step.', allow: 'Allow sending' },
  buy: { title: 'a purchase', about: 'The next press buys something on the site for real. If you refuse, nothing is bought and the visit stops at this step.', allow: 'Allow the purchase' },
  publish: { title: 'publishing', about: 'The next press publishes something on the site for everyone. If you refuse, nothing is published and the visit stops at this step.', allow: 'Allow publishing' },
  delete: { title: 'deleting', about: 'The next press deletes something on the site. If you refuse, nothing is deleted and the visit stops at this step.', allow: 'Allow deleting' }
}

const stopTitle = (stop: NonNullable<ReelVisit['stop']>): string => {
  switch (stop.kind) {
    case 'refused':
      return `Step ${stop.step} was not done: you did not allow it.`
    case 'no_sign_in':
      return `Step ${stop.step} was not done: you did not sign in.`
    case 'owner':
      return `Step ${stop.step} was not done: you stopped the AI.`
    case 'interrupted':
      return `Step ${stop.step} was not done: the application was closed.`
    default:
      return `Step ${stop.step} was not done.`
  }
}

/** What the owner goes on with after a stop. */
function WhatIsKept({ visit }: { visit: ReelVisit }) {
  const shots = shotsOf(visit).length
  return (
    <p>
      <span>The AI stopped and waits for you.</span>{' '}
      <span>{`Kept: ${shots} ${shots === 1 ? 'screenshot' : 'screenshots'}, a screen recording of ${clock(visit.recordedSeconds)} and what happened at the steps that were done.`}</span>{' '}
      <span>If you go on with them, the script will not have what the AI did not see.</span>
    </p>
  )
}

/** Why the visit stopped and the ways on; what was captured stays. */
function Stopped({ visit, stop }: { visit: ReelVisit; stop: NonNullable<ReelVisit['stop']> }) {
  const { reel, act, busy, go } = useDesk()
  const next = (way: 'retry' | 'captured' | 'without') => void act(() => call('reels.visit.next', { id: reel.id, next: way }))
  const without = (
    <Button disabled={busy} onClick={() => next('without')} data-testid="reel-without">
      Write the script without the site
    </Button>
  )
  if (nothingCaptured(visit)) {
    return (
      <ReelNote
        tone="bad"
        title={stopTitle(stop)}
        actions={
          <>
            <Button variant="primary" disabled={busy} onClick={() => next('retry')} data-testid="reel-retry-step">{`Try step ${stop.step} again`}</Button>
            <Button disabled={busy} onClick={() => go('ask')}>
              Change the address or the plan
            </Button>
            {without}
          </>
        }
      >
        <p>
          <span>{stop.reason}</span> <span>Nothing was captured. Your request and the plan are kept.</span>
        </p>
      </ReelNote>
    )
  }
  return (
    <ReelNote
      tone="warn"
      title={stopTitle(stop)}
      actions={
        <>
          <Button variant="primary" icon="sparkles" disabled={busy} onClick={() => next('captured')} data-testid="reel-captured">
            Go on with what was captured
          </Button>
          <Button disabled={busy} onClick={() => next('retry')} data-testid="reel-retry-step">{`Try step ${stop.step} again`}</Button>
          {without}
        </>
      }
    >
      <WhatIsKept visit={visit} />
    </ReelNote>
  )
}

/** What the next press does on the site, and the button it is on. */
function PressAsked({ permission }: { permission: NonNullable<ReelVisit['permission']> }) {
  return (
    <p>
      <span>{PRESS[permission.kind].about}</span> <span>The button:</span> <Own>{permission.press}</Own>
    </p>
  )
}

async function showSignInWindow(id: string): Promise<void> {
  if (!(await call('reels.visit.showWindow', { id })).shown) throw new Error('The window of the site is closed. Press "Do not sign in" and try the step again.')
}

/** The sign-in and the press the AI may not make by itself. */
function Waiting({ visit }: { visit: ReelVisit }) {
  const { reel, act, busy } = useDesk()
  const answerSignIn = (signedIn: boolean) => void act(() => call('reels.visit.signedIn', { id: reel.id, signedIn }))
  const answerPress = (allow: boolean) => void act(() => call('reels.visit.allow', { id: reel.id, allow }))
  if (visit.state === 'sign_in') {
    return (
      <ReelNote
        tone="warn"
        title="The site asks to sign in."
        actions={
          <>
            <Button variant="primary" disabled={busy} onClick={() => void act(() => showSignInWindow(reel.id))} data-testid="reel-show-window">
              Open the window to sign in
            </Button>
            <Button disabled={busy} onClick={() => answerSignIn(true)} data-testid="reel-signed-in">
              I have signed in, go on
            </Button>
            <Button variant="quiet" disabled={busy} onClick={() => answerSignIn(false)}>
              Do not sign in
            </Button>
          </>
        }
      >
        <p>Sign in yourself in the open window. The AI does not see the password, and typing it gets into neither the recording nor the screenshots. After that the AI goes on from this step.</p>
      </ReelNote>
    )
  }
  if (visit.state !== 'permission' || !visit.permission) return null
  const press = PRESS[visit.permission.kind]
  return (
    <ReelNote
      tone="warn"
      title={`The AI waits for your decision: step ${visit.permission.step}, ${press.title}.`}
      testId="reel-permission"
      actions={
        <>
          <Button variant="primary" disabled={busy} onClick={() => answerPress(false)} data-testid="reel-refuse">
            Do not allow
          </Button>
          <Button disabled={busy} onClick={() => answerPress(true)} data-testid="reel-allow">
            {press.allow}
          </Button>
        </>
      }
    >
      <PressAsked permission={visit.permission} />
    </ReelNote>
  )
}

const failedWord = (stop: ReelVisit['stop']): string => {
  if (stop?.kind === 'no_sign_in') return 'No sign-in'
  return stop?.kind === 'owner' ? 'Stopped by you' : 'Failed'
}

function StepMark({ step, stop }: { step: VisitStep; stop: ReelVisit['stop'] }) {
  switch (step.state) {
    case 'done':
      return <Badge tone="good">Done</Badge>
    case 'running':
      return <Badge tone="info">In progress</Badge>
    case 'owner':
      return <Badge tone="warn">Waits for you</Badge>
    case 'refused':
      return <Badge tone="warn">You refused</Badge>
    case 'failed':
      return <Badge tone="bad">{failedWord(stop)}</Badge>
    case 'skipped':
      return <Badge>Not done</Badge>
    default:
      return <Badge>In the queue</Badge>
  }
}

/** The line under a step: what the AI saw there, what it does now, or why it stopped. */
function StepSays({ step, visit }: { step: VisitStep; visit: ReelVisit }) {
  if (step.state === 'done') return <div className="muted" translate="no">{step.saw}</div>
  if (step.state === 'running') return <div className="muted">The AI is working on the page…</div>
  if (step.state === 'owner') return <div className="muted">{visit.state === 'sign_in' ? 'A sign-in is needed.' : 'The page is ready. The next press waits for you.'}</div>
  if (visit.stop?.step === step.n) return <div className="hint bad">{visit.stop.reason}</div>
  return null
}

/** The plan of the visit, with what became of each step. */
function StepsCard({ visit }: { visit: ReelVisit }) {
  const now = visit.steps.find((step) => step.state === 'running' || step.state === 'owner')
  return (
    <section className="card">
      <div className="card-head">
        <h2>Steps on the site</h2>
        {visit.state === 'running' && now && (
          <span className="row muted" role="status">
            <span className="ai-ring" aria-hidden="true" />
            <span>{`Step ${now.n} of ${visit.steps.length}`}</span>
          </span>
        )}
      </div>
      <div className="rows">
        {visit.steps.length === 0 && (
          <p className="muted" role="status">
            The AI is opening the site…
          </p>
        )}
        {visit.steps.map((step) => (
          <div key={step.n} className="reel-line" data-testid="reel-step">
            {step.shot && !step.shotRemoved && <ShotPicture step={step} height={84} />}
            <div className="reel-grow">
              <b translate="no">{`${step.n}. ${step.title}`}</b>
              <StepSays step={step} visit={visit} />
            </div>
            <StepMark step={step} stop={visit.stop} />
          </div>
        ))}
      </div>
    </section>
  )
}

/** What was recorded before the visit stopped. */
function KeptRecording({ seconds }: { seconds: number }) {
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>The recording before the stop</h2>
        <span className="muted">{clock(seconds)}</span>
      </div>
      <RecordingPlayer height={340} crop={false} />
      <p className="hint">Only what you approve later gets into the video.</p>
    </section>
  )
}

/** Whether the screen is being recorded now; nothing once the visit stopped. */
function RecordingState({ visit }: { visit: ReelVisit }) {
  if (visit.recordingNow) {
    return (
      <span className="reel-rec">
        <span className="reel-rec-dot" aria-hidden="true" />
        <span>{`Recording the screen ${clock(visit.recordedSeconds)}`}</span>
      </span>
    )
  }
  if (visit.state === 'stopped') return null
  return (
    <span className="reel-rec muted">
      <Icon name="pause" />
      <span>The recording is paused</span>
    </span>
  )
}

const VIEW_HEIGHT = 380

/** Why there is no picture of the page. */
const noLookWords = (state: ReelVisit['state']): string => {
  if (state === 'sign_in') return 'The sign-in page is not shown here: the password stays between you and the site.'
  return state === 'stopped' ? 'The page did not load' : 'Waiting for the page…'
}

/** The window of the site as the AI sees it, and the way to stop the visit. */
function AiView({ visit, look }: { visit: ReelVisit; /** The picture of the page; null while there is none. */ look: string | null }) {
  const { reel, act, busy } = useDesk()
  const size = VISIT_WINDOW[visit.shape]
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>What the AI sees</h2>
        <RecordingState visit={visit} />
      </div>
      <div className="reel-browser" style={{ width: frameWidth(VIEW_HEIGHT, size) + 2 }}>
        <div className="reel-browser-bar">
          <Icon name="globe" />
          <span translate="no">{shortUrl(visit.url ?? reel.site.url)}</span>
        </div>
        <ReelFrame size={size} height={VIEW_HEIGHT}>
          {look ? (
            <img className="reel-art" src={look} alt="The page the AI is on" />
          ) : (
            <FrameWords>{noLookWords(visit.state)}</FrameWords>
          )}
        </ReelFrame>
      </div>
      <p className="hint">
        <span>{`The window is open in ${visit.shape}.`}</span> {isNarrow(visit.shape) && <span>In a narrow window the site may show its mobile version.</span>}
      </p>
      {visit.state === 'running' && (
        <div className="row reel-between">
          <span className="hint">The screenshots and the recording are saved at once.</span>
          <Button disabled={busy} onClick={() => void act(() => call('reels.visit.stop', { id: reel.id }))} data-testid="reel-stop">
            Stop
          </Button>
        </div>
      )}
    </section>
  )
}

/** The visit while it runs, waits for the owner, or stopped: the steps beside what the AI sees (or the recording made before the stop). */
export function VisitStage() {
  const { reel } = useDesk()
  const visit = reel.visit
  const look = useLook(reel.id, visit?.state === 'running' || visit?.state === 'permission')
  if (!visit) return null
  const kept = visit.state === 'stopped' && recordingOf(reel)
  return (
    <>
      {visit.state === 'stopped' && visit.stop && <Stopped visit={visit} stop={visit.stop} />}
      <Waiting visit={visit} />
      <div className="reel-site-pair">
        <StepsCard visit={visit} />
        {kept ? <KeptRecording seconds={kept.seconds} /> : <AiView visit={visit} look={look} />}
      </div>
    </>
  )
}

function RecordingCard({ visit }: { visit: ReelVisit }) {
  const recording = recordingOf(useDesk().reel)
  return (
    <section className="card stack">
      <div className="row reel-between">
        <h2>Screen recording</h2>
        {recording && <span className="muted">{clock(recording.seconds)}</span>}
      </div>
      {recording ? (
        <>
          <RecordingPlayer height={340} crop={false} />
          <p className="hint">It can be put into the video as a scene of its own.</p>
        </>
      ) : (
        <p className="muted">{visit.recording?.removed ? 'The recording was deleted.' : 'There is no recording.'}</p>
      )}
    </section>
  )
}

/** What the AI saw at each step. */
function WhatHappened({ visit, when }: { visit: ReelVisit; when: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>What happened</h2>
        <span className="muted">{when}</span>
      </div>
      <div className="rows">
        {visit.steps.map((step) => (
          <div key={step.n} className="reel-line">
            <div className="reel-grow">
              {step.shotRemoved ? <b>{`${step.n}. The description of the step was deleted`}</b> : <b translate="no">{`${step.n}. ${step.title}`}</b>}
              {!step.shotRemoved && <div translate="no">{step.saw}</div>}
            </div>
            {step.shotRemoved ? <Badge>Deleted</Badge> : <StepMark step={step} stop={visit.stop} />}
          </div>
        ))}
      </div>
    </section>
  )
}

function ShotsCard({ visit }: { visit: ReelVisit }) {
  const shots = shotsOf(visit)
  return (
    <section className="card">
      <div className="card-head">
        <h2>Screenshots</h2>
        <span className="muted">{shots.length}</span>
      </div>
      <div className="reel-shots">
        {shots.map((step) => (
          <div key={step.n} className="reel-tight">
            <ShotPicture step={step} height={240} />
            <b translate="no">{step.title}</b>
            {step.url && (
              <span className="muted reel-break" translate="no">
                {shortUrl(step.url)}
              </span>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

/** The ways on: another visit, or the script. */
function AfterVisit() {
  const { reel, act, busy, go, askVisit } = useDesk()
  return (
    <div className="reel-foot">
      <p className="hint">Only what you approve gets into the video. Screenshots and parts of the recording with personal data can be deleted at the visuals stage.</p>
      <Button disabled={busy} onClick={() => askVisit()}>
        Visit again…
      </Button>
      <Button variant={reel.script ? 'ghost' : 'primary'} icon="sparkles" disabled={busy} onClick={() => void act(() => call('reels.script.write', { id: reel.id }))} data-testid="reel-write">
        {reel.script ? 'Write the script again' : 'Write the script'}
      </Button>
      {reel.script && (
        <Button variant="primary" disabled={busy} onClick={() => go('script')}>
          Back to the script
        </Button>
      )}
    </div>
  )
}

/** The visit is over: the recording, what happened at each step and the screenshots, before the script is written from them. */
export function VisitDone({ when }: { when: string }) {
  const { reel } = useDesk()
  const visit = reel.visit
  if (!visit) return null
  const done = doneSteps(visit).length
  return (
    <>
      <ReelNote tone="good" title={<><span>{done === visit.steps.length ? `The AI did all ${done} steps on` : `The AI did ${done} of ${visit.steps.length} steps on`}</span> <Own>{hostOf(reel.site.url)}</Own></>}>
        <p>Check what the AI saw: the script is written from it.</p>
      </ReelNote>
      <div className="reel-site-pair">
        <RecordingCard visit={visit} />
        <WhatHappened visit={visit} when={when} />
      </div>
      <ShotsCard visit={visit} />
      <AfterVisit />
    </>
  )
}
