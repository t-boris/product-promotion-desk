// Work that runs next to the per-channel monitoring cycles: scheduled publications, reconciliation of uncertain
// sends, metrics refresh and the daily digest. Every task is guarded so it never overlaps itself and a failure
// is logged instead of escaping into the tick loop.

import { noteProblem } from '../../shared/problems'
import type { Core } from '../core'
import { sendDueDigests } from './attention-digest'
import type { NotificationSink } from './attention-notify'
import { lastCapturedAt, refreshTracked } from './metrics'
import { readableChannels } from './scheduler-eligibility'
import { MINUTE_MS } from './scheduler-timing'
import type { SendingService } from '../services'

export interface PeriodicOptions {
  /** How often uncertain sends are re-checked with the platform. */
  reconcileEveryMs: number
  /** How often each active channel's platform metrics are refreshed. */
  metricsEveryMs: number
  /** How often due metrics and digests are looked for (they are not needed on every tick). */
  scanEveryMs: number
  /** How often the content mix looks for a draft that is due (DEC-033). */
  mixEveryMs: number
  /** How often the keys of API accounts are looked at for renewal: one that ends in 60 days is renewed weeks before it does (DEC-080). */
  keysEveryMs: number
  /** Delay before the startup reconciliation is retried after it failed. */
  gateRetryMs: number
  /** The same failing task logs at most once per this interval. */
  errorLogEveryMs: number
}

export const DEFAULT_PERIODIC: PeriodicOptions = {
  reconcileEveryMs: 5 * MINUTE_MS,
  metricsEveryMs: 60 * MINUTE_MS,
  scanEveryMs: MINUTE_MS,
  mixEveryMs: 5 * MINUTE_MS,
  keysEveryMs: 6 * 60 * MINUTE_MS,
  gateRetryMs: 30_000,
  errorLogEveryMs: 10 * MINUTE_MS
}

type Scan = 'metrics' | 'standing' | 'numbers' | 'audience' | 'digest' | 'mix' | 'weekly' | 'keys' | 'outreach'

export class PeriodicTasks {
  /** Open once uncertain sends were reconciled after launch: until then no scheduled work may start (DEC-003). */
  private reconciled = false
  private reconcileDueMs = 0
  private gateRetryAtMs = 0
  /** When each kind of due work is looked for again; one never looked for is due at once. */
  private readonly nextScanMs = new Map<Scan, number>()
  private halted = false
  /** Whether automation was paused at the last tick. */
  private pausedAtTick = false
  private readonly busy = new Set<string>()
  private readonly pending = new Set<Promise<unknown>>()
  private readonly metricsAttemptMs = new Map<string, number>()
  private readonly lastLoggedMs = new Map<string, number>()
  /** Asked by a long task between its items: pausing automation, or closing the app, ends it before the next one. */
  private readonly mustStop = (): boolean => this.halted || this.pausedAtTick

  constructor(
    private readonly core: Core,
    private readonly options: PeriodicOptions,
    private readonly sink: NotificationSink
  ) {}

  get gateOpen(): boolean {
    return this.reconciled
  }

  /** Background tasks that count as active runs in the automation state (the metrics sweep). */
  get activeCount(): number {
    return this.busy.has('metrics') ? 1 : 0
  }

  halt(): void {
    this.halted = true
  }

  /** Resolves when no task is running. Tasks started meanwhile are awaited as well. */
  async idle(): Promise<void> {
    while (this.pending.size > 0) await Promise.allSettled([...this.pending])
  }

  /** Makes the next tick re-check uncertain sends (after wake-up, or after the user resumes automation). */
  requestReconcile(nowMs: number): void {
    this.reconcileDueMs = nowMs
  }

  /**
   * The recovery step that must precede any scheduled work: ask the platform about every send whose outcome is
   * unknown instead of ever repeating it blindly. On failure the gate stays closed and the tick retries.
   */
  reconcileAtStartup(): Promise<void> {
    return this.track('reconcile-startup', () => this.attemptStartupReconcile())
  }

  private async attemptStartupReconcile(): Promise<void> {
    const sending = this.core.services.sending
    if (!sending) {
      this.reconciled = true
      return
    }
    const unresolved = this.unresolvedCount()
    try {
      await this.core.runs.track(
        'reconcile',
        {},
        async () => {
          const resolved = await sending.reconcileAllUnknown()
          const summary = unresolved === 0 && resolved === 0 ? 'No uncertain sends to reconcile' : `${resolved} of ${unresolved} uncertain sends resolved`
          return { status: 'ok' as const, summary }
        },
        { rethrow: true }
      )
      this.reconciled = true
      this.reconcileDueMs = this.core.clock.now().getTime() + this.options.reconcileEveryMs
    } catch (error) {
      this.gateRetryAtMs = this.core.clock.now().getTime() + this.options.gateRetryMs
      this.fail('reconcile-startup', error)
    }
  }

