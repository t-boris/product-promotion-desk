import type { AnalysisStory, StudyDetail } from '../../../../shared/research'
import {
  DEFAULT_RESEARCH_FILTERS,
  drilldownSize,
  hasActiveFilters,
  type ResearchDrilldown,
  type ResearchFilters
} from '../../../../shared/research-filters'
import { Button } from '../../ui'
import { InclusionControl, LabelsControl, OriginControl, PaymentControl, RegionControl, VersionControl } from './FilterControls'

interface ShownStories {
  filters: ResearchFilters
  drilldown: ResearchDrilldown | null
  shownCount: number
  showingAnswers?: boolean
  totalIncluded: number
}

interface SharedFilterBarProps extends ShownStories {
  study: StudyDetail
  stories: AnalysisStory[]
  onChange: (next: ResearchFilters) => void
  onClearDrilldown: () => void
}

export function SharedFilterBar({ study, stories, onChange, onClearDrilldown, ...shown }: SharedFilterBarProps) {
  const { filters, drilldown } = shown
  const narrowed = hasActiveFilters(filters) || !!drilldown
  const patch = (fields: Partial<ResearchFilters>): void => {
    onChange({ ...filters, ...fields })
  }
  const clear = (): void => {
    onClearDrilldown()
    onChange(DEFAULT_RESEARCH_FILTERS)
  }

  return (
    <div className="research-filter-bar" role="region" aria-label="Filters kept across tabs" data-testid="research-filter-bar">
      <div className="research-filter-row">
        <span className="muted small research-filter-title">Filters kept across tabs</span>
        <InclusionControl filters={filters} patch={patch} />
        <RegionControl stories={stories} filters={filters} patch={patch} />
        <OriginControl filters={filters} patch={patch} />
        <PaymentControl filters={filters} patch={patch} />
        <LabelsControl filters={filters} patch={patch} />
        <VersionControl study={study} stories={stories} filters={filters} patch={patch} />
        {narrowed && <Button variant="quiet" onClick={clear} data-testid="research-filter-clear">Clear filters</Button>}
      </div>
      {narrowed && (
        <div className="muted small research-filter-summary" data-testid="research-filter-summary">
          <FilterSummary {...shown} />
        </div>
      )}
    </div>
  )
}

/** What the filters leave on the screen, in one line. */
function FilterSummary({ filters, drilldown, shownCount, showingAnswers = false, totalIncluded }: ShownStories) {
  if (drilldown) {
    return <><span>Exact record selection</span>: <strong><DrilldownLabel drilldown={drilldown} /></strong> ({drilldownSize(drilldown)})</>
  }
  if (showingAnswers && filters.inclusion !== 'included') {
    return <>{shownCount} <span>stories match the active filters</span></>
  }
  return <>{shownCount} <span>of</span> {totalIncluded} <span>included stories match the active filters</span></>
}

export function DrilldownLabel({ drilldown }: { drilldown: ResearchDrilldown }) {
  return <><span>{drilldown.label}</span>{drilldown.detail && <> · <span translate={drilldown.detailLiteral ? 'no' : undefined}>{drilldown.detail}</span></>}</>
}
