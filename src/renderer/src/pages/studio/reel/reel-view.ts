// What the screens of an AI video decide without the screen: which stage is shown, what stands in the way of the next one, the words of a state, and
// the part of a picture that stays in the frame. Everything here is pure and tested from src/main/reel-render.test.ts.

import {
  ANIMATED_MIN_SECONDS,
  REEL_MAX_SECONDS,
  REEL_SIZE,
  SCENE_MAX_SECONDS,
  SCENE_MIN_SECONDS,
  VISIT_WINDOW,
  cropTo,
  shownPart,
  sameShape,
  scriptSeconds,
  type Reel,
  type ReelScene,
  type ReelServiceView,
  type ReelServicesView,
  type ReelShape,
  type ReelVisit,
  type ReelVisual,
  type SceneKind,
  type VisitStep
} from '../../../../../shared/reel'

export interface Size {
  width: number
  height: number
}

export const SHAPE_NAME: Record<ReelShape, string> = { '9:16': 'Vertical', '16:9': 'Horizontal', '1:1': 'Square', '4:5': 'Portrait' }

/** The shape the video service makes for a shape of the video: it knows only the tall and the wide one, the rest is cropped (as the core asks for it). */
export const madeShape = (shape: ReelShape): ReelShape => (shape === '9:16' || shape === '4:5' ? '9:16' : '16:9')

/** A window this narrow may be shown the site's mobile version. */
export const isNarrow = (shape: ReelShape): boolean => VISIT_WINDOW[shape].width < 1000

/** The width of a frame that is `height` tall when it stands, and lower when it lies, so that wide frames do not take the whole row. */
export const frameWidth = (height: number, size: Size): number => Math.round((size.width > size.height ? height * 0.62 : height) * (size.width / size.height))

export const clock = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

/** A moment typed as "0:28" or "28", in seconds; null when it is neither. */
export function readClock(text: string): number | null {
  const parts = /^\s*(?:(\d{1,2}):)?(\d{1,3})\s*$/.exec(text)
  if (!parts) return null
  const seconds = Number(parts[2])
  if (parts[1] !== undefined && seconds > 59) return null
  return Number(parts[1] ?? 0) * 60 + seconds
}

/** The host of an address as the owner knows it ("vivaa.party"), or the text itself when it is no address. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** An address without its protocol: what a browser's address bar shows. */
export const shortUrl = (url: string): string => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')

/** Whether what was typed can be a site's address: a host with a dot, no spaces. The core reads it again. */
export function isSite(text: string): boolean {
  const typed = text.trim()
  if (typed === '' || /\s/.test(typed)) return false
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(typed) ? typed : `https://${typed}`)
    return (url.protocol === 'https:' || url.protocol === 'http:') && /\.[^.\s]{2,}$/.test(url.hostname)
  } catch {
    return false
  }
}

/** "1", "1 and 2", "1, 2, 3 and 6". */
export const numberList = (numbers: readonly number[]): string => (numbers.length < 2 ? numbers.join('') : `${numbers.slice(0, -1).join(', ')} and ${numbers[numbers.length - 1]}`)
/** "scene 4", "scenes 1 and 2". */
export const sceneList = (numbers: readonly number[]): string => `${numbers.length === 1 ? 'scene' : 'scenes'} ${numberList(numbers)}`
export const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

export const scenesOf = (reel: Reel): readonly ReelScene[] => reel.script?.scenes ?? []
/** The first scene a visual is in. */
export const sceneOfVisual = (reel: Reel, visual: Pick<ReelVisual, 'sceneIds'>): ReelScene | undefined => scenesOf(reel).find((scene) => visual.sceneIds.includes(scene.id))
/** The numbers (from 1) of the scenes a visual is in. */
export const sceneNumbers = (reel: Reel, ids: readonly string[]): number[] => scenesOf(reel).flatMap((scene, i) => (ids.includes(scene.id) ? [i + 1] : []))
export const numbersOf = (scenes: readonly Pick<ReelScene, 'kind'>[], kind: SceneKind): number[] => scenes.flatMap((scene, i) => (scene.kind === kind ? [i + 1] : []))
/** Every scene shows the site's own material: the video service is not needed (DEC-115). */
export const siteOnly = (reel: Reel): boolean => scenesOf(reel).length > 0 && scenesOf(reel).every((scene) => scene.kind !== 'animated')

