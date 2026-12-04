import type { IdeaCounts, IdeaSort } from '../../../../shared/studio'
import { SORTS, chipModel, type IdeaFilters } from './studio-view'

/**
 * What narrows the board: the chips (what the owner said about the ideas, each with how many it would show), the search and the order. Every
 * control only changes the filters; the core answers.
 */
export function IdeaControls({
  filters,
  search,
  counts,
  onSearch,
  onChange
}: {
  filters: IdeaFilters
  /** The search box as typed: the filters get it a moment later. */ search: string
  counts: IdeaCounts | null
  onSearch: (text: string) => void
  onChange: (next: IdeaFilters) => void
}) {
  return (
    <div className="studio-controls" data-testid="studio-controls">
      <div className="segmented studio-chips" role="group" aria-label="Show" data-testid="studio-chips">
        {chipModel(counts, filters.status).map((chip) => (
          <button
            key={chip.id}
            type="button"
            className={`segmented-option${chip.on ? ' on' : ''}${chip.quiet ? ' quiet' : ''}`}
            aria-pressed={chip.on}
            onClick={() => onChange({ ...filters, status: chip.id })}
            data-testid={`studio-chip-${chip.id}`}
          >
            <span>{chip.label}</span>
            {chip.count !== null && <span className="studio-chip-count">{chip.count}</span>}
          </button>
        ))}
      </div>
      <input className="input studio-search" type="search" value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search ideas" aria-label="Search ideas" data-testid="studio-search" />
      <select className="input studio-select" aria-label="Sort" value={filters.sort} onChange={(e) => onChange({ ...filters, sort: e.target.value as IdeaSort })} data-testid="studio-sort">
        {SORTS.map((sort) => (
          <option key={sort.id} value={sort.id}>
            {sort.label}
          </option>
        ))}
      </select>
    </div>
  )
}
