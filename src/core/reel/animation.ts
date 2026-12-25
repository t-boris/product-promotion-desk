// The animated scenes of an AI video, made by the video service for money. A scene ordered there is written down before anything is waited for, so it
// is collected after a restart and never ordered twice. Nobody famous is ever sent.

import { writeFile } from 'node:fs/promises'
import { ApiError } from '../../shared/api'
import { SCENE_MAX_SECONDS, type ReelScene } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { probe } from './assembly'
import { toolsOrRefuse, type ReelClips } from './clips'
import { ServiceError, serviceShape } from './google'
import type { ReelProgress } from './progress'
import { directionsPrompt, famousPrompt, readDirections, readFamous, videoPrompt, type DirectedScene } from './prompts'
import { ordered, orderedSeconds, picturesOf, refusedBy, sceneHash, sceneNumber, scenesOf, storedTake, usable, words } from './scenes'
import { GOOGLE, type ReelServices } from './services'
import type { ReelDoc, ReelStore, VideoOrder } from './store'
import { REFUSED_FAMOUS } from './visuals'

interface TimedScene {
  scene: ReelScene
  seconds: number
}

/** A scene as it goes to the video service: its length, the owner's correction ('' when there is none) and its English direction. */
interface SceneRequest extends TimedScene {
  remark: string
  direction: string | null
}

/** One making of the animated scenes, shared by the two workers. */
interface Round {
  id: Id
  doc: ReelDoc
  signal: AbortSignal
  failed: boolean
  /** A key or an account that does not work fails every scene the same way: the rest is not even tried. */
  hopeless: string | null
}

const mimeOf = (file: string): string => (file.endsWith('.jpg') ? 'image/jpeg' : file.endsWith('.webp') ? 'image/webp' : 'image/png')

function directed(doc: ReelDoc, scene: ReelScene, remark: string): DirectedScene {
  return { n: sceneNumber(doc, scene.id), shown: scene.shown, happens: scene.happens, remark, pictures: picturesOf(doc, scene.id).map((v) => ({ name: v.name, kind: v.kind })) }
}

