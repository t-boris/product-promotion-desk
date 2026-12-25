import type { ReactNode } from 'react'
import { STANCES, type AnalysisStory, type AssumptionSummary, type LabelReviewInput, type Stance, type StoryStance } from '../../../../shared/research'
import { stanceAwaitingAi } from '../../../../shared/research-filters'
import { Badge, Button, Hint } from '../../ui'
import { ReviewBadge, STANCE_LABELS } from './labels'

function StanceChoices({ statement, chosen, busy, onChoose }: { statement: string; chosen: Stance | null; busy: boolean; onChoose: (stance: Stance) => void }) {
  return (
    <div className="segmented" role="group" aria-label={statement}>
      {STANCES.map((choice) => (
        <button
          key={choice}
          type="button"
          disabled={busy}
          aria-pressed={chosen === choice}
          className={`segmented-option${chosen === choice ? ' on' : ''}`}
          onClick={() => onChoose(choice)}
          data-testid={`research-stance-${choice}`}
        >
          {STANCE_LABELS[choice]}
        </button>
      ))}
    </div>
  )
}

function StanceRow({ statement, version, mark, children }: { statement: string; version: number; mark: ReactNode; children: ReactNode }) {
  return (
    <div className="research-stance-row" data-testid="research-stance-row">
      <div className="research-stance-head">
        <span translate="no">{statement}</span>
        <span className="muted small">v{version}</span>
        {mark}
      </div>
      <div className="row research-stance-controls">{children}</div>
    </div>
  )
}

interface ReviewProps {
  busy: boolean
  onReviewLabel: (input: LabelReviewInput) => Promise<unknown>
}

function LinkedStance({ stance, waiting, busy, onReviewLabel }: ReviewProps & { stance: StoryStance; /** The AI has not labelled this link yet: its value is a placeholder. */ waiting: boolean }) {
  const review = (value: Stance | null) =>
    void onReviewLabel({ label: 'stance', assumptionId: stance.id, questionVersion: stance.questionVersion, expectedValue: stance.stance, value })
  return (
    <StanceRow
      statement={stance.statement}
      version={stance.questionVersion}
      mark={waiting ? <Badge tone="warn">Labels awaiting extraction</Badge> : <ReviewBadge review={stance.review} />}
    >
      <StanceChoices statement={stance.statement} chosen={waiting ? null : stance.stance} busy={busy} onChoose={review} />
      {stance.review !== 'unconfirmed' && (
        <Button variant="quiet" disabled={busy} onClick={() => review(null)}>
          Revert to AI
        </Button>
      )}
    </StanceRow>
  )
}

function UnlinkedStance({ assumption, version, busy, onReviewLabel }: ReviewProps & { assumption: AssumptionSummary; version: number }) {
  const link = (value: Stance) => void onReviewLabel({ label: 'stance', assumptionId: assumption.id, questionVersion: version, expectedValue: '', value })
  return (
    <StanceRow statement={assumption.statement} version={version} mark={<Badge>Not linked yet</Badge>}>
      <StanceChoices statement={assumption.statement} chosen={null} busy={busy} onChoose={link} />
    </StanceRow>
  )
}

/** What the story says about each assumption, with the assumptions of the current question it is not linked to yet. */
export function StoryStances({ story, unlinked, version, ...review }: ReviewProps & { story: AnalysisStory; unlinked: AssumptionSummary[]; /** The current question version. */ version: number }) {
  return (
    <div className="stack" data-testid="research-story-stances">
      <h4>Stance toward assumptions</h4>
      {story.stances.length === 0 && unlinked.length === 0 && (
        <Hint>No assumptions in this study yet. Add assumptions in the Assumptions tab.</Hint>
      )}
      {story.stances.map((stance) => (
        <LinkedStance key={`${stance.id}:${stance.questionVersion}`} stance={stance} waiting={stanceAwaitingAi(story, stance)} {...review} />
      ))}
      {unlinked.map((assumption) => (
        <UnlinkedStance key={`${assumption.id}:${version}`} assumption={assumption} version={version} {...review} />
      ))}
    </div>
  )
}
