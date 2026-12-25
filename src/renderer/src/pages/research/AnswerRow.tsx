import type { AnalysisStory, Evidence, ResearchSample } from '../../../../shared/research'
import {
  effectiveStoryOrigin,
  hasClassification,
  storyLabelsPending,
  storyUnconfirmedLabelCount,
  storyVersions,
  versionScopedStory,
  type QuestionVersionFilter
} from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { Badge } from '../../ui'
import { ShowMore } from '../ShowMore'
import { EvidenceSummary, ORIGIN_LABELS, PAYMENT_LABELS, PAYMENT_TONE } from './labels'
import { IncludeButton, RegionAndDate, pendingLabelsText } from './StoryFacts'
import type { StoryList } from './useAnswerLists'

/** What every row of the Answers tab needs, whichever list it stands in. */
export interface AnswerRowContext {
  selectedId: Id | null
  questionVersion: QuestionVersionFilter
  sample: ResearchSample
  busy: boolean
  onSelect: (id: Id) => void
  onInclude: (evidence: Evidence, included: boolean) => void
}

function PaymentBadge({ story }: { story: AnalysisStory }) {
  if (!hasClassification(story, 'payment')) return <Badge tone="warn">Payment label awaiting extraction</Badge>
  return <Badge tone={PAYMENT_TONE[story.payment]}>{PAYMENT_LABELS[story.payment]}</Badge>
}

function MessageCount({ story, sample }: { story: AnalysisStory; sample: ResearchSample }) {
  const count = sample.messages.filter((unit) => unit.evidenceIds.includes(story.evidence.id)).length
  if (count <= 1) return null
  return (
    <>
      <span>·</span>
      <span>{count} <span>messages in one story</span></span>
    </>
  )
}

function AnswerMeta({ story, context }: { story: AnalysisStory; context: AnswerRowContext }) {
  const { evidence } = story
  const unconfirmed = storyUnconfirmedLabelCount(versionScopedStory(story, context.questionVersion))
  return (
    <div className="row muted small research-answer-meta">
      <PaymentBadge story={story} />
      <RegionAndDate evidence={evidence} />
      <MessageCount story={story} sample={context.sample} />
      {story.labelled && unconfirmed === 0 && <Badge tone="good">Checked by you</Badge>}
      {storyLabelsPending(story) && <Badge tone="warn">{pendingLabelsText(story)}</Badge>}
      {evidence.source === 'unverifiable' && <Badge tone="warn">No longer verifiable</Badge>}
      {!evidence.included && <Badge>Excluded by you</Badge>}
      {evidence.corrected.length > 0 && <Badge tone="good">Corrected by you</Badge>}
    </div>
  )
}

function OriginBadge({ story }: { story: AnalysisStory }) {
  const origin = effectiveStoryOrigin(story)
  const versions = storyVersions(story)
  return (
    <Badge tone={origin === 'reply' ? 'info' : 'neutral'}>
      <span>{ORIGIN_LABELS[origin]}</span>
      {versions.length ? ` · ${versions.map((version) => 'v' + version).join(', ')}` : ''}
    </Badge>
  )
}

function AnswerRow({ story, context }: { story: AnalysisStory; context: AnswerRowContext }) {
  const { evidence } = story
  const isSelected = context.selectedId === evidence.id
  return (
    <div
      className={`research-answer-row${isSelected ? ' selected' : ''}${evidence.counts ? '' : ' source-out'}`}
      data-testid="research-answer-row"
      data-evidence-id={evidence.id}
    >
      <div className="row source-top">
        <OriginBadge story={story} />
        <button
          type="button"
          className="link-btn research-answer-select"
          aria-current={isSelected ? 'true' : undefined}
          onClick={() => context.onSelect(evidence.id)}
          data-testid="research-answer-select"
        >
          <EvidenceSummary text={evidence.title || evidence.summary} />
        </button>
        <span className="source-actions">
          <IncludeButton
            evidence={evidence}
            busy={context.busy}
            restoreVariant="quiet"
            testId="research-source"
            onInclude={(included) => context.onInclude(evidence, included)}
          />
        </span>
      </div>
      <AnswerMeta story={story} context={context} />
    </div>
  )
}

/** The page of a list that is shown, and the button that shows more of it. */
export function AnswerRows({ list, context, moreTestId }: { list: StoryList; context: AnswerRowContext; moreTestId: string }) {
  return (
    <>
      {list.visible.map((story) => <AnswerRow key={story.evidence.id} story={story} context={context} />)}
      <ShowMore hidden={list.hidden} total={list.total} onMore={list.more} testId={moreTestId} />
    </>
  )
}
