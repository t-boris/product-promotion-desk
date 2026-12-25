// The product's promotion: positioning, the audience's words, listening, AI answers, the seasonal calendar and channel trials.

import type { ChannelTrial, TrialMetric, TrialProgress } from '../channel-trial'
import type { FindKind } from '../listening'
import type { PositioningAnswers, WordKind } from '../positioning'
import type { CalendarKind, OwnDate } from '../seasonal'
import type { Id, IsoTime } from './basics'

/** The positioning of a product as its Setup step shows it (DEC-059). */
export interface PositioningView {
  productId: Id
  /** What the owner approved: in force for the AI's drafts. Null while nothing is approved. */
  approved: PositioningAnswers | null
  approvedAt: IsoTime | null
  /** The AI's proposal that waits for the owner; null when there is none. */
  proposed: PositioningAnswers | null
  proposedAt: IsoTime | null
  /** The AI proposes from the approved passport: without one it cannot. */
  passportApproved: boolean
}

/** One entry of the audience's own words, with the posts it was said in. */
export interface AudienceWord {
  id: Id
  kind: WordKind
  text: string
  posts: { findingId: Id; title: string; url: string; channelId: Id; channel: string }[]
  /** A question or an objection said in three posts or more: worth an answer of its own. */
  repeated: boolean
  createdAt: IsoTime
}

export interface AudienceWordsView {
  productId: Id
  entries: AudienceWord[]
  /** When the Feed's posts were last taken; null while never. */
  collectedAt: IsoTime | null
  /** Read posts of the Feed no collection has taken yet. */
  waiting: number
}

/** What a look on the open web found for a product (DEC-062). */
export interface ListeningView {
  productId: Id
  /** Always watched. */
  productName: string
  phrases: string[]
  competitors: string[]
  running: boolean
  lookedAt: IsoTime | null
  /** Why the last look did not finish; null when it did. */
  lastError: string | null
  /** When the application looks again by itself; null while the owner never looked. */
  nextAt: IsoTime | null
  finds: { id: Id; kind: FindKind; url: string; title: string; term: string; said: string; foundAt: IsoTime; fresh: boolean }[]
}

/** One question of an AI-answer check and what the engine answered (DEC-061). */
export interface AnswerResult {
  question: string
  state: 'ok' | 'failed'
  answer: string
  /** The names the answer recommends, as the engine reported them. */
  named: string[]
  /** The pages the answer rests on. */
  sources: string[]
  /** Worked out by the application: the product's name is among the names or in the answer. */
  productNamed: boolean
  /** Worked out by the application: a source is a page of the product's site. */
  productCited: boolean
  error: string | null
}

export interface AnswerRun {
  id: Id
  /** The engine that was asked, by its name. */
  engine: string
  startedAt: IsoTime
  /** Null while running, or when it was cut short. */
  finishedAt: IsoTime | null
  results: AnswerResult[]
  asked: number
  named: number
  cited: number
}

export interface AnswerCheckView {
  productId: Id
  questions: string[]
  running: boolean
  /** The check shown: the one asked for, else the latest. */
  shown: AnswerRun | null
  history: { id: Id; engine: string; startedAt: IsoTime; finished: boolean; asked: number; named: number; cited: number }[]
  /** When the questions are asked again by themselves; null while never asked. */
  nextAt: IsoTime | null
}

/** One date ahead of a product's seasonal calendar, with the channels it is prepared for (DEC-060). */
export interface SeasonalEventView {
  key: string
  kind: CalendarKind | 'own'
  name: string
  at: IsoTime
  /** Whole days from today; 0 is today. */
  days: number
  /** The owner said nothing is needed for this date. */
  skipped: boolean
  channels: {
    channelId: Id
    target: string
    platform: string
    /** How many days ahead a post for this platform should be ready. */
    leadDays: number
    /** It is time to prepare for this channel. */
    due: boolean
    /** The post prepared for this date and channel, or null. */
    opportunityId: Id | null
  }[]
}

export interface SeasonalView {
  productId: Id
  kinds: CalendarKind[]
  own: OwnDate[]
  events: SeasonalEventView[]
}

/** The terms of a trial as the AI proposes them for the form. */
export interface TrialProposal {
  hypothesis: string
  weeks: number
  hoursPerWeek: number
  metric: TrialMetric
  ownLabel: string | null
  threshold: number
  why: string
}

/** The trial of a channel as its card shows it (DEC-058). */
export interface TrialView {
  channelId: Id
  platform: string
  /** What this channel can be judged by. */
  metrics: TrialMetric[]
  current: { trial: ChannelTrial; progress: TrialProgress } | null
  past: { trial: ChannelTrial; progress: TrialProgress }[]
  /** The channel is paused because its last trial ended with "stop". */
  parked: boolean
  /** The product's channels that are active now, and how many of its channels have a trial running. */
  inWork: number
  onTrial: number
}
