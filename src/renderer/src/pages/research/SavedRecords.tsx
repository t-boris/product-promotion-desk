import type { AnalysisStory } from '../../../../shared/research'
import { hasClassification } from '../../../../shared/research-filters'
import { Badge, Button, Card, Hint } from '../../ui'
import { ShowMore } from '../ShowMore'
import { EvidenceSummary, PAYMENT_LABELS, ResearchAddressLink, ReviewBadge, SCENARIO_LABELS, STANCE_LABELS } from './labels'
import { PrivacyRedactedHint } from './Records'
import type { StoryList } from './useAnswerLists'

function SavedLabels({ story }: { story: AnalysisStory }) {
  return (
    <div className="row">
      <Badge>{hasClassification(story, 'scenario') ? SCENARIO_LABELS[story.scenario] : 'Scenario label awaiting extraction'}</Badge>
      <ReviewBadge review={story.reviews.scenario} />
      <Badge>{hasClassification(story, 'payment') ? PAYMENT_LABELS[story.payment] : 'Payment label awaiting extraction'}</Badge>
      <ReviewBadge review={story.reviews.payment} />
    </div>
  )
}

function SavedRecord({ story, gone }: { story: AnalysisStory; gone: boolean }) {
  return (
    <div className="stack source-row" data-testid="research-saved-record">
      <strong><EvidenceSummary text={story.evidence.summary} /></strong>
      <ResearchAddressLink url={story.evidence.url} />
      {gone && <Badge tone="warn">No longer verifiable</Badge>}
      <SavedLabels story={story} />
      <p translate="no">{story.evidence.relevance}</p>
      {story.stances.map((stance) => (
        <div key={`${stance.id}:${stance.questionVersion}`} className="row">
          <span translate="no">{stance.statement}</span>
          <span>v{stance.questionVersion}</span>
          <Badge>{STANCE_LABELS[stance.stance]}</Badge>
          <ReviewBadge review={stance.review} />
        </div>
      ))}
    </div>
  )
}

/** The records of a saved conclusion as they were then. Only whether the source can still be opened is taken from today's stories. */
export function SavedRecords({
  records,
  liveStories,
  privacyRedacted,
  onClear
}: {
  records: StoryList
  liveStories: AnalysisStory[]
  privacyRedacted: boolean | undefined
  onClear: () => void
}) {
  const isGone = (story: AnalysisStory) => liveStories.find((live) => live.evidence.id === story.evidence.id)?.evidence.source === 'unverifiable'
  return (
    <Card title="Saved conclusion records">
      <Hint>These records show the evidence and labels as they were when this conclusion was saved.</Hint>
      {privacyRedacted && <PrivacyRedactedHint />}
      <Button variant="quiet" onClick={onClear}>Clear selection</Button>
      {records.visible.map((story) => <SavedRecord key={story.evidence.id} story={story} gone={isGone(story)} />)}
      <ShowMore hidden={records.hidden} total={records.total} onMore={records.more} testId="research-saved-more" />
    </Card>
  )
}
