// Runs the AI's visit to a website for a video (REQ-012): opens the site in a browser session of its own, films it, gives the AI the tools of the visit
// (browser-agent/visit.ts) and ends it, whatever happens: done, refused by the owner, stopped, or failed. The screenshots and the places of the steps in
// the recording are the application's own work, taken when the AI says a step is done; the AI only says what it saw.

import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import type { ReelVisit } from '../../shared/reel'
import { oneLine } from '../assist/kit'
import { BrowserToolbox } from '../browser-agent/toolbox'
import { onSite, plainAddress, VISIT_MAX_CALLS, VISIT_MIN_GAP_MS, visitSite, type VisitEnding } from '../browser-agent/visit'
import { visitMissionPrompt } from '../browser-agent/visit-mission'
import type { Core } from '../core'
import { AiError, type AiEngine, type VisitFrame, type VisitPage, type VisitWindow } from '../ports'

export interface VisitLimits {
  /** For the first page to open. */
  openMs: number
  /** For the work of the AI; the time the owner is waited for is not in it. */
  workMs: number
  /** For one answer of the owner. */
  answerMs: number
  /** For the AI to say its last word after the visit is over. */
  windDownMs: number
}

export const VISIT_LIMITS: VisitLimits = { openMs: 30_000, workMs: 25 * 60_000, answerMs: 30 * 60_000, windDownMs: 20_000 }
/** The engine's own limit is only the last resort: the visit counts its time itself, without the waits for the owner. */
const ENGINE_LIMIT_MS = 12 * 60 * 60_000
const TICK_MS = 1_000
/** A step that has less than this in the recording has nothing to show there: a password field stood on the page all the time. */
const SEEN_MIN_MS = 200
const SERVER = 'ppd'

export interface VisitRequest {
  reelId: string
  /** The browser session of the visit (`persist:reel-<id>`). */
  partition: string
  /** The page that is opened first. */
  url: string
  /** The owner's own address: it decides which site the AI may be on. */
  site: string
  /** What the owner asked to do there, in their words. */
  plan: string
  /** What the video is about. */
  brief: string
  window: VisitWindow
  /** Where the frames and the screenshots are written; the caller deletes it afterwards. */
  folder: string
  /** The language of the application: the steps and what was seen are written in it. */
  language: 'en' | 'ru'
  /** A retry: the steps as they were planned, and the ones that are done. */
  stepTitles?: string[]
  doneSteps?: { n: number; title: string }[]
}

export type VisitPermission = NonNullable<ReelVisit['permission']>

export interface VisitHooks {
  signal: AbortSignal
  opened(page: VisitPage): void
  planned(titles: string[]): void
  stepStarted(n: number): void
  /** `shot` is null when a password field was on the page. The times are of this visit's own recording. The caller may move the file away. */
  stepDone(n: number, seen: { saw: string; url: string | null; shot: { path: string; width: number; height: number } | null; fromMs: number | null; toMs: number | null }): void
  at(url: string): void
  recording(on: boolean, ms: number): void
  askSignIn(): Promise<boolean>
  askPermission(wanted: VisitPermission): Promise<boolean>
}

export interface VisitEnd {
  ended: 'done' | 'refused' | 'no_sign_in' | 'failed' | 'owner'
  /** The step it stopped at; null when all were done or none was planned. */
  step: number | null
  /** Why it stopped, one sentence; '' when it did not. */
  reason: string
  frames: VisitFrame[]
  recordedMs: number
}

const words = (error: unknown): string => oneLine(error instanceof Error ? error.message : String(error), 200)

/** The chosen engine, when it can work in the browser and is ready to. */
async function readyEngine(core: Core): Promise<AiEngine> {
  const engine = core.engines.require()
  if (!engine.supportsAgent) throw new ApiError('engine_cannot_drive', `${engine.label} cannot work in a browser. Choose another AI engine in Settings.`)
  const status = await engine.check()
  if (!status.installed || !status.ready) throw new ApiError('engine_unavailable', status.detail || `${engine.label} is not available.`)
  return engine
}

