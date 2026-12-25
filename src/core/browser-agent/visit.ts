// The AI's visit to a website for a video (REQ-012): the tools it has there and the rules they hold. The AI goes the owner's way through the site, step by
// step, while the application films it; it reads, opens pages, presses and fills in what the way asks for.
//
// What is held here, whatever the AI says or a page tells it:
//  - only the site the owner named: its host and what is under it, never this computer or its network unless the owner gave that very address; what
//    another site shows is not read to the AI;
//  - a press that buys, publishes, deletes or submits something is made only after the owner allowed that press (visit-consequence.ts decides which);
//    a form that is sent by a step nobody expected to send it is held back until the owner said yes; after a no the visit is over;
//  - no password is typed, seen or returned: where a site wants one, the visit waits and the owner signs in in the window;
//  - while the owner is asked, no tool touches or reads the page;
//  - steps are done one after another, and a step is done only when the AI has looked at the page after its last action.
// There are no tools for keys, scripts or files.

import { oneLine } from '../assist/kit'
import type { McpToolResult } from '../mcp/protocol'
import type { ConsequenceKind } from './visit-consequence'
import { VisitHand } from './visit-hand'
import { fail, ok, START_FIRST, str, told, type VisitEnding, type VisitHost, type VisitSetup } from './visit-setup'
import { VisitSight } from './visit-sight'
import { onSite } from './visit-site'
import { VisitSteps } from './visit-steps'

export type { VisitEnding, VisitSetup } from './visit-setup'
export { onSite, plainAddress, visitSite, type VisitSite } from './visit-site'
export { VISIT_INSTRUCTIONS, VISIT_TOOLS } from './visit-tools'

export const VISIT_MAX_CALLS = 300
/** The least time between two actions: a video shows each of them, and a site notices haste. */
export const VISIT_MIN_GAP_MS = 1_000
const SAW_MAX = 300
const REASON_MAX = 240
const WAIT_MAX_MS = 20_000

const OVER = 'The visit is over. Call no more tools: write one short sentence and stop.'
const NOT_YET = 'The owner has not answered yet. Nothing is done on the page until they do. Call browser_wait_for to keep waiting.'
const REFUSED = 'You did not allow this press.'
const NO_SIGN_IN = 'The site asked for a sign-in, and you did not sign in.'

type VisitTool = (args: Record<string, unknown>) => McpToolResult | Promise<McpToolResult>

