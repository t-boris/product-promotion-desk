// The visit to a website for a video (REQ-012), as its owner lives it: the confirmation, the sign-in and the presses the owner must allow, the stop
// with its three ways on. The visit itself (the browser, the AI, the rules of what may be pressed) is in visit-runner.ts, and what is kept of it in
// captured.ts.

import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { VISIT_WINDOW, type ReelVisit, type VisitStep, type VisitStopKind } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { VisitPage } from '../ports'
import { CapturedMaterial } from './captured'
import { settleSite } from './site-material'
import { hostOf, type ReelDoc, type ReelStore, type StoredReel } from './store'
import { runVisit, type VisitEnd, type VisitHooks, type VisitRequest } from './visit-runner'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const CLOSED = 'The application was closed during the visit.'
/** The browser session of a video's visit: its own, never an account's. */
export const visitPartition = (id: Id): string => `persist:reel-${id}`

interface Live {
  stop: AbortController
  page: VisitPage | null
  signIn: ((signedIn: boolean) => void) | null
  permission: ((allow: boolean) => void) | null
}

const active = (visit: ReelVisit | null): boolean => visit !== null && ['running', 'sign_in', 'permission'].includes(visit.state)
const newStep = (n: number, title: string): VisitStep => ({ n, title, state: 'waiting', saw: '', url: null, shot: null, shotRemoved: false, from: null, to: null })

const stepOf = (visit: ReelVisit, n: number): VisitStep | undefined => visit.steps.find((step) => step.n === n)
/** The step the visit is at, or the first it did not come to. */
const openStep = (visit: ReelVisit): VisitStep | undefined => visit.steps.find((step) => step.state === 'running' || step.state === 'owner') ?? visit.steps.find((step) => step.state === 'waiting')

interface Ending {
  kind: 'done' | VisitStopKind
  /** The step it stopped at, when the visit itself said so. */
  step: number | null
  reason: string
}

/** How a visit ended: the application was closed, the owner stopped it, it said so itself, or it could not go on because of `problem`. */
function endingOf(signal: AbortSignal, end: VisitEnd | null, problem: string): Ending {
  const step = end?.step ?? null
  if (signal.reason === CLOSED) return { kind: 'interrupted', step, reason: CLOSED }
  return { kind: signal.aborted ? 'owner' : (end?.ended ?? 'failed'), step, reason: end?.reason || problem }
}

/** Whether a step did not come to its end because the visit stopped at step `at`. */
const cutShort = (step: VisitStep, at: number): boolean => step.state === 'running' || step.state === 'owner' || (step.n === at && step.state === 'waiting')

/** Writes into the visit how it ended. */
function close(visit: ReelVisit, ending: Ending): void {
  visit.recordingNow = false
  visit.permission = null
  if (ending.kind === 'done') {
    visit.state = 'done'
    return
  }
  const at = ending.step ?? openStep(visit)?.n ?? 1
  visit.state = 'stopped'
  visit.stop = { step: at, kind: ending.kind, reason: ending.reason }
  for (const step of visit.steps) if (cutShort(step, at)) step.state = ending.kind === 'refused' ? 'refused' : 'failed'
}

