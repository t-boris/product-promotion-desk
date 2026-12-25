import type { AnalysisStory } from '../../../../shared/research'
import { hasActiveFilters, type EmptySetReason, type ResearchFilters } from '../../../../shared/research-filters'
import { Button, EmptyState } from '../../ui'

const EMPTY_TITLES: Record<EmptySetReason, string> = {
  excluded_only_filter: 'Excluded stories are not counted in statistics',
  filtered_out: 'No records match these filters',
  all_excluded_or_deleted: 'No included verifiable stories',
  no_stories: 'No stories collected yet'
}

interface WayOutProps {
  reason: EmptySetReason
  filters: ResearchFilters
  onClearFilters: () => void
  onShowIncluded: () => void
  onFindStories: () => void
}

/** Statistics with nothing to count: why, that this is no proof of zero demand, and the one action that changes it. */
export function StatisticsEmpty({ allStories, ...wayOut }: WayOutProps & { allStories: AnalysisStory[] }) {
  return (
    <div className="stack" data-testid="research-panel-statistics">
      <EmptyState title={EMPTY_TITLES[wayOut.reason]} art="list" action={<WayOut {...wayOut} />}>
        <EmptyReason reason={wayOut.reason} allStories={allStories} />
      </EmptyState>
    </div>
  )
}

function WayOut({ reason, filters, onClearFilters, onShowIncluded, onFindStories }: WayOutProps) {
  if (reason === 'excluded_only_filter') {
    return <Button variant="secondary" onClick={onShowIncluded} data-testid="research-stats-show-included">Show included stories</Button>
  }
  if (hasActiveFilters(filters)) {
    return <Button variant="secondary" onClick={onClearFilters} data-testid="research-stats-clear-filters">Clear filters</Button>
  }
  return <Button variant="primary" onClick={onFindStories}>Find stories</Button>
}

function EmptyReason({ reason, allStories }: { reason: EmptySetReason; allStories: AnalysisStory[] }) {
  switch (reason) {
    case 'excluded_only_filter':
      return <>Excluded and unverifiable stories do not enter analysis statistics. Switch the inclusion filter back to Included to view sample statistics.</>
    case 'filtered_out':
      return (
        <>
          {allStories.filter((story) => story.evidence.counts).length} <span>stories are included, but none matches the active filters.</span>{' '}
          <strong>This is not evidence of zero demand</strong> — <span>only that the sample has no such record.</span>
        </>
      )
    case 'all_excluded_or_deleted':
      return (
        <>
          {allStories.length} <span>collected stories are excluded or no longer verifiable.</span>{' '}
          <strong>This is not evidence of zero demand.</strong>
        </>
      )
    case 'no_stories':
      return (
        <>
          <span>No buyer stories have been collected for this study yet.</span>{' '}
          <strong>This is not evidence of zero demand.</strong>
        </>
      )
  }
}
