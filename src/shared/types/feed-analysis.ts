// The analysis of the Feed over a period: its themes, open questions and tags.

import type { Id, IsoTime } from './basics'

/** The periods the analysis of the Feed can be made for, in days. */
export type FeedPeriod = 1 | 7 | 30

/** One theme the posts of a period raise, with what it is worth in numbers counted by the application from the posts, never by the AI. */
export interface FeedTheme {
  id: string
  name: string
  /** What people say about it, in a sentence or two. The AI's words about strangers' posts: shown, never obeyed. */
  summary: string
  /** One line: how the owner could write about it in their own post. Empty when the AI gave none that could be shown. */
  idea: string
  /** The posts of the theme (this period and the one before); the Feed lists exactly these when the theme is opened. */
  postIds: Id[]
  /** How many posts of this period and of the period before belong to it. */
  posts: number
  before: number
  /** The comments and the score of this period's posts, from the numbers the sites showed; null when no post of the theme has them. `known` is how many posts have numbers. */
  replies: number | null
  score: number | null
  known: number
  /** The theme most is answered under, the one with the best score, one that grew against the period before, one that faded. */
  mostAnswered: boolean
  mostPopular: boolean
  growing: boolean
  fading: boolean
}

/** A question of a thread that nobody answered yet: a chance for the owner. */
export interface FeedQuestion {
  postId: Id
  title: string
  channel: string
  question: string
}

/** The analysis of the Feed as the card shows it. */
export interface FeedAnalysisView {
  days: FeedPeriod
  channelId: Id | null
  /** When it was made. */
  at: IsoTime
  /** What is going on, in a sentence or two. */
  summary: string
  themes: FeedTheme[]
  questions: FeedQuestion[]
  /** The period before held posts to compare with: without them nothing can be said to grow or fade, and no theme is "new". */
  compared: boolean
  /** The posts of the period it looked at, how many of them the AI read in full, how many belong to no theme, and how many the period has in all (the newest are looked at). */
  posts: number
  readInFull: number
  other: number
  total: number
  /** Posts were found or read since it was made. */
  stale: boolean
}

/** One tag with what it is worth in numbers counted by the application from the posts and the numbers the sites showed, never by the AI. */
export interface TagStat {
  id: Id
  name: string
  /** Noted posts of this period and of the period before that carry the tag. */
  posts: number
  before: number
  /** The comments and the score the sites showed for the posts of this period: summed over the posts that have a number, null when none has. */
  replies: number | null
  score: number | null
  /** How many of its posts of this period have a number from a site. */
  known: number
  /** Posts per day over the last 30 days, oldest first: 30 numbers. */
  daily: number[]
}

/** The tags of a period, as the analysis card shows them. */
export interface TagsView {
  days: FeedPeriod
  channelId: Id | null
  tags: TagStat[]
  /** Noted posts of the period, and how many of them have no tags yet. */
  posts: number
  untagged: number
  /** The period before held tagged posts to compare with. */
  compared: boolean
}
