// What the scenes of an AI video are made from, and what is made already: read from the video's document only, nothing is changed or waited for here.

import { ApiError } from '../../shared/api'
import { ANIMATED_MIN_SECONDS, REEL_MAX_SECONDS, SCENE_MAX_SECONDS, wordsSeconds, type ReelScene, type ReelVisual } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { SPEECH_TAIL, timing } from './assembly'
import { ServiceError, VIDEO_MAX_PICTURES, serviceShape } from './google'
import { GOOGLE } from './services'
import { approvalHash, hashOf, type ReelDoc, type StoredTake } from './store'

export const words = (error: unknown): string => (error instanceof Error ? error.message : String(error))
export const refusedBy = (error: unknown): 'failed' | 'refused' => (error instanceof ServiceError && error.kind === 'refused' ? 'refused' : 'failed')

export const scenesOf = (doc: ReelDoc): ReelScene[] => doc.script?.scenes ?? []
/** The number of a scene as the owner sees it, from 1. */
export const sceneNumber = (doc: ReelDoc, sceneId: Id): number => scenesOf(doc).findIndex((scene) => scene.id === sceneId) + 1

export function requireApproved(doc: ReelDoc): void {
  if (!doc.script?.acceptedAt || scenesOf(doc).length === 0) throw new ApiError('invalid_state', 'Accept the script first.')
  if (!doc.own.approval || doc.own.approval.hash !== approvalHash(doc)) throw new ApiError('invalid_state', 'Approve the script and the visuals first: something changed since, or they were not approved yet.')
}

// ───────────────────────────── the voice ─────────────────────────────

export const voiceHash = (doc: Pick<ReelDoc, 'voice' | 'language'>, scene: Pick<ReelScene, 'words'>): string => hashOf([scene.words, doc.voice, doc.language, GOOGLE])

/** The words of the scene are spoken already, in the voice and the language chosen now. */
export const isSpoken = (doc: ReelDoc, scene: ReelScene): boolean => doc.own.voices[scene.id]?.hash === voiceHash(doc, scene)

/** How long each scene will be, from the words already spoken or, before that, from their number of letters. */
export const lengthOf = (doc: ReelDoc, scene: ReelScene): number => {
  const voice = doc.own.voices[scene.id]
  const spoken = voice && voice.hash === voiceHash(doc, scene) ? voice.seconds : wordsSeconds(scene.words)
  return Math.max(scene.seconds, spoken + SPEECH_TAIL)
}

/** How long the scenes are now that the words are spoken; null when they cannot fit. */
export function fitOf(doc: ReelDoc): { seconds: number[]; tempo: number } | null {
  const scenes = scenesOf(doc)
  const fit = timing(scenes.map((scene) => scene.seconds), scenes.map((scene) => doc.own.voices[scene.id]?.seconds ?? 0), REEL_MAX_SECONDS)
  return fit && fit.seconds.every((seconds, i) => scenes[i]?.kind !== 'animated' || seconds <= SCENE_MAX_SECONDS + 0.5) ? fit : null
}

// ───────────────────────────── the pictures ─────────────────────────────

const visualsOf = (doc: ReelDoc, sceneId: Id): ReelVisual[] => doc.visuals.filter((visual) => visual.sceneIds.includes(sceneId))
/** The pictures of an animated scene, the people first: the service takes a limited number. */
export const picturesOf = (doc: ReelDoc, sceneId: Id): ReelVisual[] => {
  const order = { character: 0, background: 1, object: 2, site: 3 }
  return visualsOf(doc, sceneId).filter((v) => v.source === 'ai' || v.source === 'own').sort((a, b) => order[a.kind] - order[b.kind]).slice(0, VIDEO_MAX_PICTURES)
}
export const siteOf = (doc: ReelDoc, sceneId: Id): ReelVisual | null => visualsOf(doc, sceneId).find((v) => v.source === 'screenshot' || v.source === 'recording') ?? null

/** What a scene is made from. Its length is not a part of it: a made scene that is long enough is cut, not ordered again. */
export function sceneHash(doc: ReelDoc, scene: ReelScene): string {
  if (scene.kind === 'animated') return hashOf(['animated', scene.shown, scene.happens, picturesOf(doc, scene.id).map((v) => v.picture), serviceShape(doc.shape ?? '9:16'), doc.own.style])
  const site = siteOf(doc, scene.id)
  return hashOf([scene.kind, site?.picture, site?.shotStep, site?.move, site?.focus, site?.from, site?.to, doc.shape])
}

// ───────────────────────────── the made versions ─────────────────────────────

export const storedTake = (doc: ReelDoc, takeId: Id | undefined): StoredTake | null => {
  const take = doc.takes.find((t) => t.id === takeId)
  const own = take ? doc.own.takes[take.id] : undefined
  return take && own ? { ...take, ...own } : null
}

/** The whole seconds a scene is ordered with at the video service. */
export const orderedSeconds = (seconds: number): number => Math.min(SCENE_MAX_SECONDS, Math.max(ANIMATED_MIN_SECONDS, Math.ceil(seconds - 0.05)))

/** The version of an animated scene that can be used as it is: made from the same script and pictures, and long enough (a moment short is held). */
export function usable(doc: ReelDoc, scene: ReelScene, seconds: number): StoredTake | null {
  const take = storedTake(doc, doc.current[scene.id])
  return take && take.raw && take.hash === sceneHash(doc, scene) && take.rawSeconds >= seconds - 0.6 ? take : null
}

/** A scene that was ordered and paid for, and is still to be collected. */
export const ordered = (doc: ReelDoc, scene: ReelScene, remark: string): boolean => doc.own.orders[scene.id]?.hash === sceneHash(doc, scene) && doc.own.orders[scene.id]?.remark === remark

/** The versions of the scenes and the words that a video put together now would have in it. */
export function assembledFrom(doc: ReelDoc): string {
  return hashOf([scenesOf(doc).map((scene) => [scene.id, doc.current[scene.id], doc.own.voices[scene.id]?.hash]), doc.shape])
}
