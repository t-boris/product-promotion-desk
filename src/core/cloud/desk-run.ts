// What every part of the desk shares while the application runs: the role and what is stored of the desk on this computer, the step that
// runs now and what the screens are told of it, the queue of steps, the timer of the periodic step, and the desk's lines in the log.

import { noteProblem } from '../../shared/problems'
import type { CloudHandover, CloudProgress, DeskRole } from '../../shared/cloud'
import type { Core } from '../core'
import { CloudError, type CloudErrorCode } from './client'
import { WorkChanges } from './desk-changes'
import type { CloudLocalState } from './local'
import type { CloudSetup } from './setup'
import { CLOUD_WORDS } from './words'

const SOURCE = 'cloud'
/** Progress is told to the screens at most this often. */
const PROGRESS_EVERY_MS = 250

export const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Whether the cloud refused with this code. */
export const isCloudError = (error: unknown, code: CloudErrorCode): error is CloudError => error instanceof CloudError && error.code === code

/** The periodic step of each role that has one. */
export interface PeriodicSteps {
  holder: () => Promise<void>
  waiting: () => Promise<void>
}

export class DeskRun {
  handover: CloudHandover | null = null
  progress: CloudProgress | null = null
  problem: string | null = null
  /** The upload or download that runs now. */
  running: AbortController | null = null
  quitting = false
  readonly changes: WorkChanges
  private queue: Promise<unknown> = Promise.resolve()
  private timer: unknown = null
  private lastProgressMs = 0

  constructor(
    readonly core: Core,
    readonly setup: CloudSetup,
    private readonly periodic: PeriodicSteps
  ) {
    this.changes = new WorkChanges(core, setup)
  }

  role(): DeskRole {
    const state = this.state()
    return state.email === null || state.role === null ? 'off' : state.role
  }

  state(): CloudLocalState {
    return this.setup.folder.state()
  }

  update(patch: Partial<CloudLocalState>): void {
    this.setup.folder.update(patch)
  }

  nowIso(): string {
    return this.core.clock.now().toISOString()
  }

  // ───────────────────────────── what the screens and the log are told ─────────────────────────────

  emit(): void {
    this.lastProgressMs = Date.now()
    this.core.events.changed('cloud')
  }

  setProgress(progress: CloudProgress): void {
    this.progress = progress
    if (Date.now() - this.lastProgressMs >= PROGRESS_EVERY_MS) this.emit()
  }

  /** A line in the application's log. Its own rows are counted, so a line about a save is not a change that needs the next one. */
  note(level: 'info' | 'warn' | 'error', message: string): void {
    this.changes.withoutCounting(() => {
      try {
        this.core.log[level](SOURCE, message)
      } catch (error) {
        // The database may be closing at quit: the line goes to the console.
        noteProblem(SOURCE, `${message} (not in the log)`, error)
      }
    })
  }

  fail(error: unknown, wrap: (reason: string) => string): void {
    if (isCloudError(error, 'aborted')) return
    if (isCloudError(error, 'session_ended')) {
      if (!this.state().sessionEnded) {
        this.update({ sessionEnded: true })
        this.note('warn', CLOUD_WORDS.sessionEndedLog)
      }
      this.problem = error.message
      return
    }
    this.problem = reasonOf(error)
    this.note('error', wrap(this.problem))
  }

  // ───────────────────────────── the queue and the timer ─────────────────────────────

  /** One step at a time: a press waits for the step before it. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  /** Resolves when the steps asked for so far have run. */
  settled(): Promise<unknown> {
    return this.queue
  }

  disarm(): void {
    if (this.timer !== null) this.setup.timers?.clearTimeout(this.timer)
    this.timer = null
  }

  /** The next periodic step for the role: the holder's look every 15 minutes, the waiting computer's every 20 seconds, nothing otherwise. */
  arm(): void {
    this.disarm()
    const timers = this.setup.timers
    if (!timers || this.quitting) return
    const role = this.role()
    if (role === 'holder') this.timer = timers.setTimeout(() => void this.periodic.holder().finally(() => this.arm()), this.setup.options.checkEveryMs)
    else if (role === 'waiting') this.timer = timers.setTimeout(() => void this.periodic.waiting().finally(() => this.arm()), this.setup.options.pollEveryMs)
  }
}