// ───────────────────────────── the stages ─────────────────────────────

export type StepId = 'visit' | 'script' | 'visuals' | 'approval' | 'video'
export const STEPS: { id: StepId; label: string }[] = [
  { id: 'visit', label: 'Site' },
  { id: 'script', label: 'Script' },
  { id: 'visuals', label: 'Visuals' },
  { id: 'approval', label: 'Sign-off' },
  { id: 'video', label: 'Video' }
]

export const siteUsed = (reel: Reel): boolean => reel.visit !== null && reel.visit.carriedOn !== 'without'

/** The stage the header marks: the request belongs to the site while the site is to be visited, to the script otherwise. */
export function stepOf(reel: Reel): StepId {
  if (reel.stage === 'ask') return reel.site.on && reel.visit === null ? 'visit' : 'script'
  return reel.stage
}

/** What fills the page: the script's stage shows the request while there is no script yet (it is being written, or writing failed). */
export type Shown = 'ask' | 'visit' | 'visited' | 'script' | 'visuals' | 'approval' | 'making' | 'done'
export function shownOf(reel: Reel): Shown {
  switch (reel.stage) {
    case 'visit':
      return shownOfVisit(reel.visit)
    case 'script':
      return reel.script === null || reel.scriptWork === 'writing' ? 'ask' : 'script'
    case 'visuals':
    case 'approval':
      return reel.script === null ? 'ask' : reel.stage
    case 'video':
      return isMade(reel) ? 'done' : 'making'
    default:
      return 'ask'
  }
}
function shownOfVisit(visit: ReelVisit | null): Shown {
  if (visit === null) return 'ask'
  return visit.state === 'done' ? 'visited' : 'visit'
}
/** The video is there, and it is not being made again. */
const isMade = (reel: Reel): boolean => Boolean(reel.video) && (!reel.making || reel.making.state === 'done')

/** What a stage is called in the list of the videos. */
export const STAGE_NAME: Record<Reel['stage'], string> = { ask: 'Request', visit: 'Site', script: 'Script', visuals: 'Visuals', approval: 'Sign-off', video: 'Video' }

// ───────────────────────────── the visit ─────────────────────────────

export const visitSteps = (reel: Reel): readonly VisitStep[] => reel.visit?.steps ?? []
export const doneSteps = (visit: ReelVisit): VisitStep[] => visit.steps.filter((step) => step.state === 'done')
export const shotsOf = (visit: ReelVisit | null): VisitStep[] => (visit ? visit.steps.filter((step) => step.shot !== null && !step.shotRemoved) : [])
/** The numbers of the scenes that show the screenshot of a step. */
export const scenesOfShot = (reel: Reel, step: number): number[] =>
  sceneNumbers(
    reel,
    reel.visuals.filter((visual) => visual.source === 'screenshot' && visual.shotStep === step).flatMap((visual) => visual.sceneIds)
  )
/** The recording the video can use: made, and not removed. */
export const recordingOf = (reel: Reel) => (reel.visit?.recording && !reel.visit.recording.removed ? reel.visit.recording : null)
/** The core approves a part of the recording only once the whole of it was looked at. */
export const isUnwatched = (reel: Reel, visual: Pick<ReelVisual, 'source'>): boolean => visual.source === 'recording' && !recordingOf(reel)?.approvedAt
/** Something of the site can go into the video: a change of the shape crops it. */
export const hasSiteMaterial = (reel: Reel): boolean => shotsOf(reel.visit).length > 0 || recordingOf(reel) !== null
/** The visit stopped before anything was captured (the site did not open): there is nothing to go on with. */
export const nothingCaptured = (visit: ReelVisit): boolean => doneSteps(visit).length === 0 && shotsOf(visit).length === 0

