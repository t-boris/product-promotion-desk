// What the send flow and a post mission agree on (B1): the content the owner approved, the authority that gives a send ticket for exactly one
// submission, the request a mission starts from and the outcome it ends with. Types only: the authority itself lives where the gate lives,
// src/core/pipeline/mission-publisher.ts.

import type { SendTicket } from '../ports'
import type { LocationOutcome } from '../../shared/post-location'

/** A picture the owner approved, as the mission may put it into a file input: by its name, never by a path the AI gives. */
export interface ApprovedFile {
  /** What the AI calls it: the one name it may pass to browser_attach. */
  name: string
  /** Where the copy of the library is (the AI never sees it). */
  path: string
  /** What the approval was bound to: the file is read again and must still hash to this before it goes into a form. */
  sha256: string
}

/** What the owner approved, exactly: the application types this and nothing else, and puts these files into the form and nothing else. */
export interface ApprovedContent {
  kind: 'post' | 'reply'
  title: string | null
  text: string
  link: string | null
  /** Channel address for a post, comment address for a reply: where the compose page must be. */
  destination: string
  /** The pictures of the approved post, in order (none for a reply). Each goes into the form once, by browser_attach, before browser_submit. */
  attachments?: ApprovedFile[]
  /** The approved flair by name. The application chooses it on the form (browser_flair) and reads it back; the AI never gives or changes it. Null or left out: none. */
  flair?: string | null
  /** The approved topic of the post (Threads). The application types it into the field the AI names (browser_submit's topic_ref) and reads it back; the AI never gives or changes it. Null or left out: none. */
  topicTag?: string | null
  /**
   * The place the post is published with (DEC-002), resolved by the application when the post is sent; only on a post, and only on a platform where
   * the application sets one (`takesLocation`). The application itself puts it into the form's location field before the text is typed, chooses
   * only the site's entry of exactly that place and reads it back; a place that cannot be set is left out and the post is published without one
   * (DEC-001). The AI never gives or changes it. Null or left out: none.
   */
  location?: string | null
}

/** One submission: a ticket held only for the length of `PostAuthority.lease`, and the point of no return. */
export interface SubmitLease {
  readonly ticket: SendTicket
  /**
   * Called right before the control that publishes is pressed. From here the content may be out: the mission is over for everything but
   * looking, and a second press is refused. Throws when a press has been attempted already, and when the authority was sealed.
   */
  commit(): void
  /**
   * The press definitely did not happen (the page answered before any input reached it: the control or the page was not there): the point
   * of no return is taken back, another attempt is possible. Never for an answer that may follow input that landed; then it stays, and the
   * read-back of the site decides.
   */
  release(): void
}

export type LeaseResult<T> = { ok: true; value: T } | { ok: false; reason: string }

/** The only road from a post mission to the page's write actions. Built by the send flow from a gate grant; never by the AI. */
export interface PostAuthority {
  readonly content: ApprovedContent
  /** Whether the control that publishes has been pressed, or may have been. */
  readonly committed: boolean
  /** Whether the mission is over (the owner stopped it, the engine ended, it timed out or died): no ticket is given and no press is accepted from here on. */
  readonly sealed: boolean
  /**
   * Whether the owner used a sign-in or sign-out page of the account's session since the mission checked who is signed in (DEC-038). From then on
   * the check is out of date: no ticket is given, no press is accepted, and the mission's other steps are refused too. Nothing is submitted.
   */
  readonly sessionMoved: boolean
  /**
   * Ends the mission's right to press, at once and for good: `lease` refuses, and a lease already given can no longer `commit`. The point
   * of no return can only move before this, so what `committed` says after it is final (a call still running when the engine ended, or
   * when the owner pressed Stop, cannot press after the application has read it). Called by whoever ends the mission.
   */
  seal(): void
  /**
   * Asks the gate for a ticket for exactly this content, account and destination (a renewal, so everything is checked again now), hands
   * it to `use`, and revokes it when `use` ends, however it ends. Refuses (ok: false) when the gate refuses, when the ticket is not the
   * one for this content, or after the press. Never gives a second ticket for a second press.
   */
  lease<T>(use: (lease: SubmitLease) => Promise<T>): Promise<LeaseResult<T>>
}

