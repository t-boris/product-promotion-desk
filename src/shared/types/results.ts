// What came of the work: metrics, the numbers of posts and the Overview (REQ-006).

import type { PostNumbers } from '../post-numbers'
import type { AttentionItem } from './activity'
import type { Id, IsoTime } from './basics'
import type { Channel, ChannelStatus } from './channels'
import type { PromotionGoal } from './products'

/** value is null when the platform does not provide the metric: unavailable is never shown as zero. */
export interface MetricReading {
  key: string
  label: string
  value: number | null
  available: boolean
}

export interface MetricSnapshot extends MetricReading {
  id: Id
  channelId: Id
  capturedAt: IsoTime
}

export interface ResultsView {
  goals: { productId: Id; productName: string; goals: PromotionGoal[] }[]
  channels: { channel: Channel; metrics: MetricSnapshot[] }[]
  /** Version 1 never measures business conversions; the UI must say so (REQ-006, DEC-002). */
  businessConversions: 'not_measured'
}

/** One post the owner sent, with what the site shows under it (DEC-056). */
export interface PostResult {
  actionId: Id
  opportunityId: Id
  title: string
  url: string | null
  sentAt: IsoTime
  /** The site took it down: it is not read any more, and its last numbers stay. */
  removed: boolean
  numbers: (PostNumbers & { readAt: IsoTime }) | null
  readings: { readAt: IsoTime; likes: number | null; comments: number | null; views: number | null }[]
}

export interface PostResultsView {
  channelId: Id
  platform: string
  /** False when the application has no way to read the numbers on this channel (it then says so instead of showing an empty table). */
  readable: boolean
  /** The numbers are read by the AI on the account's own page, about once a day (DEC-075): a channel worked in the browser. */
  byAi: boolean
  posts: PostResult[]
}

/** One reading of one metric. `value` is null where the platform gave none: a missing reading is never drawn as zero. */
export interface MetricPoint {
  capturedAt: IsoTime
  value: number | null
}

/** The readings of one metric of one channel over a period, oldest first (UI-redesign phase C, DEC-037). */
export interface MetricSeries {
  channelId: Id
  key: string
  label: string
  points: MetricPoint[]
}

/** What `results.history` returns: every kept reading of the product's channels inside the period. */
export interface ResultsHistory {
  productId: Id
  days: number
  from: IsoTime
  to: IsoTime
  series: MetricSeries[]
}

/** The path of the product's opportunities that were created in the period: how many reached each step (never rises from one step to the next). */
export interface OverviewFunnel {
  found: number
  drafted: number
  approved: number
  sent: number
}

/** One channel of the product at a glance. */
export interface OverviewChannel {
  channelId: Id
  platform: string
  target: string
  status: ChannelStatus
  /** Opportunities of this channel that wait for the owner (draft, awaiting approval, approved but not sent, needs the owner). */
  waiting: number
  /** Confirmed sends of this channel inside the period. */
  sent: number
  lastSuccessAt: IsoTime | null
  nextCheckAt: IsoTime | null
  /** When the last confirmed send of this channel happened, whenever that was; null if nothing was ever sent. */
  lastSentAt: IsoTime | null
  /** The owner's favourite: it comes first among the tiles. */
  starred: boolean
  /** Hidden from the tiles (and from nothing else: the channel keeps working). */
  overviewHidden: boolean
  /** The owner's own page (true), or somebody else's place the product only watches: a community, a stranger's page (false). */
  own: boolean
}

/** Confirmed sends of one local day: replies and own posts apart. */
export interface OverviewDay {
  /** The local day, `YYYY-MM-DD`, as the caller's UTC offset puts it. */
  day: string
  posts: number
  replies: number
}

/** What the product's Overview screen shows (UI-redesign phase C, DEC-037). Counts only; nothing here is a prediction. */
export interface OverviewView {
  productId: Id
  days: number
  from: IsoTime
  to: IsoTime
  funnel: OverviewFunnel
  channels: OverviewChannel[]
  /** The product's own attention items, plus the account items that belong to no product. */
  attention: AttentionItem[]
  /** One entry for every day of the period, oldest first (days with nothing sent are zeros: a count of sends is a count, not a reading). */
  activity: OverviewDay[]
}
