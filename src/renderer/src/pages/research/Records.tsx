// The stories behind a number, and the notes that go with a sample. Shared by the conclusions and the summary of an analysis.

import type { AnalysisResult, AnalysisStory, ResearchSample } from '../../../../shared/research'
import { effectiveStoryOrigin } from '../../../../shared/research-filters'
import { Badge, Hint } from '../../ui'
import { CollectionIssue, EvidenceSummary, ORIGIN_LABELS, ResearchAddressLink } from './labels'

export function References({ ids, stories }: { ids: string[]; stories: AnalysisStory[] }) {
  const wanted = new Set(ids)
  return (
    <ul className="study-history">
      {stories.filter((s) => wanted.has(s.evidence.id)).map((story) => (
        <li key={story.evidence.id}>
          <Badge>{ORIGIN_LABELS[effectiveStoryOrigin(story)]}</Badge>{' '}
          <EvidenceSummary text={story.evidence.summary} />{' '}
          <ResearchAddressLink url={story.evidence.url} />
        </li>
      ))}
    </ul>
  )
}

/** The sources that could not be read to the end; nothing when all were. */
export function CollectionIssues({ issues }: { issues: AnalysisResult['collectionIssues'] }) {
  if (issues.length === 0) return null
  return (
    <div className="stack">
      <Hint tone="warn">Some sources could not be collected completely. The successful evidence is retained.</Hint>
      <ul className="study-history">
        {issues.map((issue, index) => <li key={index}><CollectionIssue {...issue} /></li>)}
      </ul>
    </div>
  )
}

export function PendingLabelsHint({ sample }: { sample: ResearchSample }) {
  if (sample.pendingLabels.evidenceIds.length === 0) return null
  return <Hint>Stories with payment or scenario labels awaiting extraction are omitted from the corresponding breakdown until labelled.</Hint>
}

export function PrivacyRedactedHint() {
  return <Hint tone="warn">Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.</Hint>
}