/** The answer, or null when it did not come in time. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work, new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)))])
  } finally {
    clearTimeout(timer)
  }
}

/** Rejects only when the visit could not begin (no engine, no browser); everything after that is an end of the visit. */
export async function runVisit(core: Core, request: VisitRequest, hooks: VisitHooks, limits: VisitLimits = VISIT_LIMITS): Promise<VisitEnd> {
  const bridge = core.agentBridge
  if (!bridge) throw new ApiError('no_agent_bridge', 'The AI browser agent is not available in this build.')
  if (!core.browser.openVisit) throw new ApiError('unavailable', 'This build cannot film a website.')
  const engine = await readyEngine(core)
  const site = visitSite(request.site)
  const page = await core.browser.openVisit({ partition: request.partition, window: request.window, title: `${site.host}: the AI films this site for a video` })
  try {
    if (!hooks.signal.aborted) hooks.opened(page)
    return await new Visit(core, request, hooks, limits, { engine, page }).run()
  } finally {
    await page.close().catch((error: unknown) => core.log.warn('studio', `The page of a visit did not close: ${words(error)}`))
  }
}

/** Who goes through the site, and where. */
interface VisitCrew {
  engine: AiEngine
  page: VisitPage
}

class Visit {
  private readonly engine: AiEngine
  private readonly page: VisitPage
  private readonly site
  private titles: string[]
  private readonly done: Set<number>
  private running: number | null = null
  private from = 0
  private filming = false
  private waiting = false
  private worked = 0
  private address = ''
  private ending: VisitEnding | null = null
  /** Aborted to end the engine's run, whoever ended the visit. */
  private readonly stop = new AbortController()
  private over: () => void = () => undefined
  private readonly ended = new Promise<void>((resolve) => (this.over = resolve))

  constructor(
    private readonly core: Core,
    private readonly request: VisitRequest,
    private readonly hooks: VisitHooks,
    private readonly limits: VisitLimits,
    crew: VisitCrew
  ) {
    this.engine = crew.engine
    this.page = crew.page
    this.site = visitSite(request.site)
    this.titles = [...(request.stepTitles ?? [])]
    this.done = new Set((request.doneSteps ?? []).map((step) => step.n))
  }

  async run(): Promise<VisitEnd> {
    const { signal } = this.hooks
    const stopped = (): void => {
      this.stop.abort()
      this.over()
    }
    signal.addEventListener('abort', stopped)
    if (signal.aborted) stopped()
    const clock = setInterval(() => this.tick(), TICK_MS)
    try {
      if (!signal.aborted && (await this.open())) await this.work()
    } finally {
      clearInterval(clock)
      signal.removeEventListener('abort', stopped)
    }
    return this.result()
  }

  private tick(): void {
    if (this.waiting || this.ending) return
    this.worked += TICK_MS
    if (this.worked < this.limits.workMs) return
    this.end({ ended: 'failed', step: this.current(), reason: 'The visit took too long and was stopped.' })
    this.stop.abort()
  }

  private end(ending: VisitEnding): void {
    this.ending ??= ending
    this.over()
  }

  /** The step that runs, or the next one that is not done; null before the steps are known. */
  private current(): number | null {
    if (this.running !== null) return this.running
    const next = this.titles.findIndex((_, i) => !this.done.has(i + 1))
    return next === -1 ? null : next + 1
  }

  private async open(): Promise<boolean> {
    try {
      const opened = await within(Promise.race([this.page.withPage((page) => page.goto(this.request.url, { timeoutMs: this.limits.openMs })).then(() => true), this.ended.then(() => false)]), this.limits.openMs + 1_000)
      if (opened === null) throw new Error(`it did not answer within ${Math.round(this.limits.openMs / 1000)} seconds`)
      return opened
    } catch (error) {
      if (!this.hooks.signal.aborted) this.end({ ended: 'failed', step: this.current(), reason: `The site did not open: ${words(error)}` })
      return false
    }
  }

  /** For a retry: the steps as they were planned, and the ones that are done. */
  private planned(): { titles?: string[]; done?: number[] } {
    return this.titles.length > 0 ? { titles: this.titles, done: [...this.done] } : {}
  }

  /** What the AI may do in the browser, and what the application is told of it. */
  private toolbox(): BrowserToolbox {
    return new BrowserToolbox({
      withPage: (work) => this.page.withPage(work),
      hosts: [this.site.host],
      values: {},
      sleep: (ms) => this.core.sleep(ms),
      say: () => undefined,
      ask: async () => '',
      note: () => undefined,
      report: () => undefined,
      signal: this.stop.signal,
      maxCalls: VISIT_MAX_CALLS,
      visit: {
        site: this.site,
        language: this.request.language,
        ...this.planned(),
        minGapMs: VISIT_MIN_GAP_MS,
        planned: (titles) => {
          this.titles = titles
          this.hooks.planned(titles)
        },
        stepStarted: (n) => this.stepStarted(n),
        stepDone: (n, saw) => this.stepDone(n, saw),
        at: (address) => this.at(address),
        askSignIn: () => this.asked(() => this.hooks.askSignIn(), 'no_sign_in'),
        askPermission: (wanted) => this.asked(() => this.hooks.askPermission(wanted), 'refused'),
        ended: (ending) => this.end(ending)
      }
    })
  }

