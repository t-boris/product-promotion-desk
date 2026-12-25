// The clips of the scenes, rendered on this computer in the video's own size: from what the video service returned, or from the screenshots and the
// recording of the site. Every made version of a scene is written down here.

import { ApiError } from '../../shared/api'
import { REEL_SIZE, type ReelScene, type ReelTake } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { movingClip, stillClip } from './assembly'
import { sceneNumber, siteOf } from './scenes'
import type { ReelDoc, ReelStore, SiteLook, StoredTake } from './store'

export type ReelTools = NonNullable<Core['reelTools']>

export function toolsOrRefuse(core: Core): ReelTools {
  const tools = core.reelTools
  if (!tools?.ffmpeg) throw new ApiError('unavailable', 'A video can be put together only on a Mac with Apple silicon.')
  return tools
}

/** What a version of a scene is rendered from. */
export interface MadeScene {
  raw: string | null
  rawSeconds: number
  seconds: number
  remark: string
  hash: string
  look: SiteLook | null
}

/** One clip to render: the scene, what it is made from, how long it lasts and the file it goes to. */
interface ClipOrder {
  doc: ReelDoc
  scene: ReelScene
  made: Pick<MadeScene, 'raw' | 'look'>
  seconds: number
  out: string
}

export class ReelClips {
  constructor(
    private readonly core: Core,
    private readonly store: ReelStore
  ) {}

  /** Renders the clip of a version in the video's own size and writes the version down. */
  async keepTake(id: Id, scene: ReelScene, made: MadeScene, signal: AbortSignal): Promise<Id> {
    const takeId = newId()
    const file = `take-${takeId}.mp4`
    const { doc } = this.store.get(id)
    await this.render(id, { doc, scene, made, seconds: made.seconds, out: this.store.path(id, file) }, signal)
    const site = scene.kind === 'animated' ? null : (made.look ?? siteOf(doc, scene.id))
    const take: ReelTake = { id: takeId, sceneId: scene.id, kind: scene.kind, seconds: made.seconds, createdAt: this.core.clock.now().toISOString(), remark: made.remark }
    this.store.edit(id, (now) => {
      now.takes.push(take)
      now.own.takes[takeId] = { file, raw: made.raw, rawSeconds: made.rawSeconds, hash: made.hash, look: made.look, shape: doc.shape ?? '9:16', shotStep: scene.kind === 'screenshot' ? (site?.shotStep ?? null) : null, fromRecording: scene.kind === 'recording' }
      delete now.own.orders[scene.id]
    })
    return takeId
  }

  /** A version made for another shape of the video is cut to the new one from what the service returned: nothing is paid for. */
  async reframe(id: Id, scene: ReelScene, take: StoredTake, signal: AbortSignal): Promise<void> {
    const file = `take-${newId()}.mp4`
    const { doc } = this.store.get(id)
    await this.render(id, { doc, scene, made: take, seconds: take.seconds, out: this.store.path(id, file) }, signal)
    this.store.edit(id, (now) => {
      const own = now.own.takes[take.id]
      if (!own) return
      this.store.drop(id, own.file)
      Object.assign(own, { file, shape: doc.shape ?? '9:16' })
    })
  }

  async render(id: Id, order: ClipOrder, signal: AbortSignal): Promise<void> {
    const tools = toolsOrRefuse(this.core)
    const { doc, scene, made } = order
    if (scene.kind === 'animated') {
      if (!made.raw) throw new ApiError('invalid_state', 'This scene was not made yet.')
      return movingClip(tools, { path: this.store.path(id, made.raw) }, { seconds: order.seconds, size: REEL_SIZE[doc.shape ?? '9:16'], out: order.out }, signal)
    }
    const visual = siteOf(doc, scene.id)
    const look = made.look ?? visual
    if (!visual || !look || visual.approvedAt === null) throw new ApiError('invalid_state', `The material of scene ${sceneNumber(doc, scene.id)} is not approved.`)
    return scene.kind === 'screenshot' ? this.renderScreenshot(tools, id, order, look, signal) : this.renderRecording(tools, id, order, look, signal)
  }

  private async renderScreenshot(tools: ReelTools, id: Id, { doc, seconds, out }: ClipOrder, look: SiteLook, signal: AbortSignal): Promise<void> {
    const shot = doc.visit?.steps.find((step) => step.n === look.shotStep)?.shot
    const file = doc.own.shots[String(look.shotStep)]
    if (!shot || !file) throw new ApiError('not_found', 'The screenshot of this scene is not kept any more.')
    return stillClip(tools, { path: this.store.path(id, file), width: shot.width, height: shot.height }, { move: look.move, focus: look.focus }, { seconds, size: REEL_SIZE[doc.shape ?? '9:16'], out }, signal)
  }

  private async renderRecording(tools: ReelTools, id: Id, { doc, seconds, out }: ClipOrder, look: SiteLook, signal: AbortSignal): Promise<void> {
    const recording = doc.visit?.recording
    if (!recording || recording.removed || !recording.approvedAt || !doc.own.recording) throw new ApiError('invalid_state', 'The recording is not approved or not kept any more.')
    // A fragment longer than the scene is cut at its end; a shorter one goes on in the recording, and at its very end the last picture is held.
    const from = Math.max(0, Math.min(look.from ?? 0, recording.seconds - 0.1))
    return movingClip(tools, { path: this.store.path(id, doc.own.recording), from }, { seconds, size: REEL_SIZE[doc.shape ?? '9:16'], out }, signal)
  }
}
