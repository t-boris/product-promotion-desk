// The browser agent: what it can be asked to do on an account, one run of it, and what it learned from the owner.

import type { Id, IsoTime } from './basics'

/** What the browser agent can be asked to do on an account's own browser (DEC-017). More kinds follow: read, answer, set up a profile. */
/**
 * `signup`: create the account on the platform. `profile`: fill in the profile of an account that exists (about-text, place, website, picture).
 * `join` (DEC-029): press the Join control of one community, for one channel; the only click the mission may make.
 */
export type AgentTaskKind = 'signup' | 'profile' | 'signin' | 'join' | 'create_page' | 'fill_page'
/**
 * What a run of the browser agent is. The first four are started by the owner (`agent.start`); `post` is started only by the send flow,
 * for one approved publication, `watch` (DEC-042) only by the monitor, to look at a channel the app has no connector for, and `research` (REQ-004) only by
 * the quick-post helper, to search a platform for what its people talk about. None of the three can be started through the API. `check` (DEC-105) is the
 * account check alone, started only by "Check the account now" on a channel's page (`channels.runAccountCheck`).
 */
export type MissionKind = AgentTaskKind | 'post' | 'watch' | 'research' | 'check'
export type AgentRunStatus = 'running' | 'done' | 'needs_owner' | 'failed' | 'stopped'

/** Whether the browser agent can start on an account now, and if not, the one thing to do first, in plain words. */
export interface AgentReadiness {
  ready: boolean
  reason: string | null
}

/** What the AI asked the owner and is waiting for (a CAPTCHA, a code): shown as a pop-up on any screen. */
export interface AgentQuestion {
  text: string
  askedAt: IsoTime
}

/** A question of a run, with the account it is about, for the pop-up that appears on any screen. */
export interface AgentAsk extends AgentQuestion {
  accountId: Id
  accountLabel: string
}

/** One run of the browser agent on one account: what it is doing or why it stopped, and what it did. Kept in memory; no secret is ever in it. */
export interface AgentRun {
  accountId: Id
  kind: MissionKind
  /** The channel the run is about (a `join` run), so the channel's own card can tell its run from another on the same account. */
  channelId?: Id
  status: AgentRunStatus
  /** One sentence for the owner: what it is doing now, or why it stopped and what to do. */
  summary: string
  /** What it did, oldest first (a password is named, never shown). */
  lines: string[]
  /** Plain values the AI chose itself on the site (names, a birth date): the owner may need them later. */
  typed: { label: string; value: string }[]
  /** Set while the AI waits for the owner's answer; the pop-up shows it. */
  question: AgentQuestion | null
  /** Rules the AI kept from the owner's answers during this run (it called remember_lesson); the owner may undo each. */
  learned: { id: Id; rule: string }[]
  startedAt: IsoTime
  finishedAt: IsoTime | null
}

/**
 * A rule the AI keeps from what the owner told it ("compress a picture to under 500 KB before uploading it", "edit only the editable
 * fields"). Every later mission on that platform gets it in its brief, so the owner is not asked the same thing again.
 */
export interface AgentLesson {
  id: Id
  /** The platform key it is for, or null for every platform. */
  platform: string | null
  /** One short imperative sentence, in plain words. Never a password, a code or a personal value. */
  rule: string
  /** What the AI asked and what the owner answered when it was learned; empty for a rule the owner wrote. */
  question: string
  answer: string
  enabled: boolean
  /** How many missions have been given this rule. */
  uses: number
  createdAt: IsoTime
  lastUsedAt: IsoTime | null
}
