// The look at a platform for the quick-post composer (quick-help.ts, DEC-045): which pages the AI is given, what it is told, and what the way it ended means in
// words. Read-only (see browser-agent/research.ts). Pure: running the look is the service's.

import { platformLabel } from '../../shared/post-format'
import type { QuickLookMode, QuickTrendsResult } from '../../shared/quick-ai'
import type { Channel } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { RESEARCH_MAX_ABOUT, RESEARCH_MAX_QUERIES, RESEARCH_MAX_TOPICS, type ResearchBrief, type ResearchOutcome } from '../browser-agent/research'
import { webPlaces, type WebPlaces } from '../channels/web-places'
import type { QuickSubject } from './quick-subject'

/** One look at a channel's site: what is looked for and on which pages. */
export interface Look {
  mode: QuickLookMode
  wish: string
  channel: Channel
  /** The platform's name as the owner knows it. */
  label: string
  /** The domains the AI's pages stay on; empty when the channel's address cannot be opened in a browser. */
  hosts: string[]
  queries: string[]
  /** The pages, in the order they are opened; empty when there is nothing to look for. */
  places: ResearchBrief['places']
}

/** An answer without topics: why there are none, in words. */
export type NoTopics = Extract<QuickTrendsResult, { message: string }>

export function planLook(channel: Channel, mode: QuickLookMode, wish: string): Look {
  const site = webPlaces(channel)
  const queries = queriesFor(channel, mode, wish)
  return { mode, wish, channel, label: platformLabel(channel.platform), hosts: site.hosts, queries, places: placesFor(channel, mode, queries, site) }
}

/** What to look for is the owner's wish, then the channel's own topics and search words; the application builds the pages, the AI cannot type. */
function queriesFor(channel: Channel, mode: QuickLookMode, wish: string): string[] {
  if (mode !== 'trends') return wish === '' ? [] : [wish]
  const wanted = [wish, ...channel.settings.queries, ...channel.settings.topics].map((q) => q.trim()).filter((q) => q !== '')
  return [...new Set(wanted)].slice(0, RESEARCH_MAX_QUERIES)
}

/** Trends are looked up by search; "now" and "feed" look at the place itself, and a wish adds its search. A site with no search of its own is looked at through its page. */
function placesFor(channel: Channel, mode: QuickLookMode, queries: string[], site: WebPlaces): ResearchBrief['places'] {
  const searches = queries.flatMap((query) => {
    const url = site.search(query)
    return url ? [{ label: `${platformLabel(channel.platform)}'s own search for "${query}"`, url }] : []
  })
  const page = { label: `The channel's own page, ${channel.target}`, url: channel.url }
  if (mode === 'trends') {
    if (searches.length > 0) return searches
    return queries.length > 0 ? [page] : []
  }
  if (mode === 'now') {
    const newest = site.newest ? [{ label: `The newest posts of ${channel.target}`, url: site.newest }] : []
    return [...newest, page, ...searches]
  }
  const top = site.top ? [{ label: `The best posts of the week of ${channel.target}`, url: site.top }] : []
  return [page, ...top, ...searches]
}

/** What the AI that looks is told: the product, what it may be about, and the pages. */
export function lookBrief(look: Look, accountLabel: string, subject: QuickSubject): ResearchBrief {
  return {
    platform: look.label,
    accountLabel,
    product: { name: subject.product.name, websiteUrl: subject.product.website, description: subject.product.description },
    about: subject.approved.slice(0, RESEARCH_MAX_ABOUT).map((c) => oneLine(c.text, 200)),
    wish: look.wish === '' ? null : look.wish,
    languages: look.channel.settings.languages,
    places: look.places,
    maxTopics: RESEARCH_MAX_TOPICS,
    focus: look.mode
  }
}

/** A look that was stopped, or whose browser was taken, hands over nothing. */
export function interrupted(outcome: ResearchOutcome): NoTopics | null {
  if (outcome.ended === 'stopped') return { state: 'stopped', message: 'You stopped the search. Nothing was changed.' }
  if (outcome.ended === 'busy') return { state: 'unavailable', message: 'The browser was in use (another task of the account, or you), so the search stopped. Ask again when it is free.' }
  return null
}

/** What only the owner can do for the look to go on, in words; null when nothing. */
export function neededFromOwner(outcome: ResearchOutcome): string | null {
  if (outcome.humanCheck) return `The site shows a human check (${outcome.humanCheck}): solve it in the account's browser.`
  if (outcome.reported?.status === 'needs_owner') return `The AI needs you: ${outcome.reported.reason || 'the site asks for something only a person can do.'}`
  return null
}

/** Why the look did not go the whole way, in words; null when it did. */
export function lookProblem(outcome: ResearchOutcome): string | null {
  if (outcome.ended === 'timeout') return 'The AI did not finish in time and was stopped.'
  if (outcome.ended === 'error') return `The AI stopped because of an error: ${outcome.error ?? 'unknown error'}`
  const needsYou = neededFromOwner(outcome)
  if (needsYou !== null) return needsYou
  if (outcome.reported === null) return 'The AI ended without saying how it went.'
  return outcome.reported.status === 'failed' ? `The AI could not look: ${outcome.reported.reason || 'it gave no reason.'}` : null
}

const DONE: Record<QuickLookMode, (label: string) => string> = {
  trends: (label) => `searched ${label} for what people talk about`,
  now: (label) => `looked at what is happening now on ${label}`,
  feed: (label) => `analysed the feed of ${label}`
}

/** What the AI did, for the log. */
export const lookDone = (look: Look): string => DONE[look.mode](look.label)
