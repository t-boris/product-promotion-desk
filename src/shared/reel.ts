// AI video (feature ai-video-reel-creation-from-script-to-finished): a short video from a script to a finished file. What the window and the core
// say to each other about it. The stages follow one another (what to film, the site, the script, the visuals, the approval, the video), an
// unfinished video is kept and continued from the stage it reached, and nothing reaches a paid service before the owner approved the script and
// every visual and confirmed the price.

import type { Id } from './types'

/** The longest video, in seconds (REQ-012). */
export const REEL_MAX_SECONDS = 30
export const REEL_MAX_SCENES = 10
/** The shortest and the longest scene; a scene the video service animates is a whole number of seconds from 3 to 10 (the service's own limits). */
export const SCENE_MIN_SECONDS = 2
export const ANIMATED_MIN_SECONDS = 3
export const SCENE_MAX_SECONDS = 10
export const REEL_BRIEF_MAX = 2000
export const REEL_PLAN_MAX = 2000
export const VISIT_MAX_STEPS = 12
/** A moment of speech: how many characters are spoken in a second, at a calm pace. Only to warn that the words do not fit; the made voice decides. */
export const SPOKEN_CHARS_PER_SECOND = 15

export const REEL_SHAPES = ['9:16', '16:9', '1:1', '4:5'] as const
export type ReelShape = (typeof REEL_SHAPES)[number]

/** The pixels of the finished video. */
export const REEL_SIZE: Record<ReelShape, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 }
}

/** The browser window of a visit, in the page's own pixels: the finished size divided by `scale`, so that a captured pixel is a pixel of the video. */
export const VISIT_WINDOW: Record<ReelShape, { width: number; height: number; scale: number }> = {
  '9:16': { width: 540, height: 960, scale: 2 },
  '16:9': { width: 1280, height: 720, scale: 1.5 },
  '1:1': { width: 900, height: 900, scale: 1.2 },
  '4:5': { width: 720, height: 900, scale: 1.5 }
}

export type ReelStage = 'ask' | 'visit' | 'script' | 'visuals' | 'approval' | 'video'

// ───────────────────────────── the website visit ─────────────────────────────

export type VisitStepState = 'waiting' | 'running' | 'owner' | 'done' | 'failed' | 'refused' | 'skipped'

export interface VisitStep {
  /** From 1. */
  n: number
  title: string
  state: VisitStepState
  /** What the AI saw or did at this step, in the application's language; '' until it is done, and again after its screenshot was removed. */
  saw: string
  /** The page the step ended on, without its query and fragment. */
  url: string | null
  /** The screenshot taken when the step was done; null when there is none. */
  shot: { width: number; height: number } | null
  /** The owner removed the screenshot: its file and the record of the step are gone (DEC-113). */
  shotRemoved: boolean
  /** Where the step is in the recording, in seconds; null when it is not in it. */
  from: number | null
  to: number | null
}

export type VisitStopKind = 'refused' | 'no_sign_in' | 'failed' | 'owner' | 'interrupted'

export interface ReelRecording {
  seconds: number
  width: number
  height: number
  /** Where fragments were cut out, in seconds of the recording as it is now. */
  cuts: number[]
  approvedAt: string | null
  removed: boolean
}

export interface ReelVisit {
  state: 'running' | 'sign_in' | 'permission' | 'stopped' | 'done'
  shape: ReelShape
  engine: string
  startedAt: string
  /** The page the AI is on, without its query and fragment. */
  url: string | null
  steps: VisitStep[]
  /** What the AI waits for, when it is a press the owner must allow. */
  permission: { step: number; press: string; kind: 'buy' | 'publish' | 'delete' | 'submit' } | null
  stop: { step: number; kind: VisitStopKind; reason: string } | null
  /** The recording is running now (it pauses while the owner signs in or decides). */
  recordingNow: boolean
  recordedSeconds: number
  recording: ReelRecording | null
  /** The owner went on with what was captured before a stop, or wrote the script without the site. */
  carriedOn: 'captured' | 'without' | null
}

// ───────────────────────────── the script ─────────────────────────────

export type SceneKind = 'animated' | 'screenshot' | 'recording'

export interface ReelScene {
  id: Id
  kind: SceneKind
  seconds: number
  /** A short name of the scene ("Anna in the living room"). */
  title: string
  /** What is shown, what happens and what the voice says; the words are also the subtitles. */
  shown: string
  happens: string
  words: string
}

export interface ReelScript {
  scenes: ReelScene[]
  acceptedAt: string | null
  /** What it was written from. */
  basis: 'brief' | 'site' | 'site_partial'
}

// ───────────────────────────── the visuals ─────────────────────────────

export type VisualKind = 'character' | 'background' | 'object' | 'site'
export type VisualSource = 'ai' | 'own' | 'screenshot' | 'recording'
export type VisualState = 'empty' | 'queued' | 'drawing' | 'ready' | 'failed' | 'removed'
export type FrameMove = 'in' | 'out' | 'left' | 'right' | 'up' | 'down'

