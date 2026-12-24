// The pictures of an AI video (REQ-013): which ones the script needs, drawing them, and the rules about real people. A picture of a real person goes to
// no AI service before the owner says that it is them or that the person agreed; a description of somebody famous is refused before anything is drawn.

import { copyFile, readFile } from 'node:fs/promises'
import { ApiError } from '../../shared/api'
import { REEL_SIZE, type Reel, type ReelScene, type ReelVisual, type VisualSource } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { imageSize } from '../media/image-size'
import { createLimiter } from '../media/limiter'
import { withMadeImage } from '../media/make'
import { DESCRIPTION_MAX, cleanFocus, drawPrompt, famousPrompt, isMove, readFamous, readVisuals, visualsPrompt, type SceneDraft } from './prompts'
import { hashOf, type ReelDoc, type ReelStore, type StoredReel } from './store'

const EXTENSION: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }
export const REFUSED_FAMOUS = 'This describes a real, famous person or somebody else\'s character. Describe a person who does not exist.'
export const CLOSED = 'The application was closed before this was finished. Start it again.'

export const scenesHash = (scenes: readonly ReelScene[]): string => hashOf(scenes.map((s) => [s.id, s.kind, s.title, s.shown, s.happens]))

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const newVisual = (part: Pick<ReelVisual, 'name' | 'kind' | 'sceneIds' | 'source' | 'description'>): ReelVisual => ({
  id: newId(),
  mediaId: null,
  mediaName: '',
  change: '',
  person: 'unknown',
  consentAt: null,
  shotStep: null,
  move: 'in',
  focus: { x: 0.5, y: 0.5 },
  from: null,
  to: null,
  state: 'empty',
  problem: null,
  picture: null,
  width: null,
  height: null,
  approvedAt: null,
  ...part
})

/** The site's material behind a visual, as it is now: a screenshot or a fragment that is there is ready to be looked at, anything else is not. */
export function settle(doc: ReelDoc, visual: ReelVisual): void {
  if (visual.source === 'screenshot') {
    const step = doc.visit?.steps.find((s) => s.n === visual.shotStep)
    const shot = step?.shot ?? null
    visual.state = shot ? 'ready' : visual.shotStep === null ? 'empty' : 'removed'
    visual.picture = shot ? (doc.own.shots[String(visual.shotStep)] ?? null) : null
    visual.width = shot?.width ?? null
    visual.height = shot?.height ?? null
  } else if (visual.source === 'recording') {
    const recording = doc.visit?.recording
    const there = recording && !recording.removed
    const chosen = visual.from !== null && visual.to !== null && visual.to > visual.from
    visual.state = !there ? 'removed' : chosen ? 'ready' : 'empty'
    visual.picture = there ? doc.own.recording : null
    visual.width = there ? recording.width : null
    visual.height = there ? recording.height : null
  }
  if (visual.state !== 'ready') visual.approvedAt = null
}

