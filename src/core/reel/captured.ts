// What is kept of a visit to a website for a video: the recording and the screenshots of the steps. What its owner removes is deleted from this computer
// together with every scene that was made from it.

import { ApiError } from '../../shared/api'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import type { VisitFrame } from '../ports'
import { appendRecording, cutRecording, encodeRecording } from './recording'
import { insideRecording, keptRecording, settleSite } from './site-material'
import type { ReelDoc, ReelStore, StoredReel } from './store'

type OwnTake = ReelDoc['own']['takes'][string]

/** What was cut out of a recording, in its seconds before the cut; `gone` is how much shorter the recording became. */
interface Cut {
  from: number
  to: number
  gone: number
}

/** Where a moment of the recording is after the cut. */
function afterCut(at: number, { from, to, gone }: Cut): number {
  if (at <= from) return Math.max(0, at)
  return Math.max(0, at >= to ? at - gone : from)
}

/** The steps and the scenes go on showing what they showed: their places in the recording move with the cut. */
function moveFragments(doc: ReelDoc, cut: Cut): void {
  for (const step of doc.visit?.steps ?? []) if (step.from !== null && step.to !== null) Object.assign(step, { from: afterCut(step.from, cut), to: afterCut(step.to, cut) })
  for (const visual of doc.visuals) {
    if (visual.from === null || visual.to === null) continue
    visual.from = afterCut(visual.from, cut)
    visual.to = afterCut(visual.to, cut)
    if (visual.source === 'recording') visual.approvedAt = null
  }
}

export class CapturedMaterial {
  constructor(
    private readonly core: Core,
    private readonly store: ReelStore
  ) {}

  /** Makes the frames of a visit into its recording; one that goes on (`before` seconds are there already) is added to the recording that is kept. */
  async keepRecording(id: Id, frames: VisitFrame[], before: number): Promise<void> {
    const tools = this.core.reelTools
    if (frames.length === 0 || !tools?.ffmpeg || !this.store.has(id)) return
    const { doc } = this.store.get(id)
    const file = `recording-${newId()}.mp4`
    const old = before > 0 ? doc.own.recording : null
    const made = old ? await appendRecording(tools, this.store.path(id, old), frames, this.store.path(id, file)) : await encodeRecording(tools, frames, this.store.path(id, file))
    this.store.edit(id, (now) => {
      if (!now.visit) return this.store.drop(id, file)
      this.store.drop(id, now.own.recording)
      now.own.recording = file
      now.visit.recording = { seconds: made.seconds, width: made.width, height: made.height, cuts: old ? (now.visit.recording?.cuts ?? []) : [], approvedAt: null, removed: false }
      now.visit.recordedSeconds = made.seconds
    })
  }

  /** Everything of the visit before goes: a new one replaces it whole. */
  forget(id: Id, doc: ReelDoc): void {
    this.store.drop(id, ...Object.values(doc.own.shots), doc.own.recording)
    doc.own.shots = {}
    doc.own.recording = null
    this.dropTakes(id, doc, (take) => take.shotStep !== null || take.fromRecording)
    doc.visit = null
    settleSite(doc)
  }

  /** The made scenes that show removed material are deleted with it. */
  private dropTakes(id: Id, doc: ReelDoc, shows: (take: OwnTake) => boolean): void {
    for (const take of [...doc.takes]) {
      const own = doc.own.takes[take.id]
      if (!own || !shows(own)) continue
      this.store.drop(id, own.file, own.raw)
      delete doc.own.takes[take.id]
      doc.takes = doc.takes.filter((t) => t.id !== take.id)
      if (doc.current[take.sceneId] === take.id) delete doc.current[take.sceneId]
      if (doc.redo && (doc.redo.previousTakeId === take.id || doc.redo.newTakeId === take.id)) doc.redo = null
    }
  }

  removeShot(id: Id, n: number): StoredReel {
    return this.store.edit(id, (doc) => {
      const step = doc.visit?.steps.find((s) => s.n === n)
      if (!step?.shot) throw new ApiError('not_found', 'That screenshot is not kept any more.')
      this.store.drop(id, doc.own.shots[String(n)])
      delete doc.own.shots[String(n)]
      Object.assign(step, { shot: null, shotRemoved: true, saw: '', url: null })
      this.dropTakes(id, doc, (take) => take.shotStep === n)
      settleSite(doc)
    })
  }

  async cut(id: Id, from: number, to: number): Promise<StoredReel> {
    const { doc } = this.store.get(id)
    const recording = keptRecording(doc)
    const old = doc.own.recording
    const tools = this.core.reelTools
    if (!recording || !old) throw new ApiError('not_found', 'There is no recording any more.')
    if (!tools?.ffmpeg) throw new ApiError('unavailable', 'A recording can be cut only on a Mac with Apple silicon.')
    if (!insideRecording(from, to, recording.seconds)) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
    if (recording.seconds - (to - from) < 0.5) return this.removeRecording(id)
    const file = `recording-${newId()}.mp4`
    const made = await cutRecording(tools, this.store.path(id, old), from, to, this.store.path(id, file))
    return this.store.edit(id, (now) => {
      const mine = now.visit?.recording
      if (!mine || now.own.recording !== old) {
        this.store.drop(id, file)
        throw new ApiError('invalid_state', 'The recording changed meanwhile. Try again.')
      }
      const cut: Cut = { from, to, gone: recording.seconds - made.seconds }
      this.store.drop(id, old)
      now.own.recording = file
      Object.assign(mine, { seconds: made.seconds, cuts: [...mine.cuts.map((at) => afterCut(at, cut)), from].sort((a, b) => a - b), approvedAt: null })
      moveFragments(now, cut)
      this.dropTakes(id, now, (take) => take.fromRecording)
      settleSite(now)
    })
  }

  removeRecording(id: Id): StoredReel {
    return this.store.edit(id, (doc) => {
      const recording = keptRecording(doc)
      if (!recording) throw new ApiError('not_found', 'There is no recording any more.')
      this.store.drop(id, doc.own.recording)
      doc.own.recording = null
      Object.assign(recording, { removed: true, approvedAt: null })
      for (const step of doc.visit?.steps ?? []) Object.assign(step, { from: null, to: null })
      this.dropTakes(id, doc, (take) => take.fromRecording)
      settleSite(doc)
    })
  }

  approveRecording(id: Id, approved: boolean): StoredReel {
    return this.store.edit(id, (doc) => {
      const recording = keptRecording(doc)
      if (!recording) throw new ApiError('not_found', 'There is no recording any more.')
      recording.approvedAt = approved ? this.core.clock.now().toISOString() : null
      if (!approved) for (const visual of doc.visuals) if (visual.source === 'recording') visual.approvedAt = null
    })
  }
}
