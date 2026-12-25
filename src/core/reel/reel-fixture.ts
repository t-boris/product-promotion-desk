// What the tests of an AI video share: the services and the program that are played here, and the way of a video up to a step. Not imported by
// production code. The variables below belong to the running test: openReels() gives every test new ones.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Reel, ReelScope } from '../../shared/reel'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import type { HttpPort, HttpRequest, ProcessRunner } from '../ports'
import { MemorySecretStore, sizedMp4Bytes, type FakeEngine } from '../testing/fakes'

export const PICTURE = join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png')
export const KEY = 'AQ.test-key-0123456789abcdefghij'

export let world: World
export let dataDir: string
let secrets: MemorySecretStore
export let sent: HttpRequest[]
/** What the played services do; tests change it. */
export let play: { spoken: number; video: 'ok' | 'refused' | 'silent' | 'money'; voice: 'ok' | 'refused'; assembly: 'ok' | 'fails' }
let lengths: Map<string, number>

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body), headers: {} })
const made = (type: 'audio' | 'video', bytes: Buffer) => answer(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type, data: bytes.toString('base64') }] }] })
const keyAnswer = (key: string | undefined) => (key === KEY ? answer(200, { name: 'm' }) : answer(401, { error: { code: 401, message: `API key not valid: ${key}` } }))
const voiceAnswer = () => (play.voice === 'ok' ? made('audio', Buffer.from('RIFF')) : answer(400, { error: { code: 'prohibited_content', message: 'The words are not allowed.' } }))
const orderAnswer = () => (play.video === 'money' ? answer(402, { error: { code: 'payment_required', message: 'Your prepayment credits are depleted.' } }) : answer(200, { id: `order-${sent.length}`, status: 'in_progress' }))
function videoAnswer() {
  if (play.video === 'refused') return answer(200, { status: 'failed', errors: [{ code: 'safety', message: 'Shows a recognizable person.' }] })
  if (play.video === 'silent') return answer(503, { error: { code: 'unavailable', message: 'busy' } })
  return made('video', sizedMp4Bytes(720, 1280, { tag: String(sent.length) }))
}
const http: HttpPort = {
  request: async (request: HttpRequest) => {
    sent.push(request)
    const body = request.json as { model?: string } | undefined
    if (request.url.includes('/models/')) return keyAnswer(request.headers?.['x-goog-api-key'])
    if (body?.model?.includes('tts')) return voiceAnswer()
    return request.method === 'POST' ? orderAnswer() : videoAnswer()
  }
} as HttpPort

/** ffmpeg, stood in for: it writes a file of the asked length and reads the lengths of the files it wrote. */
const program: ProcessRunner = async (options) => {
  const { args } = options
  const out = args.at(-1) as string
  const input = args[args.indexOf('-i') + 1] as string
  if (out === '-') return { outcome: 'exited', exitCode: 0, stdout: '', stderr: `Stream #0:0: Video: h264, yuv420p, 720x1280\nframe=1 time=00:00:${(lengths.get(input) ?? 5).toFixed(2)} bitrate` }
  if (args.includes('-/filter_complex') && play.assembly === 'fails') return { outcome: 'exited', exitCode: 1, stdout: '', stderr: 'No space left on device' }
  writeFileSync(out, out.endsWith('.wav') ? 'RIFF' : sizedMp4Bytes(1080, 1920, { tag: args.filter((arg, i) => args[i - 1] === '-i').join() }))
  const tempo = /atempo=([\d.]+)/.exec(args.join(' '))
  lengths.set(out, out.endsWith('.wav') ? play.spoken / Number(tempo?.[1] ?? 1) : Number(args[args.indexOf('-t') + 1]))
  return { outcome: 'exited', exitCode: 0, stdout: '', stderr: '' }
}

export const scene = (n: number, extra: object = {}) => ({ kind: 'animated', seconds: 5, title: `Scene ${n}`, shown: `Anna in the living room ${n}`, happens: 'She looks around', words: `Words of scene number ${n}.`, ...extra })
export const engine = (): FakeEngine => world.engine

