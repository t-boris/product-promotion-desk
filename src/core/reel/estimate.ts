// What making a video, or one scene of it again, will cost: shown to the owner before anything is paid for, and compared once more when it is confirmed.

import { ApiError } from '../../shared/api'
import { wordsSeconds, type ReelEstimate, type ReelScene, type ReelScope } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { VIDEO_USD_PER_SECOND, VOICE_USD_PER_SECOND } from './google'
import { isSpoken, lengthOf, ordered, orderedSeconds, picturesOf, requireApproved, sceneNumber, scenesOf, usable } from './scenes'
import type { ReelServices } from './services'
import { hashOf, type ReelDoc } from './store'

const numbersOf = (doc: ReelDoc, scenes: readonly ReelScene[]): number[] => scenes.map((scene) => sceneNumber(doc, scene.id))

function animatedScene(scenes: readonly ReelScene[], sceneId: Id): ReelScene {
  const scene = scenes.find((s) => s.id === sceneId)
  if (!scene || scene.kind !== 'animated') throw new ApiError('invalid_input', 'Only an animated scene is made again by the video service.')
  return scene
}

function videoCost(doc: ReelDoc, wanted: readonly ReelScene[], services: ReelServices): ReelEstimate['video'] {
  if (wanted.length === 0) return null
  const seconds = wanted.reduce((sum, scene) => sum + orderedSeconds(lengthOf(doc, scene)), 0)
  const pictures = wanted.flatMap((scene) => picturesOf(doc, scene.id))
  const people = [...new Set(pictures.filter((v) => v.source === 'own' && v.person === 'yes').map((v) => v.name))]
  return { service: services.label('video'), usd: Math.round(seconds * VIDEO_USD_PER_SECOND * 100) / 100, seconds, sceneNumbers: numbersOf(doc, wanted), pictures: new Set(pictures.map((v) => v.id)).size, people }
}

function voiceCost(doc: ReelDoc, silent: readonly ReelScene[], services: ReelServices): ReelEstimate['voice'] {
  if (silent.length === 0) return null
  const seconds = silent.reduce((sum, scene) => sum + wordsSeconds(scene.words), 0)
  return { service: services.label('voice'), usd: Math.max(0.01, Math.ceil(seconds * VOICE_USD_PER_SECOND * 100) / 100), sceneNumbers: numbersOf(doc, silent) }
}

function missingOf(services: ReelServices, animates: boolean): ReelEstimate['missing'] {
  // The voice is a part of every video: without its key nothing is made and nothing is paid for, even when the words are spoken already.
  const voice = services.missing('voice')
  if (voice) return `voice_${voice}`
  const video = animates ? services.missing('video') : null
  return video ? `video_${video}` : null
}

export function estimateOf(doc: ReelDoc, scope: ReelScope, services: ReelServices): ReelEstimate {
  requireApproved(doc)
  const scenes = scenesOf(doc)
  const one = scope.kind === 'scene' ? animatedScene(scenes, scope.sceneId) : null
  const animated = scenes.filter((scene) => scene.kind === 'animated')
  // What was ordered and not collected is paid for already; a scene made again is always a new order.
  const wanted = one ? [one] : animated.filter((scene) => !usable(doc, scene, lengthOf(doc, scene)) && !ordered(doc, scene, ''))
  const silent = one ? [] : scenes.filter((scene) => !isSpoken(doc, scene))
  const body: Omit<ReelEstimate, 'key'> = {
    video: videoCost(doc, wanted, services),
    voice: voiceCost(doc, silent, services),
    localSceneNumbers: numbersOf(doc, one ? [] : scenes.filter((scene) => scene.kind !== 'animated')),
    keptSceneNumbers: numbersOf(doc, animated.filter((scene) => !wanted.includes(scene))),
    missing: missingOf(services, wanted.length > 0)
  }
  return { key: hashOf([doc.own.approval?.hash, scope, body]), ...body }
}
