// The world of the tests of an AI video's criteria: the application's core with the two services played, a key of its own for each, and with either a
// stand-in for the program that makes the video or the program itself. Not imported by production code.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Reel, ReelScope, ReelShape, ReelVisit, VisitStep } from '../../shared/reel'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import type { HttpPort, HttpRequest, ProcessRunner, ReelTools, SubtitleDrawer } from '../ports'
import { FakeVisitPage, MemorySecretStore, sizedMp4Bytes, type FakeEngine } from '../testing/fakes'
import { ReelStore } from './store'

export const PICTURE = join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png')
export const VIDEO_KEY = 'AQ.video-key-0123456789abcdefghij'
export const VOICE_KEY = 'AQ.voice-key-0123456789abcdefghij'
export const NEXT_KEY = 'AQ.next-key-0123456789abcdefghijk'

type Call = World['core']['router']['call']
type Request = { model?: string; input?: { type: string; text?: string; data?: string; content?: { text: string }[] }[]; generation_config?: { speech_config: { voice: string }[] }; response_format?: { duration?: string; aspect_ratio?: string } }

export interface Play {
  /** The sound for some words, and the film for the scene ordered with a prompt; null: the service refuses. */
  say: (words: string) => Buffer | null
  film: (prompt: string) => Buffer | null
  /** Only for the stand-in of the program: how long every spoken scene is, and whether the putting together works. */
  spoken: number
  assembles: boolean
  /** Whether a clip of a scene can be made. */
  clips: boolean
}

export interface ReelWorld {
  world: World
  dataDir: string
  secrets: MemorySecretStore
  /** Everything that was sent to a service, and the commands that were run on this computer. */
  sent: HttpRequest[]
  commands: string[]
  subtitles: { text: string; size: { width: number; height: number } }[]
  play: Play
  engine: FakeEngine
  store: () => ReelStore
  call: Call
  /** The application closed and opened again on the same data. */
  restart: () => Promise<void>
  close: () => Promise<void>
  keys: (...roles: ('video' | 'voice')[]) => Promise<void>
  until: (id: string, done: (reel: Reel) => boolean) => Promise<Reel>
  /** How many times a browser was opened for a visit. */
  browserVisits: () => number
  spokenWords: () => string[]
  orders: () => { prompt: string; pictures: string[]; key: string }[]
}

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body), headers: {} })
const made = (type: 'audio' | 'video', bytes: Buffer) => answer(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type, data: bytes.toString('base64') }] }] })

const requestOf = (request: HttpRequest): Request | undefined => request.json as Request | undefined
/** The words to be spoken, and the prompt of a scene, as they stand in a request. */
const wordsIn = (body: Request | undefined): string => body?.input?.[0]?.content?.[0]?.text ?? ''
const promptIn = (body: Request | undefined): string => body?.input?.at(-1)?.text ?? ''
const keyIn = (request: HttpRequest): string => request.headers?.['x-goog-api-key'] ?? ''

/** The two services, played: a key is checked, words are spoken at once, a scene is ordered and then asked about. */
function playedServices(play: Play, sent: HttpRequest[]): HttpPort {
  const ordered: string[] = []
  const checked = (key: string) => ([VIDEO_KEY, VOICE_KEY, NEXT_KEY].includes(key) ? answer(200, { name: 'm' }) : answer(401, { error: { code: 401, message: 'API key not valid' } }))
  const spoken = (words: string) => {
    const sound = play.say(words)
    return sound ? made('audio', sound) : answer(400, { error: { code: 'prohibited_content', message: 'The words are not allowed.' } })
  }
  const filmed = (prompt: string) => {
    const film = play.film(prompt)
    return film ? made('video', film) : answer(200, { status: 'failed', errors: [{ code: 'safety', message: 'Shows a recognizable person.' }] })
  }
  return {
    request: async (request: HttpRequest) => {
      sent.push(request)
      const body = requestOf(request)
      if (request.url.includes('/models/')) return checked(keyIn(request))
      if (body?.model?.includes('tts')) return spoken(wordsIn(body))
      if (request.method === 'POST') return answer(200, { id: `order-${ordered.push(promptIn(body)) - 1}`, status: 'in_progress' })
      return filmed(ordered[Number(/order-(\d+)/.exec(request.url)?.[1])] ?? '')
    }
  } as HttpPort
}

