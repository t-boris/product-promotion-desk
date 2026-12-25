import { REEL_MAX_SECONDS, type Reel } from '../../../../../shared/reel'
import { postsVideoHref, studioHref } from '../../../route'
import { Badge } from '../../../ui'
import { useDesk, type ReelDesk } from './desk'
import { STEPS, shownOf, siteUsed, stepOf, type StepId } from './reel-view'

/** Where the video was started: the way back names it. */
function backOf(origin: { kind: string; id: string | null }): { href: string; label: string } {
  if (origin.kind === 'post') return { href: postsVideoHref({ formKey: origin.id ?? '' }), label: 'Back to the post' }
  if (origin.kind === 'session' && origin.id) return { href: studioHref({ sessionId: origin.id }), label: 'Back to the session' }
  if (origin.kind === 'idea' && origin.id) return { href: studioHref({ ideaId: origin.id }), label: 'Back to the idea' }
  return { href: studioHref(), label: 'Back to the Studio' }
}

/** Where a press on a stage that was passed leads. */
const GOES: Record<Exclude<StepId, 'video'>, 'visit' | 'script' | 'visuals' | 'approval'> = { visit: 'visit', script: 'script', visuals: 'visuals', approval: 'approval' }

/** What the video was started from, over its title. */
function kindOfVideo(origin: Reel['origin']): string {
  if (origin.kind === 'post') return 'Video for the post'
  return origin.kind === 'none' ? 'Video' : 'Video from an idea'
}

/** How far the video has got: a stage is left behind once what it gives exists. */
const reachedOf = (reel: Reel): Record<StepId, boolean> => ({
  visit: siteUsed(reel) && reel.visit?.state === 'done',
  script: reel.script?.acceptedAt != null,
  visuals: reel.visuals.length > 0 && reel.visuals.every((visual) => visual.approvedAt !== null),
  approval: reel.approval.state === 'approved',
  video: reel.video !== null
})

/** While the AI is on the site or the video is being made, the other stages wait: changing them would change what is being made. */
function stagesWait(reel: Reel): boolean {
  const making = shownOf(reel) === 'making' && reel.making?.state === 'running'
  const visiting = reel.visit !== null && ['running', 'sign_in', 'permission'].includes(reel.visit.state)
  return making || visiting
}

/** How a stage stands, which is also the class of its line; '' is a stage that is still ahead. */
type StepLook = 'current' | 'skipped' | 'done' | ''

function looksOf(reel: Reel): StepLook[] {
  const step = stepOf(reel)
  const at = STEPS.findIndex((candidate) => candidate.id === step)
  const used = siteUsed(reel)
  const reached = reachedOf(reel)
  return STEPS.map(({ id }, i) => {
    if (i === at) return 'current'
    if (id === 'visit' && !used) return 'skipped'
    return i < at || reached[id] ? 'done' : ''
  })
}

/** Where a press on a stage leads; null when it cannot be opened: it is open already, still ahead, or the video itself. */
function targetOf(id: StepId, look: StepLook): Parameters<ReelDesk['go']>[0] | null {
  if (id === 'video' || look === 'current' || look === '') return null
  return look === 'skipped' ? 'ask' : GOES[id]
}

function StepLine({ id, label, number, look, wait }: { id: StepId; label: string; number: number; look: StepLook; wait: boolean }) {
  const { go, busy } = useDesk()
  const target = wait ? null : targetOf(id, look)
  const mark = (
    <>
      <span className="reel-mark" aria-hidden="true">
        {look === 'skipped' ? '–' : look === 'done' ? '✓' : number}
      </span>
      <span>{label}</span>
      {look === 'skipped' && <span>· optional</span>}
    </>
  )
  return (
    <li className={look} aria-current={look === 'current' ? 'step' : undefined}>
      {target ? (
        <button type="button" disabled={busy} onClick={() => go(target)} data-testid={`reel-step-${id}`}>
          {mark}
        </button>
      ) : (
        <span>{mark}</span>
      )}
    </li>
  )
}

/** The head of a video's page: what it is, the way back, and its five stages; the ones that were reached can be opened again. */
export function ReelHeader() {
  const { reel } = useDesk()
  const back = backOf(reel.origin)
  const looks = looksOf(reel)
  const wait = stagesWait(reel)
  return (
    <>
      <div className="reel-head">
        <a className="btn" href={back.href} data-testid="reel-back">
          {back.label}
        </a>
        <div className="reel-head-what">
          <span className="muted small">{kindOfVideo(reel.origin)}</span>
          <h2 translate="no">{reel.title}</h2>
        </div>
        <Badge>{reel.shape ? `${reel.shape} · up to ${REEL_MAX_SECONDS} s` : `Shape not chosen · up to ${REEL_MAX_SECONDS} s`}</Badge>
        <a className="btn btn-quiet" href={studioHref()} title="What is ready at each stage is kept" data-testid="reel-later">
          Go on later
        </a>
      </div>
      <ol className="reel-steps" aria-label="Stages of the video">
        {STEPS.map((step, i) => (
          <StepLine key={step.id} id={step.id} label={step.label} number={i + 1} look={looks[i]} wait={wait} />
        ))}
      </ol>
    </>
  )
}
