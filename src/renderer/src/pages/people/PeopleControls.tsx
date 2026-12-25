import { channelDisplayName } from '../../../../shared/channel-name'
import type { PeopleCounts, PeopleSort } from '../../../../shared/people'
import type { Channel } from '../../../../shared/types'
import { PERIODS, SORTS, chipModel, platformText, toggleChip, type PeopleFilters } from './people-view'

interface FilterOption {
  value: string
  label: string
}

/** A period as the value of its option: the whole time has no number of days and is the empty one. */
const periodValue = (days: number | null): string => (days === null ? '' : String(days))

const PERIOD_OPTIONS: readonly FilterOption[] = PERIODS.map((period) => ({ value: periodValue(period.days), label: period.label }))
const SORT_OPTIONS: readonly FilterOption[] = SORTS.map((sort) => ({ value: sort.id, label: sort.label }))

/** One choice of the row of filters. `all` is the option that narrows nothing, where the choice is not one of the options already. */
function FilterSelect({ label, value, all, options, onChoose, testId }: { label: string; value: string; all?: string; options: readonly FilterOption[]; onChoose: (value: string) => void; testId: string }) {
  return (
    <select className="input people-select" aria-label={label} value={value} onChange={(e) => onChoose(e.target.value)} data-testid={testId}>
      {all !== undefined && <option value="">{all}</option>}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

/**
 * What narrows the list: the search box, the platform, the channel, the period and the order in one row, and under it the chips (what the people did,
 * and the owner's own marks) with how many people each would show. Every control only changes the filters; the core answers.
 */
export function PeopleControls({
  filters,
  search,
  counts,
  platforms,
  knownPlatforms,
  channels,
  onSearch,
  onChange
}: {
  filters: PeopleFilters
  /** The search box as typed: the filters get it a moment later. */
  search: string
  counts: PeopleCounts | null
  /** The platforms the product's people are on. */
  platforms: readonly string[]
  knownPlatforms: readonly { platform: string; label: string }[]
  channels: readonly Pick<Channel, 'id' | 'name' | 'target'>[]
  onSearch: (text: string) => void
  onChange: (next: PeopleFilters) => void
}) {
  const platformOptions = platforms.map((platform) => ({ value: platform, label: platformText(platform, knownPlatforms) }))
  const channelOptions = channels.map((channel) => ({ value: channel.id, label: channelDisplayName(channel) }))
  return (
    <>
      <div className="people-bar" data-testid="people-bar">
        <input className="input people-search" type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search people" aria-label="Search people" data-testid="people-search" />
        <FilterSelect label="Platform" value={filters.platform} all="All platforms" options={platformOptions} onChoose={(platform) => onChange({ ...filters, platform })} testId="people-platform" />
        <FilterSelect label="Channel" value={filters.channelId} all="All channels" options={channelOptions} onChoose={(channelId) => onChange({ ...filters, channelId })} testId="people-channel" />
        <FilterSelect label="Period" value={periodValue(filters.sinceDays)} options={PERIOD_OPTIONS} onChoose={(days) => onChange({ ...filters, sinceDays: days === '' ? null : Number(days) })} testId="people-period" />
        <FilterSelect label="Sort" value={filters.sort} options={SORT_OPTIONS} onChoose={(sort) => onChange({ ...filters, sort: sort as PeopleSort })} testId="people-sort" />
      </div>
      <div className="segmented people-chips" role="group" aria-label="Show" data-testid="people-chips">
        {chipModel(counts, filters).map((chip) => (
          <button key={chip.id} type="button" className={`segmented-option${chip.on ? ' on' : ''}${chip.quiet ? ' quiet' : ''}`} aria-pressed={chip.on} onClick={() => onChange(toggleChip(filters, chip.id))} data-testid={`people-chip-${chip.id}`}>
            <span>{chip.label}</span>
            {chip.count !== null && <span className="people-chip-count">{chip.count}</span>}
          </button>
        ))}
      </div>
    </>
  )
}
