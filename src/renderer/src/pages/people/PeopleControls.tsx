import { channelDisplayName } from "../../../../shared/channel-name";
import type { PeopleCounts, PeopleSort } from "../../../../shared/people";
import type { Channel } from "../../../../shared/types";
import {
  PERIODS,
  SORTS,
  chipModel,
  platformText,
  toggleChip,
  type PeopleFilters,
} from "./people-view";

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
  onChange,
}: {
  filters: PeopleFilters;
  /** The search box as typed: the filters get it a moment later. */
  search: string;
  counts: PeopleCounts | null;
  /** The platforms the product's people are on. */
  platforms: readonly string[];
  knownPlatforms: readonly { platform: string; label: string }[];
  channels: readonly Pick<Channel, "id" | "name" | "target">[];
  onSearch: (text: string) => void;
  onChange: (next: PeopleFilters) => void;
}) {
  return (
    <>
      <div className="people-bar" data-testid="people-bar">
        <input
          className="input people-search"
          type="search"
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder="Search people"
          aria-label="Search people"
          data-testid="people-search"
        />
        <select
          className="input people-select"
          aria-label="Platform"
          value={filters.platform}
          onChange={(e) => onChange({ ...filters, platform: e.target.value })}
          data-testid="people-platform"
        >
          <option value="">All platforms</option>
          {platforms.map((platform) => (
            <option key={platform} value={platform}>
              {platformText(platform, knownPlatforms)}
            </option>
          ))}
        </select>
        <select
          className="input people-select"
          aria-label="Channel"
          value={filters.channelId}
          onChange={(e) => onChange({ ...filters, channelId: e.target.value })}
          data-testid="people-channel"
        >
          <option value="">All channels</option>
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>
              {channelDisplayName(channel)}
            </option>
          ))}
        </select>
        <select
          className="input people-select"
          aria-label="Period"
          value={filters.sinceDays ?? ""}
          onChange={(e) =>
            onChange({
              ...filters,
              sinceDays: e.target.value === "" ? null : Number(e.target.value),
            })
          }
          data-testid="people-period"
        >
          {PERIODS.map((period) => (
            <option key={period.days ?? "all"} value={period.days ?? ""}>
              {period.label}
            </option>
          ))}
        </select>
        <select
          className="input people-select"
          aria-label="Sort"
          value={filters.sort}
          onChange={(e) =>
            onChange({ ...filters, sort: e.target.value as PeopleSort })
          }
          data-testid="people-sort"
        >
          {SORTS.map((sort) => (
            <option key={sort.id} value={sort.id}>
              {sort.label}
            </option>
          ))}
        </select>
      </div>
      <div
        className="segmented people-chips"
        role="group"
        aria-label="Show"
        data-testid="people-chips"
      >
        {chipModel(counts, filters).map((chip) => (
          <button
            key={chip.id}
            type="button"
            className={`segmented-option${chip.on ? " on" : ""}${chip.quiet ? " quiet" : ""}`}
            aria-pressed={chip.on}
            onClick={() => onChange(toggleChip(filters, chip.id))}
            data-testid={`people-chip-${chip.id}`}
          >
            <span>{chip.label}</span>
            {chip.count !== null && (
              <span className="people-chip-count">{chip.count}</span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}