/** The program that makes a video, stood in for: it writes a file of the asked length and reads the lengths of the files it wrote. */
function standIn(play: Play): ProcessRunner {
  const lengths = new Map<string, number>()
  return async ({ args }) => {
    const out = args.at(-1) as string
    const input = args[args.indexOf('-i') + 1] as string
    const exited = (stderr = '', exitCode = 0) => ({ outcome: 'exited' as const, exitCode, stdout: '', stderr })
    if (out === '-') return exited(`Stream #0:0: Video: h264, yuv420p, 720x1280\nframe=300 time=00:00:${(lengths.get(input) ?? 10).toFixed(2)} bitrate`)
    if (args.includes('-/filter_complex') && !play.assembles) return exited('No space left on device', 1)
    if (out.includes('/take-') && !play.clips) return exited('No space left on device', 1)
    writeFileSync(out, out.endsWith('.wav') ? 'RIFF' : sizedMp4Bytes(1080, 1920, { tag: `${out}${lengths.size}` }))
    lengths.set(out, out.endsWith('.wav') ? play.spoken : Number(args[args.indexOf('-t') + 1]))
    return exited()
  }
}

interface WorldOptions {
  /** The program itself; without it a stand-in that makes files in no time. */
  real?: Pick<ReelTools, 'ffmpeg' | 'run'>
  subtitle?: SubtitleDrawer
}

/** The tools of this computer, with every command and every subtitle written down. */
function watchedTools(options: WorldOptions, play: Play, seen: Pick<ReelWorld, 'commands' | 'subtitles'>): ReelTools {
  const run: ProcessRunner = options.real?.run ?? standIn(play)
  return {
    ffmpeg: options.real?.ffmpeg ?? '/app/ffmpeg',
    run: (task) => {
      seen.commands.push(task.command)
      return run(task)
    },
    subtitle: async (text, size) => {
      seen.subtitles.push({ text, size })
      return options.subtitle ? options.subtitle(text, size) : Buffer.from('png')
    }
  }
}

/** The owner's key given to each of these services. */
async function giveKeys(call: Call, roles: readonly ('video' | 'voice')[]): Promise<void> {
  for (const role of roles) await call('reels.services.setKey', { role, serviceId: 'google-gemini', key: role === 'video' ? VIDEO_KEY : VOICE_KEY })
}

/** Asks for a video again and again until it is as expected. */
async function waitFor(call: Call, id: string, done: (reel: Reel) => boolean, patienceMs: number): Promise<Reel> {
  const end = Date.now() + patienceMs
  while (Date.now() < end) {
    const reel = await call('reels.get', { id })
    if (done(reel)) return reel
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`The video did not get there: ${JSON.stringify(await call('reels.get', { id }), null, 1)}`)
}

