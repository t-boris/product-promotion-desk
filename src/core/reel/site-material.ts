// The material of a visited site as the scenes of a video use it: which part of what was captured is still kept, and what it means for the visuals that
// show it.

import type { ReelRecording, ReelVisual, SceneKind, VisualSource } from '../../shared/reel'
import type { ReelDoc } from './store'

/** Whether a visual shows the site as it is, and not a drawing or the owner's own picture. */
export const isSiteSource = (source: VisualSource): source is Exclude<SceneKind, 'animated'> => source === 'screenshot' || source === 'recording'

/** The recording of the visit while its owner has not removed it. */
export function keptRecording(doc: ReelDoc): ReelRecording | null {
  const recording = doc.visit?.recording
  return recording && !recording.removed ? recording : null
}

/** Whether a fragment lies in a recording of so many seconds; the lengths are rounded, so its end may be a little over. */
export const insideRecording = (from: number, to: number, seconds: number): boolean => from >= 0 && to > from && to <= seconds + 0.05

function settleShot(doc: ReelDoc, visual: ReelVisual): void {
  const shot = doc.visit?.steps.find((s) => s.n === visual.shotStep)?.shot
  if (!shot) {
    Object.assign(visual, { state: visual.shotStep === null ? 'empty' : 'removed', picture: null, width: null, height: null })
    return
  }
  visual.state = 'ready'
  visual.picture = doc.own.shots[String(visual.shotStep)] ?? null
  visual.width = shot.width
  visual.height = shot.height
}

function settleFragment(doc: ReelDoc, visual: ReelVisual): void {
  const recording = keptRecording(doc)
  if (!recording) {
    Object.assign(visual, { state: 'removed', picture: null, width: null, height: null })
    return
  }
  const chosen = visual.from !== null && visual.to !== null && visual.to > visual.from
  visual.state = chosen ? 'ready' : 'empty'
  visual.picture = doc.own.recording
  visual.width = recording.width
  visual.height = recording.height
}

/** The site's material behind a visual, as it is now: a screenshot or a fragment that is there is ready to be looked at, anything else is not. */
export function settle(doc: ReelDoc, visual: ReelVisual): void {
  if (visual.source === 'screenshot') settleShot(doc, visual)
  else if (visual.source === 'recording') settleFragment(doc, visual)
  if (visual.state !== 'ready') visual.approvedAt = null
}

/** The same for every visual of the site, after the material changed. */
export function settleSite(doc: ReelDoc): void {
  for (const visual of doc.visuals) if (isSiteSource(visual.source)) settle(doc, visual)
}
