import { useState } from 'react'
import type { StudioAngle, StudioSessionDetail } from '../../../../shared/studio'
import { postHref } from '../../route'
import { Button } from '../../ui'
import { IdeaPosts } from './IdeaPosts'
import { planOffReason } from './series-view'
import { titleOf } from './workbench-state'

/** A detail longer than this is clamped to three lines in the header, with a button that shows it whole. */
const LONG_DETAIL = 240

/** What the idea says, under the title row at the pane's full width: three lines of it, and the whole on a press. */
function IdeaDetail({ detail }: { detail: string }) {
  const [whole, setWhole] = useState(false)
  const long = detail.length > LONG_DETAIL || detail.split('\n').length > 3
  return (
    <div className="studio-work-detail-block">
      <p className={`studio-work-detail${long && !whole ? ' clamped' : ''}`} data-no-i18n data-testid="workbench-detail">
        {detail}
      </p>
      {long && (
        <Button variant="quiet" onClick={() => setWhole((shown) => !shown)} aria-expanded={whole} data-testid="workbench-detail-toggle">
          {whole ? 'Show less' : 'Show the whole idea'}
        </Button>
      )}
    </div>
  )
}

/** The way back to the ideas; at a narrow width it is the only one. */
export function BackToIdeas({ href }: { href: string }) {
  return (
    <a className="btn studio-work-back" href={href} data-testid="workbench-back">
      Back to ideas
    </a>
  )
}

interface WorkbenchHeadProps {
  session: StudioSessionDetail
  /** The id of the title, which names the whole workbench. */
  titleId: string
  /** The panel of a new series is open: its own button is the filled one. */
  planning: boolean
  /** A keep, a drop or a choice is being saved. */
  acting: boolean
  backHref: string
  makeHref: string
  onMakeVideo?: () => void
  onPlan?: () => void
}

/** What is developed, what can be made of it ("Make the post", a video, a series), and the posts already made from it. */
export function WorkbenchHead({ session, titleId, planning, acting, backHref, makeHref, onMakeVideo, onPlan }: WorkbenchHeadProps) {
  const planOff = planOffReason(session)
  return (
    <header className="studio-work-head">
      <div className="studio-work-row">
        <BackToIdeas href={backHref} />
        <div className="studio-work-what">
          <span className="muted small">{session.idea ? 'Developing the idea' : 'Developing the topic'}</span>
          <h2 id={titleId} data-no-i18n>
            {titleOf(session)}
          </h2>
        </div>
        <a className={planning ? 'btn' : 'btn btn-primary'} href={makeHref} data-testid="workbench-make">
          Make the post
        </a>
        {onMakeVideo && (
          <Button icon="video" onClick={onMakeVideo} disabled={acting} data-testid="workbench-video">
            Make a video
          </Button>
        )}
        {onPlan && (
          <Button onClick={onPlan} disabled={planning || planOff !== null} title={planOff ?? undefined} data-testid="workbench-series">
            Plan a series
          </Button>
        )}
      </div>
      {session.idea && <AboutIdea idea={session.idea} />}
    </header>
  )
}

/** The words of the idea and the posts made from it, under the title row. */
function AboutIdea({ idea }: { idea: NonNullable<StudioSessionDetail['idea']> }) {
  return (
    <>
      {idea.detail && <IdeaDetail key={idea.id} detail={idea.detail} />}
      <IdeaPosts idea={idea} postHrefOf={postHref} />
    </>
  )
}

/** The angle the post is made from, pinned under the header with the way to clear it; without one, what "Make the post" takes then. */
export function ChosenAngle({ chosen, disabled, onClear }: { chosen: StudioAngle | null; disabled: boolean; onClear: () => void }) {
  if (!chosen) {
    return (
      <p className="hint" data-testid="workbench-no-choice">
        No angle is chosen: “Make the post” takes the idea alone. Press “Use this angle” on a card to give the post form the angle too.
      </p>
    )
  }
  return (
    <div className="note good studio-chosen" role="status" data-testid="workbench-chosen">
      <div>
        <span>Chosen:</span> <strong data-no-i18n>{chosen.title}</strong>
      </div>
      <Button variant="quiet" onClick={onClear} disabled={disabled} data-testid="workbench-chosen-clear">
        Clear
      </Button>
    </div>
  )
}
