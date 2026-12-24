// Making the video (REQ-014, REQ-015, REQ-018, REQ-020). In this order, so that a failure costs as little as possible: the voice (cents), which also
// decides how long each scene lasts; the animated scenes at the video service (dollars); the scenes of the site and the finished file on this computer
// (nothing). What is made is kept with a mark of what it was made from, and is used again as long as that is unchanged. A scene ordered at the service
// is written down before anything is waited for, so it is collected after a restart and never ordered twice. Nothing is ever ordered again by itself.

import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { ANIMATED_MIN_SECONDS, REEL_MAX_SECONDS, REEL_SIZE, SCENE_MAX_SECONDS, wordsSeconds, type ReelEstimate, type ReelScene, type ReelScope, type ReelTake, type ReelVisual } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { SPEECH_TAIL, assemble, movingClip, probe, stillClip, timing, trimSpeech } from './assembly'
import { ServiceError, VIDEO_MAX_PICTURES, VIDEO_USD_PER_SECOND, VOICE_USD_PER_SECOND, serviceShape } from './google'
import { directionsPrompt, famousPrompt, readDirections, readFamous, videoPrompt, type DirectedScene } from './prompts'
import { GOOGLE, type ReelServices } from './services'
import { approvalHash, busy, hashOf, type ReelDoc, type ReelStore, type SiteLook, type StoredReel, type StoredTake } from './store'
import { CLOSED, REFUSED_FAMOUS } from './visuals'

const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
const refusedBy = (error: unknown): 'failed' | 'refused' => (error instanceof ServiceError && error.kind === 'refused' ? 'refused' : 'failed')

export const voiceHash = (doc: Pick<ReelDoc, 'voice' | 'language'>, scene: Pick<ReelScene, 'words'>): string => hashOf([scene.words, doc.voice, doc.language, GOOGLE])

const visualsOf = (doc: ReelDoc, sceneId: Id): ReelVisual[] => doc.visuals.filter((visual) => visual.sceneIds.includes(sceneId))
/** The pictures of an animated scene, the people first: the service takes a limited number. */
const picturesOf = (doc: ReelDoc, sceneId: Id): ReelVisual[] => {
  const order = { character: 0, background: 1, object: 2, site: 3 }
  return visualsOf(doc, sceneId).filter((v) => v.source === 'ai' || v.source === 'own').sort((a, b) => order[a.kind] - order[b.kind]).slice(0, VIDEO_MAX_PICTURES)
}
const siteOf = (doc: ReelDoc, sceneId: Id): ReelVisual | null => visualsOf(doc, sceneId).find((v) => v.source === 'screenshot' || v.source === 'recording') ?? null

/** What a scene is made from. Its length is not a part of it: a made scene that is long enough is cut, not ordered again. */
export function sceneHash(doc: ReelDoc, scene: ReelScene): string {
  if (scene.kind === 'animated') return hashOf(['animated', scene.shown, scene.happens, picturesOf(doc, scene.id).map((v) => v.picture), serviceShape(doc.shape ?? '9:16'), doc.own.style])
  const site = siteOf(doc, scene.id)
  return hashOf([scene.kind, site?.picture, site?.shotStep, site?.move, site?.focus, site?.from, site?.to, doc.shape])
}

const storedTake = (doc: ReelDoc, takeId: Id | undefined): StoredTake | null => {
  const take = doc.takes.find((t) => t.id === takeId)
  const own = take ? doc.own.takes[take.id] : undefined
  return take && own ? { ...take, ...own } : null
}

/** How long each scene will be, from the words already spoken or, before that, from their number of letters. */
const lengthOf = (doc: ReelDoc, scene: ReelScene): number => {
  const voice = doc.own.voices[scene.id]
  const spoken = voice && voice.hash === voiceHash(doc, scene) ? voice.seconds : wordsSeconds(scene.words)
  return Math.max(scene.seconds, spoken + SPEECH_TAIL)
}

const orderedSeconds = (seconds: number): number => Math.min(SCENE_MAX_SECONDS, Math.max(ANIMATED_MIN_SECONDS, Math.ceil(seconds - 0.05)))

/** The version of an animated scene that can be used as it is: made from the same script and pictures, and long enough (a moment short is held). */
function usable(doc: ReelDoc, scene: ReelScene, seconds: number): StoredTake | null {
  const take = storedTake(doc, doc.current[scene.id])
  return take && take.raw && take.hash === sceneHash(doc, scene) && take.rawSeconds >= seconds - 0.6 ? take : null
}

