// The script of an AI video: the AI writes it, changes it on a remark or writes it anew in another language, the owner edits it by hand and accepts it.
// While the AI works on it, or the video is being made, nobody else changes it.

import { ApiError } from '../../shared/api'
import { REEL_MAX_SCENES } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { changePrompt, languageRemark, readScript, scriptPrompt, type SceneDraft, type ScriptInput } from './prompts'
import { currentDrafts, scriptInput } from './script-input'
import { ownerScenes, requireWhole, writtenScenes, type GivenScene } from './script-scenes'
import type { ReelDoc, ReelStore, StoredReel } from './store'
import { CLOSED, type ReelVisuals } from './visuals'
import type { ReelVisits } from './visits'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** What the AI wrote, and what it knew of the site when it did. */
interface Written {
  title: string
  scenes: SceneDraft[]
  site: ScriptInput['site']
}

/** Refuses a change while the video, or one of its scenes again, is being made. */
export function requireNotMaking(doc: ReelDoc): void {
  if (doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'The video is being made now. Wait until it is finished.')
}

function requireReady(doc: ReelDoc): void {
  if (doc.scriptWork !== null) throw new ApiError('invalid_state', 'The AI is working on the script already.')
  requireNotMaking(doc)
  if (!doc.shape) throw new ApiError('invalid_input', 'Choose the shape of the video.')
}

function begin(doc: ReelDoc, work: 'writing' | 'changing'): void {
  doc.stage = 'script'
  doc.scriptWork = work
  doc.scriptProblem = null
}

/** The words stayed in the language they were in: so does the language of the video. */
function languageBack(doc: ReelDoc): void {
  if (doc.own.languageBefore !== undefined) doc.language = doc.own.languageBefore
  delete doc.own.languageBefore
}

/** The work of the AI on the script ended without a new one; the script there was before stays. */
function fail(doc: ReelDoc, problem: string): void {
  doc.scriptWork = null
  doc.scriptProblem = problem
  languageBack(doc)
}

