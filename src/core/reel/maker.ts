// Making the video (REQ-014, REQ-015, REQ-018, REQ-020). In this order, so that a failure costs as little as possible: the voice (cents, voice.ts),
// which also decides how long each scene lasts; the animated scenes at the video service (dollars, animation.ts); the scenes of the site (clips.ts) and
// the finished file (finishing.ts) on this computer (nothing). What is made is kept with a mark of what it was made from (scenes.ts), and is used again
// as long as that is unchanged. A scene ordered at the service is written down before anything is waited for, so it is collected after a restart and
// never ordered twice. Nothing is ever ordered again by itself.

import { ApiError } from '../../shared/api'
import type { ReelEstimate, ReelScene, ReelScope, ReelVisual } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { ReelAnimation } from './animation'
import { ReelClips, toolsOrRefuse } from './clips'
import { estimateOf } from './estimate'
import { ReelFinishing } from './finishing'
import { ReelProgress, markBroken, markInterrupted } from './progress'
import { assembledFrom, isSpoken, requireApproved, sceneHash, scenesOf, siteOf, storedTake, words } from './scenes'
import type { ReelServices } from './services'
import { approvalHash, busy, type ReelDoc, type ReelStore, type SiteLook, type StoredReel, type StoredTake } from './store'
import { ReelVoiceOver } from './voice'

export { sceneHash, voiceHash } from './scenes'

const approvalValid = (doc: ReelDoc): boolean => doc.own.approval !== null && doc.own.approval.hash === approvalHash(doc)

// ───────────────────────────── a scene of the site shown another way ─────────────────────────────

const lookWith = (visual: ReelVisual, change: Partial<SiteLook>): SiteLook => ({
  move: change.move ?? visual.move,
  focus: change.focus ?? visual.focus,
  shotStep: change.shotStep ?? visual.shotStep,
  from: change.from ?? visual.from,
  to: change.to ?? visual.to
})

function requireApprovedShot(doc: ReelDoc, look: SiteLook): void {
  if (!doc.visuals.some((v) => v.source === 'screenshot' && v.shotStep === look.shotStep && v.approvedAt !== null)) throw new ApiError('invalid_state', 'Only a screenshot you approved can be shown. Approve it among the visuals first.')
}

function requireFragment(doc: ReelDoc, look: SiteLook): void {
  const length = doc.visit?.recording?.seconds ?? 0
  if (look.from === null || look.to === null || look.from < 0 || look.to <= look.from || look.to > length + 0.05) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
}

/** The version of a scene the owner chose; it must still be kept and be of the same kind as the scene is now. */
function versionOf(doc: ReelDoc, sceneId: Id, takeId: Id): { scene: ReelScene; take: StoredTake } {
  const take = storedTake(doc, takeId)
  const scene = doc.script?.scenes.find((s) => s.id === sceneId)
  if (!scene || !take || take.sceneId !== sceneId || take.kind !== scene.kind) throw new ApiError('not_found', 'That version of the scene is not kept any more.')
  return { scene, take }
}

/** The visual of a scene of the site becomes what the chosen version shows. */
function showAs(doc: ReelDoc, scene: ReelScene, visual: ReelVisual, look: SiteLook | null): void {
  if (look) Object.assign(visual, look)
  if (scene.kind !== 'screenshot') return
  const shot = doc.visit?.steps.find((step) => step.n === visual.shotStep)?.shot
  visual.picture = doc.own.shots[String(visual.shotStep)] ?? null
  visual.width = shot?.width ?? null
  visual.height = shot?.height ?? null
}

export class ReelMaker {
  /** The videos being made now in this run of the application. */
  private readonly running = new Map<Id, AbortController>()
  private readonly runs = new Set<Promise<void>>()
  private readonly clips: ReelClips
  private readonly voice: ReelVoiceOver
  private readonly animation: ReelAnimation
  private readonly finishing: ReelFinishing

  constructor(
    private readonly core: Core,
    private readonly store: ReelStore,
    private readonly services: ReelServices
  ) {
    const progress = new ReelProgress(store)
    this.clips = new ReelClips(core, store)
    this.voice = new ReelVoiceOver(core, store, services, progress)
    this.animation = new ReelAnimation(core, store, services, progress, this.clips)
    this.finishing = new ReelFinishing(core, store, progress, this.clips)
  }

  estimate(id: Id, scope: ReelScope): ReelEstimate {
    return estimateOf(this.store.get(id).doc, scope, this.services)
  }

  // ───────────── starting ─────────────

  private free(id: Id): void {
    if (busy(this.store.get(id).doc)) throw new ApiError('invalid_state', 'Something is being done for this video now. Wait until it is finished.')
  }