/** A scene that was ordered and paid for, and is still to be collected. */
const ordered = (doc: ReelDoc, scene: ReelScene, remark: string): boolean => doc.own.orders[scene.id]?.hash === sceneHash(doc, scene) && doc.own.orders[scene.id]?.remark === remark

export class ReelMaker {
  /** The videos being made now in this run of the application. */
  private readonly running = new Map<Id, AbortController>()
  private readonly runs = new Set<Promise<void>>()

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly services: ReelServices
  ) {}

  // ───────────── what it will cost ─────────────

  private approved(doc: ReelDoc): void {
    const scenes = doc.script?.scenes ?? []
    if (!doc.script?.acceptedAt || scenes.length === 0) throw new ApiError('invalid_state', 'Accept the script first.')
    if (!doc.own.approval || doc.own.approval.hash !== approvalHash(doc)) throw new ApiError('invalid_state', 'Approve the script and the visuals first: something changed since, or they were not approved yet.')
  }

  private number(doc: ReelDoc, sceneId: Id): number {
    return (doc.script?.scenes ?? []).findIndex((scene) => scene.id === sceneId) + 1
  }

  estimate(id: Id, scope: ReelScope): ReelEstimate {
    const { doc } = this.store.get(id)
    this.approved(doc)
    const scenes = doc.script?.scenes ?? []
    const one = scope.kind === 'scene' ? scenes.find((scene) => scene.id === scope.sceneId) : null
    if (scope.kind === 'scene' && (!one || one.kind !== 'animated')) throw new ApiError('invalid_input', 'Only an animated scene is made again by the video service.')
    const animated = scenes.filter((scene) => scene.kind === 'animated')
    // What was ordered and not collected is paid for already; a scene made again is always a new order.
    const wanted = one ? [one] : animated.filter((scene) => !usable(doc, scene, lengthOf(doc, scene)) && !ordered(doc, scene, ''))
    const seconds = wanted.reduce((sum, scene) => sum + orderedSeconds(lengthOf(doc, scene)), 0)
    const silent = one ? [] : scenes.filter((scene) => doc.own.voices[scene.id]?.hash !== voiceHash(doc, scene))
    const people = [...new Set(wanted.flatMap((scene) => picturesOf(doc, scene.id)).filter((v) => v.source === 'own' && v.person === 'yes').map((v) => v.name))]
    const numbers = (list: readonly ReelScene[]): number[] => list.map((scene) => this.number(doc, scene.id))
    const needsVideo = wanted.length > 0 ? this.services.missing('video') : null
    // The voice is a part of every video: without its key nothing is made and nothing is paid for, even when the words are spoken already.
    const needsVoice = this.services.missing('voice')
    const body: Omit<ReelEstimate, 'key'> = {
      video: wanted.length > 0 ? { service: this.services.label('video'), usd: Math.round(seconds * VIDEO_USD_PER_SECOND * 100) / 100, seconds, sceneNumbers: numbers(wanted), pictures: new Set(wanted.flatMap((scene) => picturesOf(doc, scene.id)).map((v) => v.id)).size, people } : null,
      voice: silent.length > 0 ? { service: this.services.label('voice'), usd: Math.max(0.01, Math.ceil(silent.reduce((sum, scene) => sum + wordsSeconds(scene.words), 0) * VOICE_USD_PER_SECOND * 100) / 100), sceneNumbers: numbers(silent) } : null,
      localSceneNumbers: numbers(one ? [] : scenes.filter((scene) => scene.kind !== 'animated')),
      keptSceneNumbers: numbers(scenes.filter((scene) => scene.kind === 'animated' && !wanted.includes(scene))),
      missing: needsVoice === 'service' ? 'voice_service' : needsVoice === 'key' ? 'voice_key' : needsVideo === 'service' ? 'video_service' : needsVideo === 'key' ? 'video_key' : null
    }
    return { key: hashOf([doc.own.approval?.hash, scope, body]), ...body }
  }

  // ───────────── starting ─────────────

  private toolsOrRefuse(): NonNullable<Core['reelTools']> {
    const tools = this.core.reelTools
    if (!tools?.ffmpeg) throw new ApiError('unavailable', 'A video can be put together only on a Mac with Apple silicon.')
    return tools
  }

  private free(id: Id): void {
    if (busy(this.store.get(id).doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
  }

  private launch(id: Id, work: (signal: AbortSignal) => Promise<void>): void {
    const stop = new AbortController()
    this.running.set(id, stop)
    const run = work(stop.signal)
      .catch((error) => {
        this.core.log.error('studio', `Making a video failed: ${words(error)}`)
        this.store.editIfKept(id, (doc) => {
          if (doc.making?.state === 'running') {
            doc.making.state = 'failed'
            if (doc.making.assembly.state !== 'ready') doc.making.assembly = { state: 'failed', problem: words(error) }
          }
          if (doc.redo?.state === 'making') Object.assign(doc.redo, { state: 'failed', problem: words(error) })
        })
      })
      .finally(() => {
        if (this.running.get(id) === stop) this.running.delete(id)
        this.runs.delete(run)
      })
    this.runs.add(run)
  }

  /** Makes what the owner was shown and confirmed. */
  make(id: Id, scope: ReelScope, key: string): StoredReel {
    this.free(id)
    this.toolsOrRefuse()
    const estimate = this.estimate(id, scope)
    if (estimate.key !== key) throw new ApiError('estimate_changed', 'Something changed since the price was shown. Look at it again before you confirm.')
    if (estimate.missing) throw new ApiError('no_key', estimate.missing.startsWith('voice') ? 'Choose the voice service in Settings and add its key: every video has a voice-over.' : 'Choose the video service in Settings and add its key: some scenes are animated by it.')
    if (scope.kind === 'scene') {
      const remark = String(scope.remark ?? '').trim().slice(0, 500)
      const reel = this.store.edit(id, (doc) => {
        const previous = doc.current[scope.sceneId]
        if (!previous) throw new ApiError('invalid_state', 'This scene was not made yet.')
        doc.redo = { sceneId: scope.sceneId, state: 'making', previousTakeId: previous, newTakeId: null, problem: null }
      })
      this.launch(id, (signal) => this.redoPaid(id, scope.sceneId, remark, signal))
      return reel
    }
    const reel = this.store.edit(id, (doc) => {
      const scenes = doc.script?.scenes ?? []
      doc.redo = null
      doc.stage = 'video'
      doc.making = {
        state: 'running',
        voice: { state: 'waiting', sceneId: null, problem: null },
        scenes: scenes.map((scene) => ({ sceneId: scene.id, paid: scene.kind === 'animated', state: 'waiting' as const, problem: null })),
        assembly: { state: 'waiting', problem: null }
      }
    })
    const priced = new Set((reel.doc.script?.scenes ?? []).filter((_, i) => estimate.video?.sceneNumbers.includes(i + 1)).map((scene) => scene.id))
    this.launch(id, (signal) => this.whole(id, priced, signal))
    return reel
  }

  // ───────────── the steps ─────────────

  /** `priced`: the scenes whose price the owner saw and confirmed. No other scene is ordered. */
  private async whole(id: Id, priced: ReadonlySet<Id>, signal: AbortSignal): Promise<void> {
    const seconds = await this.voice(id, signal)
    if (!seconds) return
    if (!(await this.animate(id, seconds, priced, signal))) return
    await this.finish(id, signal)
  }

  /** Speaks every scene that is not spoken yet, one after another. Null when it failed: the reason is on the screen and nothing else was paid for. */
  private async voice(id: Id, signal: AbortSignal): Promise<number[] | null> {
    const tools = this.toolsOrRefuse()
    await this.store.ensureFolder(id)
    for (const scene of this.store.get(id).doc.script?.scenes ?? []) {
      const { doc } = this.store.get(id)
      const hash = voiceHash(doc, scene)
      if (doc.own.voices[scene.id]?.hash === hash) continue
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
      } catch (error) {
        if (error instanceof ServiceError) this.services.noted('voice', error)
        this.fail(id, (now) => {
          if (now.making) now.making.voice = { state: refusedBy(error), sceneId: scene.id, problem: words(error) }
        })
        return null
      } finally {
        await rm(raw, { force: true })
      }
    }
    const { doc } = this.store.get(id)
    const fit = this.fit(doc)
    if (!fit) {
      const scenes = doc.script?.scenes ?? []
      const longest = [...scenes].sort((a, b) => (doc.own.voices[b.id]?.seconds ?? 0) - b.seconds - ((doc.own.voices[a.id]?.seconds ?? 0) - a.seconds))[0] as ReelScene
      this.fail(id, (now) => {
        if (now.making) now.making.voice = { state: 'failed', sceneId: longest.id, problem: `The spoken words do not fit into the video. Shorten the words of scene ${this.number(doc, longest.id)} and accept the script again.` }
      })
      return null
    }
    this.store.edit(id, (now) => {
      if (now.making) now.making.voice = { state: 'ready', sceneId: null, problem: null }
    })
    return fit.seconds
  }

  /** How long the scenes are now that the words are spoken; null when they cannot fit. */
  private fit(doc: ReelDoc): { seconds: number[]; tempo: number } | null {
    const scenes = doc.script?.scenes ?? []
    const fit = timing(scenes.map((scene) => scene.seconds), scenes.map((scene) => doc.own.voices[scene.id]?.seconds ?? 0), REEL_MAX_SECONDS)
    return fit && fit.seconds.every((seconds, i) => scenes[i]?.kind !== 'animated' || seconds <= SCENE_MAX_SECONDS + 0.5) ? fit : null
  }

  private fail(id: Id, change: (doc: ReelDoc) => void): void {
    this.store.editIfKept(id, (doc) => {
      change(doc)
      if (doc.making) doc.making.state = 'failed'
    })
  }

  private piece(id: Id, sceneId: Id, state: 'making' | 'ready' | 'failed' | 'refused', problem: string | null = null): void {
    this.store.editIfKept(id, (doc) => {
      const piece = doc.making?.scenes.find((p) => p.sceneId === sceneId)
      if (piece) Object.assign(piece, { state, problem })
    })
  }

  /** The animated scenes, two at a time. A scene that fails does not stop the others: what is paid for is always collected. */
  private async animate(id: Id, seconds: readonly number[], priced: ReadonlySet<Id>, signal: AbortSignal): Promise<boolean> {
    const { doc } = this.store.get(id)
    const scenes = doc.script?.scenes ?? []
    const queue = scenes.map((scene, i) => ({ scene, seconds: seconds[i] ?? scene.seconds })).filter((item) => item.scene.kind === 'animated')
    let failed = false
    const wanted = queue.filter((item) => {
      if (usable(doc, item.scene, item.seconds)) {
        this.piece(id, item.scene.id, 'ready')
        return false
      }
      if (priced.has(item.scene.id) || ordered(doc, item.scene, '')) return true
      // The new words turned out longer than the scene that is kept: it is made anew only after its price was shown.
      failed = true
      this.piece(id, item.scene.id, 'failed', 'The new words last longer than this scene. Make the video again: you will see the price of a longer scene first.')
      return false
    })
    const toOrder = wanted.filter((item) => !ordered(doc, item.scene, ''))
    let refused: string[]
    try {
      refused = await this.famous(id, toOrder.map((item) => this.directed(doc, item.scene, '')))
    } catch (error) {
      for (const item of wanted) this.piece(id, item.scene.id, 'failed', words(error))
      this.fail(id, () => undefined)
      return false
    }
    const missing = wanted.filter((item) => {
      if (!refused.includes(String(this.number(doc, item.scene.id)))) return true
      failed = true
      this.piece(id, item.scene.id, 'refused', REFUSED_FAMOUS)
      return false
    })
    const directions = await this.directions(doc, missing.filter((item) => toOrder.includes(item)).map((item) => this.directed(doc, item.scene, '')), id)
    // A key or an account that does not work fails every scene the same way: the rest is not even tried.
    let hopeless: string | null = null
    const work = async (): Promise<void> => {
      for (let item = missing.shift(); item; item = missing.shift()) {
        const { scene } = item
        if (hopeless !== null) {
          this.piece(id, scene.id, 'failed', hopeless)
          continue
        }
        this.piece(id, scene.id, 'making')
        try {
          const take = await this.order(id, scene, item.seconds, '', directions.get(this.number(doc, scene.id)) ?? null, signal)
          this.store.edit(id, (now) => {
            now.current[scene.id] = take
          })
          this.piece(id, scene.id, 'ready')
        } catch (error) {
          failed = true
          if (error instanceof ServiceError && (error.kind === 'key' || error.kind === 'money')) hopeless = error.message
          this.piece(id, scene.id, refusedBy(error), words(error))
        }
      }
    }
    await Promise.all([work(), work()])
    if (failed) this.fail(id, () => undefined)
    return !failed
  }

  private directed(doc: ReelDoc, scene: ReelScene, remark: string): DirectedScene {
    return { n: this.number(doc, scene.id), shown: scene.shown, happens: scene.happens, remark, pictures: picturesOf(doc, scene.id).map((v) => ({ name: v.name, kind: v.kind })) }
  }

  /** The numbers of the scenes that ask for somebody famous: they are not sent to the video service. */
  private async famous(id: Id, scenes: readonly DirectedScene[]): Promise<string[]> {
    if (scenes.length === 0) return []
    const texts = scenes.map((scene) => ({ key: String(scene.n), text: [scene.remark, scene.shown, scene.happens].filter(Boolean).join('. ') }))
    return askWithRepair(this.core.engines.require(), { label: 'reel.people', title: 'Checking that nobody famous is shown', subject: id, prompt: famousPrompt(texts), timeoutMs: 3 * 60_000 }, readFamous(texts.map((t) => t.key)), {})
  }

  /** The scenes in English for the service. Without them the owner's own words go: the service reads other languages too, only less exactly. */
  private async directions(doc: ReelDoc, scenes: DirectedScene[], id: Id): Promise<Map<number, string>> {
    if (scenes.length === 0) return new Map()
    try {
      return await askWithRepair(this.core.engines.require(), { label: 'reel.directions', title: 'Preparing the scenes for the video service', subject: id, prompt: directionsPrompt(scenes), timeoutMs: 3 * 60_000 }, readDirections(scenes.map((s) => s.n)), {})
    } catch (error) {
      this.core.log.warn('studio', `The scenes go to the video service in the owner's words: ${words(error)}`)
      return new Map()
    }
  }

  /** Orders one scene, or collects the one that was ordered, and keeps it as a new version. Returns the version's id. */
  private async order(id: Id, scene: ReelScene, seconds: number, remark: string, direction: string | null, signal: AbortSignal): Promise<Id> {
    const { doc } = this.store.get(id)
    const hash = sceneHash(doc, scene)
    const key = await this.services.key('video')
    let order = doc.own.orders[scene.id]
    try {
      if (!order || order.hash !== hash || order.remark !== remark) {
        const long = orderedSeconds(seconds)
        const pictures = picturesOf(doc, scene.id).map((visual) => {
          const file = doc.own.pictures[visual.id]
          if (!file || visual.approvedAt === null) throw new ApiError('invalid_state', `${visual.name} is not approved.`)
          return { path: this.store.path(id, file), mime: file.endsWith('.jpg') ? 'image/jpeg' : file.endsWith('.webp') ? 'image/webp' : 'image/png' }
        })
        if (pictures.length === 0) throw new ApiError('invalid_state', 'This scene has no approved picture.')
        const started = await this.services.google.startVideo(key, { prompt: videoPrompt(this.directed(doc, scene, remark), direction, doc.shape ?? '9:16', doc.own.style), pictures, seconds: long, shape: serviceShape(doc.shape ?? '9:16') })
        order = { id: started, service: GOOGLE, hash, seconds: long, remark }
        const written = order
        this.store.edit(id, (now) => {
          now.own.orders[scene.id] = written
        })
      }
      const bytes = await this.services.google.collectVideo(key, order.id, signal)
      this.services.noted('video', null)
      const raw = `raw-${newId()}.mp4`
      await writeFile(this.store.path(id, raw), bytes)
      const made = await probe(this.toolsOrRefuse(), this.store.path(id, raw))
      if (made.seconds < 1 || made.width === 0) throw new ServiceError('failed', 'The video service returned a file that cannot be played.')
      return await this.keepTake(id, scene, { raw, rawSeconds: made.seconds, seconds: Math.min(seconds, SCENE_MAX_SECONDS), remark, hash, look: null }, signal)
    } catch (error) {
      if (error instanceof ServiceError) this.services.noted('video', error)
      // An order the service gave up is over; one that only did not answer is asked for again next time, without paying again.
      if (error instanceof ServiceError && error.kind !== 'no_answer' && error.kind !== 'limit') this.store.editIfKept(id, (now) => void delete now.own.orders[scene.id])
      throw error
    }
  }

  /** Renders the clip of a version in the video's own size and writes the version down. */
  private async keepTake(id: Id, scene: ReelScene, made: { raw: string | null; rawSeconds: number; seconds: number; remark: string; hash: string; look: SiteLook | null }, signal: AbortSignal): Promise<Id> {
    const takeId = newId()
    const file = `take-${takeId}.mp4`
    const { doc } = this.store.get(id)
    await this.clip(id, doc, scene, made, made.seconds, this.store.path(id, file), signal)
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
  private async reframe(id: Id, scene: ReelScene, take: StoredTake, signal: AbortSignal): Promise<void> {
    const file = `take-${newId()}.mp4`
    const { doc } = this.store.get(id)
    await this.clip(id, doc, scene, take, take.seconds, this.store.path(id, file), signal)
    this.store.edit(id, (now) => {
      const own = now.own.takes[take.id]
      if (!own) return
      this.store.drop(id, own.file)
      Object.assign(own, { file, shape: doc.shape ?? '9:16' })
    })
  }

  private async clip(id: Id, doc: ReelDoc, scene: ReelScene, made: { raw: string | null; look: SiteLook | null }, seconds: number, out: string, signal: AbortSignal): Promise<void> {
    const tools = this.toolsOrRefuse()
    const size = REEL_SIZE[doc.shape ?? '9:16']
    if (scene.kind === 'animated') {
      if (!made.raw) throw new ApiError('invalid_state', 'This scene was not made yet.')
      return movingClip(tools, { path: this.store.path(id, made.raw) }, seconds, size, out, signal)
    }
    const visual = siteOf(doc, scene.id)
    const look = made.look ?? visual
    if (!visual || !look || visual.approvedAt === null) throw new ApiError('invalid_state', `The material of scene ${this.number(doc, scene.id)} is not approved.`)
    if (scene.kind === 'screenshot') {
      const shot = doc.visit?.steps.find((step) => step.n === look.shotStep)?.shot
      const file = doc.own.shots[String(look.shotStep)]
      if (!shot || !file) throw new ApiError('not_found', 'The screenshot of this scene is not kept any more.')
      return stillClip(tools, { path: this.store.path(id, file), width: shot.width, height: shot.height }, { move: look.move, focus: look.focus }, seconds, size, out, signal)
    }
    const recording = doc.visit?.recording
    if (!recording || recording.removed || !recording.approvedAt || !doc.own.recording) throw new ApiError('invalid_state', 'The recording is not approved or not kept any more.')
    // A fragment longer than the scene is cut at its end; a shorter one goes on in the recording, and at its very end the last picture is held.
    const from = Math.max(0, Math.min(look.from ?? 0, recording.seconds - 0.1))
    return movingClip(tools, { path: this.store.path(id, doc.own.recording), from }, seconds, size, out, signal)
  }

  /** The scenes of the site, every clip at its final length, and the finished file. Costs nothing and can be repeated. */
  private async finish(id: Id, signal: AbortSignal): Promise<void> {
    const tools = this.toolsOrRefuse()
    const folder = await this.store.ensureFolder(id)
    const work = join(folder, `work-${newId()}`)
    const spare: string[] = []
    try {
      let { doc } = this.store.get(id)
      const scenes = doc.script?.scenes ?? []
      const fit = this.fit(doc)
      if (!fit || scenes.some((scene) => doc.own.voices[scene.id]?.hash !== voiceHash(doc, scene))) throw new ApiError('invalid_state', 'The voice-over is not made for this script yet.')
      const size = REEL_SIZE[doc.shape ?? '9:16']
      this.store.edit(id, (now) => {
        if (now.making) now.making.assembly = { state: 'making', problem: null }
      })
      const parts: { clip: string; seconds: number; words: string; voice: string; voiceSeconds: number }[] = []
      for (const [i, scene] of scenes.entries()) {
        const seconds = fit.seconds[i] ?? scene.seconds
        const hash = sceneHash(doc, scene)
        let take = storedTake(doc, doc.current[scene.id])
        if (scene.kind !== 'animated' && (!take || take.hash !== hash || Math.abs(take.seconds - seconds) > 0.04)) {
          this.piece(id, scene.id, 'making')
          let takeId: Id
          try {
            takeId = await this.keepTake(id, scene, { raw: null, rawSeconds: 0, seconds, remark: '', hash, look: null }, signal)
          } catch (error) {
            this.piece(id, scene.id, 'failed', words(error))
            throw error
          }
          this.store.edit(id, (now) => {
            now.current[scene.id] = takeId
          })
          doc = this.store.get(id).doc
          take = storedTake(doc, takeId)
        }
        if (!take) throw new ApiError('invalid_state', `Scene ${i + 1} was not made yet.`)
        if (scene.kind === 'animated' && take.shape !== undefined && take.shape !== (doc.shape ?? '9:16')) {
          await this.reframe(id, scene, take, signal)
          doc = this.store.get(id).doc
          take = storedTake(doc, take.id) as StoredTake
        }
        this.piece(id, scene.id, 'ready')
        let clip = this.store.path(id, take.file)
        // A version made for another length of the scene is cut anew from what the service returned.
        if (Math.abs(take.seconds - seconds) > 0.04) {
          const name = `cut-${newId()}.mp4`
          spare.push(name)
          clip = this.store.path(id, name)
          await this.clip(id, doc, scene, take, seconds, clip, signal)
        }
        const voice = doc.own.voices[scene.id]
        if (!voice) throw new ApiError('invalid_state', 'The voice-over is not made yet.')
        let spoken = { path: this.store.path(id, voice.file), seconds: voice.seconds }
        if (fit.tempo > 1.001) {
          const name = `fast-${newId()}.wav`
          spare.push(name)
          spoken = { path: this.store.path(id, name), seconds: await trimSpeech(tools, spoken.path, this.store.path(id, name), fit.tempo, signal) }
        }
        parts.push({ clip, seconds, words: scene.words, voice: spoken.path, voiceSeconds: spoken.seconds })
      }
      const out = `finished-${newId()}.mp4`
      spare.push(out)
      const made = await assemble(tools, parts, size, work, this.store.path(id, out), signal)
      const media = this.core.services.media
      if (!media) throw new ApiError('unavailable', 'The library is not available.')
      const reel = this.store.get(id)
      const name = `${(reel.doc.title || 'video').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'video'}.mp4`
      const item = await media.addFile(reel.productId, this.store.path(id, out), name, 'generated', reel.doc.brief.slice(0, 300))
      this.store.edit(id, (now) => {
        now.video = { mediaId: item.id, name: item.name, seconds: made.seconds, ...size, createdAt: this.core.clock.now().toISOString(), siteOnly: scenes.every((scene) => scene.kind !== 'animated') }
        now.own.assembled = this.assembledFrom(now)
        now.stage = 'video'
        if (now.making) {
          now.making.assembly = { state: 'ready', problem: null }
          now.making.state = 'done'
        }
      })
      this.core.log.info('studio', `An AI video was made: ${item.name}.`)
    } catch (error) {
      this.fail(id, (now) => {
        if (now.making) now.making.assembly = { state: 'failed', problem: words(error) }
      })
    } finally {
      if (this.store.has(id)) this.store.drop(id, ...spare)
      await rm(work, { recursive: true, force: true })
    }
  }

  private assembledFrom(doc: ReelDoc): string {
    return hashOf([(doc.script?.scenes ?? []).map((scene) => [scene.id, doc.current[scene.id], doc.own.voices[scene.id]?.hash]), doc.shape])
  }

  /** Puts the video together again from what is made; nothing is sent anywhere. */
  assemble(id: Id): StoredReel {
    this.free(id)
    this.toolsOrRefuse()
    const reel = this.store.edit(id, (doc) => {
      this.approved(doc)
      const scenes = doc.script?.scenes ?? []
      const lacking = scenes.find((scene) => scene.kind === 'animated' && !doc.current[scene.id])
      if (lacking || scenes.some((scene) => doc.own.voices[scene.id]?.hash !== voiceHash(doc, scene))) throw new ApiError('invalid_state', 'Not everything is made yet.')
      doc.stage = 'video'
      doc.making = { state: 'running', voice: { state: 'ready', sceneId: null, problem: null }, scenes: scenes.map((scene) => ({ sceneId: scene.id, paid: scene.kind === 'animated', state: 'ready' as const, problem: null })), assembly: { state: 'making', problem: null } }
    })
    this.launch(id, (signal) => this.finish(id, signal))
    return reel
  }

  // ───────────── one scene again ─────────────

  private async redoPaid(id: Id, sceneId: Id, remark: string, signal: AbortSignal): Promise<void> {
    const { doc } = this.store.get(id)
    const scene = doc.script?.scenes.find((s) => s.id === sceneId)
    if (!scene) return
    try {
      const directed = this.directed(doc, scene, remark)
      if (!ordered(doc, scene, remark) && (await this.famous(id, [directed])).length > 0) throw new ApiError('refused', REFUSED_FAMOUS)
      const directions = await this.directions(doc, [directed], id)
      const takeId = await this.order(id, scene, storedTake(doc, doc.current[sceneId])?.seconds ?? scene.seconds, remark, directions.get(this.number(doc, sceneId)) ?? null, signal)
      this.compare(id, takeId)
    } catch (error) {
      this.store.editIfKept(id, (now) => {
        if (now.redo) Object.assign(now.redo, { state: 'failed', problem: words(error) })
      })
    }
  }

  private compare(id: Id, takeId: Id): void {
    this.store.editIfKept(id, (now) => {
      if (now.redo) Object.assign(now.redo, { state: 'compare', newTakeId: takeId, problem: null })
    })
  }

  /** A scene of the site shown another way, on this computer. */
  redoLocal(id: Id, sceneId: Id, change: Partial<SiteLook>): StoredReel {
    this.free(id)
    this.toolsOrRefuse()
    const { doc } = this.store.get(id)
    this.approved(doc)
    const scene = doc.script?.scenes.find((s) => s.id === sceneId)
    const visual = scene ? siteOf(doc, scene.id) : null
    const previous = storedTake(doc, doc.current[sceneId])
    if (!scene || scene.kind === 'animated' || !visual || !previous) throw new ApiError('invalid_input', 'Only a made scene of the site is shown another way here.')
    const look: SiteLook = { move: change.move ?? visual.move, focus: change.focus ?? visual.focus, shotStep: change.shotStep ?? visual.shotStep, from: change.from ?? visual.from, to: change.to ?? visual.to }
    if (scene.kind === 'screenshot' && !doc.visuals.some((v) => v.source === 'screenshot' && v.shotStep === look.shotStep && v.approvedAt !== null)) throw new ApiError('invalid_state', 'Only a screenshot you approved can be shown. Approve it among the visuals first.')
    if (scene.kind === 'recording') {
      const length = doc.visit?.recording?.seconds ?? 0
      if (look.from === null || look.to === null || look.from < 0 || look.to <= look.from || look.to > length + 0.05) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
    }
    const reel = this.store.edit(id, (now) => {
      now.redo = { sceneId, state: 'making', previousTakeId: previous.id, newTakeId: null, problem: null }
    })
    this.launch(id, async (signal) => this.compare(id, await this.keepTake(id, scene, { raw: null, rawSeconds: 0, seconds: previous.seconds, remark: '', hash: '', look }, signal)))
    return reel
  }

  /** Which version of a scene stays. The video is put together again when it is another one than before. */
  chooseTake(id: Id, sceneId: Id, takeId: Id): StoredReel {
    this.free(id)
    const reel = this.store.edit(id, (doc) => {
      const take = storedTake(doc, takeId)
      const scene = doc.script?.scenes.find((s) => s.id === sceneId)
      if (!scene || !take || take.sceneId !== sceneId || take.kind !== scene.kind) throw new ApiError('not_found', 'That version of the scene is not kept any more.')
      const valid = doc.own.approval !== null && doc.own.approval.hash === approvalHash(doc)
      const visual = siteOf(doc, sceneId)
      if (scene.kind !== 'animated' && visual) {
        const look = take.look
        if (look) Object.assign(visual, look)
        if (scene.kind === 'screenshot') {
          const shot = doc.visit?.steps.find((step) => step.n === visual.shotStep)?.shot
          visual.picture = doc.own.shots[String(visual.shotStep)] ?? null
          visual.width = shot?.width ?? null
          visual.height = shot?.height ?? null
        }
        ;(doc.own.takes[takeId] as { hash: string }).hash = sceneHash(doc, scene)
        // The owner chose the version by looking at it, and all of it was approved before: there is nothing new to approve.
        if (valid && doc.own.approval) doc.own.approval.hash = approvalHash(doc)
      }
      doc.current[sceneId] = takeId
      if (doc.redo?.sceneId === sceneId) doc.redo = null
    })
    return reel.doc.own.assembled !== null && reel.doc.own.assembled !== this.assembledFrom(reel.doc) && reel.doc.own.approval?.hash === approvalHash(reel.doc) ? this.assemble(id) : reel
  }

  // ───────────── the application's life ─────────────

  stop(id: Id): void {
    this.running.get(id)?.abort()
  }

  /** The application waits for this before it closes the database: the number of a paid order is written down. */
  async stopAll(): Promise<void> {
    for (const stop of this.running.values()) stop.abort()
    await Promise.all(this.runs)
  }

  /** What an earlier run left in the middle says so. What was ordered stays written down and is collected when the owner goes on. */
  recover(doc: ReelDoc): void {
    if (doc.making?.state === 'running') {
      const made = doc.making
      made.state = 'failed'
      if (made.voice.state === 'making' || made.voice.state === 'waiting') Object.assign(made.voice, { state: 'failed', problem: CLOSED })
      for (const piece of made.scenes) if (piece.state === 'making' || piece.state === 'waiting') Object.assign(piece, piece.paid && made.voice.state === 'ready' ? { state: 'failed', problem: CLOSED } : { state: 'waiting' })
      if (made.assembly.state === 'making') Object.assign(made.assembly, { state: 'failed', problem: CLOSED })
    }
    if (doc.redo?.state === 'making') Object.assign(doc.redo, { state: 'failed', problem: CLOSED })
  }
}