  /** Called on every scheduler tick. Starts whatever is due and returns immediately. */
  tick(nowMs: number, paused: boolean): void {
    if (this.halted) return
    // One active computer (the cloud copy): the tasks that run even while paused (a platform's own schedule, key renewal) act on the outside
    // world too, so none of them runs on a computer that does not hold the work or is handing it over.
    if (!this.core.acceptsNewWork()) return
    this.pausedAtTick = paused
    if (!this.reconciled) {
      // Closed gate: only the retry may run; nothing else is scheduled until uncertain sends are reconciled.
      if (nowMs >= this.gateRetryAtMs) this.launch('reconcile-startup', () => this.attemptStartupReconcile())
      return
    }
    this.startUnpausable(nowMs, paused)
    if (!paused) this.startAutomation(nowMs)
    // A digest is a local summary, not work on a platform, so it also arrives while automation is paused.
    if (this.takeTurn('digest', nowMs, this.options.scanEveryMs)) this.sendDigests()
  }

  /** Whether it is time to look for this kind of work; when it is, the next look is set one interval ahead. */
  private takeTurn(scan: Scan, nowMs: number, everyMs: number): boolean {
    if (nowMs < (this.nextScanMs.get(scan) ?? 0)) return false
    this.nextScanMs.set(scan, nowMs + everyMs)
    return true
  }

  /** The same, for work that must not wait out a clock set back, which leaves the next look far away: one due more than one interval ahead is due now. */
  private takeTurnOnAnyClock(scan: Scan, nowMs: number, everyMs: number): boolean {
    if ((this.nextScanMs.get(scan) ?? 0) - nowMs > everyMs) this.nextScanMs.delete(scan)
    return this.takeTurn(scan, nowMs, everyMs)
  }

  /** What is looked after whether automation runs or not. */
  private startUnpausable(nowMs: number, paused: boolean): void {
    const { sending, keys, outreach } = this.core.services
    // What a platform holds to publish at its time is looked at whether automation runs or not: the pause takes those posts back (DEC-077).
    if (sending) this.launch('own-schedule', () => this.keepOwnSchedules(sending))
    // A key that ends is renewed whether automation runs or not: a pause of weeks must not leave an account without one.
    if (keys && this.takeTurnOnAnyClock('keys', nowMs, this.options.keysEveryMs)) this.launch('api-keys', () => keys.renewDue())
    // What a closed campaign has to delete is deleted whether automation runs or not, and goes on until every copy was reached (REQ-030).
    if (outreach && this.takeTurnOnAnyClock('outreach', nowMs, this.options.scanEveryMs)) {
      this.launch('outreach-cleanup', () => outreach.cleanUp())
      if (!paused) this.launch('outreach-mail', () => outreach.checkDue(this.mustStop))
    }
  }

  /** What runs only while automation is not paused. */
  private startAutomation(nowMs: number): void {
    const { sending, audience, mix, metrics } = this.core.services
    const { scanEveryMs, mixEveryMs } = this.options
    if (sending) this.startSending(sending, nowMs)
    // Who follows each channel's account and who liked its posts is read once a day per channel, beside the numbers; the readings wait for one another.
    if (audience && this.takeTurn('audience', nowMs, scanEveryMs)) this.launch('audience', () => audience.readDue(this.mustStop))
    // The content mix prepares drafts that are due. Drafts only: it never approves and never sends (DEC-033).
    if (mix && this.takeTurnOnAnyClock('mix', nowMs, mixEveryMs)) this.launch('mix', () => this.prepareMix(mix))
    this.startWeekly(nowMs)
    if (metrics && this.takeTurn('metrics', nowMs, scanEveryMs)) this.launch('metrics', () => this.refreshDueMetrics(nowMs))
  }

  /** Sends that are due, and what is asked again about the ones that were made. */
  private startSending(sending: SendingService, nowMs: number): void {
    this.launch('send-due', () => this.sendDue(sending))
    if (nowMs >= this.reconcileDueMs) {
      this.reconcileDueMs = nowMs + this.options.reconcileEveryMs
      this.launch('reconcile', () => this.reconcilePeriodic(sending))
    }
    // A confirmed post is looked at again for a few days: a site may remove it after it was published. Which post is due is decided by its age.
    if (this.takeTurn('standing', nowMs, this.options.scanEveryMs)) this.launch('standing', () => this.checkStandings(sending))
    // What the site shows under each sent post is read again as the post ages (likes, comments, views).
    if (this.takeTurn('numbers', nowMs, this.options.scanEveryMs)) this.launch('post-numbers', () => sending.readPostNumbers(this.mustStop))
  }