  private launch(id: Id, work: (signal: AbortSignal) => Promise<void>): void {
    const stop = new AbortController()
    this.running.set(id, stop)
    const run = work(stop.signal)
      .catch((error) => {
        this.core.log.error('studio', `Making a video failed: ${words(error)}`)
        this.store.editIfKept(id, (doc) => markBroken(doc, words(error)))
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
    toolsOrRefuse(this.core)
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
      const scenes = scenesOf(doc)
      doc.redo = null
      doc.stage = 'video'
      doc.making = {
        state: 'running',
        voice: { state: 'waiting', sceneId: null, problem: null },
        scenes: scenes.map((scene) => ({ sceneId: scene.id, paid: scene.kind === 'animated', state: 'waiting' as const, problem: null })),
        assembly: { state: 'waiting', problem: null }
      }
    })
    const priced = new Set(scenesOf(reel.doc).filter((_, i) => estimate.video?.sceneNumbers.includes(i + 1)).map((scene) => scene.id))
    this.launch(id, (signal) => this.whole(id, priced, signal))
    return reel
  }

  /** `priced`: the scenes whose price the owner saw and confirmed. No other scene is ordered. */
  private async whole(id: Id, priced: ReadonlySet<Id>, signal: AbortSignal): Promise<void> {
    const seconds = await this.voice.speak(id, signal)
    if (!seconds) return
    if (!(await this.animation.animate(id, seconds, priced, signal))) return
    await this.finishing.finish(id, signal)
  }

  /** Puts the video together again from what is made; nothing is sent anywhere. */
  assemble(id: Id): StoredReel {
    this.free(id)
    toolsOrRefuse(this.core)
    const reel = this.store.edit(id, (doc) => {
      requireApproved(doc)
      const scenes = scenesOf(doc)
      const lacking = scenes.find((scene) => scene.kind === 'animated' && !doc.current[scene.id])
      if (lacking || scenes.some((scene) => !isSpoken(doc, scene))) throw new ApiError('invalid_state', 'Not everything is made yet.')
      doc.stage = 'video'
      doc.making = { state: 'running', voice: { state: 'ready', sceneId: null, problem: null }, scenes: scenes.map((scene) => ({ sceneId: scene.id, paid: scene.kind === 'animated', state: 'ready' as const, problem: null })), assembly: { state: 'making', problem: null } }
    })
    this.launch(id, (signal) => this.finishing.finish(id, signal))
    return reel
  }

  // ───────────── one scene again ─────────────

  private async redoPaid(id: Id, sceneId: Id, remark: string, signal: AbortSignal): Promise<void> {
    const { doc } = this.store.get(id)
    const scene = doc.script?.scenes.find((s) => s.id === sceneId)
    if (!scene) return
    try {
      this.compare(id, await this.animation.again(id, doc, scene, remark, signal))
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
    toolsOrRefuse(this.core)
    const { doc } = this.store.get(id)
    requireApproved(doc)
    const scene = doc.script?.scenes.find((s) => s.id === sceneId)
    const visual = scene ? siteOf(doc, scene.id) : null
    const previous = storedTake(doc, doc.current[sceneId])
    if (!scene || scene.kind === 'animated' || !visual || !previous) throw new ApiError('invalid_input', 'Only a made scene of the site is shown another way here.')
    const look = lookWith(visual, change)
    if (scene.kind === 'screenshot') requireApprovedShot(doc, look)
    if (scene.kind === 'recording') requireFragment(doc, look)
    const reel = this.store.edit(id, (now) => {
      now.redo = { sceneId, state: 'making', previousTakeId: previous.id, newTakeId: null, problem: null }
    })
    this.launch(id, async (signal) => this.compare(id, await this.clips.keepTake(id, scene, { raw: null, rawSeconds: 0, seconds: previous.seconds, remark: '', hash: '', look }, signal)))
    return reel
  }

  /** Which version of a scene stays. The video is put together again when it is another one than before. */
  chooseTake(id: Id, sceneId: Id, takeId: Id): StoredReel {
    this.free(id)
    const reel = this.store.edit(id, (doc) => {
      const { scene, take } = versionOf(doc, sceneId, takeId)
      const valid = approvalValid(doc)
      const visual = siteOf(doc, sceneId)
      if (scene.kind !== 'animated' && visual) {
        showAs(doc, scene, visual, take.look)
        ;(doc.own.takes[takeId] as { hash: string }).hash = sceneHash(doc, scene)
        // The owner chose the version by looking at it, and all of it was approved before: there is nothing new to approve.
        if (valid && doc.own.approval) doc.own.approval.hash = approvalHash(doc)
      }
      doc.current[sceneId] = takeId
      if (doc.redo?.sceneId === sceneId) doc.redo = null
    })
    const { assembled } = reel.doc.own
    return assembled !== null && assembled !== assembledFrom(reel.doc) && approvalValid(reel.doc) ? this.assemble(id) : reel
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
    markInterrupted(doc)
  }
}
