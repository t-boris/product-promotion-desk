import { PAYMENT_STATES, STORY_LABELS, STORY_SCENARIOS, type AnalysisStory, type LabelReviewInput, type StoryLabel } from '../../../../shared/research'
import { labelAwaitingAi, storyLabelsPending, storyUnconfirmedLabelCount } from '../../../../shared/research-filters'
import { Badge, Button, Hint } from '../../ui'
import { LABEL_NAMES } from './labels'
import { LabelRow } from './LabelRow'
import { pendingLabelsText } from './StoryFacts'

/** The labels chosen from a closed list; the others are free text. */
const LABEL_OPTIONS: Partial<Record<StoryLabel, readonly string[]>> = {
  payment: PAYMENT_STATES,
  scenario: STORY_SCENARIOS
}

function labelValues(story: AnalysisStory): Record<StoryLabel, string> {
  return {
    ...story.evidence,
    payment: story.payment,
    price: story.price ?? '',
    scenario: story.scenario,
    theme: story.theme
  }
}

interface StoryLabelsProps {
  story: AnalysisStory
  busy: boolean
  onReviewLabel: (input: LabelReviewInput) => Promise<unknown>
  /** The owner looked at the story and found its labels right: all of them are confirmed in one step. */
  onConfirmStory: () => void
}

function LabelsCheck({ story, busy, onConfirmStory }: Omit<StoryLabelsProps, 'onReviewLabel'>) {
  if (storyUnconfirmedLabelCount(story) > 0) {
    return (
      <div className="row">
        <span className="muted small">The AI's labels are used as they are. Correct what is wrong; nothing has to be confirmed.</span>
        <Button variant="quiet" disabled={busy} onClick={onConfirmStory} data-testid="research-story-confirm">All labels are right</Button>
      </div>
    )
  }
  return story.labelled ? <div><Badge tone="good">Checked by you</Badge></div> : null
}

export function StoryLabels({ story, busy, onReviewLabel, onConfirmStory }: StoryLabelsProps) {
  const values = labelValues(story)
  return (
    <div className="stack" data-testid="research-story-labels">
      <h4>Story labels</h4>
      {storyLabelsPending(story) && <Hint tone="warn">{pendingLabelsText(story)}</Hint>}
      <LabelsCheck story={story} busy={busy} onConfirmStory={onConfirmStory} />
      {STORY_LABELS.map((label) => (
        <LabelRow
          key={label}
          title={LABEL_NAMES[label]}
          value={values[label]}
          review={story.reviews[label]}
          pending={labelAwaitingAi(story, label)}
          options={LABEL_OPTIONS[label]}
          busy={busy}
          onReview={(value) => onReviewLabel({ label, expectedValue: values[label], value })}
        />
      ))}
    </div>
  )
}