export class ReelVisits {
  private readonly live = new Map<Id, Live>()
  /** The visits under way, until the last of what they captured is kept. */
  private readonly runs = new Set<Promise<void>>()
  private readonly captured: CapturedMaterial

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    /** The visit ended by itself and there is something to write the script from. */
    private readonly finished: (id: Id) => void
  ) {
    this.captured = new CapturedMaterial(core, store)
  }

  start(id: Id, confirmed: boolean): StoredReel {
    if (confirmed !== true) throw new ApiError('not_confirmed', 'Confirm which AI reads the pages of the site before it goes there.')
    const { doc } = this.store.get(id)
    if (!doc.site.on || doc.site.url.trim() === '') throw new ApiError('invalid_input', 'Write the address of the site.')
    if (doc.site.plan.trim() === '') throw new ApiError('invalid_input', 'Describe what the AI should do on the site.')
    if (!doc.shape) throw new ApiError('invalid_input', 'Choose the shape of the video first: the site is filmed in it.')
    if (this.live.has(id) || active(doc.visit)) throw new ApiError('invalid_state', 'The AI is on the site already.')
    const engine = this.core.engines.require()
    if (engine.supportsAgent === false) throw new ApiError('unavailable', `${engine.label} cannot work in a browser. Choose another AI engine in Settings.`)
    const shape = doc.shape
    const reel = this.store.edit(id, (now) => {
      this.captured.forget(id, now)
      now.stage = 'visit'
      now.visit = { state: 'running', shape, engine: engine.label, startedAt: this.core.clock.now().toISOString(), url: null, steps: [], permission: null, stop: null, recordingNow: false, recordedSeconds: 0, recording: null, carriedOn: null }
    })
    this.launch(id, false)
    return reel
  }

  private launch(id: Id, again: boolean): void {
    const run = this.run(id, again)
      .catch((error) => this.core.log.error('studio', `A visit to a site for a video failed: ${words(error)}`))
      .finally(() => this.runs.delete(run))
    this.runs.add(run)
  }

  private async run(id: Id, again: boolean): Promise<void> {
    const stop = new AbortController()
    const live: Live = { stop, page: null, signIn: null, permission: null }
    this.live.set(id, live)
    const { doc } = this.store.get(id)
    const visit = doc.visit as ReelVisit
    const frames = join(await this.store.ensureFolder(id), 'visit')
    // The time goes on from the recording that is kept; a removed one left nothing to go on from.
    const before = again && doc.own.recording ? (visit.recording?.seconds ?? 0) : 0
    let end: VisitEnd | null = null
    let problem = ''
    try {
      end = await runVisit(this.core, this.request(id, doc, frames, again), this.hooks(id, live, before))
    } catch (error) {
      problem = words(error)
      this.core.log.warn('studio', `The visit to a site for a video stopped: ${problem}`)
    }
    live.page = null
    try {
      await this.captured.keepRecording(id, end?.frames ?? [], before)
    } catch (error) {
      this.core.log.warn('studio', `The recording of a visit could not be kept: ${words(error)}`)
    } finally {
      await rm(frames, { recursive: true, force: true })
      this.live.delete(id)
    }
    const ending = endingOf(stop.signal, end, problem)
    this.write(id, (now, all) => {
      close(now, ending)
      settleSite(all)
    })
    if (ending.kind === 'done') this.finished(id)
  }

  /** Writes into the visit of a video that may have been deleted meanwhile. */
  private write(id: Id, change: (visit: ReelVisit, doc: ReelDoc) => void): void {
    this.store.editIfKept(id, (doc) => (doc.visit ? change(doc.visit, doc) : undefined))
  }

  /** What the AI is sent to the site with; `again` goes on after the steps that are done. */
  private request(id: Id, doc: ReelDoc, folder: string, again: boolean): VisitRequest {
    const visit = doc.visit as ReelVisit
    const done = visit.steps.filter((s) => s.state === 'done')
    return {
      reelId: id,
      partition: visitPartition(id),
      url: again ? (done.at(-1)?.url ?? doc.site.url) : doc.site.url,
      site: doc.site.url,
      plan: doc.site.plan,
      brief: doc.brief,
      window: VISIT_WINDOW[visit.shape],
      folder,
      language: this.core.settings.app().language,
      ...(again && visit.steps.length > 0 ? { stepTitles: visit.steps.map((s) => s.title), doneSteps: done.map((s) => ({ n: s.n, title: s.title })) } : {})
    }
  }

  /** What the visit tells while it goes on. `before` is where its recording begins in the one that is kept, in seconds. */
  private hooks(id: Id, live: Live, before: number): VisitHooks {
    return {
      signal: live.stop.signal,
      opened: (page) => {
        live.page = page
      },
      planned: (titles) => this.write(id, (now) => void (now.steps = titles.map((title, i) => newStep(i + 1, title)))),
      stepStarted: (n) => this.write(id, (now) => {
        const mine = stepOf(now, n)
        if (mine) mine.state = 'running'
      }),
      stepDone: (n, seen) => this.stepDone(id, n, seen, before),
      at: (url) => this.write(id, (now) => void (now.url = url)),
      recording: (on, ms) => this.write(id, (now) => {
        now.recordingNow = on
        now.recordedSeconds = before + ms / 1000
      }),
      askSignIn: () => this.ask(id, 'signIn', (now) => {
        now.state = 'sign_in'
        const mine = now.steps.find((s) => s.state === 'running')
        if (mine) mine.state = 'owner'
      }),
      askPermission: (wanted) => this.ask(id, 'permission', (now) => {
        now.state = 'permission'
        now.permission = wanted
        const mine = stepOf(now, wanted.step)
        if (mine) mine.state = 'owner'
      })
    }
  }

  private stepDone(id: Id, n: number, seen: Parameters<VisitHooks['stepDone']>[1], before: number): void {
    const inRecording = (ms: number | null): number | null => (ms === null ? null : before + ms / 1000)
    this.write(id, (now, all) => {
      const mine = stepOf(now, n)
      if (!mine) return
      Object.assign(mine, { state: 'done', saw: seen.saw, url: seen.url, shot: seen.shot ? { width: seen.shot.width, height: seen.shot.height } : null, shotRemoved: false, from: inRecording(seen.fromMs), to: inRecording(seen.toMs) })
      if (!seen.shot) return
      this.store.drop(id, all.own.shots[String(n)])
      all.own.shots[String(n)] = this.store.take(id, seen.shot.path, `shot-${n}-${newId()}.png`)
    })
  }

  // ───────────── the owner's answers ─────────────

  private ask(id: Id, what: 'signIn' | 'permission', show: (visit: ReelVisit) => void): Promise<boolean> {
    const live = this.live.get(id)
    if (!live) return Promise.resolve(false)
    this.store.editIfKept(id, (doc) => (doc.visit ? show(doc.visit) : undefined))
    return new Promise<boolean>((resolve) => {
      const answer = (yes: boolean): void => {
        live[what] = null
        live.stop.signal.removeEventListener('abort', stopped)
        this.store.editIfKept(id, (doc) => {
          if (!doc.visit) return
          doc.visit.permission = null
          if (!yes) return
          doc.visit.state = 'running'
          for (const step of doc.visit.steps) if (step.state === 'owner') step.state = 'running'
        })
        resolve(yes)
      }
      const stopped = (): void => answer(false)
      live[what] = answer
      live.stop.signal.addEventListener('abort', stopped)
    })
  }

  answer(id: Id, what: 'signIn' | 'permission', yes: boolean): StoredReel {
    const answer = this.live.get(id)?.[what]
    if (!answer) throw new ApiError('invalid_state', 'The AI does not wait for this any more.')
    answer(yes)
    return this.store.get(id)
  }

  async showWindow(id: Id): Promise<{ shown: boolean }> {
    const page = this.live.get(id)?.page
    if (!page) return { shown: false }
    await page.show(true)
    return { shown: true }
  }

  async look(id: Id): Promise<{ picture: string | null }> {
    const page = this.live.get(id)?.page
    if (!page) return { picture: null }
    try {
      return { picture: await page.picture(720) }
    } catch {
      return { picture: null }
    }
  }

  stop(id: Id): StoredReel {
    this.live.get(id)?.stop.abort()
    return this.store.get(id)
  }

  /** The application waits for this before it closes the database: what was captured is kept. */
  async stopAll(): Promise<void> {
    for (const live of this.live.values()) live.stop.abort(CLOSED)
    await Promise.all(this.runs)
  }

  running(id: Id): boolean {
    return this.live.has(id)
  }

  /** After a stop: the step again, or on with what there is. The script itself is asked for by the caller. */
  next(id: Id, next: 'retry' | 'captured' | 'without'): StoredReel {
    const { doc } = this.store.get(id)
    if (doc.visit?.state !== 'stopped' || this.live.has(id)) throw new ApiError('invalid_state', 'The visit did not stop.')
    if (next === 'retry') return this.retry(id)
    if (next !== 'captured' && next !== 'without') throw new ApiError('invalid_input', 'Choose how to go on.')
    if (next === 'captured' && !doc.visit.steps.some((step) => step.state === 'done')) throw new ApiError('invalid_state', 'Nothing was captured on the site. Try again, or write the script without it.')
    return this.carryOn(id, next)
  }

  /** The visit again from the first step that was not done. */
  private retry(id: Id): StoredReel {
    const reel = this.store.edit(id, (now) => {
      if (!now.visit) return
      now.visit.state = 'running'
      now.visit.stop = null
      now.visit.carriedOn = null
      now.stage = 'visit'
      for (const step of now.visit.steps) if (step.state !== 'done') step.state = 'waiting'
    })
    this.launch(id, true)
    return reel
  }

  /** On without the steps the visit did not come to. */
  private carryOn(id: Id, how: 'captured' | 'without'): StoredReel {
    return this.store.edit(id, (now) => {
      if (!now.visit) return
      now.visit.carriedOn = how
      for (const step of now.visit.steps) if (step.state === 'waiting') step.state = 'skipped'
    })
  }

  // ───────────── removing what was captured ─────────────

  private idle(id: Id): void {
    const { doc } = this.store.get(id)
    if (this.live.has(id) || doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
  }

  removeShot(id: Id, n: number): StoredReel {
    this.idle(id)
    return this.captured.removeShot(id, n)
  }

  async cut(id: Id, from: number, to: number): Promise<StoredReel> {
    this.idle(id)
    return this.captured.cut(id, from, to)
  }

  removeRecording(id: Id): StoredReel {
    this.idle(id)
    return this.captured.removeRecording(id)
  }

  approveRecording(id: Id, approved: boolean): StoredReel {
    return this.captured.approveRecording(id, approved)
  }

  // ───────────── the application's life ─────────────

  recover(doc: ReelDoc): void {
    const visit = doc.visit
    if (!visit || !active(visit)) return
    const open = openStep(visit)
    visit.state = 'stopped'
    visit.recordingNow = false
    visit.permission = null
    visit.stop = { step: open?.n ?? 1, kind: 'interrupted', reason: CLOSED }
    if (open) open.state = 'failed'
  }

  async forgetSession(id: Id): Promise<void> {
    try {
      await this.core.browser.forgetVisit?.(visitPartition(id))
    } catch (error) {
      this.core.log.warn('studio', `The browser data of a visit could not be erased: ${words(error)}`)
    }
  }

  /** A picture of a kept screenshot for the AI that writes the script. */
  shots(id: Id, doc: ReelDoc): { path: string; label: string }[] {
    return (doc.visit?.steps ?? []).flatMap((step) => (step.shot && doc.own.shots[String(step.n)] ? [{ path: this.store.path(id, doc.own.shots[String(step.n)] as string), label: `screenshot of step ${step.n} on ${hostOf(doc.site.url) ?? 'the site'}` }] : []))
  }
}