/** Before every test: a folder, services that answer well, and the application open on them. */
export function openReels(): void {
  dataDir = mkdtempSync(join(tmpdir(), 'ppd-reel-'))
  secrets = new MemorySecretStore()
  sent = []
  lengths = new Map()
  play = { spoken: 3, video: 'ok', voice: 'ok', assembly: 'ok' }
  open()
}
function open(dbPath?: string): void {
  world = makeWorld({ deps: { dataDir, secrets, http, ...(dbPath ? { dbPath } : {}), sleep: () => new Promise((resolve) => setTimeout(resolve, 1)), reel: { ffmpeg: '/app/ffmpeg', run: program, subtitle: async () => Buffer.from('png') } } })
  engine()
    .on('reel.script', JSON.stringify({ title: 'A party at home', scenes: [scene(1), scene(2)] }))
    .on('reel.visuals', JSON.stringify({ style: 'Warm light', visuals: [{ id: null, name: 'Anna', kind: 'character', scenes: [1, 2], description: 'A woman of 35, dark hair' }, { id: null, name: 'Living room', kind: 'background', scenes: [1, 2], description: 'A bright living room' }] }))
    .on('reel.people', JSON.stringify({ refused: [] }))
    .on('reel.directions', JSON.stringify({ scenes: [{ n: 1, direction: 'She looks around.' }, { n: 2, direction: 'She smiles.' }] }))
    .on('reel.picture', (task) => {
      writeFileSync(join(task.makeFiles?.dir as string, 'picture.png'), readFileSync(PICTURE))
      return 'done'
    })
}
export async function closeReels(): Promise<void> {
  await closeWorld(world)
  rmSync(dataDir, { recursive: true, force: true })
}

type Call = World['core']['router']['call']
export const call = ((method: never, args: never) => world.core.router.call(method, args)) as Call
export async function until(id: string, done: (reel: Reel) => boolean): Promise<Reel> {
  for (let i = 0; i < 400; i++) {
    const reel = await call('reels.get', { id })
    if (done(reel)) return reel
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`The video did not get there: ${JSON.stringify(await call('reels.get', { id }), null, 1)}`)
}
export const paid = (what: 'tts' | 'omni'): HttpRequest[] => sent.filter((r) => r.method === 'POST' && ((r.json as { model?: string }).model ?? '').includes(what))

export async function scripted(): Promise<Reel> {
  const reel = await call('reels.create', { productId: world.product.id, origin: { kind: 'none' } })
  await call('reels.update', { id: reel.id, brief: 'A birthday at home without trouble', language: 'ru' })
  await call('reels.shape', { id: reel.id, shape: '9:16' })
  await call('reels.script.write', { id: reel.id })
  return until(reel.id, (r) => r.scriptWork === null)
}
export async function drawn(): Promise<Reel> {
  const reel = await scripted()
  await call('reels.script.accept', { id: reel.id })
  await call('reels.visuals.prepare', { id: reel.id })
  return until(reel.id, (r) => r.visuals.every((v) => v.state === 'ready' || v.state === 'failed'))
}
export async function approved(): Promise<Reel> {
  const reel = await drawn()
  for (const visual of reel.visuals) await call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved: true })
  return call('reels.approve', { id: reel.id })
}
export async function keys(): Promise<void> {
  await call('reels.services.setKey', { role: 'video', serviceId: 'google-gemini', key: KEY })
  await call('reels.services.setKey', { role: 'voice', serviceId: 'google-gemini', key: KEY })
}
export async function make(id: string, scope: ReelScope = { kind: 'video' }): Promise<Reel> {
  const { key } = await call('reels.estimate', { id, scope })
  await call('reels.make', { id, scope, key })
  return until(id, (r) => r.making?.state !== 'running' && r.redo?.state !== 'making')
}
