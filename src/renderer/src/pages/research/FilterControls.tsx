import type { ReactNode } from 'react'
import { PAYMENT_STATES, type AnalysisStory, type StudyDetail } from '../../../../shared/research'
import {
  storyVersions,
  researchRegions,
  regionKey,
  type InclusionFilter,
  type LabelsFilter,
  type OriginFilter,
  type PaymentFilter,
  type QuestionVersionFilter,
  type ResearchFilters
} from '../../../../shared/research-filters'
import { PAYMENT_LABELS } from './labels'

interface ControlProps {
  filters: ResearchFilters
  patch: (fields: Partial<ResearchFilters>) => void
}

/** One filter of the bar: a select whose name only a screen reader says, so the bar stays short. */
function FilterSelect({ label, value, testId, onChange, children }: {
  label: string
  value: string
  testId: string
  onChange: (value: string) => void
  children: ReactNode
}) {
  return (
    <label className="research-filter-control">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        className="input research-filter-select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={testId}
      >
        {children}
      </select>
    </label>
  )
}

export function InclusionControl({ filters, patch }: ControlProps) {
  return (
    <FilterSelect label="Inclusion" value={filters.inclusion} testId="research-filter-inclusion"
      onChange={(value) => patch({ inclusion: value as InclusionFilter })}>
      <option value="included">Included</option>
      <option value="all">All (incl. excluded & deleted)</option>
      <option value="excluded">Excluded or unverifiable</option>
    </FilterSelect>
  )
}

export function RegionControl({ stories, filters, patch }: ControlProps & { stories: AnalysisStory[] }) {
  const regions = researchRegions(stories)
  const named = regions.filter(Boolean).sort((a, b) => a.localeCompare(b))
  const chosen = filters.region
  // The applied region keeps its option when no story has it any more, so the control always shows what is applied.
  const chosenIsGone = chosen !== '*' && chosen !== '' && !named.some((name) => regionKey(name) === regionKey(chosen))
  return (
    <FilterSelect label="Region" value={chosen === '*' ? '*' : regionKey(chosen)} testId="research-filter-region"
      onChange={(value) => patch({ region: value })}>
      <option value="*">Region: any</option>
      {named.map((name) => (
        <option key={name} value={regionKey(name)} translate="no">{name}</option>
      ))}
      {chosenIsGone && <option value={regionKey(chosen)} translate="no">{chosen}</option>}
      {(regions.includes('') || chosen === '') && <option value="">Region unknown</option>}
    </FilterSelect>
  )
}

export function OriginControl({ filters, patch }: ControlProps) {
  return (
    <FilterSelect label="Origin" value={filters.origin} testId="research-filter-origin"
      onChange={(value) => patch({ origin: value as OriginFilter })}>
      <option value="all">Origin: all</option>
      <option value="reply">Replies to your question</option>
      <option value="found">Found discussions</option>
      <option value="web_search">Web search</option>
      <option value="community">Chosen community</option>
      <option value="owner_link">Link you added</option>
    </FilterSelect>
  )
}

export function PaymentControl({ filters, patch }: ControlProps) {
  return (
    <FilterSelect label="Payment status" value={filters.payment} testId="research-filter-payment"
      onChange={(value) => patch({ payment: value as PaymentFilter })}>
      <option value="all">Payment: all</option>
      {PAYMENT_STATES.map((state) => (
        <option key={state} value={state}>{PAYMENT_LABELS[state]}</option>
      ))}
    </FilterSelect>
  )
}

export function LabelsControl({ filters, patch }: ControlProps) {
  return (
    <FilterSelect label="Labels" value={filters.labels} testId="research-filter-labels"
      onChange={(value) => patch({ labels: value as LabelsFilter })}>
      <option value="all">Labels: all</option>
      <option value="unconfirmed">Not checked by you</option>
      <option value="confirmed">Checked by you</option>
      <option value="pending">Labels awaiting extraction</option>
    </FilterSelect>
  )
}

const versionFilter = (value: string): QuestionVersionFilter => value === 'all' || value === 'unknown' ? value : Number(value)

/** Offered only when there is a choice: more than one version of the question, or stories that do not say theirs. */
export function VersionControl({ study, stories, filters, patch }: ControlProps & { study: StudyDetail; stories: AnalysisStory[] }) {
  const versions = [...new Set([
    ...study.history.map((entry) => entry.version),
    ...stories.flatMap(storyVersions)
  ])].sort((a, b) => b - a)
  const hasUnknownVersion = stories.some((story) => storyVersions(story).length === 0)
  if (versions.length <= 1 && !hasUnknownVersion) return null
  return (
    <FilterSelect label="Question version" value={String(filters.questionVersion)} testId="research-filter-version"
      onChange={(value) => patch({ questionVersion: versionFilter(value) })}>
      <option value="all">Question version: all</option>
      {versions.map((version) => (
        <option key={version} value={String(version)}>v{version}</option>
      ))}
      {hasUnknownVersion && <option value="unknown">Version unknown</option>}
    </FilterSelect>
  )
}
