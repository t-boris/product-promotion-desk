import { PAYMENT_STATES, type AnalysisStory, type StudyDetail } from '../../../../shared/research'
import {
  DEFAULT_RESEARCH_FILTERS,
  drilldownSize,
  hasActiveFilters,
  storyVersions,
  researchRegions,
  regionKey,
  type InclusionFilter,
  type LabelsFilter,
  type OriginFilter,
  type PaymentFilter,
  type QuestionVersionFilter,
  type ResearchDrilldown,
  type ResearchFilters
} from '../../../../shared/research-filters'
import { Button } from '../../ui'
import { PAYMENT_LABELS } from './labels'

export function SharedFilterBar({
  study,
  stories,
  filters,
  drilldown,
  shownCount,
  showingAnswers = false,
  totalIncluded,
  onChange,
  onClearDrilldown
}: {
  study: StudyDetail
  stories: AnalysisStory[]
  filters: ResearchFilters
  drilldown: ResearchDrilldown | null
  shownCount: number
  showingAnswers?: boolean
  totalIncluded: number
  onChange: (next: ResearchFilters) => void
  onClearDrilldown: () => void
}) {
  const regions = researchRegions(stories).sort((a, b) => {
    if (a === '') return 1
    if (b === '') return -1
    return a.localeCompare(b)
  })
  const hasUnknownRegion = regions.includes('')
  const namedRegions = regions.filter(Boolean)
  const versions = [...new Set([
    ...study.history.map((entry) => entry.version),
    ...stories.flatMap(storyVersions)
  ])].sort((a, b) => b - a)
  const hasUnknownVersion = stories.some((story) => storyVersions(story).length === 0)
  const showVersions = versions.length > 1 || hasUnknownVersion
  const active = hasActiveFilters(filters)

  const patch = (fields: Partial<ResearchFilters>): void => {
    onChange({ ...filters, ...fields })
  }

  return (
    <div className="research-filter-bar" role="region" aria-label="Filters kept across tabs" data-testid="research-filter-bar">
      <div className="research-filter-row">
        <span className="muted small research-filter-title">Filters kept across tabs</span>
        <label className="research-filter-control">
          <span className="sr-only">Inclusion</span>
          <select
            aria-label="Inclusion"
            className="input research-filter-select"
            value={filters.inclusion}
            onChange={(event) => patch({ inclusion: event.target.value as InclusionFilter })}
            data-testid="research-filter-inclusion"
          >
            <option value="included">Included</option>
            <option value="all">All (incl. excluded & deleted)</option>
            <option value="excluded">Excluded or unverifiable</option>
          </select>
        </label>
        <label className="research-filter-control">
          <span className="sr-only">Region</span>
          <select
            aria-label="Region"
            className="input research-filter-select"
            value={filters.region === '*' ? '*' : regionKey(filters.region)}
            onChange={(event) => patch({ region: event.target.value })}
            data-testid="research-filter-region"
          >
            <option value="*">Region: any</option>
            {namedRegions.map((name) => (
              <option key={name} value={regionKey(name)} translate="no">{name}</option>
            ))}
            {filters.region !== '*' && filters.region !== '' && !namedRegions.some((name) => regionKey(name) === regionKey(filters.region)) && (
              <option value={regionKey(filters.region)} translate="no">{filters.region}</option>
            )}
            {(hasUnknownRegion || filters.region === '') && (
              <option value="">Region unknown</option>
            )}
          </select>
        </label>
        <label className="research-filter-control">
          <span className="sr-only">Origin</span>
          <select
            aria-label="Origin"
            className="input research-filter-select"
            value={filters.origin}
            onChange={(event) => patch({ origin: event.target.value as OriginFilter })}
            data-testid="research-filter-origin"
          >
            <option value="all">Origin: all</option>
            <option value="reply">Replies to your question</option>
            <option value="found">Found discussions</option>
            <option value="web_search">Web search</option>
            <option value="community">Chosen community</option>
            <option value="owner_link">Link you added</option>
          </select>
        </label>
        <label className="research-filter-control">
          <span className="sr-only">Payment status</span>
          <select
            aria-label="Payment status"
            className="input research-filter-select"
            value={filters.payment}
            onChange={(event) => patch({ payment: event.target.value as PaymentFilter })}
            data-testid="research-filter-payment"
          >
            <option value="all">Payment: all</option>
            {PAYMENT_STATES.map((state) => (
              <option key={state} value={state}>{PAYMENT_LABELS[state]}</option>
            ))}
          </select>
        </label>
        <label className="research-filter-control">
          <span className="sr-only">Labels</span>
          <select
            aria-label="Labels"
            className="input research-filter-select"
            value={filters.labels}
            onChange={(event) => patch({ labels: event.target.value as LabelsFilter })}
            data-testid="research-filter-labels"
          >
            <option value="all">Labels: all</option>
            <option value="unconfirmed">Unconfirmed labels</option>
            <option value="confirmed">All labels confirmed</option>
            <option value="pending">Labels awaiting extraction</option>
          </select>
        </label>
        {showVersions && (
          <label className="research-filter-control">
            <span className="sr-only">Question version</span>
            <select
              aria-label="Question version"
              className="input research-filter-select"
              value={String(filters.questionVersion)}
              onChange={(event) => {
                const raw = event.target.value
                const next: QuestionVersionFilter = raw === 'all' || raw === 'unknown' ? raw : Number(raw)
                patch({ questionVersion: next })
              }}
              data-testid="research-filter-version"
            >
              <option value="all">Question version: all</option>
              {versions.map((version) => (
                <option key={version} value={String(version)}>v{version}</option>
              ))}
              {hasUnknownVersion && <option value="unknown">Version unknown</option>}
            </select>
          </label>
        )}
        {(active || drilldown) && (
          <Button
            variant="quiet"
            onClick={() => {
              onClearDrilldown()
              onChange(DEFAULT_RESEARCH_FILTERS)
            }}
            data-testid="research-filter-clear"
          >
            Clear filters
          </Button>
        )}
      </div>
      {(active || drilldown) && (
        <div className="muted small research-filter-summary" data-testid="research-filter-summary">
          {drilldown ? (
            <>
              <span>Exact record selection</span>: <strong><DrilldownLabel drilldown={drilldown} /></strong> ({drilldownSize(drilldown)})
            </>
          ) : showingAnswers && filters.inclusion !== 'included' ? (
            <>{shownCount} <span>stories match the active filters</span></>
          ) : (
            <>
              {shownCount} <span>of</span> {totalIncluded} <span>included stories match the active filters</span>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function DrilldownLabel({ drilldown }: { drilldown: ResearchDrilldown }) {
  return <><span>{drilldown.label}</span>{drilldown.detail && <> · <span translate={drilldown.detailLiteral ? 'no' : undefined}>{drilldown.detail}</span></>}</>
}