export function reelWorld(options: WorldOptions = {}): ReelWorld {
  const dataDir = mkdtempSync(join(tmpdir(), 'ppd-reel-'))
  const dbPath = join(dataDir, 'test.db')
  const secrets = new MemorySecretStore()
  const play: Play = { say: () => Buffer.from('RIFF'), film: (prompt) => sizedMp4Bytes(720, 1280, { tag: prompt }), spoken: 1.5, assembles: true, clips: true }
  const sent: HttpRequest[] = []
  const commands: string[] = []
  const subtitles: ReelWorld['subtitles'] = []
  const http = playedServices(play, sent)
  const reel = watchedTools(options, play, { commands, subtitles })
  let visits = 0
  const open = (): World => {
    const world = makeWorld({ deps: { dataDir, dbPath, secrets, http, sleep: () => new Promise((resolve) => setTimeout(resolve, 1)), reel } })
    Object.assign(world.browser, { openVisit: async () => (visits++, new FakeVisitPage()) })
    return world
  }
  const call = ((method: never, args: never) => self.world.core.router.call(method, args)) as Call
  const posted = (what: string): HttpRequest[] => sent.filter((r) => r.method === 'POST' && (requestOf(r)?.model ?? '').includes(what))
  const first = open()
  const self: ReelWorld = {
    world: first,
    dataDir,
    secrets,
    sent,
    commands,
    subtitles,
    play,
    engine: first.engine,
    store: () => new ReelStore(self.world.core),
    call,
    restart: async () => {
      await self.world.core.shutdown()
      const { product } = self.world
      self.world = open()
      self.world.product = product
      self.engine = self.world.engine
    },
    close: async () => {
      await closeWorld(self.world)
      rmSync(dataDir, { recursive: true, force: true })
    },
    keys: (...roles) => giveKeys(call, roles.length > 0 ? roles : ['video', 'voice']),
    until: (id, done) => waitFor(call, id, done, options.real ? 150_000 : 5_000),
    browserVisits: () => visits,
    spokenWords: () => posted('tts').map((r) => wordsIn(requestOf(r))),
    orders: () => posted('omni').map((r) => ({ prompt: promptIn(requestOf(r)), pictures: (requestOf(r)?.input ?? []).flatMap((part) => (part.data ? [part.data] : [])), key: keyIn(r) }))
  }
  return self
}

export const animated = (n: number, extra: object = {}) => ({ kind: 'animated', seconds: 3, title: `Scene ${n}`, shown: `Anna in the living room ${n}`, happens: 'She looks around', words: `Words of scene ${n}.`, ...extra })
export const screenshot = (n: number, step: number, extra: object = {}) => animated(n, { kind: 'screenshot', shown: `The page of step ${step}`, step, move: 'in', focus: { x: 0.5, y: 0.5 }, ...extra })
export const recording = (n: number, from: number, to: number, extra: object = {}) => animated(n, { kind: 'recording', shown: 'The page moves', from, to, ...extra })

/** What the engine answers for a script; the pictures it names are one person and one place in every animated scene. */
export function answers(engine: FakeEngine, scenes: readonly { kind: string }[]): void {
  const numbers = scenes.flatMap((scene, i) => (scene.kind === 'animated' ? [i + 1] : []))
  engine
    .on('reel.script', JSON.stringify({ title: 'A party at home', scenes }))
    .on('reel.visuals', JSON.stringify({ style: 'Warm light', visuals: [{ id: null, name: 'Anna', kind: 'character', scenes: numbers, description: 'A woman of 35, dark hair' }, { id: null, name: 'Living room', kind: 'background', scenes: numbers, description: 'A bright living room' }] }))
    .on('reel.people', JSON.stringify({ refused: [] }))
    .on('reel.directions', (task) => JSON.stringify({ scenes: [...task.prompt.matchAll(/^Scene (\d+)$/gm)].map((m) => ({ n: Number(m[1]), direction: `Direction of scene ${m[1]}.` })) }))
    .on('reel.picture', (task) => {
      writeFileSync(join(task.makeFiles?.dir as string, 'picture.png'), readFileSync(PICTURE))
      return 'done'
    })
}

export interface Captured {
  shots: { bytes: Buffer; width: number; height: number }[]
  recording: { bytes: Buffer; seconds: number; width: number; height: number } | null
  /** The visit stopped at a step after these. */
  stopped?: boolean
  shape?: ReelShape
}