export interface ReelVisual {
  id: Id
  name: string
  kind: VisualKind
  sceneIds: Id[]
  source: VisualSource
  /** The AI draws this (source `ai`). */
  description: string
  /** The owner's picture (source `own`): an item of the product's library, and what the AI should change in it ('' keeps it as it is). */
  mediaId: Id | null
  mediaName: string
  change: string
  /** Whether the owner's picture shows a real person; a picture that does goes to no AI service before `consentAt` (REQ-013). */
  person: 'unknown' | 'no' | 'yes'
  consentAt: string | null
  /** The step whose screenshot is shown (source `screenshot`), how the frame moves over it and the point it moves to (0 to 1). */
  shotStep: number | null
  move: FrameMove
  focus: { x: number; y: number }
  /** The part of the recording that is shown (source `recording`), in seconds. */
  from: number | null
  to: number | null
  state: VisualState
  /** Why it could not be made, or why the description is refused; null otherwise. */
  problem: string | null
  /** Changes whenever the picture does, so that the screen asks for it again; null when there is none. */
  picture: string | null
  width: number | null
  height: number | null
  approvedAt: string | null
}

// ───────────────────────────── making the video ─────────────────────────────

export type PieceState = 'waiting' | 'making' | 'ready' | 'failed' | 'refused'

export interface ReelMaking {
  state: 'running' | 'failed' | 'done'
  voice: { state: PieceState; sceneId: Id | null; problem: string | null }
  scenes: { sceneId: Id; paid: boolean; state: PieceState; problem: string | null }[]
  assembly: { state: PieceState; problem: string | null }
}

/** One made version of a scene; the previous ones are kept (REQ-018). */
export interface ReelTake {
  id: Id
  sceneId: Id
  kind: SceneKind
  seconds: number
  createdAt: string
  /** What the owner asked to change, when it was made again. */
  remark: string
}

export interface ReelVideo {
  mediaId: Id
  name: string
  seconds: number
  width: number
  height: number
  createdAt: string
  /** No scene of it was animated by the video service. */
  siteOnly: boolean
}

export interface ReelRedo {
  sceneId: Id
  state: 'making' | 'compare' | 'failed'
  previousTakeId: Id
  newTakeId: Id | null
  problem: string | null
}

export interface ReelOrigin {
  kind: 'none' | 'idea' | 'session' | 'post'
  id: Id | null
  title: string
  /** How many pieces of the session's material can be used. */
  materials: number
}

export interface Reel {
  id: Id
  productId: Id
  title: string
  stage: ReelStage
  origin: ReelOrigin
  brief: string
  /** The idea, its chosen angle and the material of the session go into the script. */
  useOrigin: boolean
  shape: ReelShape | null
  site: { on: boolean; url: string; plan: string }
  /** The language of the voice-over and the subtitles (a code: ru, en), and the voice; null voice when no voice service is chosen. */
  language: string
  voice: string | null
  visit: ReelVisit | null
  script: ReelScript | null
  /** The AI is writing or changing the script now; why the last attempt failed. */
  scriptWork: 'writing' | 'changing' | null
  scriptProblem: string | null
  visuals: ReelVisual[]
  /** The owner approved the script and the visuals exactly as they are now; `stale` when something changed after an approval. */
  approval: { state: 'none' | 'approved' | 'stale'; at: string | null }
  making: ReelMaking | null
  /** The version of each scene that is in the video, and the earlier ones. */
  takes: ReelTake[]
  current: Record<Id, Id>
  redo: ReelRedo | null
  video: ReelVideo | null
  createdAt: string
  updatedAt: string
}

export interface ReelListItem {
  id: Id
  title: string
  stage: ReelStage
  busy: boolean
  approved: number
  visuals: number
  siteHost: string | null
  video: { seconds: number; mediaId: Id } | null
  updatedAt: string
}

/** A file of a video that the screen shows: pictures come as data addresses, moving ones in pieces. */
export type ReelFile = { kind: 'shot'; step: number } | { kind: 'visual'; visualId: Id } | { kind: 'recording' } | { kind: 'take'; takeId: Id }

// ───────────────────────────── the services, and what they cost ─────────────────────────────

export type ReelServiceRole = 'video' | 'voice'
export type ReelKeyState = 'none' | 'saved' | 'works' | 'refused'

export interface ReelVoice {
  id: string
  name: string
  gender: 'female' | 'male' | 'neutral'
  /** How it sounds, in one or two English words ("Bright"); translated by the window. */
  tone: string
}

