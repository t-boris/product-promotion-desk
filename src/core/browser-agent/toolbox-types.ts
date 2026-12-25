// What a toolbox is given to work with: the account's browser, the values and files the AI may use by name, and the one kind of mission it is for.

import type { BrowserPage } from '../ports'
import type { AccountCheckSetup } from './account-check'
import type { JoinSetup } from './join'
import type { PostSetup } from './post-submit'
import type { ResearchSetup } from './research'
import type { VisitSetup } from './visit'
import type { WatchSetup } from './watch'

export interface TaskValue {
  value: string
  /** What it is, for the AI. */
  describe: string
  /** A password: never shown to the AI, never logged. */
  secret: boolean
  /**
   * The hosts this value may be typed on, when they are narrower than the mission's (DEC-027): the password of the Instagram account that
   * Threads signs in through goes only on Instagram's own pages, never on Threads'. The step itself refuses on any other page.
   */
  hosts?: string[]
}

/** A file the application lets the AI put into a file input, by name. The AI never gives a path: only these files can leave this computer. */
export interface TaskFile {
  path: string
  describe: string
}

export type MissionStatus = 'done' | 'needs_owner' | 'failed'

/** The pace of an account's page openings, shared by the toolboxes that work it. `reserved` is the place the last toolbox to ask took, so two that ask at once are spaced apart. */
export interface Rhythm {
  at: number | null
  reserved: { slot: number; by: object } | null
}

export interface ToolboxDeps {
  /** Runs `work` with the account's browser in its own stretch of control; rejects with TakeoverError while the person holds the browser. */
  withPage: <T>(work: (page: BrowserPage) => Promise<T>) => Promise<T>
  /** The platform's hosts: steps and navigation stay on them. */
  hosts: string[]
  /** Values the AI may type by name, `{{EMAIL}}`. */
  values: Record<string, TaskValue>
  /** Files the AI may upload by name (`PICTURE`); without any, there is no upload tool. */
  files?: Record<string, TaskFile>
  sleep: (ms: number) => Promise<void>
  /** One short line of progress for the owner. Never a secret. */
  say: (line: string) => void
  /** Shows the question to the person and resolves with what they answer. */
  ask: (question: string) => Promise<string>
  /** The AI chose a value on the site (a name, a birth date): the owner may need it later. */
  note: (label: string, value: string) => void
  /**
   * The AI keeps a rule from what the owner told it, for the next missions (scope: this platform, or every platform). Without it there is
   * no remember_lesson tool. `known` is true when the same rule was kept before.
   */
  remember?: (rule: string, scope: 'platform' | 'all') => { known: boolean }
  /** Makes a smaller copy of a file's picture, at most `maxBytes`; resolves with the path of the copy. Without it `shrink_to_kb` is refused. */
  shrink?: (path: string, maxBytes: number) => Promise<string>
  /** The AI says how the mission ended. */
  report: (result: { status: MissionStatus; reason: string }) => void
  signal?: AbortSignal
  /** Tool calls allowed in one mission. */
  maxCalls?: number
  /**
   * When a page was last opened on the account, shared by every toolbox that works it: looks of one account run side by side, and the least time between
   * two openings must hold for all of them together, or three looks would open pages three times as fast as one sign-in ever did.
   */
  rhythm?: Rhythm
  /** How long one `ask_owner` call waits before it asks the AI to call again (an engine's own tool timeout must never cut the wait). */
  askWaitMs?: number
  /**
   * Makes this a post mission (B1): a smaller set of tools with no typing, no key presses and no scripts, the one tool `browser_submit`
   * that types the approved content and presses the control that publishes it, and a pause between actions on the page. Without it the
   * toolbox is the one the sign-up and profile missions use, unchanged.
   */
  post?: PostSetup
  /**
   * Makes this a join mission (DEC-029): seven tools, no typing, no key presses, no scripts, no upload, no submit; a click is accepted only on
   * the Join button of the community, on the community's own page, once. Never together with `post`.
   */
  join?: JoinSetup
  /**
   * Makes this a watch mission (DEC-042): six tools, all of them reading: no click, no typing, no key, no script, no upload, no question to the owner.
   * A page is opened only by the application itself, from a link of the last look at the platform's own pages. Never together with `post` or `join`.
   */
  watch?: WatchSetup
  /**
   * Makes this a research mission (REQ-004): the watch mission's six reading tools, with a record tool for topics instead of posts. The same barrier: no
   * click, no typing, no key, no script, no upload, no question to the owner, and a page is opened only by the application. Never together with `post`,
   * `join` or `watch`.
   */
  research?: ResearchSetup
  /**
   * Makes this the look of an account check (DEC-105): three reading tools (snapshot, scroll, wait) and the three of the check: the application presses
   * the account menu and the one switch itself, only on controls that are such, and records who the browser acts as from a link on the page. No click,
   * no typing, no key, no script, no navigation, no question to the owner. Never together with another mode.
   */
  check?: AccountCheckSetup
  /**
   * Makes this the visit to a website for a video (REQ-012): the AI goes through one site step by step while the application films it. Its tools and rules
   * are its own (visit.ts): no key, no script, no file, and no press that buys, publishes, deletes or submits without the owner's yes. The page is not an
   * account's. Never together with another mode.
   */
  visit?: VisitSetup
}
