import type { AnalysisStory, EvidenceOrigin } from '../../../../shared/research'
import {
  effectiveStoryOrigin,
  matchesNonInclusionFilters,
  versionScopedStory,
  type ResearchDrilldown,
  type ResearchFilters
} from '../../../../shared/research-filters'
import { usePaging } from '../../list-paging'

/** One list of the Answers tab: all its stories, and the page of them that is shown. */
export type StoryList = { stories: AnalysisStory[] } & ReturnType<typeof usePaging<AnalysisStory>>

function useStoryList(stories: AnalysisStory[], pageKey: string): StoryList {
  return { stories, ...usePaging(stories, pageKey) }
}

interface AnswerSelection {
  allStories: AnalysisStory[]
  visibleStories: AnalysisStory[]
  filters: ResearchFilters
  drilldown: ResearchDrilldown | null
}

/**
 * When default 'included' filter is active (and not in drilldown), keep excluded/unverifiable stories
 * accessible in a clearly separated muted section below so Restore is always 1 click away.
 */
function hiddenExcluded({ allStories, filters, drilldown }: AnswerSelection): AnalysisStory[] {
  if (drilldown || filters.inclusion !== 'included') return []
  return allStories
    .filter((story) => !story.evidence.counts && matchesNonInclusionFilters(story, filters))
    .map((story) => versionScopedStory(story, filters.questionVersion))
}

/** Each group is a list of its own and is shown a page at a time; new filters or another exact selection start again from the top. */
export function useAnswerLists(selection: AnswerSelection) {
  const { visibleStories, filters, drilldown } = selection
  const from = (...origins: EvidenceOrigin[]) => visibleStories.filter((story) => origins.includes(effectiveStoryOrigin(story)))
  const pageKey = JSON.stringify([filters, drilldown?.label ?? '', drilldown?.snapshotId ?? '', drilldown?.evidenceIds.length ?? 0])
  return {
    replies: useStoryList(from('reply'), pageKey),
    found: useStoryList(from('web_search', 'community'), pageKey),
    manual: useStoryList(from('owner_link'), pageKey),
    excluded: useStoryList(hiddenExcluded(selection), pageKey),
    /** The records of a saved conclusion, in one list. */
    saved: useStoryList(visibleStories, pageKey)
  }
}

export type AnswerLists = ReturnType<typeof useAnswerLists>
