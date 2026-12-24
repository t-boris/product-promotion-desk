// An AI video from its request to the finished file (feature ai-video-reel-creation-from-script-to-finished): the stages in their order, the script, and
// what the window reads. The visit to a site is in visits.ts, the pictures in visuals.ts, the making in maker.ts. The order is held here and in the
// maker, not on the screen: no picture before the script is accepted, nothing to a paid service before the owner approved everything and saw the price.

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import {
  REEL_BRIEF_MAX,
  REEL_MAX_SCENES,
  REEL_MAX_SECONDS,
  REEL_PLAN_MAX,
  REEL_SHAPES,
  SCENE_MAX_SECONDS,
  SCENE_MIN_SECONDS,
  scriptSeconds,
  type Reel,
  type ReelFile,
  type ReelListItem,
  type ReelOrigin,
  type ReelScene,
  type ReelShape
} from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair, oneLine, productBlock, type Claim } from '../assist/kit'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { createLimiter } from '../media/limiter'
import { openPlainFile } from '../media/plain-file'
import { MEDIA_FOLDER } from '../media/store'
import { loadKnowledge } from '../pipeline/context'
import { VOICES, VOICE_LANGUAGES } from './google'
import type { ReelMaker } from './maker'
import { SHOWN_MAX, TITLE_MAX, WORDS_MAX, changePrompt, languageRemark, cleanWords, readScript, scriptPrompt, type SceneDraft, type ScriptInput } from './prompts'
import type { ReelServices } from './services'
import { REELS_FOLDER, approvalHash, busy, hostOf, type ReelDoc, type ReelStore, type StoredReel } from './store'
import { CLOSED, type ReelVisuals } from './visuals'
import type { ReelVisits } from './visits'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const PIECE = 4 * 1024 * 1024
/** A sentence that says nothing of the owner's: the sample of a voice is heard before anything of the script may leave the computer. */
const SAMPLE: Record<string, string> = {
  ru: 'Здравствуйте! Так будет звучать голос в вашем видео.',
  en: 'Hello! This is how the voice in your video will sound.',
  es: '¡Hola! Así sonará la voz de tu vídeo.',
  de: 'Hallo! So wird die Stimme in Ihrem Video klingen.',
  fr: 'Bonjour ! Voici comment sonnera la voix de votre vidéo.',
  it: 'Ciao! Ecco come suonerà la voce del tuo video.',
  pt: 'Olá! É assim que vai soar a voz do seu vídeo.',
  pl: 'Dzień dobry! Tak będzie brzmiał głos w Twoim filmie.',
  he: 'שלום! כך יישמע הקול בסרטון שלך.'
}

/** The words stayed in the language they were in: so does the language of the video. */
function languageBack(doc: ReelDoc): void {
  if (doc.own.languageBefore !== undefined) doc.language = doc.own.languageBefore
  delete doc.own.languageBefore
}

export class ReelsService {
  /** The AI that writes or changes the script of a video now. */
  private readonly scripting = new Map<Id, AbortController>()
  private readonly reading = createLimiter(3, 30, () => new ApiError('invalid_state', 'Too many pieces of videos are asked for at once. Press play again in a moment.'))

  constructor(
    private readonly core: Core,
    readonly store: ReelStore,
    private readonly services: ReelServices,
    private readonly visuals: ReelVisuals,
    private readonly visits: ReelVisits,
    private readonly maker: ReelMaker
  ) {}

  // ───────────── reading ─────────────

  private id(raw: unknown): Id {
    return requireText(raw, 'The video')
  }

  private view(reel: StoredReel): Reel {
    const view = this.store.view(reel)
    return { ...view, origin: { ...view.origin, materials: this.materials(view.origin) } }
  }

  /** How much of the session's material there is now: it may have grown since the video was started. */
  private materials(origin: ReelOrigin): number {
    const sessionId = this.sessionOf(origin)
    return sessionId ? (this.core.db.prepare('SELECT COUNT(*) AS n FROM studio_materials WHERE session_id = ?').get(sessionId) as { n: number }).n : 0
  }

