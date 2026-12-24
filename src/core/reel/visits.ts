// The visit to a website for a video (REQ-012), as its owner lives it: the confirmation, the sign-in and the presses the owner must allow, the stop
// with its three ways on, and what is kept of it. The visit itself (the browser, the AI, the rules of what may be pressed) is in visit-runner.ts. What
// was captured is deleted from this computer when the owner removes it, together with every scene that was made from it.

import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { VISIT_WINDOW, type ReelVisit, type VisitStep } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { VisitPage } from '../ports'
import { appendRecording, cutRecording, encodeRecording } from './recording'
import { hostOf, type ReelDoc, type ReelStore, type StoredReel } from './store'
import { runVisit, type VisitEnd } from './visit-runner'
import { settle } from './visuals'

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

export class ReelVisits {
  private readonly live = new Map<Id, Live>()
  /** The visits under way, until the last of what they captured is kept. */
  private readonly runs = new Set<Promise<void>>()

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    /** The visit ended by itself and there is something to write the script from. */
    private readonly finished: (id: Id) => void
  ) {}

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
      this.forget(id, now)
      now.stage = 'visit'
      now.visit = { state: 'running', shape, engine: engine.label, startedAt: this.core.clock.now().toISOString(), url: null, steps: [], permission: null, stop: null, recordingNow: false, recordedSeconds: 0, recording: null, carriedOn: null }
    })
    this.launch(id, false)
    return reel
  }

  /** Everything of the visit before goes: a new one replaces it whole. */
  private forget(id: Id, doc: ReelDoc): void {
    this.store.drop(id, ...Object.values(doc.own.shots), doc.own.recording)
    doc.own.shots = {}
    doc.own.recording = null
    this.dropTakes(id, doc, (take) => take.shotStep !== null || take.fromRecording)
    doc.visit = null
    for (const visual of doc.visuals) if (visual.source === 'screenshot' || visual.source === 'recording') settle(doc, visual)
  }

  /** The made scenes that show removed material are deleted with it. */
  private dropTakes(id: Id, doc: ReelDoc, shows: (take: ReelDoc['own']['takes'][string]) => boolean): void {
    for (const take of [...doc.takes]) {
      const own = doc.own.takes[take.id]
      if (!own || !shows(own)) continue
      this.store.drop(id, own.file, own.raw)
      delete doc.own.takes[take.id]
      doc.takes = doc.takes.filter((t) => t.id !== take.id)
      if (doc.current[take.sceneId] === take.id) delete doc.current[take.sceneId]
      if (doc.redo && (doc.redo.previousTakeId === take.id || doc.redo.newTakeId === take.id)) doc.redo = null
    }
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
    const set = (change: (visit: ReelVisit, doc: ReelDoc) => void): void => this.store.editIfKept(id, (now) => (now.visit ? change(now.visit, now) : undefined))
    const step = (now: ReelVisit, n: number): VisitStep | undefined => now.steps.find((s) => s.n === n)
    let end: VisitEnd | null = null
    let problem = ''
    try {
      const done = visit.steps.filter((s) => s.state === 'done')
      end = await runVisit(
        this.core,
        {
          reelId: id,
          partition: visitPartition(id),
          url: again ? (done.at(-1)?.url ?? doc.site.url) : doc.site.url,
          site: doc.site.url,
          plan: doc.site.plan,
          brief: doc.brief,
          window: VISIT_WINDOW[visit.shape],
          folder: frames,
          language: this.core.settings.app().language,
          ...(again && visit.steps.length > 0 ? { stepTitles: visit.steps.map((s) => s.title), doneSteps: done.map((s) => ({ n: s.n, title: s.title })) } : {})
        },
        {
          signal: stop.signal,
          opened: (page) => {
            live.page = page
          },
          planned: (titles) => set((now) => void (now.steps = titles.map((title, i) => newStep(i + 1, title)))),
          stepStarted: (n) => set((now) => {
            const mine = step(now, n)
            if (mine) mine.state = 'running'
          }),
          stepDone: (n, seen) => set((now, all) => {
            const mine = step(now, n)
            if (!mine) return
            Object.assign(mine, { state: 'done', saw: seen.saw, url: seen.url, shot: seen.shot ? { width: seen.shot.width, height: seen.shot.height } : null, shotRemoved: false, from: seen.fromMs === null ? null : before + seen.fromMs / 1000, to: seen.toMs === null ? null : before + seen.toMs / 1000 })
            if (seen.shot) {
              this.store.drop(id, all.own.shots[String(n)])
              all.own.shots[String(n)] = this.store.take(id, seen.shot.path, `shot-${n}-${newId()}.png`)
            }
          }),
          at: (url) => set((now) => void (now.url = url)),
          recording: (on, ms) => set((now) => {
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
            const mine = step(now, wanted.step)
            if (mine) mine.state = 'owner'
          })
        }
      )
    } catch (error) {
      problem = words(error)
      this.core.log.warn('studio', `The visit to a site for a video stopped: ${problem}`)
    }
    live.page = null
    try {
      await this.keepRecording(id, end, before)
    } catch (error) {
      this.core.log.warn('studio', `The recording of a visit could not be kept: ${words(error)}`)
    } finally {
      await rm(frames, { recursive: true, force: true })
      this.live.delete(id)
    }
    const closed = stop.signal.reason === CLOSED
    const ended = closed ? 'interrupted' : stop.signal.aborted ? 'owner' : (end?.ended ?? 'failed')
    set((now, all) => {
      now.recordingNow = false
      now.permission = null
      const open = now.steps.find((s) => s.state === 'running' || s.state === 'owner') ?? now.steps.find((s) => s.state === 'waiting')
      if (ended === 'done') now.state = 'done'
      else {
        const at = end?.step ?? open?.n ?? 1
        now.state = 'stopped'
        now.stop = { step: at, kind: ended, reason: closed ? CLOSED : end?.reason || problem }
        for (const s of now.steps) if (s.state === 'running' || s.state === 'owner' || (s.n === at && s.state === 'waiting')) s.state = ended === 'refused' ? 'refused' : 'failed'
      }
      for (const visual of all.visuals) if (visual.source === 'screenshot' || visual.source === 'recording') settle(all, visual)
    })
    if (ended === 'done') this.finished(id)
  }

  private async keepRecording(id: Id, end: VisitEnd | null, before: number): Promise<void> {
    const tools = this.core.reelTools
    if (!end || end.frames.length === 0 || !tools?.ffmpeg || !this.store.has(id)) return
    const { doc } = this.store.get(id)
    const file = `recording-${newId()}.mp4`
    const old = before > 0 ? doc.own.recording : null
    const made = old ? await appendRecording(tools, this.store.path(id, old), end.frames, this.store.path(id, file)) : await encodeRecording(tools, end.frames, this.store.path(id, file))
    this.store.edit(id, (now) => {
      if (!now.visit) return this.store.drop(id, file)
      this.store.drop(id, now.own.recording)
      now.own.recording = file
      now.visit.recording = { seconds: made.seconds, width: made.width, height: made.height, cuts: old ? (now.visit.recording?.cuts ?? []) : [], approvedAt: null, removed: false }
      now.visit.recordedSeconds = made.seconds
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
    if (next === 'retry') {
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
    if (next !== 'captured' && next !== 'without') throw new ApiError('invalid_input', 'Choose how to go on.')
    if (next === 'captured' && !doc.visit.steps.some((step) => step.state === 'done')) throw new ApiError('invalid_state', 'Nothing was captured on the site. Try again, or write the script without it.')
    return this.store.edit(id, (now) => {
      if (!now.visit) return
      now.visit.carriedOn = next
      for (const step of now.visit.steps) if (step.state === 'waiting') step.state = 'skipped'
    })
  }

  // ───────────── removing what was captured ─────────────

  private settled(doc: ReelDoc): void {
    for (const visual of doc.visuals) if (visual.source === 'screenshot' || visual.source === 'recording') settle(doc, visual)
  }

  private idle(id: Id): void {
    const { doc } = this.store.get(id)
    if (this.live.has(id) || doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
  }

  removeShot(id: Id, n: number): StoredReel {
    this.idle(id)
    return this.store.edit(id, (doc) => {
      const step = doc.visit?.steps.find((s) => s.n === n)
      if (!step?.shot) throw new ApiError('not_found', 'That screenshot is not kept any more.')
      this.store.drop(id, doc.own.shots[String(n)])
      delete doc.own.shots[String(n)]
      Object.assign(step, { shot: null, shotRemoved: true, saw: '', url: null })
      this.dropTakes(id, doc, (take) => take.shotStep === n)
      this.settled(doc)
    })
  }

  async cut(id: Id, from: number, to: number): Promise<StoredReel> {
    this.idle(id)
    const { doc } = this.store.get(id)
    const recording = doc.visit?.recording
    const tools = this.core.reelTools
    if (!recording || recording.removed || !doc.own.recording) throw new ApiError('not_found', 'There is no recording any more.')
    if (!tools?.ffmpeg) throw new ApiError('unavailable', 'A recording can be cut only on a Mac with Apple silicon.')
    if (!(from >= 0 && to > from && to <= recording.seconds + 0.05)) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
    if (recording.seconds - (to - from) < 0.5) return this.removeRecording(id)
    const file = `recording-${newId()}.mp4`
    const old = doc.own.recording
    const made = await cutRecording(tools, this.store.path(id, old), from, to, this.store.path(id, file))
    return this.store.edit(id, (now) => {
      const mine = now.visit?.recording
      if (!mine || now.own.recording !== old) {
        this.store.drop(id, file)
        throw new ApiError('invalid_state', 'The recording changed meanwhile. Try again.')
      }
      const gone = recording.seconds - made.seconds
      const moved = (at: number): number => Math.max(0, at <= from ? at : at >= to ? at - gone : from)
      this.store.drop(id, old)
      now.own.recording = file
      Object.assign(mine, { seconds: made.seconds, cuts: [...mine.cuts.map(moved), from].sort((a, b) => a - b), approvedAt: null })
      for (const step of now.visit?.steps ?? []) if (step.from !== null && step.to !== null) Object.assign(step, { from: moved(step.from), to: moved(step.to) })
      for (const visual of now.visuals) if (visual.from !== null && visual.to !== null) Object.assign(visual, { from: moved(visual.from), to: moved(visual.to) }, visual.source === 'recording' ? { approvedAt: null } : {})
      this.dropTakes(id, now, (take) => take.fromRecording)
      this.settled(now)
    })
  }

  removeRecording(id: Id): StoredReel {
    this.idle(id)
    return this.store.edit(id, (doc) => {
      const recording = doc.visit?.recording
      if (!recording || recording.removed) throw new ApiError('not_found', 'There is no recording any more.')
      this.store.drop(id, doc.own.recording)
      doc.own.recording = null
      Object.assign(recording, { removed: true, approvedAt: null })
      for (const step of doc.visit?.steps ?? []) Object.assign(step, { from: null, to: null })
      this.dropTakes(id, doc, (take) => take.fromRecording)
      this.settled(doc)
    })
  }

  approveRecording(id: Id, approved: boolean): StoredReel {
    return this.store.edit(id, (doc) => {
      const recording = doc.visit?.recording
      if (!recording || recording.removed) throw new ApiError('not_found', 'There is no recording any more.')
      recording.approvedAt = approved ? this.core.clock.now().toISOString() : null
      if (!approved) for (const visual of doc.visuals) if (visual.source === 'recording') visual.approvedAt = null
    })
  }

  // ───────────── the application's life ─────────────

  recover(doc: ReelDoc): void {
    const visit = doc.visit
    if (!visit || !active(visit)) return
    const open = visit.steps.find((step) => step.state === 'running' || step.state === 'owner') ?? visit.steps.find((step) => step.state === 'waiting')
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
