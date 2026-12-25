import { hasActiveFilters, type EmptySetReason, type ResearchDrilldown, type ResearchFilters } from '../../../../shared/research-filters'
import { Button, EmptyState } from '../../ui'

const REASON_TEXT: Record<EmptySetReason, string> = {
  filtered_out: 'This is not evidence of zero demand — only that the active filters match no story in the current sample.',
  excluded_only_filter: 'There are no excluded or unverifiable stories matching the active filters.',
  all_excluded_or_deleted: 'All collected stories are excluded or unavailable. This is not evidence of zero demand.',
  no_stories: 'Run a read-only search, link an existing thread, or attach a manual verifiable link to collect buyer stories.'
}

interface NoAnswersProps {
  reason: EmptySetReason | null
  filters: ResearchFilters
  drilldown: ResearchDrilldown | null
  searchOpen: boolean
  onClearDrilldown: () => void
  onClearFilters: () => void
  onFindStories: () => void
}

function titleOf({ reason, filters, drilldown }: NoAnswersProps): string {
  if (reason === 'all_excluded_or_deleted' && !drilldown) return 'No included verifiable stories'
  return hasActiveFilters(filters) || drilldown ? 'No records match these filters' : 'No stories collected yet'
}

/** The one step that brings stories back: drop the selection, drop the filters, or collect the first ones. */
function NextStep({ filters, drilldown, searchOpen, onClearDrilldown, onClearFilters, onFindStories }: NoAnswersProps) {
  if (drilldown) return <Button variant="secondary" onClick={onClearDrilldown}>Clear selection</Button>
  if (hasActiveFilters(filters)) return <Button variant="secondary" onClick={onClearFilters}>Clear filters</Button>
  return <Button variant={searchOpen ? 'secondary' : 'primary'} onClick={onFindStories}>Find stories</Button>
}

/** The Answers tab with no story to show, not even an excluded one: why, and what to do. */
export function NoAnswers(props: NoAnswersProps) {
  return (
    <EmptyState title={titleOf(props)} art="list" action={<NextStep {...props} />}>
      {props.drilldown ? 'None of the selected records remain in this study.' : REASON_TEXT[props.reason ?? 'no_stories']}
    </EmptyState>
  )
}