export interface ReelServiceView {
  id: string
  role: ReelServiceRole
  /** The service's own name; never translated. */
  label: string
  chosen: boolean
  key: ReelKeyState
  /** Why the key does not work, in words. */
  problem: string | null
  /** Where the owner gets the key. */
  keyUrl: string
  /** For a voice service: what it offers. */
  languages: string[]
  voices: ReelVoice[]
}

export interface ReelServicesView {
  video: ReelServiceView[]
  voice: ReelServiceView[]
}

/** What is made: the whole video (only what is still missing is paid for), or one scene again. */
export type ReelScope = { kind: 'video' } | { kind: 'scene'; sceneId: Id; remark: string }

export interface ReelEstimate {
  /** Names exactly what was estimated: the start is refused when anything changed since. */
  key: string
  /** Null when nothing goes to the video service. */
  video: { service: string; usd: number | null; seconds: number; sceneNumbers: number[]; pictures: number; people: string[] } | null
  /** Null when the voice-over is already made. */
  voice: { service: string; usd: number | null; sceneNumbers: number[] } | null
  /** The scenes made on this computer from the site's material. */
  localSceneNumbers: number[]
  /** The scenes already made and kept. */
  keptSceneNumbers: number[]
  /** What is missing before anything can start; null when it can. */
  missing: 'video_service' | 'video_key' | 'voice_service' | 'voice_key' | null
}

/** The seconds of the whole script. */
export const scriptSeconds = (scenes: readonly Pick<ReelScene, 'seconds'>[]): number => scenes.reduce((sum, scene) => sum + scene.seconds, 0)

/** The seconds a scene's words need at a calm pace (the made voice decides in the end). */
export const wordsSeconds = (words: string): number => Math.ceil((words.trim().length / SPOKEN_CHARS_PER_SECOND) * 10) / 10

/** The largest part of a picture of `from` that has the shape `to`, as fractions of the picture (x, y, width, height), around a point. */
export function cropTo(from: { width: number; height: number }, to: { width: number; height: number }, focus = { x: 0.5, y: 0.5 }): { x: number; y: number; width: number; height: number } {
  const have = from.width / from.height
  const want = to.width / to.height
  const width = have > want ? want / have : 1
  const height = have > want ? 1 : have / want
  const place = (at: number, size: number): number => Math.min(1 - size, Math.max(0, at - size / 2))
  return { x: place(focus.x, width), y: place(focus.y, height), width, height }
}

/** How far a moving frame goes into a screenshot: a slow, calm movement. */
const ZOOM = 1.25

/** Where the moving frame is on the picture at the start and at the end, as fractions of the picture. */
export function frameWay(picture: { width: number; height: number }, size: { width: number; height: number }, move: FrameMove, focus: { x: number; y: number }): { from: { x: number; y: number; width: number }; to: { x: number; y: number; width: number } } {
  const whole = cropTo(picture, size, focus)
  const near = (x: number, y: number): { x: number; y: number; width: number } => {
    const width = whole.width / ZOOM
    const height = whole.height / ZOOM
    const place = (at: number, part: number): number => Math.min(1 - part, Math.max(0, at - part / 2))
    return { x: place(x, width), y: place(y, height), width }
  }
  const far = { x: whole.x, y: whole.y, width: whole.width }
  // A pan crosses the picture through the point: as far as the picture goes on each side, at most half a frame.
  const across = { x: whole.width / ZOOM / 2, y: whole.height / ZOOM / 2 }
  if (move === 'in') return { from: far, to: near(focus.x, focus.y) }
  if (move === 'out') return { from: near(focus.x, focus.y), to: far }
  if (move === 'left') return { from: near(focus.x + across.x, focus.y), to: near(focus.x - across.x, focus.y) }
  if (move === 'right') return { from: near(focus.x - across.x, focus.y), to: near(focus.x + across.x, focus.y) }
  if (move === 'up') return { from: near(focus.x, focus.y + across.y), to: near(focus.x, focus.y - across.y) }
  return { from: near(focus.x, focus.y - across.y), to: near(focus.x, focus.y + across.y) }
}

/** The part of a screenshot its scene ever shows: a frame that crosses the picture shows more of it one way than a frame that stands still. */
export function shownPart(picture: { width: number; height: number }, size: { width: number; height: number }, move: FrameMove, focus: { x: number; y: number }): { x: number; y: number; width: number; height: number } {
  const { from, to } = frameWay(picture, size, move, focus)
  const tall = (width: number): number => (width * picture.width * size.height) / size.width / picture.height
  const x = Math.min(from.x, to.x)
  const y = Math.min(from.y, to.y)
  return { x, y, width: Math.max(from.x + from.width, to.x + to.width) - x, height: Math.max(from.y + tall(from.width), to.y + tall(to.width)) - y }
}

/** Whether two shapes are the same but for a rounding of the pixels. */
export const sameShape = (a: { width: number; height: number }, b: { width: number; height: number }): boolean => Math.abs(a.width / a.height - b.width / b.height) < 0.02
