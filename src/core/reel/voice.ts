// The voice-over of an AI video: the words of every scene spoken by the voice service, which also decides how long each scene lasts.

import { rm, writeFile } from 'node:fs/promises'
import type { ReelScene } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { trimSpeech } from './assembly'
import { toolsOrRefuse, type ReelTools } from './clips'
import { ServiceError } from './google'
import type { ReelProgress } from './progress'
import { fitOf, isSpoken, refusedBy, sceneNumber, scenesOf, voiceHash, words } from './scenes'
import type { ReelServices } from './services'
import type { ReelDoc, ReelStore } from './store'

interface VoiceJob {
  id: Id
  tools: ReelTools
  signal: AbortSignal
}

export class ReelVoiceOver {
  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly services: ReelServices,
    private readonly progress: ReelProgress
  ) {}

  /**
   * Speaks every scene that is not spoken yet, one after another, and returns how long the scenes are then. Null when it failed: the reason is on the
   * screen and nothing else was paid for.
   */
  async speak(id: Id, signal: AbortSignal): Promise<number[] | null> {
    const tools = toolsOrRefuse(this.core)
    await this.store.ensureFolder(id)
    for (const scene of scenesOf(this.store.get(id).doc)) {
      const { doc } = this.store.get(id)
      if (isSpoken(doc, scene)) continue
      if (!(await this.speakScene({ id, tools, signal }, doc, scene))) return null
    }
    const { doc } = this.store.get(id)
    const fit = fitOf(doc)
    if (!fit) {
      this.failTooLong(id, doc)
      return null
    }
    this.store.edit(id, (now) => {
      if (now.making) now.making.voice = { state: 'ready', sceneId: null, problem: null }
    })
    return fit.seconds
  }

  /** False when it failed. */
  private async speakScene({ id, tools, signal }: VoiceJob, doc: ReelDoc, scene: ReelScene): Promise<boolean> {
    const hash = voiceHash(doc, scene)
    this.store.edit(id, (now) => {
      if (now.making) now.making.voice = { state: 'making', sceneId: scene.id, problem: null }
    })
    const raw = this.store.path(id, `spoken-${newId()}.wav`)
    try {
      await writeFile(raw, await this.services.google.speak(await this.services.key('voice'), scene.words, doc.voice ?? 'Sulafat'))
      const file = `voice-${newId()}.wav`
      const seconds = await trimSpeech(tools, raw, this.store.path(id, file), 1, signal)
      if (seconds < 0.2) throw new ServiceError('failed', 'The voice service returned silence.')
      this.services.noted('voice', null)
      this.store.edit(id, (now) => {
        this.store.drop(id, now.own.voices[scene.id]?.file)
        now.own.voices[scene.id] = { hash, file, seconds }
      })
      return true
    } catch (error) {
      if (error instanceof ServiceError) this.services.noted('voice', error)
      this.progress.fail(id, (now) => {
        if (now.making) now.making.voice = { state: refusedBy(error), sceneId: scene.id, problem: words(error) }
      })
      return false
    } finally {
      await rm(raw, { force: true })
    }
  }

  /** The words do not fit into the video: the scene whose words run over its time the most is named. */
  private failTooLong(id: Id, doc: ReelDoc): void {
    const over = (scene: ReelScene): number => (doc.own.voices[scene.id]?.seconds ?? 0) - scene.seconds
    const longest = [...scenesOf(doc)].sort((a, b) => over(b) - over(a))[0] as ReelScene
    this.progress.fail(id, (now) => {
      if (now.making) now.making.voice = { state: 'failed', sceneId: longest.id, problem: `The spoken words do not fit into the video. Shorten the words of scene ${sceneNumber(doc, longest.id)} and accept the script again.` }
    })
  }
}
