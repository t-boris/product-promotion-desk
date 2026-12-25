// The names of the regions stories come from: when two spellings are one region, and which of them is shown.

import type { AnalysisStory } from './research'

/** One spelling of a region name: composed Unicode form, single inner spaces, no outer ones. */
function regionName(region: string): string {
  return region.normalize('NFC').replace(/\s+/gu, ' ').trim()
}

/**
 * The one identity of a region for the filter options, the filter itself and every count.
 * The same name typed in another Unicode form, letter case or spacing is the same region.
 * Lower-casing is locale-independent, so the key does not depend on the computer's language.
 */
export function regionKey(region: string): string {
  return regionName(region).toLowerCase()
}

/** One display spelling for every normalized region, including an explicit unknown key. */
export function researchRegions(stories: AnalysisStory[]): string[] {
  const names = new Map<string, string>()
  for (const story of stories) {
    const region = regionName(story.evidence.region)
    const key = regionKey(region)
    if (!names.has(key)) names.set(key, region)
  }
  return [...names.values()].sort()
}
