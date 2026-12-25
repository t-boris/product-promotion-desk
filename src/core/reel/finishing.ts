// The finished file of an AI video, put together on this computer from the made scenes and the spoken words. Costs nothing and can be repeated.

import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { REEL_SIZE, type ReelScene } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { assemble, trimSpeech, type AssemblyScene } from './assembly'
import { toolsOrRefuse, type ReelClips, type ReelTools } from './clips'
import type { ReelProgress } from './progress'
import { assembledFrom, fitOf, isSpoken, sceneHash, scenesOf, storedTake, words } from './scenes'
import type { ReelDoc, ReelStore, StoredTake } from './store'

/** Two lengths closer than this, about a frame, are the same. */
const SAME_SECONDS = 0.04

/** One putting together of a video. */
interface FinishJob {
  id: Id
  tools: ReelTools
  signal: AbortSignal
  /** The video as it was read last: it is read again after a scene was made or cut to another shape. */
  doc: ReelDoc
  tempo: number
  /** Files needed only until the video is finished. */
  spare: string[]
}

const fileName = (title: string): string => `${(title || 'video').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'video'}.mp4`

export class ReelFinishing {
  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly progress: ReelProgress,
    private readonly clips: ReelClips
  ) {}

  /** The scenes of the site, every clip at its final length, and the finished file. */
  async finish(id: Id, signal: AbortSignal): Promise<void> {
    const tools = toolsOrRefuse(this.core)
    const folder = await this.store.ensureFolder(id)
    const work = join(folder, `work-${newId()}`)
    const spare: string[] = []
    try {
      const { doc } = this.store.get(id)
      const scenes = scenesOf(doc)
      const fit = fitOf(doc)
      if (!fit || scenes.some((scene) => !isSpoken(doc, scene))) throw new ApiError('invalid_state', 'The voice-over is not made for this script yet.')
      const size = REEL_SIZE[doc.shape ?? '9:16']
      this.store.edit(id, (now) => {
        if (now.making) now.making.assembly = { state: 'making', problem: null }
      })
      const job: FinishJob = { id, tools, signal, doc, tempo: fit.tempo, spare }
      const parts: AssemblyScene[] = []
      for (const [i, scene] of scenes.entries()) parts.push(await this.part(job, scene, fit.seconds[i] ?? scene.seconds, i + 1))
      const out = `finished-${newId()}.mp4`
      spare.push(out)
      const made = await assemble(tools, parts, { size, work, out: this.store.path(id, out) }, signal)
      await this.keepVideo(id, out, { seconds: made.seconds, ...size }, scenes.every((scene) => scene.kind !== 'animated'))
    } catch (error) {
      this.progress.fail(id, (now) => {
        if (now.making) now.making.assembly = { state: 'failed', problem: words(error) }
      })
    } finally {
      if (this.store.has(id)) this.store.drop(id, ...spare)
      await rm(work, { recursive: true, force: true })
    }
  }

  /** One scene ready to be put into the video: its clip at its final length and its spoken words. */
  private async part(job: FinishJob, scene: ReelScene, seconds: number, number: number): Promise<AssemblyScene> {
    const take = scene.kind === 'animated' ? await this.animatedTake(job, scene) : await this.siteTake(job, scene, seconds)
    if (!take) throw new ApiError('invalid_state', `Scene ${number} was not made yet.`)
    this.progress.piece(job.id, scene.id, 'ready')
    const clip = await this.clipOf(job, scene, take, seconds)
    const voice = await this.spoken(job, scene)
    return { clip, seconds, words: scene.words, voice: voice.path, voiceSeconds: voice.seconds }
  }

  /** The version of an animated scene in the shape the video has now; null when it was not made. */
  private async animatedTake(job: FinishJob, scene: ReelScene): Promise<StoredTake | null> {
    const take = storedTake(job.doc, job.doc.current[scene.id])
    if (!take || take.shape === undefined || take.shape === (job.doc.shape ?? '9:16')) return take
    await this.clips.reframe(job.id, scene, take, job.signal)
    job.doc = this.store.get(job.id).doc
    return storedTake(job.doc, take.id) as StoredTake
  }

  /** The version of a scene of the site, made anew when its material, its look or its length changed. */
  private async siteTake(job: FinishJob, scene: ReelScene, seconds: number): Promise<StoredTake | null> {
    const { id, signal } = job
    const hash = sceneHash(job.doc, scene)
    const take = storedTake(job.doc, job.doc.current[scene.id])
    const stale = !take || take.hash !== hash || Math.abs(take.seconds - seconds) > SAME_SECONDS
    if (!stale) return take
    this.progress.piece(id, scene.id, 'making')
    let takeId: Id
    try {
      takeId = await this.clips.keepTake(id, scene, { raw: null, rawSeconds: 0, seconds, remark: '', hash, look: null }, signal)
    } catch (error) {
      this.progress.piece(id, scene.id, 'failed', words(error))
      throw error
    }
    this.store.edit(id, (now) => {
      now.current[scene.id] = takeId
    })
    job.doc = this.store.get(id).doc
    return storedTake(job.doc, takeId)
  }

  /** The clip of a version. One made for another length of the scene is cut anew from what the service returned. */
  private async clipOf(job: FinishJob, scene: ReelScene, take: StoredTake, seconds: number): Promise<string> {
    const { id, doc, signal } = job
    const kept = this.store.path(id, take.file)
    if (!(Math.abs(take.seconds - seconds) > SAME_SECONDS)) return kept
    const name = `cut-${newId()}.mp4`
    job.spare.push(name)
    const out = this.store.path(id, name)
    await this.clips.render(id, { doc, scene, made: take, seconds, out }, signal)
    return out
  }

  /** The spoken words of a scene, hastened when the whole would not fit otherwise. */
  private async spoken(job: FinishJob, scene: ReelScene): Promise<{ path: string; seconds: number }> {
    const { id, tools, tempo, signal } = job
    const voice = job.doc.own.voices[scene.id]
    if (!voice) throw new ApiError('invalid_state', 'The voice-over is not made yet.')
    const kept = this.store.path(id, voice.file)
    if (!(tempo > 1.001)) return { path: kept, seconds: voice.seconds }
    const name = `fast-${newId()}.wav`
    job.spare.push(name)
    const path = this.store.path(id, name)
    return { path, seconds: await trimSpeech(tools, kept, path, tempo, signal) }
  }

  /** Puts the finished file into the product's library and says that the video is done. */
  private async keepVideo(id: Id, file: string, made: { seconds: number; width: number; height: number }, siteOnly: boolean): Promise<void> {
    const media = this.core.services.media
    if (!media) throw new ApiError('unavailable', 'The library is not available.')
    const reel = this.store.get(id)
    const item = await media.addFile(this.store.path(id, file), { productId: reel.productId, name: fileName(reel.doc.title), origin: 'generated', description: reel.doc.brief.slice(0, 300) })
    this.store.edit(id, (now) => {
      now.video = { mediaId: item.id, name: item.name, ...made, createdAt: this.core.clock.now().toISOString(), siteOnly }
      now.own.assembled = assembledFrom(now)
      now.stage = 'video'
      if (now.making) {
        now.making.assembly = { state: 'ready', problem: null }
        now.making.state = 'done'
      }
    })
    this.core.log.info('studio', `An AI video was made: ${item.name}.`)
  }
}
