// The browser of an account: its pages, the work of the AI in them, the windows of the owner, and a visit to a website for a video.

import type { Account, Id, PageReport } from '../../shared/types'
import type { SendTicket } from './tickets'

/** The owner explicitly took control of the account's browser (DEC-038): the AI stops using it until control is given back. Opening a window does not do this. */
export class TakeoverError extends Error {
  constructor(message = 'The user has taken control of the browser; automation stopped interacting.') {
    super(message)
    this.name = 'TakeoverError'
  }
}

/**
 * The owner did something in the account's session that can change who is signed in (DEC-038): a sign-in or sign-out page was used in one of their
 * windows. A write that needs a ticket is refused with this before it reaches the page, so nothing is submitted; the next sign-in check decides what is true.
 */
export class SessionChangedError extends Error {
  constructor(message = 'The account\'s sign-in may have changed while the app worked (a sign-in or sign-out page was used in the account\'s browser). Nothing was submitted.') {
    super(message)
    this.name = 'SessionChangedError'
  }
}

/** What the sign-in step needs: the credentials and the hosts of the platform whose page may receive them. */
export interface SignInForm {
  username: string
  password: string
  /** Only a page on one of these hosts (or a subdomain) is filled; anything else is refused inside the page itself. */
  hosts: string[]
}

export type SignInStatus = 'submitted' | 'next_step' | 'no_form' | 'captcha' | 'wrong_host'

/**
 * One thing a person does on a page (DEC-017): type into a field, choose in a list, press a button or a key. `ref` is the label the
 * page snapshot gave the element ("e12"), never a selector. `text` of a `type` step may be a password: it is never logged.
 */
export type PageStep =
  | { do: 'type'; ref: string; text: string }
  | { do: 'select'; ref: string; text: string }
  /** Puts a file (an absolute path, one the application chose) into a file input: a script cannot do this, the browser's own protocol does. */
  /** `path` goes into the input; `also` goes in with it, in one step (a file input holds the files of its last step, so several pictures go in together). */
  | { do: 'upload'; ref: string; path: string; also?: string[] }
  /** `still`: press only where the pointer already rests on the element (a `hover` was made); never scroll, glide or aim again. Nothing is waited for. */
  | { do: 'click'; ref: string; still?: boolean }
  | { do: 'key'; key: 'Enter' | 'Tab' | 'Escape' }
  /**
   * The mouse wheel, as a person scrolls: down or up by most of a screen (`screen`) or half of one (`half`), in small smooth turns, over the middle of the page.
   * `dialog`: when a dialog is open and a box scrolls in it (a list of people), the wheel is turned over that box, so the list moves and not the page behind it.
   */
  | { do: 'scroll'; direction: 'down' | 'up'; amount: 'screen' | 'half'; dialog?: boolean }
  /** The pointer glides to an element and rests on it, with no press: a person points before pressing, and what must be seen before a press is seen first. */
  | { do: 'hover'; ref: string }

/**
 * `done`: carried out. `wrong_host`: the page is not one of `hosts`. `not_found`: no such element (the page changed). These two are answered
 * before any input reaches the page, so they say that nothing was done. `refused`: the element cannot take it (disabled, not a list, not a
 * field), or a click could not be confirmed: it may follow input that already landed (a mouse press, then a page that replaced its own
 * document), so a caller that must know whether a click happened (a press that publishes) cannot read "nothing happened" from it.
 */
export type PageStepStatus = 'done' | 'wrong_host' | 'not_found' | 'refused'

export interface PageStepResult {
  status: PageStepStatus
  /** What happened, in words, without the typed text. */
  detail: string
}

export interface BrowserPage {
  /**
   * Fills the sign-in form with the credentials and submits it once. One of two write-class operations that need no
   * SendTicket (the other is `pageStep`): it publishes nothing, only the vault's owner reaches it, and it refuses a page outside `form.hosts`.
   * A page that has not drawn its form yet is given some seconds before the answer is "no_form".
   */
  signIn(form: SignInForm): Promise<{ status: SignInStatus }>
  /**
   * The second write-class operation that needs no SendTicket (DEC-017): one step of the browser agent. It is for work that
   * publishes nothing (signing up, signing in, looking around, setting up a profile): whatever can publish goes through a
   * connector with a ticket, or through `publishStep`. It refuses a page outside `hosts` and works only on an element the page snapshot
   * labelled. Typing and clicking use the browser's own input, as a person's hands would.
   */
  pageStep(step: PageStep, hosts: string[]): Promise<PageStepResult>
  /**
   * The same step as `pageStep`, but it needs a valid SendTicket of this account (REQ-004): the way the AI browser puts the approved
   * content into a form and presses the control that publishes it. The guard refuses it without a genuine, unexpired, unused ticket;
   * the caller (the post mission, see mission-publisher.ts) holds the ticket and has checked that it is bound to exactly this content.
   */
  publishStep(step: PageStep, hosts: string[], ticket: SendTicket): Promise<PageStepResult>
  goto(url: string, options?: { timeoutMs?: number }): Promise<void>
  url(): Promise<string>
  /** Evaluates a read-only script in the page and returns its JSON-serializable result. */
  read<T>(script: string): Promise<T>
  waitForSelector(selector: string, timeoutMs?: number): Promise<boolean>
  /** Write-class actions need a valid SendTicket. */
  fill(selector: string, text: string, ticket: SendTicket): Promise<void>
  click(selector: string, ticket: SendTicket): Promise<void>
  uploadFile(selector: string, path: string, ticket: SendTicket): Promise<void>
}

