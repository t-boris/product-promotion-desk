// The page a mission works on: what was last seen of it, and the one road every step takes to it. Whatever is done on the page is decided here at the
// moment it would be done, spaced from the action before it, and followed by a look at what it left behind.

import { SessionChangedError, TakeoverError, type BrowserPage, type PageStep } from '../ports'
import type { McpToolResult } from '../mcp/protocol'
import { JOIN_PRESSED } from './join'
import { DOCUMENT_TOKEN_SCRIPT, parseHeldText, formTextScript, platformWarning, type HeldText } from './post-submit'
import { describeBox, describeScroll, parseSnapshot, snapshotScript, type PageSnapshot } from './snapshot'
import { elementIn, fail, hostAllowed, ok } from './toolbox-answers'
import { lookingAt } from './toolbox-mode'
import type { Rhythm, ToolboxDeps } from './toolbox-types'
import { ENDED, OWNER_HAS_BROWSER, SESSION_MOVED, STOPPED, SUBMITTED, WATCH_PAUSED } from './toolbox-words'

const OBSERVE_TRIES = 3
const RETRY_MS = 1500
export const SETTLE_MS = 1000
/** How long the application waits for a picker to open or close after a click on it, in steps of half a second. */
const PICKER_WAIT_MS = 4000

export class MissionPage {
  /** What the application saw at its last look. */
  last: PageSnapshot | null = null
  /** What the AI was last shown by browser_snapshot: the only labels it can name in browser_submit, and what each of them was. */
  shown: PageSnapshot | null = null
  humanCheckSeen: string | null = null
  warningSeen: string | null = null
  /** Join missions: the Join button was pressed. Nothing more is clicked or opened after it. */
  joined = false
  /** Missions that only look: whether the owner took the browser (the check is then made again later). */
  taken = false
  /** Post missions: when the last action on the page ended (for the pause between actions). */
  private readonly rhythm: Rhythm

  constructor(readonly deps: ToolboxDeps) {
    this.rhythm = deps.rhythm ?? { at: null, reserved: null }
  }

  // ───────────────────────── looking ─────────────────────────

  /** The page as it is now; a page that is loading or blocking reads empty, so it is looked at a few times. Updates what the AI has seen. */
  async observe(page: BrowserPage): Promise<PageSnapshot | null> {
    for (let attempt = 0; attempt < OBSERVE_TRIES; attempt++) {
      try {
        const snapshot = parseSnapshot(await page.read<unknown>(snapshotScript(this.deps.watch?.people ? { list: true } : {})))
        if (snapshot && snapshot.elements.length > 0) {
          // What the last look showed, not what any look ever showed: after the owner solved a check, a later failure is not a CAPTCHA.
          this.humanCheckSeen = snapshot.humanCheck || null
          this.warningSeen = platformWarning(snapshot.alerts)
          return (this.last = snapshot)
        }
      } catch (error) {
        if (error instanceof TakeoverError) throw error
        // The page was navigating while it was read: look again.
      }
      await this.deps.sleep(RETRY_MS)
    }
    return null
  }

  /** Looks at the page again, every half second for `PICKER_WAIT_MS`, until `done` holds of what it shows; the last look is answered whatever it shows. */
  async lookUntil(page: BrowserPage, done: (snapshot: PageSnapshot) => boolean): Promise<PageSnapshot | null> {
    let look = await this.observe(page)
    for (let waited = 0; look && !done(look) && waited < PICKER_WAIT_MS; waited += 500) {
      await this.deps.sleep(500)
      look = (await this.observe(page)) ?? look
    }
    return look
  }

  /** How the AI gets back from a page that is not the platform's, with the tools its mission has. */
  private get wayBack(): string {
    if (this.deps.check) return 'Write one short sentence and stop.'
    return lookingAt(this.deps) ? 'Use watch_open with a place to go back.' : 'Use browser_navigate to go back.'
  }