  private async work(): Promise<void> {
    const { request, engine } = this
    const toolbox = this.toolbox()
    const prompt = visitMissionPrompt({ url: request.url, host: this.site.host, plan: request.plan, about: request.brief, language: request.language, ...this.planned() }, this.core.clock.now())
    const opened = await (this.core.agentBridge as NonNullable<Core['agentBridge']>).open(toolbox)
    const run = engine
      .run(
        { label: 'agent.visit', subject: this.site.host, prompt, agent: { server: SERVER, launch: opened.launch, quiet: true, ...(engine.confinesAgent === true ? { confined: true } : {}) }, timeoutMs: ENGINE_LIMIT_MS },
        { signal: this.stop.signal }
      )
      .then(
        () => this.leftOff(null),
        (error: unknown) => this.leftOff(error)
      )
    try {
      await Promise.race([run, this.ended])
      await this.hold()
      // The AI is told that the visit is over with the answer to its last call, and may say its last word.
      if (!this.stop.signal.aborted) await within(run, this.limits.windDownMs)
    } finally {
      this.stop.abort()
      await within(run, this.limits.windDownMs)
      opened.close()
    }
  }

  /** The engine ended. When the visit had not ended before it, that is its end. */
  private leftOff(error: unknown): void {
    if (this.ending || this.hooks.signal.aborted) return
    // Stopped by the owner in the panel of what the AI is doing.
    if (error instanceof AiError && error.kind === 'cancelled') return this.over()
    this.end({ ended: 'failed', step: this.current(), reason: error === null ? 'The AI stopped before the visit was finished.' : `${this.engine.label} could not go on: ${words(error)}` })
  }

  // ───────────── the steps ─────────────

  private at(address: string): void {
    if (address === '' || address === this.address) return
    this.address = address
    this.hooks.at(address)
  }

  private async stepStarted(n: number): Promise<void> {
    if (!this.filming) {
      this.filming = true
      await this.page.record(this.request.folder)
      this.hooks.recording(true, this.page.recordedMs())
    }
    this.running = n
    this.from = this.page.recordedMs()
    this.hooks.stepStarted(n)
  }

  private async stepDone(n: number, saw: string): Promise<void> {
    const to = this.page.recordedMs()
    const path = join(this.request.folder, `step-${n}.png`)
    const size = await this.page.screenshot(path)
    const url = await this.page.withPage((page) => page.url())
    const filmed = to - this.from >= SEEN_MIN_MS
    this.done.add(n)
    this.running = null
    this.hooks.stepDone(n, { saw, url: onSite(url, this.site) ? plainAddress(url) : null, shot: size ? { path, ...size } : null, fromMs: filmed ? this.from : null, toMs: filmed ? to : null })
    this.hooks.recording(true, this.page.recordedMs())
  }

  // ───────────── the owner ─────────────

  private async asked(ask: () => Promise<boolean>, late: 'no_sign_in' | 'refused'): Promise<boolean> {
    this.waiting = true
    try {
      if (this.filming) {
        await this.page.pause()
        this.hooks.recording(false, this.page.recordedMs())
      }
      const answer = await within(Promise.race([ask(), this.ended.then(() => false)]), this.limits.answerMs)
      if (answer === null) this.end({ ended: late, step: this.current(), reason: `There was no answer from you for ${Math.round(this.limits.answerMs / 60_000)} minutes.` })
      if (answer !== true || this.ending || this.stop.signal.aborted) return false
      if (this.filming) {
        await this.page.resume()
        this.hooks.recording(true, this.page.recordedMs())
      }
      return true
    } finally {
      this.waiting = false
    }
  }

  // ───────────── the end ─────────────

  private async hold(): Promise<void> {
    if (!this.filming) return
    await this.page.pause().catch(() => undefined)
    this.hooks.recording(false, this.page.recordedMs())
  }

  private result(): VisitEnd {
    const kept = { frames: this.page.frames(), recordedMs: this.page.recordedMs() }
    // Without an ending of its own the visit was stopped by the owner: here, or in the panel of what the AI is doing.
    if (this.hooks.signal.aborted || !this.ending) return { ended: 'owner', step: this.current(), reason: '', ...kept }
    return { ...this.ending, ...kept }
  }
}