  private sessionOf(origin: ReelOrigin): Id | null {
    if (origin.id === null) return null
    if (origin.kind === 'session') return this.core.db.prepare('SELECT 1 FROM studio_sessions WHERE id = ?').get(origin.id) ? origin.id : null
    if (origin.kind !== 'idea') return null
    return (this.core.db.prepare('SELECT id FROM studio_sessions WHERE idea_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1').get(origin.id) as { id: string } | undefined)?.id ?? null
  }

  list(args: { productId: Id }): ReelListItem[] {
    return this.store.list(requireText(args?.productId, 'The product'))
  }

  get(args: { id: Id }): Reel {
    return this.view(this.store.get(this.id(args?.id)))
  }

  of(args: { kind: 'idea' | 'session' | 'post'; originId: Id }): Reel | null {
    const reel = this.store.ofOrigin(String(args?.kind), String(args?.originId))
    return reel ? this.view(reel) : null
  }

  // ───────────── starting and what to film ─────────────

  create(args: { productId: Id; origin: { kind: 'none' | 'idea' | 'session' | 'post'; originId?: Id; title?: string } }): Reel {
    const product = this.core.repos.product(requireText(args?.productId, 'The product'))
    const asked = args.origin ?? { kind: 'none' }
    let title = oneLine(asked.title ?? '', TITLE_MAX)
    if (asked.kind === 'idea' || asked.kind === 'session') {
      const table = asked.kind === 'idea' ? 'studio_ideas' : 'studio_sessions'
      const row = this.core.db.prepare(`SELECT title, product_id FROM ${table} WHERE id = ?`).get(asked.originId ?? '') as { title: string; product_id: string } | undefined
      if (!row || row.product_id !== product.id) throw new ApiError('not_found', 'What the video was to be made from is not kept any more.')
      title = oneLine(row.title, TITLE_MAX)
    } else if (asked.kind !== 'none' && asked.kind !== 'post') throw new ApiError('invalid_input', 'Say where the video starts from.')
    const origin: ReelOrigin = { kind: asked.kind, id: asked.kind === 'none' ? null : requireText(asked.originId, 'What the video starts from'), title, materials: 0 }
    const reel = this.store.create(product.id, origin, this.core.settings.app().language)
    return this.view(this.store.edit(reel.id, (doc) => {
      doc.voice = (VOICES[0] as { id: string }).id
      if (product.websiteUrl) doc.site.url = product.websiteUrl
    }))
  }

  async remove(args: { id: Id }): Promise<{ removed: true }> {
    const id = this.id(args?.id)
    this.store.get(id)
    this.maker.stop(id)
    this.visits.stop(id)
    this.store.remove(id)
    await this.visits.forgetSession(id)
    return { removed: true }
  }

  update(args: { id: Id; title?: string; brief?: string; useOrigin?: boolean; site?: { on?: boolean; url?: string; plan?: string }; language?: string; voice?: string | null }): Reel {
    const id = this.id(args?.id)
    let rewrite = false
    const reel = this.store.edit(id, (doc) => {
      const site = args.site
      if (doc.making?.state === 'running' && (args.language !== undefined || args.voice !== undefined)) throw new ApiError('invalid_state', 'The video is being made now. Wait until it is finished.')
      if (args.title !== undefined) doc.title = oneLine(String(args.title), TITLE_MAX)
      if (args.brief !== undefined) doc.brief = String(args.brief).slice(0, REEL_BRIEF_MAX)
      if (args.useOrigin !== undefined) doc.useOrigin = args.useOrigin === true
      if (site?.on !== undefined) doc.site.on = site.on === true
      if (site?.plan !== undefined) doc.site.plan = String(site.plan).slice(0, REEL_PLAN_MAX)
      if (site?.url !== undefined) doc.site.url = String(site.url).trim().slice(0, 500)
      if (args.language !== undefined) {
        if (!VOICE_LANGUAGES.includes(args.language)) throw new ApiError('invalid_input', 'The voice service does not speak that language here.')
        // The words are spoken and shown in the chosen language, so a script that is there is written in it anew.
        if (args.language !== doc.language && doc.script) {
          this.ready(doc)
          this.core.engines.require()
          doc.own.languageBefore = doc.language
          doc.stage = 'script'
          doc.scriptWork = 'changing'
          doc.scriptProblem = null
          rewrite = true
        }
        doc.language = args.language
      }
      if (args.voice !== undefined) {
        if (!VOICES.some((voice) => voice.id === args.voice)) throw new ApiError('invalid_input', 'The voice service has no such voice.')
        doc.voice = args.voice
      }
    })
    if (rewrite) void this.script(id, languageRemark(reel.doc.language))
    return this.view(reel)
  }

