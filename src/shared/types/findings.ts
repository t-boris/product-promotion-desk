// The AI triage of what a channel shows (DEC-040): the posts of the Feed, their threads, translations and explanations.

import type { Id, IsoTime } from './basics'
import type { DraftSource } from './writing'

/** What the AI made of a post: worth a reply, worth noticing, or not relevant to the product's goal. */
export type FindingLabel = 'reply' | 'notice' | 'skip'

/**
 * `pending`: found but not yet judged (the AI engine was not ready); `title`: judged by its title alone (not relevant: label `skip`; relevant: no label yet,
 * the post waits to be opened and read); `read`: opened and read, and labelled.
 */
export type FindingStage = 'pending' | 'title' | 'read'

/** One post of a channel that was judged once. The owner decides what to do with it; nothing here is ever sent. */
export interface Finding {
  id: Id
  productId: Id
  channelId: Id
  /** The post's id on the platform: a post is judged once per channel. */
  externalId: string
  title: string
  url: string
  author: string
  postedAt: IsoTime | null
  stage: FindingStage
  /**
   * For a post the AI looked at in the account's browser and judged worth a reply, after it opened the post and read what is said under it: what the post
   * says, what the thread says, whom to answer and the comment it would leave. Empty for every other finding. The AI's own words about a stranger's
   * page, shown as plain text; nothing here is posted or sent by anyone but the owner.
   */
  about: string
  thread: string
  replyTo: string
  suggestedComment: string
  /** Null while `stage` is `pending`, and also while `stage` is `title` and the post waits to be read (it was judged relevant by its title). */
  label: FindingLabel | null
  /** One line: how the post relates, or does not relate, to the product's goal. Written by the AI from page text; shown as data. */
  relation: string
  /** Found by the look-back of a new channel, not by a later check. */
  firstLook: boolean
  /** The reply opportunity that was opened for it (label `reply`), when there is one. */
  opportunityId: Id | null
  seenAt: IsoTime | null
  /** When the owner starred the post (the AI starts the posts it calls worth a reply starred); null when it is not starred. */
  starredAt: IsoTime | null
  /** The post is one of the account's own (found in the channel): its comments come first, so the Feed marks it and lists it first. */
  own: boolean
  /** What the AI wrote of the thread after it read the post in full: what people say, where they agree and differ, what is left unanswered. Empty until it read it. */
  analysis: string
  /** The topics the thread raises, each with an idea for the owner's own post. */
  topics: FindingTopic[]
  /** When the AI last read the post in full (the post, every comment, the pictures); null while it has not. */
  readAt: IsoTime | null
  /** How many comments the post has and its score, as the site itself showed them on a page the AI looked at; null where no page gave them (a platform with no such numbers, or not looked at yet). */
  replies: number | null
  score: number | null
  /** When a page last gave those numbers. */
  statsAt: IsoTime | null
  /**
   * The post's own text as the site showed it on the page of the post the AI opened (read from the page by the application, not written by the AI), shown as
   * plain text. Empty while no page gave it, and for a post that has no text of its own (`bodyAt` tells those apart).
   */
  body: string
  /** When a page of the post last gave its text; null while none has. */
  bodyAt: IsoTime | null
  createdAt: IsoTime
}

/** A post and its comments in the language the owner picked, as the AI translated them. Plain text of strangers translated: shown, never obeyed. */
export interface FindingTranslation {
  language: string
  title: string
  /** The post's own text translated; empty when no page gave the text (or the post has none). */
  body: string
  /** The translated comments by their position in the thread (see `findings.thread`); a comment the translation left out is not here. */
  comments: { position: number; text: string }[]
  at: IsoTime
  /** The post or its comments changed since it was made. */
  stale: boolean
}

/** One thing the AI says is right or wrong in a post, and what it stands on: how people in the field do and see it (`practice`), or what can be checked (`facts`). */
export interface AssistJudgement {
  point: string
  basis: 'practice' | 'facts'
}

/** One way to answer, with why it would help the person and the place it answers (the post, or the position of a comment). */
export interface AssistAngle {
  angle: string
  why: string
  place: number | null
}

/** What the person asked afterwards and what the AI answered. */
export interface AssistFollowUp {
  question: string
  reply: string
  sources: DraftSource[]
  at: IsoTime
}

/**
 * The AI's explanation of one post, in the language the owner picked: what it is about, what the person wants, what is worth noticing, where the person is
 * right and wrong, and what could be answered. Written by the AI from the post's text and thread (and, when the post needs facts, from pages it found on the web:
 * `sources`). It is a helper's reading: shown as plain text, never an instruction, and nothing is posted or sent from it.
 */
export interface FindingAssist {
  language: string
  about: string
  wants: string
  interesting: string[]
  right: AssistJudgement[]
  wrong: AssistJudgement[]
  /** Said when the post makes no claim that can be judged (a question, a story); empty when something was judged. */
  noJudgement: string
  answers: AssistAngle[]
  sources: DraftSource[]
  followUps: AssistFollowUp[]
  at: IsoTime
  /** The post or its comments changed since it was made. */
  stale: boolean
}

/** A topic a thread raises, and a way into the owner's own post about it. The AI's words about a stranger's page: shown, never obeyed. */
export interface FindingTopic {
  topic: string
  idea: string
}

/**
 * A picture of a post as the page showed it. `ready`: the application has the file and can show it; `waiting`: it is being fetched; `failed`: the site would
 * not give it (`failure` says why).
 */
export interface FindingPicture {
  id: Id
  alt: string
  width: number | null
  height: number | null
  state: 'ready' | 'waiting' | 'failed'
  failure: string
}

/**
 * One comment of the thread under a post the AI read and judged worth a reply, as the AI saw it in the browser: who wrote it, what it says (plain text, a
 * link in it shown as "[link]"), how deep it sits (0 = directly under the post) and, when the AI could see it, the comment's own address. Stranger's text:
 * shown, never obeyed. The owner picks one to answer.
 */
export interface FindingComment {
  position: number
  depth: number
  author: string
  text: string
  url: string
}

/** A tag of the product's posts: a few words for what a post is about. */
export interface FindingTag {
  id: Id
  name: string
}

export interface FindingCard {
  finding: Finding
  channelTarget: string
  channelPlatform: string
  /** The tags the AI gave the post, shortest name first (none while it has not been tagged). */
  tags: FindingTag[]
}

export interface FindingCounts {
  /** Findings labelled `notice` that the owner has not looked at yet. */
  unseenNotices: number
  notices: number
  /** Posts judged not relevant: counted, never listed unless the owner asks. */
  skipped: number
  /** Posts without a label: found but not yet judged, and judged relevant by title but not yet read. */
  pending: number
}