/**
 * One piece of the AI's work that goes on across several calls and keeps one page and one window for all of them (a mission: the AI looks at a
 * place, then follows a link, then reads). Opened by `BrowserSession.task`; the page is the task's alone, so nothing else the AI does for the
 * account (another channel's check, a login check) moves it, and it is closed, with its window, when the task ends.
 */
export interface AgentTask {
  /** One turn of the task, on the task's own page (made on the first turn). Turns of the account are serialized; rejects with TakeoverError like `withAgentControl`. */
  withAgentControl<T>(work: (page: BrowserPage) => Promise<T>): Promise<T>
  /**
   * Makes the task's page now and shows its window to the owner (without taking focus unless `focus` is true; a failure to show it is not a
   * failure of the task). `title` says what the window is for ("looking at r/astrology"), so several windows of one account can be told apart;
   * it stays on the window.
   */
  show(title?: string, focus?: boolean): Promise<void>
  /** Closes the task's page and window. Safe to call twice; the task takes no more turns. */
  close(): Promise<void>
}

/**
 * One persistent browser identity (cookies, storage) per account (DEC-038). Every call the AI makes works in a page of its own on that session
 * and closes it again; the owner may have any number of windows on the same session at the same time, and none of them takes the browser from the
 * AI. Only an explicit `takeControl` (the owner wants to finish something in the AI's page) makes the AI wait.
 */
export interface BrowserSession {
  readonly accountId: Id
  control(): { holder: 'agent' | 'user' | 'none'; owner: string | null }
  /**
   * Runs `work` as one call of the AI, in a page made for this call alone and closed when it ends, so that a call for one channel never finds
   * the page of another. Turns of the same account are serialized (one at a time); rejects with TakeoverError when the owner explicitly took control,
   * and in-flight page calls reject once they do. An owner window does not do either.
   */
  withAgentControl<T>(owner: string, work: (page: BrowserPage) => Promise<T>): Promise<T>
  /** A piece of work of several calls on one page of its own (a mission); `owner` labels its turns. */
  task(owner: string): AgentTask
  /** Brings the windows of the open tasks to the front (the owner acts in the very page the AI waits on). Windows of calls are not shown. */
  revealTasks(focus: boolean): Promise<void>
  /** Closes every open task's page: the account is let go of or erased. */
  closeTasks(): Promise<void>
  /** The owner explicitly takes the AI's own page: the AI stops interacting with it until `releaseControl`. */
  takeControl(): void
  releaseControl(): void
  /**
   * How many times the owner did something in the session that can change who is signed in (DEC-038). A caller that checked the sign-in
   * remembers the number, and asks again before it submits: a different number means the check is out of date.
   */
  identityEpoch(): number
}

/** The page the owner is on, as the browser reports it (DEC-028, DEC-038). */
export interface OwnerPage {
  url: string
  title: string
  /** How many pages the owner has in view when nobody can tell which one they are on (more than one); absent when the page is known. */
  tabs?: number
}