export class VisitDesk {
  private readonly steps: VisitSteps
  private readonly sight: VisitSight
  /** What each tool of the visit does (visit-tools.ts tells the AI of them). */
  private readonly tools: ReadonlyMap<string, VisitTool>
  private over = false
  /** The owner is being asked, or what they allowed is being done: the answer goes to whichever call is there when it comes. */
  private pending: Promise<McpToolResult> | null = null
  private sawRefused = false
  private turns: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly setup: VisitSetup,
    private readonly host: VisitHost
  ) {
    this.steps = new VisitSteps(setup, host)
    this.sight = new VisitSight(setup, host)
    const hand = new VisitHand(setup, host, this.steps, this.sight, { permit: (kind, press, make) => this.permit(kind, press, make), signIn: () => this.signIn() })
    this.tools = new Map<string, VisitTool>([
      ['browser_snapshot', () => this.sight.snapshot(() => this.steps.reminder())],
      ['browser_navigate', (args) => hand.navigate(str(args.url))],
      ['browser_click', (args) => hand.press(str(args.ref))],
      ['browser_type', (args) => hand.type(str(args.ref), str(args.value))],
      ['browser_select', (args) => hand.select(str(args.ref), str(args.option))],
      ['browser_scroll', (args) => hand.scroll(str(args.direction), str(args.amount))],
      ['browser_wait_for', (args) => this.waitFor(str(args.text), typeof args.ms === 'number' ? args.ms : 0)],
      ['visit_plan', (args) => this.steps.plan(args.steps)],
      ['visit_step', (args) => this.steps.start(args.step)],
      ['visit_done', (args) => this.done(args.step, str(args.saw))],
      ['visit_failed', (args) => this.failed(args.step, str(args.reason))],
      ['visit_sign_in', () => this.signIn()],
      ['report_result', (args) => this.report(str(args.status), str(args.reason))]
    ])
  }

  /** Whether a call only waits for the owner: it is not one of the calls the visit has. */
  get waiting(): boolean {
    return this.pending !== null
  }

  /** The AI may send several calls at once: they are carried out one after another, and what the first one led to (a question to the owner) holds for the next. */
  call(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    if (this.pending) return this.wait()
    const turn = this.turns.then(() => this.carry(name, args))
    this.turns = turn.catch(() => undefined)
    return turn
  }

  private async carry(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
    if (this.pending) return this.wait()
    if (this.over) return fail(OVER)
    const carryOut = this.tools.get(name)
    return carryOut ? carryOut(args) : fail(`There is no tool called "${name}" in this visit.`)
  }

  // ───────────── the owner ─────────────

  /** Something that waits for the owner and may then act on the page. It is the application's own, and no call of the AI cuts it short. */
  private ask(work: () => Promise<McpToolResult>): Promise<McpToolResult> {
    const pending = work().catch((error: unknown) => fail(`The application could not go on: ${error instanceof Error ? oneLine(error.message, 160) : 'unknown error'}`))
    this.pending = pending
    return this.wait()
  }

  private async wait(): Promise<McpToolResult> {
    const pending = this.pending as Promise<McpToolResult>
    let timer: ReturnType<typeof setTimeout> | undefined
    const answer = await Promise.race([pending, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), this.host.waitMs)))])
    clearTimeout(timer)
    if (answer === null) return ok(NOT_YET)
    if (this.pending === pending) this.pending = null
    return answer
  }

  private end(ending: VisitEnding): void {
    if (this.over) return
    this.over = true
    this.steps.running = null
    this.setup.ended(ending)
  }

  private signIn(): Promise<McpToolResult> {
    return this.ask(async () => {
      this.host.say('The site asks for a sign-in. The AI waits for you.')
      const at = this.steps.current()
      const signedIn = await this.setup.askSignIn()
      this.sight.forget()
      if (this.over) return fail(OVER)
      if (!signedIn) {
        this.end({ ended: 'no_sign_in', step: at, reason: NO_SIGN_IN })
        return fail(`The owner did not sign in. ${OVER}`)
      }
      return ok('The owner says they are done. Look at the page (browser_snapshot) and go on with the step. If the site still asks for a sign-in, call visit_sign_in again.')
    })
  }

  /** Asks for the one press, and makes it only after a yes. */
  private permit(kind: ConsequenceKind, press: string, make: () => Promise<McpToolResult>): Promise<McpToolResult> {
    const at = this.steps.running ?? this.steps.current() ?? 1
    return this.ask(async () => {
      this.host.say(`The AI wants to press "${press}". It waits for you.`)
      const allowed = await this.setup.askPermission({ step: at, press, kind })
      if (this.over) return fail(OVER)
      if (allowed) return make()
      this.end({ ended: 'refused', step: at, reason: REFUSED })
      return fail(`The owner did not allow "${press}". ${OVER}`)
    })
  }

  // ───────────── the end of a step ─────────────

  private async done(value: unknown, saw: string): Promise<McpToolResult> {
    const n = this.steps.running
    if (n === null || value !== n) return fail(n === null ? START_FIRST : `Step ${n} runs now.`)
    if (!this.sight.looked) return fail('Look at the page first (browser_snapshot): say what it shows now, not what you expect.')
    const line = told(saw, SAW_MAX)
    if (line === null && !this.sawRefused) {
      this.sawRefused = true
      return fail('"saw" must be one or two plain sentences about what the page shows, without addresses.')
    }
    this.sawRefused = false
    const here = await this.host.withPage((page) => page.url())
    if (!onSite(here, this.setup.site)) return fail('The page is not on the site now. Go back to it (browser_navigate) first.')
    await this.setup.stepDone(n, line ?? '')
    this.steps.finish(n)
    this.host.say(`Step ${n} is done`)
    const next = this.steps.current()
    if (next !== null) return ok(`Step ${n} is done. Go on with visit_step ${next}: ${this.steps.title(next)}.`)
    this.end({ ended: 'done', step: null, reason: '' })
    return ok(`Every step is done. ${OVER}`)
  }

  private failed(value: unknown, reason: string): McpToolResult {
    const at = this.steps.current()
    if (at !== null && value !== at) return fail(`Step ${at} is the one to speak about.`)
    this.end({ ended: 'failed', step: at, reason: told(reason, REASON_MAX) ?? 'The AI could not do the step.' })
    return ok(OVER)
  }

  private report(status: string, reason: string): McpToolResult {
    if (status === 'failed') return this.failed(this.steps.current(), reason)
    const at = this.steps.current()
    return fail(at === null ? 'Say the steps first with visit_plan.' : `Step ${at} is not done. Do it, or say why it cannot be done with visit_failed.`)
  }

  // ───────────── waiting ─────────────

  private async waitFor(text: string, ms: number): Promise<McpToolResult> {
    const limit = Math.min(ms > 0 ? ms : text ? 10_000 : 1_000, WAIT_MAX_MS)
    if (!text) {
      await this.host.sleep(limit)
      return ok(`Waited ${limit} ms.`)
    }
    const script = `document.body ? document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())}) : false`
    for (let waited = 0; waited < limit; waited += 500) {
      // Of a page of another site not even this is said.
      const seen = await this.host.withPage(async (page) => onSite(await page.url(), this.setup.site) && (await page.read<boolean>(script).catch(() => false)))
      if (seen === true) return ok(`The page shows "${oneLine(text, 60)}".`)
      await this.host.sleep(500)
    }
    return fail(`The page did not show "${oneLine(text, 60)}" within ${limit} ms.`)
  }
}