  headline(snapshot: PageSnapshot): string[] {
    const lines = [`Address: ${snapshot.url}`, `Title: ${snapshot.title}`]
    if (!hostAllowed(snapshot.url, this.deps.hosts)) lines.push(`This page is not on the platform (${this.deps.hosts.join(', ')}): steps are refused here. ${this.wayBack}`)
    if (snapshot.humanCheck) lines.push(`Human check on the page: ${snapshot.humanCheck}. Only a person can do it: ${this.deps.check ? 'write one short sentence and stop.' : 'use ask_owner.'}`)
    if (snapshot.alerts.length > 0) lines.push('Messages the site shows:', ...snapshot.alerts.map((alert) => `- ${alert}`))
    const scrolled = describeScroll(snapshot)
    if (scrolled) lines.push(scrolled)
    // A list of people scrolls in a box of its own inside a dialog: where that box is, is what tells the AI (and the application) the end of the list.
    const box = this.deps.watch?.people ? describeBox(snapshot) : null
    if (box) lines.push(box)
    return lines
  }

  /** What a step leaves behind: the page's address, messages and any human check, so the AI knows what happened without asking for the whole page. */
  async afterStep(page: BrowserPage, what: string): Promise<McpToolResult> {
    await this.deps.sleep(SETTLE_MS)
    const snapshot = await this.observe(page)
    if (!snapshot) return ok(`${what} The page shows nothing usable yet; look again with browser_snapshot.`)
    return ok([what, ...this.headline(snapshot), `The page has ${snapshot.elements.length} usable elements; browser_snapshot lists them.`].join('\n'))
  }

  labelOf(reference: string): string {
    return elementIn(this.last, reference)?.name || reference
  }

  roleOf(reference: string): string {
    return elementIn(this.last, reference)?.role ?? ''
  }

  /** The text that names this document, or 'unknown' when the page cannot say (it is then the same as itself, so nothing is lifted on a guess). */
  async documentToken(page: BrowserPage): Promise<string> {
    try {
      return String(await page.read<unknown>(DOCUMENT_TOKEN_SCRIPT))
    } catch (error) {
      if (error instanceof TakeoverError) throw error
      return 'unknown'
    }
  }

  /**
   * The text-entry places of the page that hold text now, read from the page itself; null when the page could not be read (the caller
   * then refuses: what cannot be seen is not known to be empty).
   */
  async heldText(page: BrowserPage): Promise<HeldText[] | null> {
    try {
      return parseHeldText(await page.read<unknown>(formTextScript()))
    } catch (error) {
      if (error instanceof TakeoverError) throw error
      return null
    }
  }

  // ───────────────────────── acting ─────────────────────────

  /**
   * One action on the page, in the page's own queue. What may be done is decided here, inside the stretch of control and at the moment
   * it would be done, never before the call has waited for its turn: the AI may send several calls at once, and what the first one does
   * (a press, a typed text that failed its read-back) decides what the second may do. The pause between actions of a post mission is
   * taken here too, for the same reason: two calls that waited side by side would act side by side.
   */
  async acting(work: (page: BrowserPage) => Promise<McpToolResult>, afterPress?: (page: BrowserPage) => Promise<McpToolResult>): Promise<McpToolResult> {
    return this.deps.withPage(async (page) => {
      // A click after the press that published has a road of its own (`declineOffer`), chosen here in the page's queue like every refusal: a click sent
      // together with browser_submit takes it once the press is made.
      if (afterPress && this.overNow() === null && this.deps.post?.authority.committed === true) return afterPress(page)
      const before = this.refusalNow()
      if (before) return fail(before)
      await this.pace()
      const after = this.refusalNow()
      if (after) return fail(after)
      return work(page)
    })
  }

  /** Whose pace the mission keeps between two actions; none for the missions that sign up or fill a profile. */
  private get timing(): { minGapMs: number; now?: () => number } | undefined {
    return this.deps.post ?? this.deps.join ?? lookingAt(this.deps)
  }