// ───────────────────────────── the script ─────────────────────────────

export const shortestScene = (kind: SceneKind): number => (kind === 'animated' ? ANIMATED_MIN_SECONDS : SCENE_MIN_SECONDS)
const fits = (scene: Pick<ReelScene, 'kind' | 'seconds'>): boolean =>
  Number.isFinite(scene.seconds) && scene.seconds >= shortestScene(scene.kind) && scene.seconds <= SCENE_MAX_SECONDS && (scene.kind !== 'animated' || Number.isInteger(scene.seconds))
export const sceneTooLong = (scene: Pick<ReelScene, 'kind' | 'seconds'>): boolean => !fits(scene)

/** Why the script cannot be accepted, or null. */
export function scriptBlock(scenes: readonly ReelScene[]): string | null {
  const total = scriptSeconds(scenes)
  if (total > REEL_MAX_SECONDS) return `The script is ${Math.round((total - REEL_MAX_SECONDS) * 10) / 10} s longer than 30 seconds. Shorten the scenes, or ask the AI to make it shorter.`
  const wrong = scenes.findIndex(sceneTooLong)
  if (wrong >= 0) return `Scene ${wrong + 1} must last from ${shortestScene(scenes[wrong].kind)} to ${SCENE_MAX_SECONDS} whole seconds.`
  if (scenes.some((scene) => scene.words.trim() === '')) return 'Every scene needs its words: the voice says them and the subtitles show them.'
  return null
}

// ───────────────────────────── the visuals ─────────────────────────────

export const KIND_NAME: Record<ReelVisual['kind'], string> = { character: 'Character', background: 'Backdrop', object: 'Object', site: 'From the site' }
export const isSiteVisual = (visual: Pick<ReelVisual, 'source'>): boolean => visual.source === 'screenshot' || visual.source === 'recording'
export const kindOf = (visual: ReelVisual): string => (visual.source === 'screenshot' ? 'Screenshot' : visual.source === 'recording' ? 'Screen recording' : KIND_NAME[visual.kind])
export const madeOf = (visual: ReelVisual): string => (visual.source === 'own' ? 'made from your picture' : visual.source === 'ai' ? 'made by the AI' : 'captured on the site')

export type VisualMark = 'approved' | 'waits' | 'drawing' | 'queued' | 'failed' | 'removed' | 'empty'
export function markOf(visual: ReelVisual): VisualMark {
  if (visual.state === 'removed') return 'removed'
  if (visual.state === 'queued' || visual.state === 'drawing' || visual.state === 'failed' || visual.state === 'empty') return visual.state
  return visual.approvedAt ? 'approved' : 'waits'
}
export const isApproved = (visual: ReelVisual): boolean => markOf(visual) === 'approved'

/** What stops the visuals from being prepared, in words, or null. The name of the visual (or of its picture) is given apart: it is the owner's own. */
export interface PlanBlock {
  before: string
  name: string
  after: string
}
export function planBlock(visuals: readonly ReelVisual[]): PlanBlock | null {
  for (const visual of visuals) {
    const block = visualBlock(visual)
    if (block) return block
  }
  return null
}
function visualBlock(visual: ReelVisual): PlanBlock | null {
  const own = visual.source === 'own' ? ownPictureBlock(visual) : null
  if (own) return own
  if (visual.source === 'ai' && visual.state === 'empty' && visual.problem) return { before: 'Change the description of', name: visual.name, after: '' }
  if (visual.state === 'removed') return { before: 'Choose a replacement for', name: visual.name, after: '' }
  return null
}
function ownPictureBlock(visual: ReelVisual): PlanBlock | null {
  if (!visual.mediaId) return { before: 'Choose a picture for', name: visual.name, after: 'or another source.' }
  if (visual.person === 'unknown') return { before: 'Say whether there is a real person in', name: visual.mediaName, after: '' }
  if (visual.person === 'yes' && !visual.consentAt) return { before: 'Confirm the consent of the person in', name: visual.mediaName, after: 'or choose another source.' }
  return null
}

