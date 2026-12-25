// The weekly review of a product (DEC-057).

import type { PlanStep } from '../mix-plan'
import type { PostNumbers } from '../post-numbers'
import type { WeekNumbers, WeekSums } from '../weekly-review'
import type { Id, IsoTime } from './basics'

/** A post of the week on the review page. */
export interface WeeklyPost {
  actionId: Id
  opportunityId: Id
  channelId: Id
  title: string
  url: string | null
  sentAt: IsoTime
  removed: boolean
  numbers: PostNumbers | null
  /** The piece this post is a version of, when it went to several channels (a post group); null for a post of its own. */
  groupId: Id | null
}

/** The AI's words of a week's review: each point rests on the numbers the application counted. */
export interface WeeklyWords {
  worked: string[]
  didNot: string[]
  preparedAt: IsoTime
}

/** The one change of a week: proposed by the AI or written by the owner, and what the owner answered. */
export interface WeeklyChange {
  text: string
  why: string
  state: 'proposed' | 'accepted' | 'declined'
  byOwner: boolean
  decidedAt: IsoTime | null
  /**
   * What accepting the change does to the plan of drafts of the product's channels, for as long as the change is in force. Empty: nothing (a
   * change the owner wrote, or one that is not about how often drafts are prepared). `applies` is false once the owner changed that setting.
   */
  plan: (PlanStep & { target: string; applies: boolean })[]
}

/** The weekly review of a product as its page shows it (DEC-057). */
export interface WeeklyReviewView {
  productId: Id
  /** The local date of the week's Monday: 2026-11-23. */
  week: string
  label: string
  /** False while the week is still running: its numbers are shown, its review is not prepared yet. */
  ended: boolean
  numbers: WeekNumbers
  /** The names of the channels the numbers speak of. */
  channels: Record<Id, { target: string; platform: string }>
  /** The posts of the week, the best first. */
  posts: WeeklyPost[]
  /** Too little went out to review. */
  tooFew: boolean
  words: WeeklyWords | null
  change: WeeklyChange | null
  earlier: { week: string; label: string; change: string | null; state: WeeklyChange['state']; followed: { from: WeekSums; to: WeekSums } | null }[]
  previousWeek: string
  /** Null on the week that is running now. */
  nextWeek: string | null
}