export class ReelAnimation {
  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly services: ReelServices,
    private readonly progress: ReelProgress,
    private readonly clips: ReelClips
  ) {}

  /**
   * The animated scenes, two at a time. A scene that fails does not stop the others: what is paid for is always collected.
   * `priced`: the scenes whose price the owner saw and confirmed. No other scene is ordered.
   */
  async animate(id: Id, seconds: readonly number[], priced: ReadonlySet<Id>, signal: AbortSignal): Promise<boolean> {
    const { doc } = this.store.get(id)
    const round: Round = { id, doc, signal, failed: false, hopeless: null }
    const queue = scenesOf(doc).map((scene, i) => ({ scene, seconds: seconds[i] ?? scene.seconds })).filter((item) => item.scene.kind === 'animated')
    const wanted = queue.filter((item) => this.isWanted(round, item, priced))
    const toOrder = wanted.filter((item) => !ordered(doc, item.scene, ''))
    let refused: string[]
    try {
      refused = await this.famous(id, toOrder.map((item) => directed(doc, item.scene, '')))
    } catch (error) {
      for (const item of wanted) this.progress.piece(id, item.scene.id, 'failed', words(error))
      this.progress.fail(id)
      return false
    }
    const missing = wanted.filter((item) => this.isAllowed(round, item, refused))
    const directions = await this.directions(id, missing.filter((item) => toOrder.includes(item)).map((item) => directed(doc, item.scene, '')))
    await Promise.all([this.work(round, missing, directions), this.work(round, missing, directions)])
    if (round.failed) this.progress.fail(id)
    return !round.failed
  }

  /** One scene made again with the owner's correction, as a new version. Returns the version's id. */
  async again(id: Id, doc: ReelDoc, scene: ReelScene, remark: string, signal: AbortSignal): Promise<Id> {
    const asked = directed(doc, scene, remark)
    if (!ordered(doc, scene, remark) && (await this.famous(id, [asked])).length > 0) throw new ApiError('refused', REFUSED_FAMOUS)
    const directions = await this.directions(id, [asked])
    const seconds = storedTake(doc, doc.current[scene.id])?.seconds ?? scene.seconds
    return this.make(id, { scene, seconds, remark, direction: directions.get(asked.n) ?? null }, signal)
  }

  /** Whether the scene is still to be ordered or collected; one that may not be ordered fails here. */
  private isWanted(round: Round, item: TimedScene, priced: ReadonlySet<Id>): boolean {
    if (usable(round.doc, item.scene, item.seconds)) {
      this.progress.piece(round.id, item.scene.id, 'ready')
      return false
    }
    if (priced.has(item.scene.id) || ordered(round.doc, item.scene, '')) return true
    // The new words turned out longer than the scene that is kept: it is made anew only after its price was shown.
    round.failed = true
    this.progress.piece(round.id, item.scene.id, 'failed', 'The new words last longer than this scene. Make the video again: you will see the price of a longer scene first.')
    return false
  }

  private isAllowed(round: Round, item: TimedScene, refused: readonly string[]): boolean {
    if (!refused.includes(String(sceneNumber(round.doc, item.scene.id)))) return true
    round.failed = true
    this.progress.piece(round.id, item.scene.id, 'refused', REFUSED_FAMOUS)
    return false
  }

  /** Takes the scenes from the queue one after another until it is empty. */
  private async work(round: Round, queue: TimedScene[], directions: ReadonlyMap<number, string>): Promise<void> {
    for (let item = queue.shift(); item; item = queue.shift()) {
      if (round.hopeless !== null) {
        this.progress.piece(round.id, item.scene.id, 'failed', round.hopeless)
        continue
      }
      await this.makeCurrent(round, { ...item, remark: '', direction: directions.get(sceneNumber(round.doc, item.scene.id)) ?? null })
    }
  }

  /** Makes a scene and puts the new version into the video. */
  private async makeCurrent(round: Round, request: SceneRequest): Promise<void> {
    const { id } = round
    const sceneId = request.scene.id
    this.progress.piece(id, sceneId, 'making')
    try {
      const take = await this.make(id, request, round.signal)
      this.store.edit(id, (now) => {
        now.current[sceneId] = take
      })
      this.progress.piece(id, sceneId, 'ready')
    } catch (error) {
      round.failed = true
      if (error instanceof ServiceError && (error.kind === 'key' || error.kind === 'money')) round.hopeless = error.message
      this.progress.piece(id, sceneId, refusedBy(error), words(error))
    }
  }

  /** The numbers of the scenes that ask for somebody famous: they are not sent to the video service. */
  private async famous(id: Id, scenes: readonly DirectedScene[]): Promise<string[]> {
    if (scenes.length === 0) return []
    const texts = scenes.map((scene) => ({ key: String(scene.n), text: [scene.remark, scene.shown, scene.happens].filter(Boolean).join('. ') }))
    return askWithRepair(this.core.engines.require(), { label: 'reel.people', title: 'Checking that nobody famous is shown', subject: id, prompt: famousPrompt(texts), timeoutMs: 3 * 60_000 }, readFamous(texts.map((t) => t.key)), {})
  }

  /** The scenes in English for the service. Without them the owner's own words go: the service reads other languages too, only less exactly. */
  private async directions(id: Id, scenes: readonly DirectedScene[]): Promise<Map<number, string>> {
    if (scenes.length === 0) return new Map()
    try {
      return await askWithRepair(this.core.engines.require(), { label: 'reel.directions', title: 'Preparing the scenes for the video service', subject: id, prompt: directionsPrompt(scenes), timeoutMs: 3 * 60_000 }, readDirections(scenes.map((s) => s.n)), {})
    } catch (error) {
      this.core.log.warn('studio', `The scenes go to the video service in the owner's words: ${words(error)}`)
      return new Map()
    }
  }

  /** Orders one scene, or collects the one that was ordered, and keeps it as a new version. Returns the version's id. */
  private async make(id: Id, request: SceneRequest, signal: AbortSignal): Promise<Id> {
    const { scene, remark } = request
    const { doc } = this.store.get(id)
    const hash = sceneHash(doc, scene)
    const key = await this.services.key('video')
    try {
      const waiting = ordered(doc, scene, remark) ? doc.own.orders[scene.id] : undefined
      const order = waiting ?? (await this.order(id, doc, request, key))
      const bytes = await this.services.google.collectVideo(key, order.id, signal)
      this.services.noted('video', null)
      const raw = `raw-${newId()}.mp4`
      await writeFile(this.store.path(id, raw), bytes)
      const made = await probe(toolsOrRefuse(this.core), this.store.path(id, raw))
      if (made.seconds < 1 || made.width === 0) throw new ServiceError('failed', 'The video service returned a file that cannot be played.')
      return await this.clips.keepTake(id, scene, { raw, rawSeconds: made.seconds, seconds: Math.min(request.seconds, SCENE_MAX_SECONDS), remark, hash, look: null }, signal)
    } catch (error) {
      if (error instanceof ServiceError) this.noteRefusal(id, scene.id, error)
      throw error
    }
  }

  /** Orders the scene at the service and writes the order down at once: from here on it is paid for. */
  private async order(id: Id, doc: ReelDoc, { scene, seconds, remark, direction }: SceneRequest, key: string): Promise<VideoOrder> {
    const long = orderedSeconds(seconds)
    const pictures = this.approvedPictures(id, doc, scene)
    const started = await this.services.google.startVideo(key, { prompt: videoPrompt(directed(doc, scene, remark), direction, doc.shape ?? '9:16', doc.own.style), pictures, seconds: long, shape: serviceShape(doc.shape ?? '9:16') })
    const order: VideoOrder = { id: started, service: GOOGLE, hash: sceneHash(doc, scene), seconds: long, remark }
    this.store.edit(id, (now) => {
      now.own.orders[scene.id] = order
    })
    return order
  }

  private approvedPictures(id: Id, doc: ReelDoc, scene: ReelScene): { path: string; mime: string }[] {
    const pictures = picturesOf(doc, scene.id).map((visual) => {
      const file = doc.own.pictures[visual.id]
      if (!file || visual.approvedAt === null) throw new ApiError('invalid_state', `${visual.name} is not approved.`)
      return { path: this.store.path(id, file), mime: mimeOf(file) }
    })
    if (pictures.length === 0) throw new ApiError('invalid_state', 'This scene has no approved picture.')
    return pictures
  }

  private noteRefusal(id: Id, sceneId: Id, error: ServiceError): void {
    this.services.noted('video', error)
    // An order the service gave up is over; one that only did not answer is asked for again next time, without paying again.
    if (error.kind !== 'no_answer' && error.kind !== 'limit') this.store.editIfKept(id, (now) => void delete now.own.orders[sceneId])
  }
}