/** The page opens on the choice of the sources until something was drawn; a video made of the site's material alone has nothing to draw. */
export const startsWithSources = (visuals: readonly ReelVisual[]): boolean => {
  const drawn = visuals.filter((visual) => !isSiteVisual(visual))
  return drawn.length > 0 && drawn.every((visual) => visual.state === 'empty')
}

/** The part of a visual that stays in the frame of the video, or null when all of it does. `way`: how the frame moves over a screenshot. */
export function keptPart(from: Size | null, shape: ReelShape | null, way?: Pick<ReelVisual, 'move' | 'focus'>): { x: number; y: number; width: number; height: number } | null {
  if (!from || !shape || sameShape(from, REEL_SIZE[shape])) return null
  return way ? shownPart(from, REEL_SIZE[shape], way.move, way.focus) : cropTo(from, REEL_SIZE[shape])
}
export const isCropped = (reel: Reel): { site: boolean; made: boolean } => {
  const made = reel.visuals.some((visual) => !isSiteVisual(visual)) && reel.shape !== null && madeShape(reel.shape) !== reel.shape
  return { site: hasSiteMaterial(reel) && reel.visit !== null && reel.shape !== null && reel.visit.shape !== reel.shape, made }
}

// ───────────────────────────── the services ─────────────────────────────

export const chosenService = (services: ReelServicesView | undefined, role: 'video' | 'voice'): ReelServiceView | null => services?.[role].find((service) => service.chosen) ?? null
export const keyWorks = (service: ReelServiceView): boolean => service.key === 'works' || service.key === 'saved'

export type Lack = 'video_service' | 'video_key' | 'voice_service' | 'voice_key'
/** What is missing before the video can be made; null while the services are not known yet. */
export function lackOf(reel: Reel, services: ReelServicesView | undefined): Lack | null {
  if (!services) return null
  if (!siteOnly(reel)) {
    const video = chosenService(services, 'video')
    if (!video) return 'video_service'
    if (!keyWorks(video)) return 'video_key'
  }
  const voice = chosenService(services, 'voice')
  if (!voice) return 'voice_service'
  return keyWorks(voice) ? null : 'voice_key'
}

// ───────────────────────────── money ─────────────────────────────

const dollars = (usd: number): string => (usd > 0 && usd < 0.01 ? 'less than $0.01' : `about $${usd.toFixed(2)}`)
/** A price is an estimate, never exact; null is said in words. */
export const priceText = (usd: number | null): string => (usd === null ? 'Cannot be estimated' : usd === 0 ? '$0' : dollars(usd))
/** A part of the price: null when the video does without it; its `usd` is null when it cannot be estimated. */
type PricePart = { usd: number | null } | null
const knownUsd = (part: PricePart): number => part?.usd ?? 0
/** The price of both parts. With neither of them estimated nothing is known, and that is what is said. */
export function totalText(video: PricePart, voice: PricePart): string {
  const known = knownUsd(video) + knownUsd(voice)
  if (video?.usd === null) return known > 0 ? `$${known.toFixed(2)} and the price of the video` : 'Cannot be estimated'
  if (voice?.usd === null) return known > 0 ? `$${known.toFixed(2)} and the price of the voice-over` : 'Cannot be estimated'
  return priceText(known)
}

/** A language in its own name ("Русский"). */
export function languageName(code: string): string {
  try {
    return upperFirst(new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code)
  } catch {
    return code
  }
}

/** Short descriptions one after another, each ended as a sentence whether its author ended it or not. */
export const asSentences = (...parts: string[]): string =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (/[.!?…]$/.test(part) ? part : `${part}.`))
    .join(' ')