/** A visit as it is kept, with its files; how a visit gets there is tested apart (visits.test.ts, visit-runner.test.ts). */
export function captured(reels: ReelWorld, id: string, material: Captured): void {
  const store = reels.store()
  mkdirSync(store.folder(id), { recursive: true })
  store.edit(id, (doc) => {
    material.shots.forEach((shot, i) => {
      writeFileSync(store.path(id, `shot-${i + 1}.png`), shot.bytes)
      doc.own.shots[String(i + 1)] = `shot-${i + 1}.png`
    })
    if (material.recording) {
      writeFileSync(store.path(id, 'recording.mp4'), material.recording.bytes)
      doc.own.recording = 'recording.mp4'
    }
    const steps: VisitStep[] = material.shots.map((shot, i) => ({ n: i + 1, title: `Step ${i + 1}`, state: 'done', saw: `Seen at step ${i + 1}`, url: null, shot: { width: shot.width, height: shot.height }, shotRemoved: false, from: i * 2, to: i * 2 + 2 }))
    if (material.stopped) steps.push({ n: steps.length + 1, title: 'Send the request', state: 'refused', saw: '', url: null, shot: null, shotRemoved: false, from: null, to: null })
    const visit: ReelVisit = {
      state: material.stopped ? 'stopped' : 'done', shape: material.shape ?? '9:16', engine: 'Fake', startedAt: '2026-12-01T10:00:00.000Z', url: null, permission: null, recordingNow: false, recordedSeconds: material.recording?.seconds ?? 0, carriedOn: null,
      stop: material.stopped ? { step: steps.length, kind: 'refused', reason: 'You did not allow this press.' } : null,
      recording: material.recording ? { seconds: material.recording.seconds, width: material.recording.width, height: material.recording.height, cuts: [], approvedAt: null, removed: false } : null,
      steps
    }
    doc.site = { on: true, url: 'https://example.com/', plan: 'Look at the calendar' }
    doc.visit = visit
  })
}

/** A video whose script is written, from the request and, when there is some, from the material of a visit. */
export async function scripted(reels: ReelWorld, scenes: readonly { kind: string }[], options: { material?: Captured; shape?: ReelShape } = {}): Promise<Reel> {
  const { call } = reels
  answers(reels.engine, scenes)
  const { id } = await call('reels.create', { productId: reels.world.product.id, origin: { kind: 'none' } })
  await call('reels.update', { id, brief: 'How to book a party' })
  await call('reels.shape', { id, shape: options.shape ?? options.material?.shape ?? '9:16' })
  if (options.material) captured(reels, id, options.material)
  if (options.material?.stopped) await call('reels.visit.next', { id, next: 'captured' })
  else await call('reels.script.write', { id })
  const reel = await reels.until(id, (r) => r.scriptWork === null)
  if (!reel.script) throw new Error(reel.scriptProblem ?? 'no script')
  return reel
}

/** The script accepted, its pictures drawn; nothing is approved yet. */
export async function prepared(reels: ReelWorld, id: string): Promise<Reel> {
  await reels.call('reels.script.accept', { id })
  await reels.call('reels.visuals.prepare', { id })
  return reels.until(id, (r) => r.visuals.every((v) => v.state !== 'queued' && v.state !== 'drawing'))
}

/** Everything the owner approves, one after another as on the screen, and then the whole. */
export async function approved(reels: ReelWorld, id: string): Promise<Reel> {
  const { call } = reels
  const reel = await call('reels.get', { id })
  if (reel.visit?.recording && !reel.visit.recording.removed) await call('reels.recording.approve', { id, approved: true })
  for (const visual of reel.visuals) await call('reels.visuals.approve', { id, visualId: visual.id, approved: true })
  return call('reels.approve', { id })
}

export async function make(reels: ReelWorld, id: string, scope: ReelScope = { kind: 'video' }): Promise<Reel> {
  const { key } = await reels.call('reels.estimate', { id, scope })
  await reels.call('reels.make', { id, scope, key })
  return settled(reels, id)
}
export const settled = (reels: ReelWorld, id: string): Promise<Reel> => reels.until(id, (r) => r.making?.state !== 'running' && r.redo?.state !== 'making')

/** The finished file in the library. */
export async function finished(reels: ReelWorld, reel: Reel): Promise<string> {
  const item = (await reels.call('media.list', { productId: reel.productId })).find((one) => one.id === reel.video?.mediaId)
  if (!item || !existsSync(item.path)) throw new Error(`There is no finished video: ${JSON.stringify(reel.making)}`)
  return item.path
}
