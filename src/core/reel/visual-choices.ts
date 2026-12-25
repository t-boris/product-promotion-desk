// What the owner chooses for one picture of an AI video: where it comes from, the words it is drawn from, the picture of their own and who is in it, and
// what is shown of the site.

import { ApiError } from '../../shared/api'
import type { ReelVisual, SceneKind, VisualSource } from '../../shared/reel'
import type { Id, MediaItem } from '../../shared/types'
import type { Core } from '../core'
import { DESCRIPTION_MAX, cleanFocus, isMove } from './prompts'
import { insideRecording, isSiteSource, keptRecording } from './site-material'
import type { ReelDoc } from './store'
import { scenesHash } from './visuals-plan'

/** The pictures an own picture may be, and how their files end. */
export const EXTENSION: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }
const SOURCES: VisualSource[] = ['ai', 'own', 'screenshot', 'recording']

export type VisualChange = Partial<{
  source: VisualSource
  description: string
  mediaId: Id | null
  change: string
  person: 'unknown' | 'no' | 'yes'
  consent: boolean
  shotStep: number
  move: ReelVisual['move']
  focus: { x: number; y: number }
  from: number
  to: number
}>

/** What the picture is made from: while it stays the same, the picture and its approval stay too. */
export function meaning(visual: ReelVisual): string {
  const own = visual.source === 'own' ? [visual.mediaId, visual.change, visual.person, visual.consentAt !== null] : []
  const site = visual.source === 'screenshot' ? [visual.shotStep, visual.move, visual.focus] : visual.source === 'recording' ? [visual.from, visual.to] : []
  return JSON.stringify([visual.source, visual.source === 'ai' ? visual.description : '', own, site])
}

// ───────────── where the picture comes from ─────────────

function requireMaterial(doc: ReelDoc, source: 'screenshot' | 'recording'): void {
  if (source === 'screenshot' && !doc.visit?.steps.some((step) => step.shot)) throw new ApiError('invalid_input', 'There are no screenshots of a site for this video.')
  if (source === 'recording' && !keptRecording(doc)) throw new ApiError('invalid_input', 'There is no screen recording for this video.')
}

/** The first screenshot there is, unless one was chosen before. */
function beginWithShot(doc: ReelDoc, visual: ReelVisual): void {
  visual.shotStep ??= doc.visit?.steps.find((step) => step.shot)?.n ?? null
}

/** The beginning of the recording, as long as the scene, unless a fragment was chosen before. */
function beginWithFragment(doc: ReelDoc, visual: ReelVisual): void {
  if (visual.from !== null && visual.to !== null) return
  const scene = doc.script?.scenes.find((s) => visual.sceneIds.includes(s.id))
  visual.from = 0
  visual.to = Math.min(doc.visit?.recording?.seconds ?? 0, scene?.seconds ?? 5)
}

/** The scenes of the visual show the site now: the other pictures are not needed there, and something of the site is chosen to begin with. */
function turnToSite(doc: ReelDoc, visual: ReelVisual): void {
  for (const other of doc.visuals) if (other !== visual) other.sceneIds = other.sceneIds.filter((id) => !visual.sceneIds.includes(id))
  if (visual.source === 'screenshot') beginWithShot(doc, visual)
  else beginWithFragment(doc, visual)
}

/** The scenes of the visual are animated again: the pictures that were planned for them come back. */
function turnFromSite(doc: ReelDoc, visual: ReelVisual): void {
  const back = visual.sceneIds
  for (const other of doc.visuals) if (other !== visual) other.sceneIds = [...new Set([...other.sceneIds, ...(doc.own.planned[other.id] ?? []).filter((id) => back.includes(id))])]
  if (visual.kind === 'site') visual.kind = 'background'
  if (!visual.description) visual.description = (doc.script?.scenes.find((s) => back.includes(s.id))?.shown ?? '').slice(0, DESCRIPTION_MAX)
}

/** The scenes of the visual become scenes of that kind. */
function setSceneKind(doc: ReelDoc, visual: ReelVisual, kind: SceneKind): void {
  const scenes = doc.script?.scenes ?? []
  for (const scene of scenes) if (visual.sceneIds.includes(scene.id)) scene.kind = kind
  // The kinds of the scenes are a part of what the pictures were planned for.
  doc.own.planHash = scenesHash(scenes)
}

