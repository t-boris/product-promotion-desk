// Which pictures the script of an AI video needs: the site's own material as the script's writer placed it, and the pictures the AI names for the
// animated scenes. A picture that is there already stays with the visual that is kept.

import { ApiError } from '../../shared/api'
import type { ReelScene, ReelVisual } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { askWithRepair } from '../assist/kit'
import type { Core } from '../core'
import { newId } from '../db/database'
import { readVisuals, visualsPrompt, type SceneDraft, type VisualPlan } from './prompts'
import { isSiteSource, settle } from './site-material'
import { hashOf, type ReelDoc, type ReelStore, type StoredReel } from './store'

export const scenesHash = (scenes: readonly ReelScene[]): string => hashOf(scenes.map((s) => [s.id, s.kind, s.title, s.shown, s.happens]))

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

const siteVisual = (scene: ReelScene, source: Exclude<ReelScene['kind'], 'animated'>): ReelVisual => newVisual({ name: scene.title, kind: 'site', sceneIds: [scene.id], source, description: '' })

// ───────────── the site's own material ─────────────

/** What of the site a visual shows, and how. */
const siteLook = (visual: ReelVisual): string => JSON.stringify([visual.source, visual.shotStep, visual.move, visual.focus, visual.from, visual.to])

/** Shows in the visual what the script's writer chose for its scene; what the writer did not say stays. */
function follow(visual: ReelVisual, draft: SceneDraft): void {
  if (draft.step !== undefined && draft.step !== null) visual.shotStep = draft.step
  if (draft.move) visual.move = draft.move
  if (draft.focus) visual.focus = draft.focus
  if (visual.source === 'recording' && draft.from !== undefined && draft.to !== undefined) {
    visual.from = draft.from
    visual.to = draft.to
  }
}

/** The site's own material for its scenes, as the script's writer placed it. Called when the scenes were just written, before they are kept. */
export function placeSiteVisuals(doc: ReelDoc, scenes: readonly ReelScene[], drafts: readonly SceneDraft[]): void {
  for (const [i, scene] of scenes.entries()) {
    const draft = drafts[i]
    if (scene.kind === 'animated' || !draft) continue
    const old = doc.visuals.find((visual) => isSiteSource(visual.source) && visual.sceneIds.includes(scene.id))
    const visual = old ?? siteVisual(scene, scene.kind)
    const before = siteLook(visual)
    visual.source = scene.kind
    visual.name = scene.title
    follow(visual, draft)
    if (before !== siteLook(visual)) visual.approvedAt = null
    settle(doc, visual)
    if (!old) doc.visuals.push(visual)
  }
}

// ───────────── the pictures of the animated scenes ─────────────

/** Whether the list of pictures still answers the script. */
export const visualsPlanned = (doc: ReelDoc): boolean => doc.own.planHash !== null && doc.own.planHash === scenesHash(doc.script?.scenes ?? [])

/** Asks the AI which pictures the animated scenes need; without such scenes there is nothing to ask. */
async function askForPlan(core: Core, reel: StoredReel, scenes: readonly ReelScene[]): Promise<VisualPlan> {
  if (!scenes.some((scene) => scene.kind === 'animated')) return { style: reel.doc.own.style, visuals: [] }
  const drawn = reel.doc.visuals.filter((visual) => visual.kind !== 'site')
  const task = {
    label: 'reel.visuals',
    title: 'Naming the pictures the video needs',
    subject: reel.id,
    prompt: visualsPrompt(scenes, drawn.map((v) => ({ id: v.id, name: v.name, kind: v.kind, description: v.description })), reel.doc.shape ?? '9:16', core.settings.app().language),
    timeoutMs: 4 * 60_000
  }
  return askWithRepair(core.engines.require(), task, readVisuals(scenes), {})
}

/** The pictures of the plan: a former one the plan names again is kept with what was made for it. */
function plannedVisuals(doc: ReelDoc, scenes: readonly ReelScene[], plan: VisualPlan): ReelVisual[] {
  const ids = (numbers: readonly number[]): Id[] => numbers.flatMap((n) => (scenes[n - 1] ? [(scenes[n - 1] as ReelScene).id] : []))
  const next: ReelVisual[] = []
  for (const item of plan.visuals) {
    const old = doc.visuals.find((visual) => visual.id === item.id && visual.kind !== 'site' && !next.includes(visual))
    if (old) {
      old.sceneIds = ids(item.scenes)
      if (old.source === 'ai' && old.picture === null) old.description = item.description
      next.push(old)
    } else next.push(newVisual({ name: item.name, kind: item.kind, sceneIds: ids(item.scenes), source: 'ai', description: item.description }))
  }
  return next
}

/** The visuals of the scenes that show the site, in the order of the scenes. */
function siteVisualsOf(doc: ReelDoc, scenes: readonly ReelScene[]): ReelVisual[] {
  const kept: ReelVisual[] = doc.visuals.filter((visual) => visual.kind === 'site' && visual.sceneIds.some((id) => scenes.some((s) => s.id === id && s.kind !== 'animated')))
  // A scene of the site the owner wrote by hand has no material yet: it is asked for on the next screen.
  for (const scene of scenes) if (scene.kind !== 'animated' && !kept.some((visual) => visual.sceneIds.includes(scene.id))) kept.push(siteVisual(scene, scene.kind))
  const order = (visual: ReelVisual): number => Math.min(...visual.sceneIds.map((id) => scenes.findIndex((s) => s.id === id)))
  return kept.sort((a, b) => order(a) - order(b))
}

/** Asks the AI which pictures the accepted scenes need. Pictures already made stay with the visuals that are kept. */
export async function planVisuals(core: Core, store: ReelStore, reel: StoredReel): Promise<void> {
  const scenes = reel.doc.script?.scenes ?? []
  const hash = scenesHash(scenes)
  const plan = await askForPlan(core, reel, scenes)
  store.editIfKept(reel.id, (doc) => {
    // The script changed while the AI was thinking: the list would answer another script.
    if (scenesHash(doc.script?.scenes ?? []) !== hash) throw new ApiError('invalid_state', 'The script changed meanwhile. Accept it again.')
    const planned = plannedVisuals(doc, scenes, plan)
    const visuals = [...planned, ...siteVisualsOf(doc, scenes)]
    const gone = doc.visuals.filter((visual) => !visuals.includes(visual))
    store.drop(reel.id, ...gone.map((visual) => doc.own.pictures[visual.id]))
    for (const visual of gone) delete doc.own.pictures[visual.id]
    doc.visuals = visuals
    doc.own.planned = Object.fromEntries(planned.map((visual) => [visual.id, [...visual.sceneIds]]))
    doc.own.planHash = hash
    doc.own.style = plan.style || doc.own.style
  })
}
