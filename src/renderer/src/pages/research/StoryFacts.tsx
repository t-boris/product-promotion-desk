// The small facts of a story that both the list of answers and the pane beside it show.

import type { AnalysisStory, Evidence } from '../../../../shared/research'
import { Button } from '../../ui'
import { publicationDate } from './labels'

export function RegionAndDate({ evidence }: { evidence: Evidence }) {
  return (
    <>
      <span>{evidence.region ? <span translate="no">{evidence.region}</span> : 'Region unknown'}</span>
      <span>·</span>
      <span>{evidence.publishedAt ? publicationDate(evidence.publishedAt) : 'Date unknown'}</span>
    </>
  )
}

/** Why the labels of a story are not all there yet. */
export function pendingLabelsText(story: AnalysisStory): string {
  return story.awaitingSourceRefresh ? 'Some replies need a complete source refresh before AI labelling.' : 'Labels awaiting extraction'
}

/** Takes a story out of the sample, or puts it back. */
export function IncludeButton({
  evidence,
  busy,
  restoreVariant,
  testId,
  onInclude
}: {
  evidence: Evidence
  busy: boolean
  restoreVariant: 'quiet' | 'secondary'
  /** The start of the test id: `-exclude` or `-restore` is added to it. */
  testId: string
  onInclude: (included: boolean) => void
}) {
  const { included } = evidence
  return (
    <Button
      variant={included ? 'quiet' : restoreVariant}
      disabled={busy}
      onClick={() => onInclude(!included)}
      data-testid={`${testId}-${included ? 'exclude' : 'restore'}`}
    >
      {included ? 'Exclude' : 'Restore'}
    </Button>
  )
}