export class ReelVisuals {
  /** Two pictures are drawn at once: more only wait in the engine. */
  private readonly drawing = createLimiter(2, 100, () => new ApiError('invalid_state', 'Too many pictures are being drawn. Try again in a moment.'))

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore
  ) {}

  // ───────────── what the script needs ─────────────

  /** The site's own material for its scenes, as the script's writer placed it. Called when the scenes were just written, before they are kept. */
  siteVisuals(doc: ReelDoc, scenes: readonly ReelScene[], drafts: readonly SceneDraft[]): void {
    for (const [i, scene] of scenes.entries()) {
      const draft = drafts[i]
      const old = doc.visuals.find((visual) => (visual.source === 'screenshot' || visual.source === 'recording') && visual.sceneIds.includes(scene.id))
      if (scene.kind === 'animated' || !draft) continue
      const visual = old ?? newVisual({ name: scene.title, kind: 'site', sceneIds: [scene.id], source: scene.kind, description: '' })
      const before = JSON.stringify([visual.source, visual.shotStep, visual.move, visual.focus, visual.from, visual.to])
      visual.source = scene.kind
      visual.name = scene.title
      if (draft.step !== undefined && draft.step !== null) visual.shotStep = draft.step
      if (draft.move) visual.move = draft.move
      if (draft.focus) visual.focus = draft.focus
      if (draft.from !== undefined && draft.to !== undefined && scene.kind === 'recording') {
        visual.from = draft.from
        visual.to = draft.to
      }
      if (before !== JSON.stringify([visual.source, visual.shotStep, visual.move, visual.focus, visual.from, visual.to])) visual.approvedAt = null
      settle(doc, visual)
      if (!old) doc.visuals.push(visual)
    }
  }

  /** Whether the list of pictures still answers the script. */
  planned(doc: ReelDoc): boolean {
    return doc.own.planHash !== null && doc.own.planHash === scenesHash(doc.script?.scenes ?? [])
  }

  /** Asks the AI which pictures the accepted scenes need. Pictures already made stay with the visuals that are kept. */
  async plan(reel: StoredReel): Promise<void> {
    const scenes = reel.doc.script?.scenes ?? []
    const hash = scenesHash(scenes)
    const drawn = reel.doc.visuals.filter((visual) => visual.kind !== 'site')
    let made: { style: string; visuals: { id: string | null; name: string; kind: ReelVisual['kind']; scenes: number[]; description: string }[] } = { style: reel.doc.own.style, visuals: [] }
    if (scenes.some((scene) => scene.kind === 'animated')) {
      const task = {
        label: 'reel.visuals',
        title: 'Naming the pictures the video needs',
        subject: reel.id,
        prompt: visualsPrompt(scenes, drawn.map((v) => ({ id: v.id, name: v.name, kind: v.kind, description: v.description })), reel.doc.shape ?? '9:16', this.core.settings.app().language),
        timeoutMs: 4 * 60_000
      }
      made = await askWithRepair(this.core.engines.require(), task, readVisuals(scenes), {})
    }
    this.store.editIfKept(reel.id, (doc) => {
      // The script changed while the AI was thinking: the list would answer another script.
      if (scenesHash(doc.script?.scenes ?? []) !== hash) throw new ApiError('invalid_state', 'The script changed meanwhile. Accept it again.')
      const ids = (numbers: readonly number[]): Id[] => numbers.flatMap((n) => (scenes[n - 1] ? [(scenes[n - 1] as ReelScene).id] : []))
      const kept: ReelVisual[] = doc.visuals.filter((visual) => visual.kind === 'site' && visual.sceneIds.some((id) => scenes.some((s) => s.id === id && s.kind !== 'animated')))
      const next: ReelVisual[] = []
      for (const item of made.visuals) {
        const old = doc.visuals.find((visual) => visual.id === item.id && visual.kind !== 'site' && !next.includes(visual))
        if (old) {
          old.sceneIds = ids(item.scenes)
          if (old.source === 'ai' && old.picture === null) old.description = item.description
          next.push(old)
        } else next.push(newVisual({ name: item.name, kind: item.kind, sceneIds: ids(item.scenes), source: 'ai', description: item.description }))
      }
      // A scene of the site the owner wrote by hand has no material yet: it is asked for on the next screen.
      for (const scene of scenes) if (scene.kind !== 'animated' && !kept.some((visual) => visual.sceneIds.includes(scene.id))) kept.push(newVisual({ name: scene.title, kind: 'site', sceneIds: [scene.id], source: scene.kind, description: '' }))
      const gone = doc.visuals.filter((visual) => !next.includes(visual) && !kept.includes(visual))
      this.store.drop(reel.id, ...gone.map((visual) => doc.own.pictures[visual.id]))
      for (const visual of gone) delete doc.own.pictures[visual.id]
      const order = (visual: ReelVisual): number => Math.min(...visual.sceneIds.map((id) => scenes.findIndex((s) => s.id === id)))
      doc.visuals = [...next, ...kept.sort((a, b) => order(a) - order(b))]
      doc.own.planned = Object.fromEntries(next.map((visual) => [visual.id, [...visual.sceneIds]]))
      doc.own.planHash = hash
      doc.own.style = made.style || doc.own.style
    })
  }

  // ───────────── the owner's choices ─────────────

  private visual(doc: ReelDoc, visualId: unknown): ReelVisual {
    const visual = doc.visuals.find((v) => v.id === visualId && v.sceneIds.length > 0)
    if (!visual) throw new ApiError('not_found', 'That picture is not a part of the video any more.')
    return visual
  }

  update(id: Id, visualId: Id, args: Partial<{ source: VisualSource; description: string; mediaId: Id | null; change: string; person: 'unknown' | 'no' | 'yes'; consent: boolean; shotStep: number; move: ReelVisual['move']; focus: { x: number; y: number }; from: number; to: number }>): StoredReel {
    return this.store.edit(id, (doc, reel) => {
      const visual = this.visual(doc, visualId)
      if (visual.state === 'drawing' || visual.state === 'queued') throw new ApiError('invalid_state', 'This picture is being drawn now. Wait until it is ready.')
      const before = this.meaning(visual)
      if (args.source !== undefined && args.source !== visual.source) this.setSource(doc, visual, args.source)
      if (args.description !== undefined) visual.description = String(args.description).slice(0, DESCRIPTION_MAX)
      if (args.change !== undefined) visual.change = String(args.change).slice(0, DESCRIPTION_MAX)
      if (args.mediaId !== undefined && args.mediaId !== visual.mediaId) {
        const item = args.mediaId === null ? null : (this.core.services.media?.store.get(args.mediaId) ?? null)
        if (args.mediaId !== null && (!item || item.productId !== reel.productId || !EXTENSION[item.mime])) throw new ApiError('invalid_input', 'Choose a picture of this product: PNG, JPEG or WebP.')
        visual.mediaId = item?.id ?? null
        visual.mediaName = item?.name ?? ''
        // Another picture: what was said about the person in the former one says nothing about this one.
        visual.person = 'unknown'
        visual.consentAt = null
      }
      if (args.person === 'unknown' || args.person === 'no' || args.person === 'yes') {
        visual.person = args.person
        if (args.person !== 'yes') visual.consentAt = null
      }
      if (args.consent !== undefined) visual.consentAt = args.consent && visual.person === 'yes' ? this.core.clock.now().toISOString() : null
      if (args.move !== undefined && isMove(args.move)) visual.move = args.move
      if (args.focus !== undefined) visual.focus = cleanFocus(args.focus)
      if (args.shotStep !== undefined) {
        if (!doc.visit?.steps.some((step) => step.n === args.shotStep && step.shot)) throw new ApiError('invalid_input', 'There is no screenshot of that step.')
        visual.shotStep = args.shotStep
      }
      if (args.from !== undefined || args.to !== undefined) {
        const length = doc.visit?.recording && !doc.visit.recording.removed ? doc.visit.recording.seconds : 0
        const from = Number(args.from ?? visual.from ?? 0)
        const to = Number(args.to ?? visual.to ?? 0)
        if (!(from >= 0 && to > from && to <= length + 0.05)) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
        visual.from = from
        visual.to = Math.min(to, length)
      }
      settle(doc, visual)
      if (before !== this.meaning(visual)) {
        visual.approvedAt = null
        // What was drawn answers the former words: it is drawn again, the old picture goes.
        if ((visual.source === 'ai' || visual.source === 'own') && visual.picture !== null) this.clear(reel.id, doc, visual)
        if (visual.state === 'failed') visual.state = 'empty'
        visual.problem = null
      }
    })
  }

  private meaning(visual: ReelVisual): string {
    const own = visual.source === 'own' ? [visual.mediaId, visual.change, visual.person, visual.consentAt !== null] : []
    const site = visual.source === 'screenshot' ? [visual.shotStep, visual.move, visual.focus] : visual.source === 'recording' ? [visual.from, visual.to] : []
    return JSON.stringify([visual.source, visual.source === 'ai' ? visual.description : '', own, site])
  }

  private clear(id: Id, doc: ReelDoc, visual: ReelVisual): void {
    this.store.drop(id, doc.own.pictures[visual.id])
    delete doc.own.pictures[visual.id]
    visual.picture = null
    visual.width = null
    visual.height = null
    visual.state = 'empty'
  }

  /**
   * A scene is either animated from its characters and its place or shows the site as it is. Choosing the site for one picture turns its scenes into scenes
   * of the site, and the other pictures of those scenes are not needed there; choosing a drawing or an own picture again brings them back.
   */
  private setSource(doc: ReelDoc, visual: ReelVisual, source: VisualSource): void {
    if (!['ai', 'own', 'screenshot', 'recording'].includes(source)) throw new ApiError('invalid_input', 'Choose where the picture comes from.')
    const toSite = source === 'screenshot' || source === 'recording'
    if (toSite && !(source === 'screenshot' ? doc.visit?.steps.some((step) => step.shot) : doc.visit?.recording && !doc.visit.recording.removed)) throw new ApiError('invalid_input', source === 'screenshot' ? 'There are no screenshots of a site for this video.' : 'There is no screen recording for this video.')
    const wasSite = visual.source === 'screenshot' || visual.source === 'recording'
    visual.source = source
    for (const scene of doc.script?.scenes ?? []) if (visual.sceneIds.includes(scene.id)) scene.kind = toSite ? (source as 'screenshot' | 'recording') : 'animated'
    if (toSite) {
      for (const other of doc.visuals) if (other !== visual) other.sceneIds = other.sceneIds.filter((id) => !visual.sceneIds.includes(id))
      if (source === 'screenshot' && visual.shotStep === null) visual.shotStep = doc.visit?.steps.find((step) => step.shot)?.n ?? null
      if (source === 'recording' && (visual.from === null || visual.to === null)) {
        const scene = doc.script?.scenes.find((s) => visual.sceneIds.includes(s.id))
        visual.from = 0
        visual.to = Math.min(doc.visit?.recording?.seconds ?? 0, scene?.seconds ?? 5)
      }
    } else if (wasSite) {
      const back = visual.sceneIds
      for (const other of doc.visuals) if (other !== visual) other.sceneIds = [...new Set([...other.sceneIds, ...(doc.own.planned[other.id] ?? []).filter((id) => back.includes(id))])]
      if (visual.kind === 'site') visual.kind = 'background'
      if (!visual.description) visual.description = (doc.script?.scenes.find((s) => back.includes(s.id))?.shown ?? '').slice(0, DESCRIPTION_MAX)
    }
    const picture = doc.own.pictures[visual.id]
    visual.picture = toSite ? null : (picture ?? null)
    visual.state = visual.picture ? 'ready' : 'empty'
    // The kinds of the scenes are a part of what the pictures were planned for.
    doc.own.planHash = scenesHash(doc.script?.scenes ?? [])
  }

  approve(id: Id, visualId: Id, approved: boolean): StoredReel {
    return this.store.edit(id, (doc) => {
      const visual = this.visual(doc, visualId)
      if (approved && visual.state !== 'ready') throw new ApiError('invalid_state', 'There is nothing to approve yet: the picture is not ready.')
      if (approved && visual.source === 'recording' && !doc.visit?.recording?.approvedAt) throw new ApiError('invalid_state', 'Watch the recording and approve it first.')
      visual.approvedAt = approved ? this.core.clock.now().toISOString() : null
    })
  }

  // ───────────── drawing ─────────────

  /** Why a picture cannot be made as it is now; null when it can. */
  private blocked(visual: ReelVisual): string | null {
    if (visual.source === 'ai') return visual.description.trim() === '' ? 'Describe what to draw.' : null
    if (visual.source !== 'own') return null
    if (visual.mediaId === null) return 'Choose your picture.'
    if (visual.person === 'unknown') return 'Say whether a real person is in the picture.'
    if (visual.person === 'yes' && visual.consentAt === null) return 'Confirm that it is you, or that the person agreed to this video.'
    return null
  }

  /** Draws every picture that is not there yet, in the background. */
  prepare(id: Id): StoredReel {
    const wanted: Id[] = []
    const reel = this.store.edit(id, (doc) => {
      if (!doc.script?.acceptedAt) throw new ApiError('invalid_state', 'Accept the script first.')
      const missing = doc.visuals.filter((v) => v.sceneIds.length > 0 && (v.source === 'ai' || v.source === 'own') && (v.state === 'empty' || v.state === 'failed'))
      for (const visual of missing) {
        const why = this.blocked(visual)
        if (why) throw new ApiError('invalid_input', `${visual.name}: ${why}`)
      }
      for (const visual of missing) {
        visual.state = 'queued'
        visual.problem = null
        wanted.push(visual.id)
      }
    })
    void this.run(id, wanted, '')
    return reel
  }

  redraw(id: Id, visualId: Id, remark: string): StoredReel {
    const text = String(remark ?? '').trim().slice(0, DESCRIPTION_MAX)
    const reel = this.store.edit(id, (doc) => {
      const visual = this.visual(doc, visualId)
      if (visual.source !== 'ai' && visual.source !== 'own') throw new ApiError('invalid_input', 'Material of the site is shown as it is and is not redrawn.')
      if (visual.state === 'drawing' || visual.state === 'queued') throw new ApiError('invalid_state', 'This picture is being drawn already.')
      const why = this.blocked(visual)
      if (why) throw new ApiError('invalid_input', why)
      visual.state = 'queued'
      visual.problem = null
    })
    void this.run(id, [visualId], text)
    return reel
  }

  private async run(id: Id, visualIds: Id[], remark: string): Promise<void> {
    if (visualIds.length === 0) return
    let refused: string[] = []
    try {
      refused = await this.famous(id, visualIds, remark)
    } catch (error) {
      this.store.editIfKept(id, (doc) => {
        for (const visual of doc.visuals) if (visualIds.includes(visual.id)) this.failed(doc, visual, words(error))
      })
      return
    }
    await Promise.all(
      visualIds.map((visualId) =>
        this.drawing(async () => {
          if (!this.store.has(id)) return
          if (refused.includes(visualId)) throw new ApiError('refused', REFUSED_FAMOUS)
          await this.draw(id, visualId, remark)
        }).catch((error) => {
          this.core.log.warn('studio', `A picture of a video could not be made: ${words(error)}`)
          this.store.editIfKept(id, (doc) => {
            const visual = doc.visuals.find((v) => v.id === visualId)
            if (visual) this.failed(doc, visual, words(error))
          })
        })
      )
    )
  }

  /** A picture that was there before stays as it was, with the reason the new one did not come. */
  private failed(doc: ReelDoc, visual: ReelVisual, problem: string): void {
    visual.state = doc.own.pictures[visual.id] ? 'ready' : 'failed'
    visual.problem = problem
  }

  private async famous(id: Id, visualIds: Id[], remark: string): Promise<string[]> {
    const { doc } = this.store.get(id)
    const texts = doc.visuals.filter((v) => visualIds.includes(v.id)).map((v) => ({ key: v.id, text: [v.source === 'ai' ? `${v.name}: ${v.description}` : v.change, remark].filter(Boolean).join('. ') })).filter((item) => item.text !== '')
    if (texts.length === 0) return []
    return askWithRepair(this.core.engines.require(), { label: 'reel.people', title: 'Checking that nobody famous is drawn', subject: id, prompt: famousPrompt(texts), timeoutMs: 3 * 60_000 }, readFamous(texts.map((t) => t.key)), {})
  }

  private async draw(id: Id, visualId: Id, remark: string): Promise<void> {
    let doc: Reel | ReelDoc = this.store.get(id).doc
    const visual = doc.visuals.find((v) => v.id === visualId)
    if (!visual) return
    this.store.edit(id, (now) => {
      const mine = now.visuals.find((v) => v.id === visualId)
      if (mine) mine.state = 'drawing'
    })
    doc = this.store.get(id).doc
    const folder = await this.store.ensureFolder(id)
    const kept = (doc as ReelDoc).own.pictures[visualId]
    const own = visual.source === 'own' ? (this.core.services.media?.store.get(visual.mediaId ?? '') ?? null) : null
    if (visual.source === 'own' && !own) throw new ApiError('not_found', 'Your picture is not in the library any more. Choose another one.')
    const take = async (from: string, extension: string): Promise<void> => {
      const file = `visual-${newId()}${extension}`
      await copyFile(from, this.store.path(id, file))
      const mime = extension === '.jpg' ? 'image/jpeg' : extension === '.webp' ? 'image/webp' : 'image/png'
      const size = imageSize(await readFile(from), mime)
      if (!this.store.has(id)) return
      this.store.edit(id, (now) => {
        const mine = now.visuals.find((v) => v.id === visualId)
        if (!mine) return this.store.drop(id, file)
        this.store.drop(id, now.own.pictures[visualId])
        now.own.pictures[visualId] = file
        Object.assign(mine, { state: 'ready', picture: file, problem: null, approvedAt: null, width: size?.width ?? null, height: size?.height ?? null })
      })
    }
    // The owner's picture without a wish to change it is used as it is; the original stays where it was.
    if (own && visual.change.trim() === '' && remark === '') return take(own.path, EXTENSION[own.mime] ?? '.png')
    // A correction starts from the version before; the first redrawing of an own picture starts from that picture.
    const previous = remark !== '' && kept ? this.store.path(id, kept) : null
    const images = previous ? [{ path: previous, label: 'the version before' }] : own ? [{ path: own.path, label: "the owner's picture" }] : []
    const prompt = drawPrompt({ kind: visual.kind, description: visual.source === 'own' ? visual.change : visual.description, shape: doc.shape ?? '9:16', style: (doc as ReelDoc).own.style, from: previous ? 'previous' : own ? 'owner' : null, remark: remark || visual.change })
    await withMadeImage(this.core, { label: 'reel.picture', subject: id, prompt, folder, images }, async (file) => {
      const mime = /\.jpe?g$/i.test(file) ? '.jpg' : /\.webp$/i.test(file) ? '.webp' : '.png'
      await take(file, mime)
    })
  }

  /** The size of the finished frame, for a warning about what is cut off. */
  frame(doc: ReelDoc): { width: number; height: number } {
    return REEL_SIZE[doc.shape ?? '9:16']
  }
}