export interface BrowserService {
  session(account: Account): BrowserSession
  /**
   * Opens a window of the account's own session for the owner at `url` (DEC-038). It is an additional window: the AI keeps working in its own page,
   * nothing waits and nobody takes control. A window that already shows that address is brought to the front instead of being opened again.
   */
  openForUser(account: Account, url?: string): Promise<{ tabId: string }>
  /**
   * Optional: opens `url` in a dedicated, non-automated Google Chrome window using this account/mailbox's isolated profile folder
   * (no DevTools pipe, no webdriver flag), for providers like Google and Apple that refuse sign-in in embedded or automated browsers.
   */
  openPlainBrowser?(account: Account, url: string): Promise<{ tabId: string }>
  /**
   * Optional (DEC-018): shows the windows of the AI's open tasks of the account, so the owner acts in the very page the AI waits on. A window is
   * shown without taking the focus unless `focus` is set: that brings it in front of the owner's other windows, and the owner asked for it.
   */
  showAgentBrowser?(account: Account, focus?: boolean): void
  /**
   * Set by the core: called when the owner's first window of an account has opened or its last one has closed, so the screen follows and the
   * account's sign-in is looked at once when the owner is done.
   */
  onUserWindowChange?: (accountId: Id, change: 'opened' | 'closed') => void
  /**
   * Set by the core: a request of the account's page failed or was refused by the site (host, path and status only). Throttled, so a
   * page that keeps failing is one line in the log, not hundreds.
   */
  onPageNote?: (accountId: Id, note: string) => void
  /** Optional (DEC-026): whether the owner's Google Chrome is installed, so that it can be chosen for an account. */
  chromeFound?(): boolean
  /** Optional (DEC-026): lets go of the page and the window kept for an account, without erasing its session; called when the account moves to the other browser. */
  releaseAccount?(account: Account): Promise<void>
  /**
   * Optional (DEC-105): erases what the account's browser keeps for these sites (their cookies and storage) and nothing of any other site, so the
   * site's session of that account ends the way a sign-out ends it, without anything pressed on a page. Only the account check calls it, when the
   * browser is signed in to the site as somebody else, right before it signs in again with the saved password.
   */
  clearSiteData?(account: Account, hosts: string[]): Promise<void>
  /**
   * Optional (DEC-028, DEC-038): the address and title of the page the owner was last on in their windows of the account, as the browser reports
   * them; null when the owner has no window. Nothing is read from the page itself (no text, no picture; the only script is a fixed one that asks
   * whether a tab is showing, run in Chrome when the owner has more than one tab). The core strips the address down to what may be shown.
   * `tabs` is set when more than one page is showing and the browser cannot tell which one the owner is on: the core then refuses to guess.
   */
  ownerPage?(account: Account): Promise<OwnerPage | null>
  /**
   * Optional (REQ-012): a page for the AI's visit to a website for a video, on a session of its own (`persist:reel-<id>`), never an account's. The page is laid
   * out in `window.width` x `window.height` of its own pixels and captured at `window.scale` device pixels each, whatever the screen of the Mac is.
   */
  openVisit?(options: { partition: string; window: VisitWindow; title: string }): Promise<VisitPage>
  /** Optional: closes the visits of the session and erases it (cookies and storage). Refuses any session that is not a visit's. */
  forgetVisit?(partition: string): Promise<void>
}

/** The window of a visit in the page's own pixels, and how many captured pixels each of them gives. */
export interface VisitWindow {
  width: number
  height: number
  scale: number
}

/** A frame of a visit's recording: its file, and where it begins in the recording, in milliseconds (the pauses are left out). */
export interface VisitFrame {
  path: string
  atMs: number
}

/**
 * The page of a visit and its camera. The entry of a password never reaches a file: a frame, a screenshot and a picture are kept only when no password
 * field was on the page both before and after they were taken (every frame of the page, open shadow roots, a field whose password is being shown), and
 * this holds all the time, since the owner may type in the window at any moment. The time a password field is on the page is not in the recording.
 */
export interface VisitPage {
  /** One turn on the page; turns are taken one after another. Nothing that needs a SendTicket can be done here. */
  withPage<T>(work: (page: BrowserPage) => Promise<T>): Promise<T>
  /** Writes what the window shows as a PNG at the captured scale; null when a password field is on the page. */
  screenshot(path: string): Promise<{ width: number; height: number } | null>
  /** Starts the recording into a folder (made when it is missing); resolves when the first frame is in it, or after a moment when a password field keeps it away. */
  record(dir: string): Promise<void>
  /** Stops the clock of the recording; `resume` goes on without a gap. */
  pause(): Promise<void>
  resume(): Promise<void>
  /** The length of the recording so far, without the pauses. */
  recordedMs(): number
  frames(): VisitFrame[]
  passwordShown(): Promise<boolean>
  /** Shows the window to the owner; `focus` also brings it in front. */
  show(focus: boolean): void
  /** The page now as a data address whose longest side is `side` pixels; null when a password field is on the page. */
  picture(side: number): Promise<string | null>
  /** Ends the recording and closes the page and its window. Safe to call twice. */
  close(): Promise<void>
}

/** Optional capability of a browser service (DEC-016): what an account's page shows and did, when the owner asks. */
export interface PageObserver {
  pageReport(account: Account): Promise<PageReport | null>
}
