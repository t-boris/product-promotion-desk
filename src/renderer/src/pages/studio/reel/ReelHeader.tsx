import { REEL_MAX_SECONDS } from '../../../../../shared/reel'
import { postsVideoHref, studioHref } from '../../../route'
import { Badge } from '../../../ui'
import { useDesk } from './desk'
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

/** The head of a video's page: what it is, the way back, and its five stages; the ones that were reached can be opened again. */
export function ReelHeader() {
  const { reel, go, busy } = useDesk()
  const back = backOf(reel.origin)
  const step = stepOf(reel)
  const at = STEPS.findIndex((candidate) => candidate.id === step)
  const used = siteUsed(reel)
  const making = shownOf(reel) === 'making' && reel.making?.state === 'running'
  const visiting = reel.visit !== null && ['running', 'sign_in', 'permission'].includes(reel.visit.state)
  /** How far the video has got: a stage is left behind once what it gives exists. */
  const reached: Record<StepId, boolean> = {
    visit: used && reel.visit?.state === 'done',
    script: reel.script?.acceptedAt != null,
    visuals: reel.visuals.length > 0 && reel.visuals.every((visual) => visual.approvedAt !== null),
    approval: reel.approval.state === 'approved',
    video: reel.video !== null
  }
  return (
    <>
      <div className="reel-head">
        <a className="btn" href={back.href} data-testid="reel-back">
          {back.label}
        </a>
        <div className="reel-head-what">
          <span className="muted small">{reel.origin.kind === 'post' ? 'Video for the post' : reel.origin.kind === 'none' ? 'Video' : 'Video from an idea'}</span>
          <h2 translate="no">{reel.title}</h2>
        </div>
        <Badge>{reel.shape ? `${reel.shape} · up to ${REEL_MAX_SECONDS} s` : `Shape not chosen · up to ${REEL_MAX_SECONDS} s`}</Badge>
        <a className="btn btn-quiet" href={studioHref()} title="What is ready at each stage is kept" data-testid="reel-later">
          Go on later
        </a>
      </div>
      <ol className="reel-steps" aria-label="Stages of the video">
        {STEPS.map((candidate, i) => {
          const current = i === at
          const skipped = candidate.id === 'visit' && !used && !current
          const done = !current && (i < at || reached[candidate.id])
          const mark = (
            <>
              <span className="reel-mark" aria-hidden="true">
                {skipped ? '–' : done ? '✓' : i + 1}
              </span>
              <span>{candidate.label}</span>
              {skipped && <span>· optional</span>}
            </>
          )
          const target = candidate.id === 'video' ? null : skipped ? 'ask' : GOES[candidate.id]
          // While the AI is on the site or the video is being made, the other stages wait: changing them would change what is being made.
          const open = !current && target !== null && (done || skipped) && !making && !visiting
          return (
            <li key={candidate.id} className={skipped ? 'skipped' : current ? 'current' : done ? 'done' : ''} aria-current={current ? 'step' : undefined}>
              {open && target ? (
                <button type="button" disabled={busy} onClick={() => go(target)} data-testid={`reel-step-${candidate.id}`}>
                  {mark}
                </button>
              ) : (
                <span>{mark}</span>
              )}
            </li>
          )
        })}
      </ol>
    </>
  )
}