export class ReelScripts {
  /** The AI that writes or changes the script of a video now. */
  private readonly running = new Map<Id, AbortController>()

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly visuals: ReelVisuals,
    private readonly visits: ReelVisits
  ) {}

  // ───────────── the AI writes ─────────────

  write(id: Id): StoredReel {
    this.core.engines.require()
    const reel = this.store.edit(id, (doc) => {
      requireReady(doc)
      if (doc.brief.trim() === '' && !(doc.useOrigin && doc.origin.id !== null && doc.origin.kind !== 'post')) throw new ApiError('invalid_input', 'Describe what the video is about.')
      if (doc.site.on && doc.visit === null) throw new ApiError('invalid_state', 'The AI visits the site first, or turn the site off.')
      if (this.visits.running(id)) throw new ApiError('invalid_state', 'The AI is still on the site.')
      begin(doc, 'writing')
    })
    void this.run(id, null)
    return reel
  }

  change(id: Id, remark: string): StoredReel {
    this.core.engines.require()
    const reel = this.store.edit(id, (doc) => {
      requireReady(doc)
      if (!doc.script) throw new ApiError('invalid_state', 'There is no script yet.')
      begin(doc, 'changing')
    })
    void this.run(id, remark)
    return reel
  }

  /** Marks the script as being written anew before the language of the video changes; `translate` starts that work once the change is kept. */
  beginTranslation(doc: ReelDoc): void {
    requireReady(doc)
    this.core.engines.require()
    doc.own.languageBefore = doc.language
    begin(doc, 'changing')
  }

  translate(id: Id, language: string): void {
    void this.run(id, languageRemark(language))
  }

  /** Stops the AI that writes or changes the script; the script there was before stays. */
  stop(id: Id): StoredReel {
    this.running.get(id)?.abort()
    return this.store.edit(id, (doc) => {
      if (!this.running.has(id)) return
      doc.scriptWork = null
      languageBack(doc)
    })
  }

  /** Writes the script, or changes the one there is when there is a remark. */
  private async run(id: Id, remark: string | null): Promise<void> {
    const stop = new AbortController()
    this.running.set(id, stop)
    try {
      const written = await this.ask(id, remark, stop.signal)
      if (stop.signal.aborted) return
      this.store.editIfKept(id, (doc) => this.keep(doc, written, remark !== null))
    } catch (error) {
      if (stop.signal.aborted) return
      this.core.log.warn('studio', `The script of a video was not written: ${words(error)}`)
      this.store.editIfKept(id, (doc) => fail(doc, words(error)))
    } finally {
      if (this.running.get(id) === stop) this.running.delete(id)
    }
  }

  private async ask(id: Id, remark: string | null, signal: AbortSignal): Promise<Written> {
    const reel = this.store.get(id)
    const input = scriptInput(this.core, reel)
    const shots = input.site ? this.visits.shots(id, reel.doc).slice(0, 8) : []
    const work =
      remark === null
        ? { label: 'reel.script', title: 'Writing the script of a video', prompt: scriptPrompt(input) }
        : { label: 'reel.script.change', title: 'Changing the script of a video', prompt: changePrompt(input, currentDrafts(reel.doc), remark) }
    const task = { ...work, subject: id, ...(shots.length > 0 ? { images: shots } : {}), timeoutMs: 6 * 60_000 }
    const made = await askWithRepair(this.core.engines.require(), task, readScript(input.site), { signal })
    return { ...made, site: input.site }
  }

  /** Puts what the AI wrote into the video. In a changed script the scenes that stayed keep their ids. */
  private keep(doc: ReelDoc, written: Written, changed: boolean): void {
    const known = new Set(changed ? (doc.script?.scenes ?? []).map((scene) => scene.id) : [])
    const scenes = writtenScenes(written.scenes, known)
    const siteBasis = doc.visit?.carriedOn === 'captured' ? 'site_partial' : 'site'
    if (doc.title === '' && written.title) doc.title = written.title
    doc.script = { scenes, acceptedAt: null, basis: written.site ? siteBasis : 'brief' }
    doc.scriptWork = null
    doc.scriptProblem = null
    delete doc.own.languageBefore
    doc.stage = 'script'
    this.visuals.siteVisuals(doc, scenes, written.scenes)
  }

  // ───────────── the owner edits and accepts ─────────────

  save(id: Id, given: readonly GivenScene[]): StoredReel {
    if (!Array.isArray(given) || given.length === 0 || given.length > REEL_MAX_SCENES) throw new ApiError('invalid_input', `A video has 1 to ${REEL_MAX_SCENES} scenes.`)
    return this.store.edit(id, (doc) => {
      requireReady(doc)
      const scenes = ownerScenes(doc, given)
      if (doc.script && JSON.stringify(scenes) === JSON.stringify(doc.script.scenes)) return
      doc.script = { scenes, acceptedAt: null, basis: doc.script?.basis ?? 'brief' }
      doc.stage = 'script'
    })
  }

  /** The owner accepts the script; the pictures it needs are named then (again only when the scenes changed since). */
  async accept(id: Id): Promise<StoredReel> {
    const reel = this.store.get(id)
    requireReady(reel.doc)
    requireWhole(reel.doc.script?.scenes ?? [])
    if (!this.visuals.planned(reel.doc)) await this.planVisuals(reel)
    return this.store.edit(id, (doc) => {
      if (doc.script) doc.script.acceptedAt = this.core.clock.now().toISOString()
      doc.stage = 'visuals'
    })
  }

  private async planVisuals(reel: StoredReel): Promise<void> {
    // The script cannot be changed while the AI reads it.
    this.store.edit(reel.id, (doc) => {
      doc.scriptWork = 'changing'
      doc.scriptProblem = null
    })
    try {
      await this.visuals.plan(reel)
    } finally {
      this.store.editIfKept(reel.id, (doc) => {
        doc.scriptWork = null
      })
    }
  }

  // ───────────── the application's life ─────────────

  recover(doc: ReelDoc): void {
    if (doc.scriptWork !== null) fail(doc, CLOSED)
  }
}
