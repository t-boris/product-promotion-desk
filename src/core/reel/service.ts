// An AI video from its request to the finished file (feature ai-video-reel-creation-from-script-to-finished): the stages in their order, and what the
// window reads. The script is in scripting.ts, the visit to a site in visits.ts, the pictures in visuals.ts, the making in maker.ts, the files for the
// window in window-files.ts. The order is held here and in the maker, not on the screen: no picture before the script is accepted, nothing to a paid
// service before the owner approved everything and saw the price.

import { ApiError } from '../../shared/api'
import { REEL_BRIEF_MAX, REEL_PLAN_MAX, REEL_SHAPES, type Reel, type ReelFile, type ReelListItem, type ReelScene, type ReelShape, type ReelVisual } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { VOICES, VOICE_LANGUAGES } from './google'
import type { ReelMaker } from './maker'
import { materialsOf, startingPoint } from './origin'
import { TITLE_MAX } from './prompts'
import { ReelScripts, requireNotMaking } from './scripting'
import type { ReelServices } from './services'
import { approvalHash, busy, type ReelDoc, type ReelStore, type StoredReel } from './store'
import { CLOSED, type ReelVisuals } from './visuals'
import type { ReelVisits } from './visits'
import { ReelWindowFiles } from './window-files'

type ChosenStage = 'ask' | 'visit' | 'script' | 'visuals' | 'approval'

/** What the owner writes and chooses for the video on its first screen. */
interface ReelRequest {
  title?: string
  brief?: string
  useOrigin?: boolean
  site?: { on?: boolean; url?: string; plan?: string }
  language?: string
  voice?: string | null
}

/** Puts the words of the request into the video; only what the request names is touched. */
function describe(doc: ReelDoc, { title, brief, useOrigin, site }: ReelRequest): void {
  if (title !== undefined) doc.title = oneLine(String(title), TITLE_MAX)
  if (brief !== undefined) doc.brief = String(brief).slice(0, REEL_BRIEF_MAX)
  if (useOrigin !== undefined) doc.useOrigin = useOrigin === true
  if (!site) return
  if (site.on !== undefined) doc.site.on = site.on === true
  if (site.plan !== undefined) doc.site.plan = String(site.plan).slice(0, REEL_PLAN_MAX)
  if (site.url !== undefined) doc.site.url = String(site.url).trim().slice(0, 500)
}

function setVoice(doc: ReelDoc, voice: string | null): void {
  if (!VOICES.some((offered) => offered.id === voice)) throw new ApiError('invalid_input', 'The voice service has no such voice.')
  doc.voice = voice
}

/** Makes a whole address of what the owner typed, or refuses it. */
function completeAddress(doc: ReelDoc): void {
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(doc.site.url) ? doc.site.url : `https://${doc.site.url}`)
  } catch {
    throw new ApiError('invalid_input', 'This is not the address of a site.')
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname.includes('.') || url.username || url.password) throw new ApiError('invalid_input', 'This is not the address of a site.')
  doc.site.url = url.href
}

// ───────────── the stages ─────────────

/** The visuals that are seen in the video: one whose scenes are gone is only kept. */
const shownVisuals = (doc: ReelDoc): ReelVisual[] => doc.visuals.filter((visual) => visual.sceneIds.length > 0)

function everythingApproved(doc: ReelDoc): boolean {
  const shown = shownVisuals(doc)
  return shown.length > 0 && shown.every((visual) => visual.approvedAt !== null)
}

const scriptBegun = (doc: ReelDoc): boolean => doc.script !== null || doc.scriptWork !== null || doc.scriptProblem !== null

/** Whether the owner may go to a stage of the video as it is now. */
function reached(doc: ReelDoc, stage: ChosenStage): boolean {
  const accepted = Boolean(doc.script?.acceptedAt)
  switch (stage) {
    case 'ask':
      return true
    case 'visit':
      return doc.visit !== null
    case 'script':
      return scriptBegun(doc)
    case 'visuals':
      return accepted
    case 'approval':
      return accepted && everythingApproved(doc)
    default:
      return false
  }
}

function missingBefore(stage: ChosenStage): string {
  if (stage === 'approval') return 'Approve every visual first.'
  return stage === 'visuals' ? 'Accept the script first.' : 'This stage is not reached yet.'
}

/** The parts of the module that do the work of a video's stages: the services outside, the pictures of the scenes, the visit to the site, the making. */
export interface ReelParts {
  services: ReelServices
  visuals: ReelVisuals
  visits: ReelVisits
  maker: ReelMaker
}

export class ReelsService {
  private readonly visits: ReelVisits
  private readonly maker: ReelMaker
  private readonly scripts: ReelScripts
  private readonly files: ReelWindowFiles

  constructor(
    private readonly core: Core,
    readonly store: ReelStore,
    parts: ReelParts
  ) {
    const { services, visuals, visits, maker } = parts
    this.visits = visits
    this.maker = maker
    this.scripts = new ReelScripts(core, store, visuals, visits)
    this.files = new ReelWindowFiles(core, store, services)
  }

