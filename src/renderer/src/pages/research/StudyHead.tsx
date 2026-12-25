import type { ResearchStage, StudyDetail } from '../../../../shared/research'
import type { Product } from '../../../../shared/types'
import { Button, ConfirmAction, Hint, ObjectHeader, formatTime } from '../../ui'
import { studyStoppedReason } from './labels'
import { STAGE_LABELS } from './StudyForm'
import { StudyStatus } from './StudyStatus'
import type { OpenStudy, StudyActions } from './study-state'

const PROGRESS_STAGES: readonly ResearchStage[] = ['question', 'search', 'own_question', 'replies', 'summary', 'decision']

/** The top of a study: its question with what can be done to it, what the owner stated about it, and the stage it is at. */
export function StudyHead({ product, open, actions }: { product: Product; open: OpenStudy; actions: StudyActions }) {
  const { study } = open
  const stopped = studyStoppedReason(study)
  return (
    <div className="study-head" data-testid="research-study-header">
      <ObjectHeader title={<span translate="no">{study.question}</span>} actions={<StudyButtons open={open} actions={actions} stopped={!!stopped} />} />

      {stopped && <Hint tone="warn" data-testid="research-stopped-reason">{stopped}</Hint>}

      <StudyFacts product={product} study={study} />
      <StudyStages study={study} />
    </div>
  )
}

function StudyButtons({ open, actions, stopped }: { open: OpenStudy; actions: StudyActions; stopped: boolean }) {
  const { study, data, screen, moves } = open
  const { busy } = actions
  const hasThreads = (data.replies.data?.threads.length ?? 0) > 0
  const edit = (): void => {
    screen.setSaved(false)
    screen.setEditing(study)
  }
  return (
    <>
      <Button disabled={busy} onClick={moves.findStories} data-testid="research-action-find">
        Find stories
      </Button>
      <Button disabled={busy} onClick={() => moves.selectTab('questions')} data-testid="research-action-ask">
        Ask a question
      </Button>
      {hasThreads && (
        <Button disabled={busy || stopped} onClick={() => void actions.refreshReplies()} data-testid="research-action-refresh">
          Refresh replies
        </Button>
      )}
      <Button icon={study.paused ? 'play' : 'pause'} disabled={busy} onClick={() => void actions.pause(!study.paused)} data-testid="research-pause">
        {study.paused ? 'Resume' : 'Pause'}
      </Button>
      <Button disabled={busy} onClick={edit} data-testid="research-edit">
        Edit study
      </Button>
      <ConfirmAction
        label="Delete study"
        question="Delete this study for good? Its question, search plan, found stories with their labels, conclusions, decisions and drafts are deleted and cannot be brought back. Nothing on any site is touched."
        confirmLabel="Delete study"
        busyLabel="Deleting"
        variant="quiet"
        disabled={busy}
        onConfirm={() => actions.remove()}
        testId="research-delete"
        confirmTestId="research-delete-confirm"
      />
    </>
  )
}

/** The owner's own words, or that they stated nothing. */
function Stated({ value }: { value: string | null | undefined }) {
  return value ? <span translate="no">{value}</span> : <span className="muted">Not stated</span>
}

function StudyFacts({ product, study }: { product: Product; study: StudyDetail }) {
  const audienceLine = [study.audience, study.geography, study.language, study.period].filter(Boolean).join(' · ')
  return (
    <dl className="study-header-meta" data-testid="research-header-meta">
      <div>
        <dt className="muted small">Product</dt>
        <dd translate="no">{product.name}</dd>
      </div>
      <div>
        <dt className="muted small">Goal (decision)</dt>
        <dd><Stated value={study.pendingDecision} /></dd>
      </div>
      <div>
        <dt className="muted small">Audience</dt>
        <dd><Stated value={audienceLine} /></dd>
      </div>
      <div data-testid="research-header-condition">
        <dt className="muted small">What would change your mind</dt>
        <dd><Stated value={study.changeCondition} /></dd>
      </div>
      <div>
        <dt className="muted small">Status</dt>
        <dd><StudyStatus study={study} /></dd>
      </div>
      <div>
        <dt className="muted small">New replies</dt>
        <dd data-testid="research-header-replies">{study.newReplies}</dd>
      </div>
      <div>
        <dt className="muted small">Last update</dt>
        <dd>{formatTime(study.updatedAt)}</dd>
      </div>
    </dl>
  )
}

function StudyStages({ study }: { study: StudyDetail }) {
  const stageIndex = PROGRESS_STAGES.indexOf(study.stage)
  return (
    <ol className="research-stages" aria-label="Study stages">
      {PROGRESS_STAGES.map((stage, index) => {
        const done = study.stage === 'ended' || (stageIndex >= 0 && index < stageIndex)
        const current = study.stage === stage
        return (
          <li key={stage} className={current ? 'cur' : done ? 'done' : undefined} aria-current={current ? 'step' : undefined}>
            {STAGE_LABELS[stage]}
          </li>
        )
      })}
      {study.stage === 'ended' && (
        <li className="cur" aria-current="step">{STAGE_LABELS.ended}</li>
      )}
    </ol>
  )
}
