import { useState } from 'react'
import type { AnalysisStory, AssumptionSummary, Evidence, EvidenceCorrections, StudyDetail } from '../../../../shared/research'
import { effectiveStoryOrigin, storyVersions, type QuestionVersionFilter } from '../../../../shared/research-filters'
import { useT } from '../../i18n'
import { Badge, Button, Card, Hint } from '../../ui'
import { EvidenceSummary, ORIGIN_LABELS, ResearchAddressLink, evidenceDisplayText } from './labels'
import { CorrectionForm } from './Sources'
import { IncludeButton, RegionAndDate } from './StoryFacts'
import { StoryLabels } from './StoryLabels'
import { StoryReplyContext, type ReplyEntry } from './StoryReplyContext'
import { StoryStances } from './StoryStances'
import { StoryTranslation } from './StoryTranslation'
import type { AnswerActions } from './useAnswerActions'

const isGone = (evidence: Evidence): boolean => evidence.source === 'unverifiable'

function inclusionText(evidence: Evidence): string {
  if (evidence.counts) return 'Included'
  return isGone(evidence) ? 'No longer verifiable' : 'Excluded by you'
}

function StoryOrigin({ story }: { story: AnalysisStory }) {
  const { evidence } = story
  const origin = effectiveStoryOrigin(story)
  const versions = storyVersions(story)
  return (
    <div className="row muted small">
      <Badge tone="info">{ORIGIN_LABELS[origin]}</Badge>
      {origin !== evidence.origin && <span><span>Originally found through</span> <span>{ORIGIN_LABELS[evidence.origin]}</span></span>}
      {versions.length ? (
        <span><span>Question version</span> {versions.map((version) => 'v' + version).join(', ')}</span>
      ) : (
        <span>Version unknown</span>
      )}
      <span>·</span>
      <RegionAndDate evidence={evidence} />
      {evidence.channel && <><span>·</span><span translate="no">{evidence.channel}</span></>}
    </div>
  )
}

/** What is stored of the source: the summary, why it was included and one short quote. */
function StoryText({ evidence }: { evidence: Evidence }) {
  return (
    <>
      <p><EvidenceSummary text={evidence.summary} /></p>
      {evidence.relevance && (
        <p className="small">
          <strong>Why included</strong>: <EvidenceSummary text={evidence.relevance} />
        </p>
      )}
      {evidence.quote && (
        <p className="source-quote">
          <span translate="no">“{evidence.quote}”</span>{' '}
          <span className="muted small">key quote, personal data removed</span>
        </p>
      )}
      <p className="muted small">
        Only the summary, these fields, one short quote and the link are stored. Full text, children's names, contacts and exact birth dates are never kept.
      </p>
    </>
  )
}

/** `onCorrect` resolves true when the correction was saved, so the form closes only then. */
function MetaCorrection({ evidence, busy, onCorrect }: { evidence: Evidence; busy: boolean; onCorrect: (changes: EvidenceCorrections) => Promise<boolean> }) {
  // The pane is keyed by the story, so an open correction form belongs to this story and closes when another one is chosen.
  const [editing, setEditing] = useState(false)
  if (!editing) {
    return (
      <div className="row">
        <Button variant="quiet" disabled={busy} onClick={() => setEditing(true)} data-testid="research-source-correct">
          Correct source metadata
        </Button>
      </div>
    )
  }
  const save = async (changes: EvidenceCorrections): Promise<void> => {
    if (await onCorrect(changes)) setEditing(false)
  }
  return <CorrectionForm item={evidence} busy={busy} onCancel={() => setEditing(false)} onSave={save} />
}

interface StoryDetailProps {
  study: StudyDetail
  story: AnalysisStory
  assumptions: AssumptionSummary[]
  questionVersion: QuestionVersionFilter
  replyEntry: ReplyEntry | undefined
  clarificationSuggestion: string
  actions: AnswerActions
  onReload: () => void
}

/**
 * Show all existing stances on this story (preserving their original questionVersion),
 * plus any current-question assumption not yet linked to this story at any version.
 */
function unlinkedAssumptions({ study, story, assumptions, questionVersion }: StoryDetailProps): AssumptionSummary[] {
  if (questionVersion !== 'all' && questionVersion !== study.version) return []
  return assumptions.filter((a) => a.inCurrentQuestion && !story.stances.some((s) => s.id === a.id))
}

/** The story chosen in the list: its source, its labels and what it says about the assumptions. */
export function StoryDetailPane(props: StoryDetailProps) {
  const t = useT()
  const { study, story, replyEntry, actions } = props
  const { evidence } = story
  const { busy } = actions
  const reviewLabel: Parameters<typeof StoryLabels>[0]['onReviewLabel'] = (input) => actions.reviewLabel(evidence.id, input)

  return (
    <Card
      title={evidenceDisplayText(evidence.title || evidence.summary, t)}
      actions={
        <div className="row">
          <Badge tone={evidence.counts ? 'good' : 'warn'}>{inclusionText(evidence)}</Badge>
          <IncludeButton
            evidence={evidence}
            busy={busy}
            restoreVariant="secondary"
            testId="research-detail"
            onInclude={(included) => void actions.setIncluded(evidence, included)}
          />
        </div>
      }
    >
      <div className="stack">
        <StoryOrigin story={story} />
        <div><ResearchAddressLink url={evidence.url} testId="research-source-link" /></div>
        {isGone(evidence) && (
          <Hint tone="warn">
            No longer verifiable. Not used in new conclusions. Earlier conclusions are unchanged.
          </Hint>
        )}
        <StoryText evidence={evidence} />
        <MetaCorrection evidence={evidence} busy={busy} onCorrect={async (changes) => (await actions.correctMeta(evidence, changes)) === true} />
        <StoryTranslation key={evidence.updatedAt} study={study} evidence={evidence} />
        <StoryLabels story={story} busy={busy} onReviewLabel={reviewLabel} onConfirmStory={() => void actions.confirmStory(evidence.id)} />
        <StoryStances story={story} unlinked={unlinkedAssumptions(props)} version={study.version} busy={busy} onReviewLabel={reviewLabel} />
        {replyEntry && <StoryReplyContext study={study} entry={replyEntry} suggestion={props.clarificationSuggestion} onReload={props.onReload} />}
      </div>
    </Card>
  )
}