  // ───────────── reading ─────────────

  private id(raw: unknown): Id {
    return requireText(raw, 'The video')
  }

  private view(reel: StoredReel): Reel {
    const view = this.store.view(reel)
    return { ...view, origin: { ...view.origin, materials: materialsOf(this.core, view.origin) } }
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
    const origin = startingPoint(this.core, product.id, args.origin ?? { kind: 'none' })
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

  update(args: { id: Id } & ReelRequest): Reel {
    const id = this.id(args?.id)
    let rewrite = false
    const reel = this.store.edit(id, (doc) => {
      if (doc.making?.state === 'running' && (args.language !== undefined || args.voice !== undefined)) throw new ApiError('invalid_state', 'The video is being made now. Wait until it is finished.')
      describe(doc, args)
      if (args.language !== undefined) rewrite = this.setLanguage(doc, args.language)
      if (args.voice !== undefined) setVoice(doc, args.voice)
    })
    if (rewrite) this.scripts.translate(id, reel.doc.language)
    return this.view(reel)
  }

  /** The words are spoken and shown in the chosen language, so a script that is there is written in it anew: true when it has to be. */
  private setLanguage(doc: ReelDoc, language: string): boolean {
    if (!VOICE_LANGUAGES.includes(language)) throw new ApiError('invalid_input', 'The voice service does not speak that language here.')
    const rewrite = language !== doc.language && doc.script !== null
    if (rewrite) this.scripts.beginTranslation(doc)
    doc.language = language
    return rewrite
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

  visit(args: { id: Id; confirmed: boolean }): Reel {
    const id = this.id(args?.id)
    if (args.confirmed === true) this.store.edit(id, (doc) => {
      if (busy(doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
      if (doc.site.url.trim() !== '') completeAddress(doc)
    })
    return this.view(this.visits.start(id, args.confirmed))
  }

  next(args: { id: Id; next: 'retry' | 'captured' | 'without' }): Reel {
    const id = this.id(args?.id)
    const reel = this.visits.next(id, args.next)
    return args.next === 'retry' ? this.view(reel) : this.write({ id })
  }

  stage(args: { id: Id; stage: ChosenStage }): Reel {
    const id = this.id(args?.id)
    return this.view(this.store.edit(id, (doc) => {
      requireNotMaking(doc)
      if (!reached(doc, args.stage)) throw new ApiError('invalid_state', missingBefore(args.stage))
      doc.stage = args.stage
    }))
  }

  // ───────────── the script ─────────────

  stopScript(args: { id: Id }): Reel {
    return this.view(this.scripts.stop(this.id(args?.id)))
  }

  write(args: { id: Id }): Reel {
    return this.view(this.scripts.write(this.id(args?.id)))
  }

  change(args: { id: Id; remark: string }): Reel {
    const id = this.id(args?.id)
    return this.view(this.scripts.change(id, requireText(args?.remark, 'What to change').slice(0, 1000)))
  }

  save(args: { id: Id; scenes: (Omit<ReelScene, 'id'> & { id?: Id })[] }): Reel {
    return this.view(this.scripts.save(this.id(args?.id), args.scenes))
  }

  async accept(args: { id: Id }): Promise<Reel> {
    return this.view(await this.scripts.accept(this.id(args?.id)))
  }

  // ───────────── the approval ─────────────

  approve(args: { id: Id }): Reel {
    const id = this.id(args?.id)
    return this.view(this.store.edit(id, (doc) => {
      if (busy(doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
      if (!doc.script?.acceptedAt) throw new ApiError('invalid_state', 'Accept the script first.')
      const shown = shownVisuals(doc)
      const waiting = shown.find((visual) => visual.approvedAt === null)
      if (waiting) throw new ApiError('invalid_state', `${waiting.name} is not approved yet.`)
      const bare = doc.script.scenes.findIndex((scene) => !shown.some((visual) => visual.sceneIds.includes(scene.id)))
      if (bare >= 0) throw new ApiError('invalid_state', `Scene ${bare + 1} has nothing to show. Accept the script again.`)
      doc.own.approval = { hash: approvalHash(doc), at: this.core.clock.now().toISOString() }
      doc.stage = 'approval'
    }))
  }

  // ───────────── files for the window ─────────────

  async picture(args: { id: Id; file: ReelFile; side?: number }): Promise<string> {
    return this.files.picture(this.id(args?.id), args.file, args.side)
  }

  read(args: { id: Id; file: ReelFile; offset: number; length?: number }): Promise<{ base64: string; total: number }> {
    return this.files.read(this.id(args?.id), args)
  }

  sample(args: { voice: string; language: string }): Promise<string> {
    return this.files.sample(args)
  }

  // ───────────── the application's life ─────────────

  /** What an earlier run of the application left in the middle says so, and can be started again. */
  recover(): void {
    for (const reel of this.store.all()) {
      if (!busy(reel.doc)) continue
      this.store.edit(reel.id, (doc) => {
        this.visits.recover(doc)
        this.maker.recover(doc)
        this.scripts.recover(doc)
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
