// The steps of a visit to a website for a video (REQ-012): what they are, which one runs and which are done. One runs at a time, in their order.

import { VISIT_MAX_STEPS } from '../../shared/reel'
import type { McpToolResult } from '../mcp/protocol'
import { fail, ok, str, told, type VisitHost, type VisitSetup } from './visit-setup'

const TITLE_MAX = 80

export class VisitSteps {
  private titles: string[] | null
  private readonly finished: Set<number>
  /** The number of the step that runs. */
  running: number | null = null

  constructor(
    private readonly setup: VisitSetup,
    private readonly host: VisitHost
  ) {
    this.titles = setup.titles && setup.titles.length > 0 ? [...setup.titles] : null
    this.finished = new Set(setup.done ?? [])
  }

  /** The step that runs, or the next one that is not done. */
  current(): number | null {
    if (this.running !== null) return this.running
    const next = (this.titles ?? []).findIndex((_, i) => !this.finished.has(i + 1))
    return next === -1 ? null : next + 1
  }

  plan(value: unknown): McpToolResult {
    if (this.titles) return fail('The steps are set already. Go on with visit_step.')
    if (!Array.isArray(value) || value.length === 0 || value.length > VISIT_MAX_STEPS) return fail(`steps must be a list of 1 to ${VISIT_MAX_STEPS} short titles.`)
    const titles = value.map((title) => told(str(title), TITLE_MAX))
    const bad = titles.indexOf(null)
    if (bad !== -1) return fail(`Step ${bad + 1} must be a short plain title without an address in it.`)
    this.titles = titles as string[]
    this.setup.planned([...this.titles])
    return ok(`The steps are set:\n${this.titles.map((title, i) => `${i + 1}. ${title}`).join('\n')}\nStart with visit_step 1.`)
  }

  async start(value: unknown): Promise<McpToolResult> {
    if (!this.titles) return fail('Say the steps first with visit_plan.')
    if (this.running !== null) return value === this.running ? ok(`Step ${this.running} runs already.`) : fail(`Step ${this.running} is not finished: call visit_done or visit_failed for it first.`)
    const next = this.current()
    if (value !== next) return fail(`The next step is ${next}.`)
    this.running = next
    await this.setup.stepStarted(next as number)
    this.host.say(`Step ${next}: ${this.titles[(next as number) - 1]}`)
    return ok(`Step ${next} runs and is filmed: ${this.titles[(next as number) - 1]}.`)
  }

  /** The step that runs is done. */
  finish(n: number): void {
    this.finished.add(n)
    this.running = null
  }

  /** The title of a step of the plan. */
  title(n: number): string {
    return (this.titles as string[])[n - 1] as string
  }

  /** What the AI is to do now, said under each look at the page. */
  reminder(): string {
    if (this.titles === null) return 'Next: visit_plan.'
    return this.running === null ? `Next: visit_step ${this.current()}.` : `Step ${this.running} runs: ${this.title(this.running)}.`
  }
}