  shape(args: { id: Id; shape: ReelShape }): Reel {
    const id = this.id(args?.id)
    if (!REEL_SHAPES.includes(args.shape)) throw new ApiError('invalid_input', 'Choose the shape of the video.')
    return this.view(this.store.edit(id, (doc) => {
      if (doc.shape === args.shape) return
      if (this.visits.running(id) || doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
      doc.shape = args.shape
      // The frame is a part of what was approved: every picture is looked at again in the new one.
      for (const visual of doc.visuals) visual.approvedAt = null
      if (['approval', 'video'].includes(doc.stage)) doc.stage = 'visuals'
    }))
  }

  private address(doc: ReelDoc): void {
    let url: URL
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(doc.site.url) ? doc.site.url : `https://${doc.site.url}`)
    } catch {
      throw new ApiError('invalid_input', 'This is not the address of a site.')
    }
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username || url.password) throw new ApiError('invalid_input', 'This is not the address of a site.')
    doc.site.url = url.href
  }

  visit(args: { id: Id; confirmed: boolean }): Reel {
    const id = this.id(args?.id)
    if (args.confirmed === true) this.store.edit(id, (doc) => {
      if (busy(doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
      if (doc.site.url.trim() !== '') this.address(doc)
    })
    return this.view(this.visits.start(id, args.confirmed))
  }

  next(args: { id: Id; next: 'retry' | 'captured' | 'without' }): Reel {
    const id = this.id(args?.id)
    const reel = this.visits.next(id, args.next)
    return args.next === 'retry' ? this.view(reel) : this.write({ id })
  }

  stage(args: { id: Id; stage: 'ask' | 'visit' | 'script' | 'visuals' | 'approval' }): Reel {
    const id = this.id(args?.id)
    return this.view(this.store.edit(id, (doc) => {
      if (doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'The video is being made now. Wait until it is finished.')
      const shown = doc.visuals.filter((visual) => visual.sceneIds.length > 0)
      const open =
        args.stage === 'ask' ||
        (args.stage === 'visit' && doc.visit !== null) ||
        (args.stage === 'script' && (doc.script !== null || doc.scriptWork !== null || doc.scriptProblem !== null)) ||
        (args.stage === 'visuals' && Boolean(doc.script?.acceptedAt)) ||
        (args.stage === 'approval' && Boolean(doc.script?.acceptedAt) && shown.length > 0 && shown.every((visual) => visual.approvedAt !== null))
      if (!open) throw new ApiError('invalid_state', args.stage === 'approval' ? 'Approve every visual first.' : args.stage === 'visuals' ? 'Accept the script first.' : 'This stage is not reached yet.')
      doc.stage = args.stage
    }))
  }

  // ───────────── the script ─────────────

  private origin(doc: ReelDoc, productId: Id): string {
    if (!doc.useOrigin || (doc.origin.kind !== 'idea' && doc.origin.kind !== 'session')) return ''
    const lines: string[] = []
    const sessionId = this.sessionOf(doc.origin)
    const session = sessionId ? (this.core.db.prepare('SELECT idea_id, title, chosen_angle_id FROM studio_sessions WHERE id = ? AND product_id = ?').get(sessionId, productId) as { idea_id: string | null; title: string; chosen_angle_id: string | null } | undefined) : undefined
    const ideaId = doc.origin.kind === 'idea' ? doc.origin.id : (session?.idea_id ?? null)
    const idea = ideaId ? (this.core.db.prepare('SELECT title, detail FROM studio_ideas WHERE id = ? AND product_id = ?').get(ideaId, productId) as { title: string; detail: string } | undefined) : undefined
    if (idea) lines.push(`Idea: ${idea.title}`, idea.detail)
    else if (session) lines.push(`Topic: ${session.title}`)
    const angle = session?.chosen_angle_id ? (this.core.db.prepare('SELECT title, hook, sketch, audience FROM studio_angles WHERE id = ?').get(session.chosen_angle_id) as { title: string; hook: string; sketch: string; audience: string } | undefined) : undefined
    if (angle) lines.push(`The angle the owner chose: ${angle.title}`, `First line: ${angle.hook}`, `How it goes: ${angle.sketch}`, `For whom: ${angle.audience}`)
    // Only the texts of the material: its pictures may show real people, and nobody said yet whether they agreed.
    const material = sessionId ? this.core.services.studioMaterials?.excerpt(sessionId, productId) : ''
    if (material) lines.push('The material of the session:', material)
    return lines.filter(Boolean).join('\n')
  }

  private input(reel: StoredReel): ScriptInput {
    const { doc } = reel
    const product = this.core.repos.product(reel.productId)
    const visit = doc.visit
    const seen = visit && visit.carriedOn !== 'without' && doc.site.on && (visit.state === 'done' || visit.carriedOn === 'captured')
    const recording = visit?.recording && !visit.recording.removed ? visit.recording : null
    const knowledge = loadKnowledge(this.core, reel.productId)
    return {
      brief: doc.brief.trim(),
      product: productBlock({ name: product.name, websiteUrl: product.websiteUrl, description: product.description }, knowledge.approved as Claim[]),
      prohibited: knowledge.prohibited,
      origin: this.origin(doc, reel.productId),
      shape: doc.shape ?? '9:16',
      language: doc.language,
      uiLanguage: this.core.settings.app().language,
      site: seen
        ? {
            host: hostOf(doc.site.url) ?? 'the site',
            steps: visit.steps.filter((step) => step.state === 'done').map((step) => ({ n: step.n, title: step.title, saw: step.saw, shot: step.shot !== null, from: recording ? step.from : null, to: recording ? step.to : null })),
            notDone: visit.steps.filter((step) => step.state !== 'done').map((step) => step.title),
            recordingSeconds: recording?.seconds ?? null
          }
        : null
    }
  }

  private ready(doc: ReelDoc): void {
    if (doc.scriptWork !== null) throw new ApiError('invalid_state', 'The AI is working on the script already.')
    if (doc.making?.state === 'running' || doc.redo?.state === 'making') throw new ApiError('invalid_state', 'The video is being made now. Wait until it is finished.')
    if (!doc.shape) throw new ApiError('invalid_input', 'Choose the shape of the video.')
  }

  /** Stops the AI that writes or changes the script; the script there was before stays. */
  stopScript(args: { id: Id }): Reel {
    const id = this.id(args?.id)
    this.scripting.get(id)?.abort()
    return this.view(this.store.edit(id, (doc) => {
      if (!this.scripting.has(id)) return
      doc.scriptWork = null
      languageBack(doc)
    }))
  }

  write(args: { id: Id }): Reel {
    const id = this.id(args?.id)
    this.core.engines.require()
    const reel = this.store.edit(id, (doc) => {
      this.ready(doc)
      if (doc.brief.trim() === '' && !(doc.useOrigin && doc.origin.id !== null && doc.origin.kind !== 'post')) throw new ApiError('invalid_input', 'Describe what the video is about.')
      if (doc.site.on && doc.visit === null) throw new ApiError('invalid_state', 'The AI visits the site first, or turn the site off.')
      if (this.visits.running(id)) throw new ApiError('invalid_state', 'The AI is still on the site.')
      doc.stage = 'script'
      doc.scriptWork = 'writing'
      doc.scriptProblem = null
    })
    void this.script(id, null)
    return this.view(reel)
  }

  change(args: { id: Id; remark: string }): Reel {
    const id = this.id(args?.id)
    const remark = requireText(args?.remark, 'What to change').slice(0, 1000)
    this.core.engines.require()
    const reel = this.store.edit(id, (doc) => {
      this.ready(doc)
      if (!doc.script) throw new ApiError('invalid_state', 'There is no script yet.')
      doc.stage = 'script'
      doc.scriptWork = 'changing'
      doc.scriptProblem = null
    })
    void this.script(id, remark)
    return this.view(reel)
  }

  private async script(id: Id, remark: string | null): Promise<void> {
    const stop = new AbortController()
    this.scripting.set(id, stop)
    try {
      const reel = this.store.get(id)
      const input = this.input(reel)
      const now = reel.doc.script?.scenes ?? []
      const drafts: SceneDraft[] = now.map((scene) => {
        const site = reel.doc.visuals.find((v) => v.sceneIds.includes(scene.id) && (v.source === 'screenshot' || v.source === 'recording'))
        return { ...scene, ...(scene.kind === 'screenshot' ? { step: site?.shotStep ?? null, move: site?.move, focus: site?.focus } : {}), ...(scene.kind === 'recording' ? { from: site?.from ?? null, to: site?.to ?? null } : {}) }
      })
      const shots = input.site ? this.visits.shots(id, reel.doc).slice(0, 8) : []
      const task = {
        label: remark === null ? 'reel.script' : 'reel.script.change',
        title: remark === null ? 'Writing the script of a video' : 'Changing the script of a video',
        subject: id,
        prompt: remark === null ? scriptPrompt(input) : changePrompt(input, drafts, remark),
        ...(shots.length > 0 ? { images: shots } : {}),
        timeoutMs: 6 * 60_000
      }
      const made = await askWithRepair(this.core.engines.require(), task, readScript(input.site), { signal: stop.signal })
      if (stop.signal.aborted) return
      this.store.editIfKept(id, (doc) => {
        const known = new Set((doc.script?.scenes ?? []).map((scene) => scene.id))
        const used = new Set<Id>()
        const scenes = made.scenes.map((draft): ReelScene => {
          const own = remark !== null && draft.id !== undefined && known.has(draft.id) && !used.has(draft.id) ? draft.id : newId()
          used.add(own)
          return { id: own, kind: draft.kind, seconds: draft.seconds, title: draft.title, shown: draft.shown, happens: draft.happens, words: draft.words }
        })
        if (doc.title === '' && made.title) doc.title = made.title
        doc.script = { scenes, acceptedAt: null, basis: !input.site ? 'brief' : doc.visit?.carriedOn === 'captured' ? 'site_partial' : 'site' }
        doc.scriptWork = null
        doc.scriptProblem = null
        delete doc.own.languageBefore
        doc.stage = 'script'
        this.visuals.siteVisuals(doc, scenes, made.scenes)
      })
    } catch (error) {
      if (stop.signal.aborted) return
      this.core.log.warn('studio', `The script of a video was not written: ${words(error)}`)
      this.store.editIfKept(id, (doc) => {
        doc.scriptWork = null
        doc.scriptProblem = words(error)
        languageBack(doc)
      })
    } finally {
      if (this.scripting.get(id) === stop) this.scripting.delete(id)
    }
  }

  save(args: { id: Id; scenes: (Omit<ReelScene, 'id'> & { id?: Id })[] }): Reel {
    const id = this.id(args?.id)
    if (!Array.isArray(args.scenes) || args.scenes.length === 0 || args.scenes.length > REEL_MAX_SCENES) throw new ApiError('invalid_input', `A video has 1 to ${REEL_MAX_SCENES} scenes.`)
    return this.view(this.store.edit(id, (doc) => {
      this.ready(doc)
      const old = doc.script?.scenes ?? []
      const used = new Set<Id>()
      const scenes = args.scenes.map((raw): ReelScene => {
        const before = old.find((scene) => scene.id === raw?.id && !used.has(scene.id))
        const own = before?.id ?? newId()
        used.add(own)
        const kind = raw.kind === 'screenshot' || raw.kind === 'recording' ? raw.kind : 'animated'
        if (kind !== 'animated' && !doc.visit) throw new ApiError('invalid_input', 'A scene can show the site only after the AI visited it.')
        const seconds = Math.round(Number(raw.seconds) * 10) / 10
        return {
          id: own,
          kind,
          seconds: Number.isFinite(seconds) ? Math.min(SCENE_MAX_SECONDS, Math.max(SCENE_MIN_SECONDS, seconds)) : 5,
          title: oneLine(String(raw.title ?? ''), TITLE_MAX) || oneLine(String(raw.shown ?? ''), 40),
          shown: String(raw.shown ?? '').slice(0, SHOWN_MAX),
          happens: String(raw.happens ?? '').slice(0, SHOWN_MAX),
          words: cleanWords(String(raw.words ?? '')).slice(0, WORDS_MAX)
        }
      })
      if (doc.script && JSON.stringify(scenes) === JSON.stringify(old)) return
      doc.script = { scenes, acceptedAt: null, basis: doc.script?.basis ?? 'brief' }
      if (doc.stage !== 'script') doc.stage = 'script'
    }))
  }

  /** The owner accepts the script; the pictures it needs are named then (again only when the scenes changed since). */
  async accept(args: { id: Id }): Promise<Reel> {
    const id = this.id(args?.id)
    const reel = this.store.get(id)
    this.ready(reel.doc)
    const scenes = reel.doc.script?.scenes ?? []
    if (scenes.length === 0) throw new ApiError('invalid_state', 'There is no script yet.')
    const total = Math.round(scriptSeconds(scenes) * 10) / 10
    if (total > REEL_MAX_SECONDS) throw new ApiError('invalid_input', `The script lasts ${total} seconds, and a video at most ${REEL_MAX_SECONDS}. Shorten or remove a scene.`)
    const silent = scenes.findIndex((scene) => scene.words.trim() === '')
    if (silent >= 0) throw new ApiError('invalid_input', `Scene ${silent + 1} has no words: the voice speaks in every scene.`)
    const empty = scenes.findIndex((scene) => scene.kind === 'animated' && scene.shown.trim() === '')
    if (empty >= 0) throw new ApiError('invalid_input', `Say what is seen in scene ${empty + 1}.`)
    if (!this.visuals.planned(reel.doc)) {
      // The script cannot be changed while the AI reads it.
      this.store.edit(id, (doc) => {
        doc.scriptWork = 'changing'
        doc.scriptProblem = null
      })
      try {
        await this.visuals.plan(reel)
      } finally {
        this.store.editIfKept(id, (doc) => {
          doc.scriptWork = null
        })
      }
    }
    return this.view(this.store.edit(id, (doc) => {
      if (doc.script) doc.script.acceptedAt = this.core.clock.now().toISOString()
      doc.stage = 'visuals'
    }))
  }

  // ───────────── the approval ─────────────

  approve(args: { id: Id }): Reel {
    const id = this.id(args?.id)
    return this.view(this.store.edit(id, (doc) => {
      if (busy(doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
      if (!doc.script?.acceptedAt) throw new ApiError('invalid_state', 'Accept the script first.')
      const shown = doc.visuals.filter((visual) => visual.sceneIds.length > 0)
      const waiting = shown.find((visual) => visual.approvedAt === null)
      if (waiting) throw new ApiError('invalid_state', `${waiting.name} is not approved yet.`)
      const bare = doc.script.scenes.findIndex((scene) => !shown.some((visual) => visual.sceneIds.includes(scene.id)))
      if (bare >= 0) throw new ApiError('invalid_state', `Scene ${bare + 1} has nothing to show. Accept the script again.`)
      doc.own.approval = { hash: approvalHash(doc), at: this.core.clock.now().toISOString() }
      doc.stage = 'approval'
    }))
  }

  // ───────────── files for the window ─────────────

  private file(id: Id, file: ReelFile): string {
    const { doc } = this.store.get(id)
    const name = file?.kind === 'shot' ? doc.own.shots[String(file.step)] : file?.kind === 'visual' ? this.pictureOf(doc, file.visualId) : file?.kind === 'recording' ? doc.own.recording : file?.kind === 'take' ? doc.own.takes[file.takeId]?.file : undefined
    if (!name) throw new ApiError('not_found', 'That file is not kept any more.')
    return this.store.path(id, name)
  }

  private pictureOf(doc: ReelDoc, visualId: Id): string | null | undefined {
    const visual = doc.visuals.find((v) => v.id === visualId)
    return visual?.source === 'screenshot' ? doc.own.shots[String(visual.shotStep)] : visual?.source === 'recording' ? doc.own.recording : doc.own.pictures[visualId]
  }

  async picture(args: { id: Id; file: ReelFile; side?: number }): Promise<string> {
    const path = this.file(this.id(args?.id), args.file)
    const side = Math.min(2400, Math.max(64, Math.round(Number(args.side) || 800)))
    const tools = this.core.mediaTools
    if (path.endsWith('.mp4')) return (await tools?.poster?.(path, 'video/mp4', side)) ?? ''
    if (tools) return tools.thumbnail(path, side)
    return `data:image/${path.endsWith('.jpg') ? 'jpeg' : path.endsWith('.webp') ? 'webp' : 'png'};base64,${(await readFile(path)).toString('base64')}`
  }

  read(args: { id: Id; file: ReelFile; offset: number; length?: number }): Promise<{ base64: string; total: number }> {
    const path = this.file(this.id(args?.id), args.file)
    const { offset } = args
    if (!Number.isSafeInteger(offset) || offset < 0) throw new ApiError('invalid_input', 'Say where in the video to read from.')
    const wanted = Number.isSafeInteger(args.length) && (args.length as number) > 0 ? Math.min(args.length as number, PIECE) : PIECE
    return this.reading(async () => {
      const file = await openPlainFile(path)
      try {
        const { size: total } = await file.stat()
        const piece = Buffer.alloc(Math.max(0, Math.min(wanted, total - offset)))
        const { bytesRead } = piece.length > 0 ? await file.read(piece, 0, piece.length, offset) : { bytesRead: 0 }
        return { base64: piece.subarray(0, bytesRead).toString('base64'), total }
      } finally {
        await file.close().catch(() => undefined)
      }
    })
  }

  /** How a voice sounds, kept after the first time: the same sentence is never paid for twice. */
  async sample(args: { voice: string; language: string }): Promise<string> {
    const text = SAMPLE[args?.language]
    if (!text || !VOICES.some((voice) => voice.id === args.voice)) throw new ApiError('invalid_input', 'The voice service has no such voice.')
    const folder = join(this.core.dataDir, MEDIA_FOLDER, REELS_FOLDER, 'samples')
    const path = join(folder, `${args.voice}-${args.language}.wav`)
    const kept = await readFile(path).catch(() => null)
    if (kept) return `data:audio/wav;base64,${kept.toString('base64')}`
    if (this.services.missing('voice')) throw new ApiError('no_key', 'Choose the voice service in Settings and add its key to hear a voice.')
    let sound: Buffer
    try {
      sound = await this.services.google.speak(await this.services.key('voice'), text, args.voice)
    } catch (error) {
      throw error instanceof ApiError ? error : new ApiError('voice_failed', words(error))
    }
    await mkdir(folder, { recursive: true })
    await writeFile(path, sound)
    return `data:audio/wav;base64,${sound.toString('base64')}`
  }

  // ───────────── the application's life ─────────────

  /** What an earlier run of the application left in the middle says so, and can be started again. */
  recover(): void {
    for (const reel of this.store.all()) {
      if (!busy(reel.doc)) continue
      this.store.edit(reel.id, (doc) => {
        this.visits.recover(doc)
        this.maker.recover(doc)
        if (doc.scriptWork !== null) {
          doc.scriptWork = null
          doc.scriptProblem = CLOSED
          languageBack(doc)
        }
        for (const visual of doc.visuals) {
          if (visual.state !== 'drawing' && visual.state !== 'queued') continue
          visual.state = doc.own.pictures[visual.id] ? 'ready' : 'failed'
          visual.problem = CLOSED
        }
      })
    }
  }

  async shutdown(): Promise<void> {
    await Promise.all([this.visits.stopAll(), this.maker.stopAll()])
  }
}