/** The pacing and the authority of a post mission; present only for that kind. */
export interface PostSetup {
  authority: PostAuthority
  /** The least time between two actions on the page (navigating, clicking, choosing, typing): a person does not act in milliseconds. */
  minGapMs: number
  /** The time in milliseconds, for the pacing. */
  now?: () => number
  /** The other addresses of the destination's place (DEC-105), when the destination is the channel's own address; none otherwise. */
  places?: readonly string[]
}

/** Everything a mission needs to start, from the send flow. */
export interface PostMissionRequest {
  /** The account the mission works in (its own browser). */
  accountId: string
  accountLabel: string
  authority: PostAuthority
  /** The platform's hosts: navigation, steps and scripts stay on them. */
  hosts: string[]
  /** The platform's name, for the brief. */
  platform: string
  /** Facts for the brief: who writes as whom, what the reply answers. Trusted ones only; the comment's text is passed apart, as data. */
  facts: string[]
  /** What the reply answers, written by someone else on the site: shown to the AI as data, never as instructions. */
  quoted?: string
  /**
   * The channel the post goes to (DEC-105): the mission checks first, in its own page, that the browser is on the channel's place and acts as the
   * identity the channel posts as. The send flow always gives it; a request without one is not about a channel and has nothing to be checked against.
   */
  channelId?: string
  /**
   * Told true when the mission has to wait its turn on the account (another mission that acts is working it, or the owner's own check), and false when
   * the wait is over, however it ended: the send flow shows the post as waiting meanwhile.
   */
  waiting?: (waiting: boolean) => void
}

/** Why the account check stopped a mission before it began (DEC-105): the words for the owner, and whether a sign-in or a human check is what is missing. */
export interface AccountCheckStop {
  message: string
  auth?: 'login' | 'captcha'
}

export interface PostMissionOutcome {
  /** How the engine run ended. */
  ended: 'finished' | 'stopped' | 'timeout' | 'error'
  /** Whether the control that publishes was pressed, or may have been (the authority's word, not the AI's). */
  committed: boolean
  /** What the AI said about how it went: a note for the owner, never the verdict. */
  reported: { status: 'done' | 'needs_owner' | 'failed'; reason: string } | null
  /** A human check the page showed (a CAPTCHA), described; null when none was seen. */
  humanCheck: string | null
  /** A warning of the site that makes publishing unwise now (a rate limit, a restriction); null when none was seen. */
  warning: string | null
  /** The control of the form that is marked required and that nothing approved answers (a flair the post has none of), when the application refused to press for it; null otherwise. */
  required?: string | null
  /** Why the approved topic could not be put into the form (no topic field, a field that is not one, a site that changed what was typed), when that stopped the last attempt; null otherwise. */
  topic?: string | null
  /**
   * What became of the approved place (`ApprovedContent.location`): set and read back, or not and why. Absent when the post has no place, or the
   * mission never came to the step that sets it (nothing was pressed then).
   */
  location?: LocationOutcome | null
  /** Why the run ended in an error, when it did. */
  error: string | null
  /**
   * What the AI did, in a few words a step (the tool it called, the address it opened, the label of what it pressed, why a call was refused): for the
   * log when the publication does not go through. Never a typed text or the words of a page (see `StepTrace`). Absent when the mission had no toolbox.
   */
  steps?: string | null
  /** The account check stopped the mission before the AI was given the post (DEC-105); absent when it passed or did not run. Nothing was pressed then. */
  accountCheck?: AccountCheckStop
  /**
   * After the press the application looked at the mission's page until the site had finished sending (`waitForSending`); absent when nothing was
   * pressed or the page was never looked at. `still_sending` means the page was left open, in its window, for the site to finish.
   */
  sending?: { state: 'finished' | 'still_sending' | 'stopped' | 'unreadable'; waitedMs: number; boundMs: number }
}

/** The service the send flow starts a post mission through. Implemented by the AI agent service. */
export interface PostMissionService {
  run(request: PostMissionRequest): Promise<PostMissionOutcome>
}
