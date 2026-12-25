// "The AI suggests" on the Overview screen (UI-redesign phase C, DEC-037). The first version is rules over data the application
// already has: no model is asked, nothing is predicted, and every suggestion says which fact it comes from. A later version may
// ask the AI; the rules stay as its input.

import type { AttentionItem, Channel, Id, OverviewView } from './types'

/** A channel that sent nothing for this many days is worth a nudge. */
export const SILENT_DAYS = 14
/** The Overview shows at most this many suggestions. */
export const MAX_SUGGESTIONS = 5

const DAY_MS = 86_400_000

/** Where a suggestion's one action leads; the screen maps it to a route, so this module knows no route. */
export type SuggestionAction =
  | { kind: 'inbox' }
  | { kind: 'posts' }
  | { kind: 'channel'; channelId: Id; tab: 'plan' | 'mix' }

export interface Suggestion {
  /** Stable for the same fact, so a re-render does not reshuffle the list. */
  id: string
  /** What to do, in one sentence. */
  text: string
  /** The fact it comes from, in one sentence. */
  why: string
  actionLabel: string
  action: SuggestionAction
}

export interface SuggestionInput {
  overview: OverviewView
  channels: Channel[]
  /** Notes of the owner's own updates that no draft has used yet. */
  unusedNotes: number
  now: Date
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** Channels the AI may work on now: running, not paused, not waiting for the owner. */
const isActive = (channel: Channel): boolean => channel.status === 'active'

function daysSince(at: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(at)) / DAY_MS)
}

/** Messages that may or may not have been published. */
function unconfirmedResults(attention: AttentionItem[]): Suggestion[] {
  const unconfirmed = attention.filter((item) => item.kind === 'unknown_result').length
  if (unconfirmed === 0) return []
  return [
    {
      id: 'unconfirmed',
      text: `Check ${plural(unconfirmed, 'result', 'results')} the app could not confirm`,
      why: 'A message may or may not have been published, and it is not sent again until you say what happened.',
      actionLabel: 'Open the Inbox',
      action: { kind: 'inbox' }
    }
  ]
}

/** Drafts that wait for the owner's decision, on every channel together. */
function waitingDrafts(overview: OverviewView): Suggestion[] {
  const waiting = overview.channels.reduce((sum, channel) => sum + channel.waiting, 0)
  if (waiting <= 0) return []
  return [
    {
      id: 'waiting',
      text: `Decide on ${plural(waiting, 'draft', 'drafts')} that ${waiting === 1 ? 'waits' : 'wait'} for you`,
      why: 'Nothing is sent until you approve it.',
      actionLabel: 'Open the Inbox',
      action: { kind: 'inbox' }
    }
  ]
}

const planFor = (channel: Channel): Suggestion => ({
  id: `plan:${channel.id}`,
  text: `Ask the AI for a plan for ${channel.target}`,
  why: 'This channel has no plan yet: no goals, no rhythm, no rules the AI could follow.',
  actionLabel: 'Open the plan',
  action: { kind: 'channel', channelId: channel.id, tab: 'plan' }
})

const mixFor = (channel: Channel): Suggestion => ({
  id: `mix:${channel.id}`,
  text: `Choose a content mix for ${channel.target}`,
  why: 'No kind of own post is switched on there, so the AI prepares replies only.',
  actionLabel: 'Open the content mix',
  action: { kind: 'channel', channelId: channel.id, tab: 'mix' }
})

/** The owner's notes that no draft has used yet, when there is a channel to use them on. */
function notesToUse(unusedNotes: number, live: Channel[]): Suggestion[] {
  if (unusedNotes <= 0 || live.length === 0) return []
  return [
    {
      id: 'notes',
      text: `${plural(unusedNotes, 'note of yours is', 'notes of yours are')} waiting to become a post`,
      why: 'The AI writes about your own work only from what you tell it.',
      actionLabel: 'Open the content mix',
      action: { kind: 'channel', channelId: live[0].id, tab: 'mix' }
    }
  ]
}

/** A channel where nothing was sent for a while. */
function silentChannel(channel: Channel, overview: OverviewView, now: Date): Suggestion[] {
  const lastSentAt = overview.channels.find((c) => c.channelId === channel.id)?.lastSentAt
  // A channel that never sent anything is silent since it was made; one that was made today is not.
  const silent = daysSince(lastSentAt ?? channel.createdAt, now)
  if (!(silent >= SILENT_DAYS)) return []
  return [
    {
      id: `silent:${channel.id}`,
      text: `Nothing was sent on ${channel.target} for ${silent} days`,
      why: lastSentAt ? 'Its last confirmed send was that long ago.' : 'Nothing was ever sent there.',
      actionLabel: 'Write a post',
      action: { kind: 'posts' }
    }
  ]
}

/** The most pressing first: what waits for the owner's decision, then what a channel lacks, then where it is quiet. */
export function overviewSuggestions(input: SuggestionInput): Suggestion[] {
  const { overview, channels, unusedNotes, now } = input
  const live = channels.filter((channel) => channel.productId === overview.productId && isActive(channel))
  return [
    ...unconfirmedResults(overview.attention),
    ...waitingDrafts(overview),
    ...live.filter((channel) => channel.plan === null).map(planFor),
    ...live.filter((channel) => !channel.settings.mix.some((setting) => setting.enabled)).map(mixFor),
    ...notesToUse(unusedNotes, live),
    ...live.flatMap((channel) => silentChannel(channel, overview, now))
  ].slice(0, MAX_SUGGESTIONS)
}
