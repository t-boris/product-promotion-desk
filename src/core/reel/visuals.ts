// The pictures of an AI video (REQ-013): which ones the script needs, drawing them, and the rules about real people. A picture of a real person goes to
// no AI service before the owner says that it is them or that the person agreed; a description of somebody famous is refused before anything is drawn.

import { copyFile, readFile } from 'node:fs/promises'
import { ApiError } from '../../shared/api'
import { REEL_SIZE, type ReelScene, type ReelVisual } from '../../shared/reel'
import type { Id, MediaItem } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { imageSize } from '../media/image-size'
import { createLimiter } from '../media/limiter'
import { withMadeImage } from '../media/make'
import { DESCRIPTION_MAX, drawPrompt, famousPrompt, readFamous, type DrawInput, type SceneDraft } from './prompts'
import { isSiteSource, settle } from './site-material'
import type { ReelDoc, ReelStore, StoredReel } from './store'
import { EXTENSION, choose, meaning, type VisualChange } from './visual-choices'
import { placeSiteVisuals, planVisuals, visualsPlanned } from './visuals-plan'

export { settle } from './site-material'
export { newVisual, scenesHash } from './visuals-plan'

export const REFUSED_FAMOUS = 'This describes a real, famous person or somebody else\'s character. Describe a person who does not exist.'
export const CLOSED = 'The application was closed before this was finished. Start it again.'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const inWork = (visual: ReelVisual): boolean => visual.state === 'drawing' || visual.state === 'queued'

/** The ending of the file the engine made. */
function madeExtension(file: string): string {
  if (/\.jpe?g$/i.test(file)) return '.jpg'
  return /\.webp$/i.test(file) ? '.webp' : '.png'
}

function mimeOf(extension: string): string {
  if (extension === '.jpg') return 'image/jpeg'
  return extension === '.webp' ? 'image/webp' : 'image/png'
}

/** The picture a drawing starts from, when there is one, and what it is to the AI. */
interface Start {
  from: DrawInput['from']
  images: { path: string; label: string }[]
}

/** A correction starts from the version before; the first redrawing of an own picture starts from that picture. */
function startOf(previous: string | null, own: MediaItem | null): Start {
  if (previous) return { from: 'previous', images: [{ path: previous, label: 'the version before' }] }
  if (own) return { from: 'owner', images: [{ path: own.path, label: "the owner's picture" }] }
  return { from: null, images: [] }
}

const pictureWish = (doc: ReelDoc, visual: ReelVisual, start: Start, remark: string): string =>
  drawPrompt({ kind: visual.kind, description: visual.source === 'own' ? visual.change : visual.description, shape: doc.shape ?? '9:16', style: doc.own.style, from: start.from, remark: remark || visual.change })

export class ReelVisuals {
  /** Two pictures are drawn at once: more only wait in the engine. */
  private readonly drawing = createLimiter(2, 100, () => new ApiError('invalid_state', 'Too many pictures are being drawn. Try again in a moment.'))

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore
  ) {}

  // ───────────── what the script needs ─────────────

  /** The site's own material for its scenes (visuals-plan.ts). Called when the scenes were just written, before they are kept. */
  siteVisuals(doc: ReelDoc, scenes: readonly ReelScene[], drafts: readonly SceneDraft[]): void {
    placeSiteVisuals(doc, scenes, drafts)
  }

  /** Whether the list of pictures still answers the script. */
  planned(doc: ReelDoc): boolean {
    return visualsPlanned(doc)
  }

  /** Asks the AI which pictures the accepted scenes need. */
  plan(reel: StoredReel): Promise<void> {
    return planVisuals(this.core, this.store, reel)
  }

  // ───────────── the owner's choices ─────────────

  private visual(doc: ReelDoc, visualId: unknown): ReelVisual {
    const visual = doc.visuals.find((v) => v.id === visualId && v.sceneIds.length > 0)
    if (!visual) throw new ApiError('not_found', 'That picture is not a part of the video any more.')
    return visual
  }

  update(id: Id, visualId: Id, args: VisualChange): StoredReel {
    return this.store.edit(id, (doc, reel) => {
      const visual = this.visual(doc, visualId)
      if (inWork(visual)) throw new ApiError('invalid_state', 'This picture is being drawn now. Wait until it is ready.')
      const before = meaning(visual)
      choose(this.core, reel, visual, args)
      settle(doc, visual)
      if (before === meaning(visual)) return
      visual.approvedAt = null
      // What was drawn answers the former words: it is drawn again, the old picture goes.
      if (!isSiteSource(visual.source) && visual.picture !== null) this.clear(reel.id, doc, visual)
      if (visual.state === 'failed') visual.state = 'empty'
      visual.problem = null
    })
  }

  private clear(id: Id, doc: ReelDoc, visual: ReelVisual): void {
    this.store.drop(id, doc.own.pictures[visual.id])
    delete doc.own.pictures[visual.id]
    visual.picture = null
    visual.width = null
    visual.height = null
    visual.state = 'empty'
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
      const missing = doc.visuals.filter((v) => v.sceneIds.length > 0 && !isSiteSource(v.source) && (v.state === 'empty' || v.state === 'failed'))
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
      if (isSiteSource(visual.source)) throw new ApiError('invalid_input', 'Material of the site is shown as it is and is not redrawn.')
      if (inWork(visual)) throw new ApiError('invalid_state', 'This picture is being drawn already.')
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
    const { doc } = this.store.get(id)
    const visual = doc.visuals.find((v) => v.id === visualId)
    if (!visual) return
    this.store.edit(id, (now) => {
      const mine = now.visuals.find((v) => v.id === visualId)
      if (mine) mine.state = 'drawing'
    })
    const folder = await this.store.ensureFolder(id)
    const own = visual.source === 'own' ? this.ownPicture(visual) : null
    // The owner's picture without a wish to change it is used as it is; the original stays where it was.
    if (own && visual.change.trim() === '' && remark === '') return this.put(id, visualId, own.path, EXTENSION[own.mime] ?? '.png')
    const kept = doc.own.pictures[visualId]
    const start = startOf(remark !== '' && kept ? this.store.path(id, kept) : null, own)
    const prompt = pictureWish(doc, visual, start, remark)
    await withMadeImage(this.core, { label: 'reel.picture', subject: id, prompt, folder, images: start.images }, (file) => this.put(id, visualId, file, madeExtension(file)))
  }

  private ownPicture(visual: ReelVisual): MediaItem {
    const own = this.core.services.media?.store.get(visual.mediaId ?? '')
    if (!own) throw new ApiError('not_found', 'Your picture is not in the library any more. Choose another one.')
    return own
  }

  /** Keeps a copy of the file as the picture of the visual, in the place of the one before. */
  private async put(id: Id, visualId: Id, from: string, extension: string): Promise<void> {
    const file = `visual-${newId()}${extension}`
    await copyFile(from, this.store.path(id, file))
    const size = imageSize(await readFile(from), mimeOf(extension))
    if (!this.store.has(id)) return
    this.store.edit(id, (now) => {
      const mine = now.visuals.find((v) => v.id === visualId)
      if (!mine) return this.store.drop(id, file)
      this.store.drop(id, now.own.pictures[visualId])
      now.own.pictures[visualId] = file
      Object.assign(mine, { state: 'ready', picture: file, problem: null, approvedAt: null, width: size?.width ?? null, height: size?.height ?? null })
    })
  }

  /** The size of the finished frame, for a warning about what is cut off. */
  frame(doc: ReelDoc): { width: number; height: number } {
    return REEL_SIZE[doc.shape ?? '9:16']
  }
}