  /** The weekly review, and the readings that are looked for at the same turn. */
  private startWeekly(nowMs: number): void {
    const { weekly, visits, listening, answers } = this.core.services
    // The review of the week that ended is prepared once it is due (Monday morning): words and one proposed change, nothing else.
    if (!weekly || !this.takeTurnOnAnyClock('weekly', nowMs, this.options.scanEveryMs)) return
    this.launch('weekly-review', () => weekly.prepareDue(this.mustStop))
    if (visits) this.launch('site-visits', () => visits.readDue(this.mustStop))
    if (listening) this.launch('listening', () => listening.lookDue(this.mustStop))
    if (answers) this.launch('answer-check', () => answers.askDue(this.mustStop))
  }

  private async keepOwnSchedules(sending: SendingService): Promise<void> {
    const handed = await sending.keepOwnSchedules()
    if (handed > 0) this.core.log.info('scheduler', `${handed} scheduled post(s) handed to their platform's own schedule`)
  }

  private async sendDue(sending: SendingService): Promise<void> {
    const attempted = await sending.sendDuePublications()
    if (attempted > 0) this.core.log.info('scheduler', `${attempted} scheduled publication(s) attempted`)
  }

  private async prepareMix(mix: NonNullable<Core['services']['mix']>): Promise<void> {
    const prepared = await mix.runDue(this.mustStop)
    if (prepared > 0) this.core.log.info('scheduler', `${prepared} draft(s) prepared by the content mix`)
  }

  private sendDigests(): void {
    try {
      sendDueDigests(this.core, this.sink)
    } catch (error) {
      this.fail('digest', error)
    }
  }

  private unresolvedCount(): number {
    return (this.core.db.prepare("SELECT COUNT(*) AS n FROM send_actions WHERE state = 'unknown'").get() as { n: number }).n
  }

  private async reconcilePeriodic(sending: SendingService): Promise<void> {
    const unresolved = this.unresolvedCount()
    if (unresolved === 0) {
      await sending.reconcileAllUnknown()
      return
    }
    // Only a check that has something to resolve is worth a line in the run log.
    await this.core.runs.track(
      'reconcile',
      {},
      async () => {
        const resolved = await sending.reconcileAllUnknown()
        return { status: 'ok' as const, summary: `${resolved} of ${unresolved} uncertain sends resolved` }
      },
      { rethrow: true }
    )
  }

  private async checkStandings(sending: SendingService): Promise<void> {
    const changes = await sending.checkStandings(this.mustStop)
    for (const change of changes) {
      const removed = change.to === 'removed'
      this.sink.notify({
        id: `standing:${change.actionId}:${change.to}`,
        kind: 'attention',
        title: removed ? `Your post in ${change.where} was removed` : `Your post in ${change.where} is back up`,
        body: change.note
      })
    }
  }

  private async refreshDueMetrics(nowMs: number): Promise<void> {
    for (const channel of readableChannels(this.core)) {
      if (this.halted) return
      const capability = channel.capabilities.find((c) => c.key === 'metrics')
      if (capability && (capability.status === 'unavailable' || capability.status === 'restricted')) continue
      const captured = lastCapturedAt(this.core, channel.id)
      const last = Math.max(this.metricsAttemptMs.get(channel.id) ?? 0, captured ? Date.parse(captured) : 0)
      if (nowMs - last < this.options.metricsEveryMs) continue
      this.metricsAttemptMs.set(channel.id, nowMs)
      try {
        await refreshTracked(this.core, channel.id)
      } catch (error) {
        this.fail(`metrics:${channel.id}`, error)
      }
    }
  }

  /** Runs `fn` unless the same task is still running; the promise is tracked for `idle()`. */
  private launch(name: string, fn: () => Promise<unknown>): void {
    if (this.busy.has(name)) return
    this.busy.add(name)
    void this.track(name, fn).finally(() => this.busy.delete(name))
  }

  private track(name: string, fn: () => Promise<unknown>): Promise<void> {
    const promise: Promise<void> = (async () => {
      try {
        await fn()
      } catch (error) {
        this.fail(name, error)
      }
    })().finally(() => this.pending.delete(promise))
    this.pending.add(promise)
    return promise
  }

  private fail(name: string, error: unknown): void {
    const now = this.core.clock.now().getTime()
    const last = this.lastLoggedMs.get(name)
    if (last !== undefined && now - last < this.options.errorLogEveryMs) return
    this.lastLoggedMs.set(name, now)
    try {
      this.core.log.error('scheduler', `Background task "${name}" failed: ${error instanceof Error ? error.message : String(error)}`)
    } catch (logError) {
      // The database may already be closed during shutdown: the console is what is left.
      noteProblem('scheduler', `Background task "${name}" failed (${error instanceof Error ? error.message : String(error)}), and the log did not take it`, logError)
    }
  }
}