  /**
   * Waits so that two actions on the page are at least `minGapMs` apart (post, join and looking missions). The place is taken before the wait, so
   * two looks of one account that ask at the same moment are spaced apart too, not released together; a toolbox is never held back by its own place.
   */
  async pace(): Promise<void> {
    const timing = this.timing
    if (!timing) return
    const now = (timing.now ?? Date.now)()
    const own = this.rhythm.at === null ? 0 : this.rhythm.at + timing.minGapMs
    const others = this.rhythm.reserved && this.rhythm.reserved.by !== this ? this.rhythm.reserved.slot + timing.minGapMs : 0
    const slot = Math.max(now, own, others)
    this.rhythm.reserved = { slot, by: this }
    if (slot > now) await this.deps.sleep(slot - now)
  }

  touched(): void {
    const timing = this.timing
    if (timing) this.rhythm.at = Math.max(this.rhythm.at ?? 0, (timing.now ?? Date.now)())
  }

  /** Why nothing more is done in this mission (the owner pressed Stop, or the application ended it), in words for the AI, or null. */
  overNow(): string | null {
    if (this.deps.signal?.aborted) return STOPPED
    if (this.deps.post?.authority.sealed) return ENDED
    if (this.taken) return WATCH_PAUSED
    return null
  }

  /** What a post mission refuses to do on the page now, in words for the AI, or null. */
  private refusalNow(): string | null {
    return this.overNow() ?? (this.deps.post?.authority.committed ? SUBMITTED : this.joined ? JOIN_PRESSED : null) ?? this.sessionProblem()
  }

  /** Whether the account's sign-in may have changed since the mission began (DEC-038), as words for the AI: nothing that writes is done after it. */
  sessionProblem(): string | null {
    return this.deps.post?.authority.sessionMoved === true || this.deps.join?.sessionMoved?.() === true ? SESSION_MOVED : null
  }

  /** Carries out one step on the page the caller already holds and reports what the page looks like afterwards. `verb` is the line for the owner. */
  async stepOn(page: BrowserPage, step: PageStep, verb: string, afterwards: boolean, only?: string[]): Promise<McpToolResult> {
    const outcome = await page.pageStep(step, only ?? this.deps.hosts)
    if (outcome.status === 'wrong_host') {
      return fail(only ? `This value is typed only on pages of ${only.join(', ')}, and the page is somewhere else, so nothing was typed. Go to that page first.` : 'The page is not on the platform, so nothing was done. Use browser_navigate to go back to it.')
    }
    this.deps.say(outcome.status === 'done' ? verb : `${verb} (${outcome.detail})`)
    if (outcome.status !== 'done') return fail(`Nothing happened: ${outcome.detail}. The page may have changed; look again with browser_snapshot.`)
    return afterwards ? this.afterStep(page, `${verb}.`) : ok(`${verb}.`)
  }

  // ───────────────────────── when a call is cut off ─────────────────────────

  /** What the AI is told when the browser was taken from a call, or its session changed under it; null for any other error, which is the caller's to throw. */
  interrupted(error: unknown): McpToolResult | null {
    if (error instanceof TakeoverError) return this.takenOver()
    if (!(error instanceof SessionChangedError)) return null
    this.deps.say('A sign-in or sign-out page was used in the account\'s browser. Nothing more is done.')
    return fail(SESSION_MOVED)
  }

  private takenOver(): McpToolResult {
    if (!this.deps.check && !lookingAt(this.deps)) {
      this.deps.say('You have the browser. The AI waits for you.')
      return fail(OWNER_HAS_BROWSER)
    }
    // A check nobody can be asked about does not wait for the owner: it stops, and is made again later.
    if (this.deps.check) this.deps.check.state.taken = true
    else this.taken = true
    this.deps.say('You have the browser. The check stops and is made again later.')
    return fail(WATCH_PAUSED)
  }
}