/**
 * A scene is either animated from its characters and its place or shows the site as it is. Choosing the site for one picture turns its scenes into scenes
 * of the site, and the other pictures of those scenes are not needed there; choosing a drawing or an own picture again brings them back.
 */
function setSource(doc: ReelDoc, visual: ReelVisual, source: VisualSource): void {
  if (!SOURCES.includes(source)) throw new ApiError('invalid_input', 'Choose where the picture comes from.')
  const kind: SceneKind = isSiteSource(source) ? source : 'animated'
  if (kind !== 'animated') requireMaterial(doc, kind)
  const wasSite = isSiteSource(visual.source)
  visual.source = source
  setSceneKind(doc, visual, kind)
  if (kind !== 'animated') turnToSite(doc, visual)
  else if (wasSite) turnFromSite(doc, visual)
  visual.picture = kind === 'animated' ? (doc.own.pictures[visual.id] ?? null) : null
  visual.state = visual.picture ? 'ready' : 'empty'
}

// ───────────── the owner's picture ─────────────

/** A picture of the product from the library, of a kind that can be shown in a video. */
function libraryPicture(core: Core, productId: Id, mediaId: Id): MediaItem {
  const item = core.services.media?.store.get(mediaId)
  if (!item || item.productId !== productId || !EXTENSION[item.mime]) throw new ApiError('invalid_input', 'Choose a picture of this product: PNG, JPEG or WebP.')
  return item
}

function setPicture(core: Core, productId: Id, visual: ReelVisual, mediaId: Id | null): void {
  const item = mediaId === null ? null : libraryPicture(core, productId, mediaId)
  visual.mediaId = item?.id ?? null
  visual.mediaName = item?.name ?? ''
  // Another picture: what was said about the person in the former one says nothing about this one.
  visual.person = 'unknown'
  visual.consentAt = null
}

function setPerson(core: Core, visual: ReelVisual, change: VisualChange): void {
  if (change.person === 'unknown' || change.person === 'no' || change.person === 'yes') {
    visual.person = change.person
    if (change.person !== 'yes') visual.consentAt = null
  }
  if (change.consent !== undefined) visual.consentAt = change.consent && visual.person === 'yes' ? core.clock.now().toISOString() : null
}

// ───────────── what is shown of the site ─────────────

function setFrame(doc: ReelDoc, visual: ReelVisual, change: VisualChange): void {
  if (change.move !== undefined && isMove(change.move)) visual.move = change.move
  if (change.focus !== undefined) visual.focus = cleanFocus(change.focus)
  if (change.shotStep === undefined) return
  if (!doc.visit?.steps.some((step) => step.n === change.shotStep && step.shot)) throw new ApiError('invalid_input', 'There is no screenshot of that step.')
  visual.shotStep = change.shotStep
}

function setFragment(doc: ReelDoc, visual: ReelVisual, change: VisualChange): void {
  if (change.from === undefined && change.to === undefined) return
  const length = keptRecording(doc)?.seconds ?? 0
  const from = Number(change.from ?? visual.from ?? 0)
  const to = Number(change.to ?? visual.to ?? 0)
  if (!insideRecording(from, to, length)) throw new ApiError('invalid_input', 'Choose where the fragment begins and ends inside the recording.')
  visual.from = from
  visual.to = Math.min(to, length)
}

/** Puts what the owner chose into the visual; only what `change` names is touched. */
export function choose(core: Core, video: { productId: Id; doc: ReelDoc }, visual: ReelVisual, change: VisualChange): void {
  const { doc, productId } = video
  if (change.source !== undefined && change.source !== visual.source) setSource(doc, visual, change.source)
  if (change.description !== undefined) visual.description = String(change.description).slice(0, DESCRIPTION_MAX)
  if (change.change !== undefined) visual.change = String(change.change).slice(0, DESCRIPTION_MAX)
  if (change.mediaId !== undefined && change.mediaId !== visual.mediaId) setPicture(core, productId, visual, change.mediaId)
  setPerson(core, visual, change)
  setFrame(doc, visual, change)
  setFragment(doc, visual, change)
}
