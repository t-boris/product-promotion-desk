// The AI video from the request to the finished file, against services that are played here: the order that is held (no picture before the script is
// accepted, nothing sent before the approval and the price), what is paid for once, what a failure keeps, who may be drawn, and what is deleted.

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { frameWay, type Reel, type ReelScope } from '../../shared/reel'
import type { FakeEngine } from '../testing/fakes'
import { MemorySecretStore, sizedMp4Bytes } from '../testing/fakes'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import type { HttpPort, HttpRequest, ProcessRunner } from '../ports'
import { subtitlesOf, timing } from './assembly'
import { failureOf } from './google'
import { readScript } from './prompts'
import { hashOf, ReelStore } from './store'

const PICTURE = join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png')
const KEY = 'AQ.test-key-0123456789abcdefghij'

let world: World
let dataDir: string
let secrets: MemorySecretStore
let sent: HttpRequest[]
/** What the played services do; tests change it. */
let play: { spoken: number; video: 'ok' | 'refused' | 'silent' | 'money'; voice: 'ok' | 'refused'; assembly: 'ok' | 'fails' }
let lengths: Map<string, number>

const answer = (status: number, body: unknown) => ({ status, text: JSON.stringify(body), headers: {} })
const http: HttpPort = {
  request: async (request: HttpRequest) => {
    sent.push(request)
    const body = request.json as { model?: string } | undefined
    if (request.url.includes('/models/')) return request.headers?.['x-goog-api-key'] === KEY ? answer(200, { name: 'm' }) : answer(401, { error: { code: 401, message: `API key not valid: ${request.headers?.['x-goog-api-key']}` } })
    if (body?.model?.includes('tts')) return play.voice === 'ok' ? answer(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'audio', data: Buffer.from('RIFF').toString('base64') }] }] }) : answer(400, { error: { code: 'prohibited_content', message: 'The words are not allowed.' } })
    if (request.method === 'POST') return play.video === 'money' ? answer(402, { error: { code: 'payment_required', message: 'Your prepayment credits are depleted.' } }) : answer(200, { id: `order-${sent.length}`, status: 'in_progress' })
    if (play.video === 'refused') return answer(200, { status: 'failed', errors: [{ code: 'safety', message: 'Shows a recognizable person.' }] })
    if (play.video === 'silent') return answer(503, { error: { code: 'unavailable', message: 'busy' } })
    return answer(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'video', data: sizedMp4Bytes(720, 1280, { tag: String(sent.length) }).toString('base64') }] }] })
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

const scene = (n: number, extra: object = {}) => ({ kind: 'animated', seconds: 5, title: `Scene ${n}`, shown: `Anna in the living room ${n}`, happens: 'She looks around', words: `Words of scene number ${n}.`, ...extra })
const engine = (): FakeEngine => world.engine

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), 'ppd-reel-'))
  secrets = new MemorySecretStore()
  sent = []
  lengths = new Map()
  play = { spoken: 3, video: 'ok', voice: 'ok', assembly: 'ok' }
  open()
})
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
afterEach(async () => {
  await closeWorld(world)
  rmSync(dataDir, { recursive: true, force: true })
})

type Call = World['core']['router']['call']
const call = ((method: never, args: never) => world.core.router.call(method, args)) as Call
async function until(id: string, done: (reel: Reel) => boolean): Promise<Reel> {
  for (let i = 0; i < 400; i++) {
    const reel = await call('reels.get', { id })
    if (done(reel)) return reel
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`The video did not get there: ${JSON.stringify(await call('reels.get', { id }), null, 1)}`)
}
const paid = (what: 'tts' | 'omni'): HttpRequest[] => sent.filter((r) => r.method === 'POST' && ((r.json as { model?: string }).model ?? '').includes(what))

async function scripted(): Promise<Reel> {
  const reel = await call('reels.create', { productId: world.product.id, origin: { kind: 'none' } })
  await call('reels.update', { id: reel.id, brief: 'A birthday at home without trouble', language: 'ru' })
  await call('reels.shape', { id: reel.id, shape: '9:16' })
  await call('reels.script.write', { id: reel.id })
  return until(reel.id, (r) => r.scriptWork === null)
}
async function drawn(): Promise<Reel> {
  const reel = await scripted()
  await call('reels.script.accept', { id: reel.id })
  await call('reels.visuals.prepare', { id: reel.id })
  return until(reel.id, (r) => r.visuals.every((v) => v.state === 'ready' || v.state === 'failed'))
}
async function approved(): Promise<Reel> {
  const reel = await drawn()
  for (const visual of reel.visuals) await call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved: true })
  return call('reels.approve', { id: reel.id })
}
async function keys(): Promise<void> {
  await call('reels.services.setKey', { role: 'video', serviceId: 'google-gemini', key: KEY })
  await call('reels.services.setKey', { role: 'voice', serviceId: 'google-gemini', key: KEY })
}
async function make(id: string, scope: ReelScope = { kind: 'video' }): Promise<Reel> {
  const { key } = await call('reels.estimate', { id, scope })
  await call('reels.make', { id, scope, key })
  return until(id, (r) => r.making?.state !== 'running' && r.redo?.state !== 'making')
}

describe('the script', () => {
  it('is written from the request, changed by hand, and accepted only within 30 seconds and with words in every scene', async () => {
    const reel = await scripted()
    expect(reel.stage).toBe('script')
    expect(reel.title).toBe('A party at home')
    const prompt = engine().calls.find((c) => c.label === 'reel.script')?.prompt ?? ''
    expect(prompt).toContain('A birthday at home without trouble')
    expect(prompt).toContain('are written in Russian')
    const scenes = reel.script?.scenes ?? []
    await call('reels.script.save', { id: reel.id, scenes: [...scenes, ...scenes.map((s) => ({ ...s, id: undefined, seconds: 10 }))].map((s) => ({ ...s, seconds: 10 })) })
    await expect(call('reels.script.accept', { id: reel.id })).rejects.toThrow('The script lasts 40 seconds')
    await call('reels.script.save', { id: reel.id, scenes: scenes.map((s) => ({ ...s, words: '' })) })
    await expect(call('reels.script.accept', { id: reel.id })).rejects.toThrow('has no words')
    await expect(call('reels.visuals.prepare', { id: reel.id })).rejects.toThrow('Accept the script first')
  })

  it('says why it could not be written and can be asked for again', async () => {
    engine().on('reel.script', 'not json').on('reel.script.repair', 'still not json')
    const reel = await scripted()
    expect(reel.scriptProblem).toContain('could not be used')
    expect(reel.stage).toBe('script')
  })

  it('can be stopped: the script there was before stays, and a late answer changes nothing', async () => {
    const reel = await scripted()
    let answered: (text: string) => void = () => undefined
    engine().on('reel.script.change', (() => new Promise<string>((resolve) => (answered = resolve))) as never)
    await call('reels.script.change', { id: reel.id, remark: 'Shorter' })
    const stopped = await call('reels.script.stop', { id: reel.id })
    expect(stopped).toMatchObject({ scriptWork: null, scriptProblem: null, stage: 'script' })
    answered(JSON.stringify({ title: 'Late', scenes: [scene(9)] }))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect((await call('reels.get', { id: reel.id })).script).toEqual(reel.script)
  })

  it('is written anew when the language changes, and the language comes back when that fails', async () => {
    const reel = await scripted()
    await call('reels.script.accept', { id: reel.id })
    const ids = reel.script?.scenes.map((s) => s.id) ?? []
    engine().on('reel.script.change', JSON.stringify({ title: 'T', scenes: [scene(1, { id: ids[0], words: 'Palabras uno.' }), scene(2, { id: ids[1], words: 'Palabras dos.' })] }))
    expect((await call('reels.update', { id: reel.id, language: 'es' })).scriptWork).toBe('changing')
    const spanish = await until(reel.id, (r) => r.scriptWork === null)
    expect(spanish.language).toBe('es')
    expect(spanish.script?.acceptedAt).toBeNull()
    expect(spanish.script?.scenes.map((s) => [s.id, s.words])).toEqual([[ids[0], 'Palabras uno.'], [ids[1], 'Palabras dos.']])
    expect(engine().calls.find((c) => c.label === 'reel.script.change')?.prompt).toContain('Spanish')
    engine().on('reel.script.change', 'nothing useful')
    await call('reels.update', { id: reel.id, language: 'en' })
    const failed = await until(reel.id, (r) => r.scriptWork === null)
    expect(failed).toMatchObject({ language: 'es' })
    expect(failed.scriptProblem).toBeTruthy()
    expect(failed.script?.scenes[0]?.words).toBe('Palabras uno.')
  })

  it('refuses scenes the site has nothing for, and scripts that are too long', () => {
    const read = readScript({ host: 'x.com', steps: [{ n: 1, title: 'Home', saw: 'A page', shot: true, from: null, to: null }], notDone: [], recordingSeconds: null })
    expect(read({ title: 'T', scenes: [scene(1, { kind: 'screenshot', step: 2 })] })).toMatchObject({ ok: false })
    expect(read({ title: 'T', scenes: [scene(1, { kind: 'recording', from: 0, to: 4 })] })).toMatchObject({ ok: false })
    expect(read({ title: 'T', scenes: [scene(1, { kind: 'screenshot', step: 1 })] })).toMatchObject({ ok: true })
    expect(readScript(null)({ title: 'T', scenes: [scene(1, { kind: 'screenshot', step: 1 })] })).toMatchObject({ ok: false })
    expect(readScript(null)({ title: 'T', scenes: [1, 2, 3, 4].map((n) => scene(n, { seconds: 9 })) })).toMatchObject({ ok: false })
  })
})

describe('the pictures', () => {
  it('are named from the accepted script and drawn; a change of one keeps the others', async () => {
    const reel = await drawn()
    expect(reel.visuals.map((v) => [v.name, v.kind, v.state, v.sceneIds.length])).toEqual([['Anna', 'character', 'ready', 2], ['Living room', 'background', 'ready', 2]])
    const [anna, room] = reel.visuals
    await call('reels.visuals.approve', { id: reel.id, visualId: room?.id as string, approved: true })
    await call('reels.visuals.redraw', { id: reel.id, visualId: anna?.id as string, remark: 'a yellow dress' })
    const after = await until(reel.id, (r) => r.visuals[0]?.state === 'ready' && r.visuals[0].picture !== anna?.picture)
    expect(after.visuals[1]?.picture).toBe(room?.picture)
    expect(after.visuals[1]?.approvedAt).not.toBeNull()
    const last = engine().calls.filter((c) => c.label === 'reel.picture').at(-1)
    expect(last?.prompt).toContain('a yellow dress')
    expect(last?.images).toHaveLength(1)
  })

  it('refuses a famous person with an explanation and draws the rest', async () => {
    engine().on('reel.people', (task) => JSON.stringify({ refused: [/^([\w-]+): Anna/m.exec(task.prompt)?.[1]] }))
    const reel = await drawn()
    expect(reel.visuals.map((v) => v.state)).toEqual(['failed', 'ready'])
    expect(reel.visuals[0]?.problem).toContain('famous')
  })

  it('sends a picture of a real person nowhere before the consent, and never touches the original', async () => {
    const reel = await scripted()
    await call('reels.script.accept', { id: reel.id })
    const source = join(dataDir, 'anna.png')
    writeFileSync(source, readFileSync(PICTURE))
    const media = await call('media.addPath', { productId: world.product.id, path: source, origin: 'picked' })
    const id = reel.id
    const visualId = (await call('reels.get', { id })).visuals[0]?.id as string
    await call('reels.visuals.update', { id, visualId, source: 'own', mediaId: media.id, change: 'a yellow dress' })
    await expect(call('reels.visuals.prepare', { id })).rejects.toThrow('Say whether a real person')
    await call('reels.visuals.update', { id, visualId, person: 'yes' })
    await expect(call('reels.visuals.prepare', { id })).rejects.toThrow('the person agreed')
    expect(engine().calls.filter((c) => c.label === 'reel.picture')).toHaveLength(0)
    await call('reels.visuals.update', { id, visualId, consent: true })
    await call('reels.visuals.prepare', { id })
    const done = await until(id, (r) => r.visuals.every((v) => v.state === 'ready'))
    expect(done.visuals[0]?.consentAt).not.toBeNull()
    expect(engine().calls.find((c) => c.label === 'reel.picture' && c.images)?.images?.[0]?.path).toBe(media.path)
    expect(readFileSync(media.path).equals(readFileSync(PICTURE))).toBe(true)
  })
})

describe('the approval and the price', () => {
  it('nothing is estimated or made before everything is approved, and a change asks for the approval again', async () => {
    await keys()
    const reel = await drawn()
    await expect(call('reels.approve', { id: reel.id })).rejects.toThrow('is not approved yet')
    await expect(call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).rejects.toThrow('Approve the script and the visuals first')
    for (const visual of reel.visuals) await call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved: true })
    expect((await call('reels.approve', { id: reel.id })).approval.state).toBe('approved')
    const before = await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })
    expect(before).toMatchObject({ video: { seconds: 10, usd: 0.7, sceneNumbers: [1, 2], pictures: 2 }, voice: { sceneNumbers: [1, 2] }, missing: null })
    const scenes = reel.script?.scenes ?? []
    await call('reels.script.save', { id: reel.id, scenes: scenes.map((s) => ({ ...s, words: 'Other words.' })) })
    expect((await call('reels.get', { id: reel.id })).approval.state).toBe('stale')
    await expect(call('reels.make', { id: reel.id, scope: { kind: 'video' }, key: before.key })).rejects.toThrow()
    expect(sent.filter((r) => r.method === 'POST')).toHaveLength(0)
  })

  it('says what is missing, and a key the service does not accept is not kept or shown', async () => {
    const reel = await approved()
    expect((await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).missing).toBe('voice_service')
    const refused = await call('reels.services.setKey', { role: 'voice', serviceId: 'google-gemini', key: 'AIza-wrong-key-000000000000' }).catch((e: Error) => e)
    expect((refused as Error).message).toContain('did not accept the key')
    expect((refused as Error).message).not.toContain('AIza')
    await call('reels.services.setKey', { role: 'voice', serviceId: 'google-gemini', key: KEY })
    expect((await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).missing).toBe('video_service')
    const view = await call('reels.services', undefined)
    expect(view.voice[0]).toMatchObject({ chosen: true, key: 'works' })
    expect(view.video[0]).toMatchObject({ chosen: false, key: 'none' })
    expect(JSON.stringify(view)).not.toContain(KEY)
  })
})

describe('making the video', () => {
  it('speaks first, animates, puts it together on this computer and keeps it in the library', async () => {
    await keys()
    const reel = await make((await approved()).id)
    expect(reel.making).toMatchObject({ state: 'done', voice: { state: 'ready' }, assembly: { state: 'ready' } })
    expect(reel.video).toMatchObject({ seconds: 10, width: 1080, height: 1920, siteOnly: false })
    expect((await call('media.list', { productId: world.product.id })).some((item) => item.id === reel.video?.mediaId)).toBe(true)
    const order = sent.filter((r) => r.method === 'POST').map((r) => (r.json as { model: string }).model)
    expect(order.slice(0, 2).every((model) => model.includes('tts'))).toBe(true)
    expect(paid('omni')).toHaveLength(2)
    const request = paid('omni')[0]?.json as { input: { type: string; text?: string }[]; response_format: { duration: string; aspect_ratio: string } }
    expect(request.input.map((part) => part.type)).toEqual(['image', 'image', 'text'])
    expect(request.input.at(-1)?.text).toContain('No music')
    expect(request.response_format).toMatchObject({ duration: '5s', aspect_ratio: '9:16' })
    expect(sent.some((r) => r.url.includes(KEY))).toBe(false)
    // The price of making it once more is nothing: all of it is there.
    expect(await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).toMatchObject({ video: null, voice: null, keptSceneNumbers: [1, 2] })
    // The finished video is not cleaned away while the work on it is kept.
    expect(world.core.services.media?.store.unusedOlderThan('2999-01-01').some((item) => item.id === reel.video?.mediaId)).toBe(false)
  })

  it('a refused voice costs no scene', async () => {
    await keys()
    play.voice = 'refused'
    const reel = await make((await approved()).id)
    expect(reel.making).toMatchObject({ state: 'failed', voice: { state: 'refused', problem: 'The words are not allowed.' } })
    expect(paid('omni')).toHaveLength(0)
  })

  it('words that do not fit name the scene and cost no scene', async () => {
    await keys()
    play.spoken = 18
    const reel = await make((await approved()).id)
    expect(reel.making?.voice.problem).toContain('Shorten the words of scene 1')
    expect(paid('omni')).toHaveLength(0)
  })

  it('a refused scene keeps everything else, and only it is paid for the next time', async () => {
    await keys()
    play.video = 'refused'
    const failed = await make((await approved()).id)
    expect(failed.making?.scenes.map((s) => s.state)).toEqual(['refused', 'refused'])
    expect(failed.making?.scenes[0]?.problem).toContain('recognizable')
    expect(failed.visuals.every((v) => v.approvedAt !== null)).toBe(true)
    play.video = 'ok'
    expect(await call('reels.estimate', { id: failed.id, scope: { kind: 'video' } })).toMatchObject({ voice: null, video: { sceneNumbers: [1, 2] } })
    expect((await make(failed.id)).making?.state).toBe('done')
    expect(paid('tts')).toHaveLength(2)
  })

  it('an empty account stops before the other scenes are tried', async () => {
    await keys()
    play.video = 'money'
    const reel = await make((await approved()).id)
    expect(reel.making?.scenes.every((s) => s.state === 'failed' && s.problem?.includes('prepayment'))).toBe(true)
  })

  it('a scene that was ordered is collected later and never ordered twice', async () => {
    await keys()
    const { id } = await approved()
    play.video = 'silent'
    const failed = await make(id)
    expect(failed.making?.scenes.map((s) => s.state)).toEqual(['failed', 'failed'])
    play.video = 'ok'
    const orders = paid('omni').length
    expect((await call('reels.estimate', { id, scope: { kind: 'video' } })).video).toBeNull()
    expect((await make(id)).making?.state).toBe('done')
    expect(paid('omni')).toHaveLength(orders)
  })

  it('an assembly that failed is repeated without paying', async () => {
    await keys()
    play.assembly = 'fails'
    const failed = await make((await approved()).id)
    expect(failed.making?.assembly).toMatchObject({ state: 'failed', problem: 'There is not enough space on the disk.' })
    play.assembly = 'ok'
    const before = sent.length
    await call('reels.assemble', { id: failed.id })
    const done = await until(failed.id, (r) => r.making?.state !== 'running')
    expect(done.making?.state).toBe('done')
    expect(sent).toHaveLength(before)
  })

  it('makes one scene again, keeps the version before, and puts the video together with the chosen one', async () => {
    await keys()
    const reel = await make((await approved()).id)
    const second = reel.script?.scenes[1]?.id as string
    const scope: ReelScope = { kind: 'scene', sceneId: second, remark: 'She smiles' }
    expect(await call('reels.estimate', { id: reel.id, scope })).toMatchObject({ voice: null, video: { sceneNumbers: [2], seconds: 5 }, keptSceneNumbers: [1] })
    const orders = paid('omni').length
    const compare = await make(reel.id, scope)
    expect(compare.redo).toMatchObject({ state: 'compare', previousTakeId: reel.current[second] })
    expect(paid('omni')).toHaveLength(orders + 1)
    expect((paid('omni').at(-1)?.json as { input: { text?: string }[] }).input.at(-1)?.text).toBeTruthy()
    const same = await call('reels.chooseTake', { id: reel.id, sceneId: second, takeId: compare.redo?.previousTakeId as string })
    expect(same.redo).toBeNull()
    expect(same.making?.state).toBe('done')
    await call('reels.chooseTake', { id: reel.id, sceneId: second, takeId: compare.redo?.newTakeId as string })
    const done = await until(reel.id, (r) => r.making?.state === 'done')
    expect(done.current[second]).toBe(compare.redo?.newTakeId)
    expect(done.video?.mediaId).not.toBe(reel.video?.mediaId)
    expect(paid('omni')).toHaveLength(orders + 1)
  })

  /** New words for a scene, accepted and approved again. */
  async function reworded(reel: Reel, words: string): Promise<void> {
    const scenes = (reel.script?.scenes ?? []).map((s, i) => (i === 0 ? { ...s, words } : s))
    await call('reels.script.save', { id: reel.id, scenes })
    await call('reels.script.accept', { id: reel.id })
    await call('reels.approve', { id: reel.id })
  }

  it('never orders a scene whose price was not shown: words that came out longer stop before it', async () => {
    await keys()
    const reel = await make((await approved()).id)
    const orders = paid('omni').length
    await reworded(reel, 'Other words of the scene.')
    expect((await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).video).toBeNull()
    play.spoken = 6.5
    const stopped = await make(reel.id)
    expect(paid('omni')).toHaveLength(orders)
    expect(stopped.making).toMatchObject({ state: 'failed', voice: { state: 'ready' }, scenes: [{ state: 'failed', problem: expect.stringContaining('price of a longer scene') }, { state: 'ready' }] })
    expect((await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).video).toMatchObject({ sceneNumbers: [1], seconds: 7 })
    expect((await make(reel.id)).making?.state).toBe('done')
    expect(paid('omni')).toHaveLength(orders + 1)
  })

  it('makes nothing without the key of the voice, even when the words are spoken already', async () => {
    await keys()
    const { id } = await approved()
    play.video = 'refused'
    await make(id)
    const orders = paid('omni').length
    play.video = 'ok'
    await call('reels.services.removeKey', { role: 'voice', serviceId: 'google-gemini' })
    const estimate = await call('reels.estimate', { id, scope: { kind: 'video' } })
    expect(estimate).toMatchObject({ voice: null, missing: 'voice_key' })
    await expect(call('reels.make', { id, scope: { kind: 'video' }, key: estimate.key })).rejects.toThrow('every video has a voice-over')
    expect(paid('omni')).toHaveLength(orders)
  })

  it('cuts the scenes it has to another shape without paying for them again', async () => {
    await keys()
    const reel = await make((await approved()).id)
    const orders = paid('omni').length
    const store = new ReelStore(world.core)
    const files = Object.values(store.get(reel.id).doc.own.takes).map((take) => take.file)
    await call('reels.shape', { id: reel.id, shape: '4:5' })
    for (const visual of reel.visuals) await call('reels.visuals.approve', { id: reel.id, visualId: visual.id, approved: true })
    await call('reels.approve', { id: reel.id })
    expect((await make(reel.id)).video).toMatchObject({ width: 1080, height: 1350 })
    expect(paid('omni')).toHaveLength(orders)
    const takes = Object.values(store.get(reel.id).doc.own.takes)
    expect(takes.every((take) => take.shape === '4:5' && !files.includes(take.file) && existsSync(store.path(reel.id, take.file)))).toBe(true)
    expect(files.some((file) => existsSync(store.path(reel.id, file)))).toBe(false)
  })

  it('sends no scene that asks for somebody famous to the video service, from the script or from a remark', async () => {
    await keys()
    const { id } = await approved()
    engine().on('reel.people', JSON.stringify({ refused: ['1'] }))
    const stopped = await make(id)
    expect(stopped.making).toMatchObject({ state: 'failed', scenes: [{ state: 'refused', problem: expect.stringContaining('famous') }, { state: 'ready' }] })
    expect(paid('omni')).toHaveLength(1)
    const second = stopped.script?.scenes[1]?.id as string
    engine().on('reel.people', JSON.stringify({ refused: ['2'] }))
    const redone = await make(id, { kind: 'scene', sceneId: second, remark: 'Make her look like a famous actress' })
    expect(redone.redo).toMatchObject({ state: 'failed', problem: expect.stringContaining('famous') })
    expect(paid('omni')).toHaveLength(1)
    expect(engine().calls.filter((c) => c.label === 'reel.people').at(-1)?.prompt).toContain('famous actress')
  })

  it('a redo that fails leaves the scene as it was', async () => {
    await keys()
    const reel = await make((await approved()).id)
    play.video = 'refused'
    const after = await make(reel.id, { kind: 'scene', sceneId: reel.script?.scenes[0]?.id as string, remark: '' })
    expect(after.redo?.state).toBe('failed')
    expect(after.current).toEqual(reel.current)
    expect(after.video).toEqual(reel.video)
  })
})

/** The visit itself is tested apart; here a finished one is written down with its files. */
function visited(id: string): void {
  const store = new ReelStore(world.core)
  store.edit(id, (doc) => {
    for (const n of [1, 2]) {
      writeFileSync(store.path(id, `shot-${n}.png`), readFileSync(PICTURE))
      doc.own.shots[String(n)] = `shot-${n}.png`
    }
    writeFileSync(store.path(id, 'recording.mp4'), 'x')
    doc.own.recording = 'recording.mp4'
    doc.site = { on: true, url: 'https://example.com/', plan: 'Look at the calendar' }
    doc.visit = {
      state: 'done', shape: '9:16', engine: 'Fake', startedAt: '', url: null, permission: null, stop: null, recordingNow: false, recordedSeconds: 20, carriedOn: null,
      recording: { seconds: 20, width: 1080, height: 1920, cuts: [], approvedAt: null, removed: false },
      steps: [1, 2].map((n) => ({ n, title: `Step ${n}`, state: 'done' as const, saw: `Secret thing ${n}`, url: null, shot: { width: 900, height: 200 }, shotRemoved: false, from: n * 5, to: n * 5 + 4 }))
    }
  })
}

describe('a video of the site alone', () => {
  async function site(): Promise<Reel> {
    const { id } = await call('reels.create', { productId: world.product.id, origin: { kind: 'none' } })
    await new ReelStore(world.core).ensureFolder(id)
    await call('reels.update', { id, brief: 'How to book' })
    await call('reels.shape', { id, shape: '9:16' })
    visited(id)
    engine().on('reel.script', JSON.stringify({ title: 'Booking', scenes: [scene(1, { kind: 'screenshot', step: 1, move: 'in', focus: { x: 0.5, y: 0.5 } }), scene(2, { kind: 'recording', from: 5, to: 10 })] }))
    await call('reels.script.write', { id })
    await until(id, (r) => r.scriptWork === null)
    return call('reels.script.accept', { id })
  }

  it('needs no video service, sends it nothing, and asks for the approval of the screenshot and the recording', async () => {
    await call('reels.services.setKey', { role: 'voice', serviceId: 'google-gemini', key: KEY })
    const reel = await site()
    expect(engine().calls.find((c) => c.label === 'reel.script')?.prompt).toContain('Secret thing 1')
    const [shot, film] = reel.visuals
    expect([shot?.source, film?.source, shot?.state, film?.state]).toEqual(['screenshot', 'recording', 'ready', 'ready'])
    await call('reels.visuals.approve', { id: reel.id, visualId: shot?.id as string, approved: true })
    await expect(call('reels.visuals.approve', { id: reel.id, visualId: film?.id as string, approved: true })).rejects.toThrow('Watch the recording')
    await call('reels.recording.approve', { id: reel.id, approved: true })
    await call('reels.visuals.approve', { id: reel.id, visualId: film?.id as string, approved: true })
    await call('reels.approve', { id: reel.id })
    expect(await call('reels.estimate', { id: reel.id, scope: { kind: 'video' } })).toMatchObject({ video: null, missing: null, localSceneNumbers: [1, 2] })
    const done = await make(reel.id)
    expect(done.video).toMatchObject({ siteOnly: true })
    expect(paid('omni')).toHaveLength(0)

    // The same scene shown another way costs nothing and is chosen by looking at it.
    const sceneId = done.script?.scenes[0]?.id as string
    await call('reels.redoLocal', { id: reel.id, sceneId, move: 'left' })
    const compare = await until(reel.id, (r) => r.redo?.state === 'compare')
    await expect(call('reels.redoLocal', { id: reel.id, sceneId, shotStep: 2 })).rejects.toThrow('Only a screenshot you approved')
    await call('reels.chooseTake', { id: reel.id, sceneId, takeId: compare.redo?.newTakeId as string })
    const chosen = await until(reel.id, (r) => r.making?.state === 'done')
    expect(chosen.visuals[0]?.move).toBe('left')
    expect(chosen.approval.state).toBe('approved')

    // Removed material is deleted, with the record of its step and every scene that shows it.
    const store = new ReelStore(world.core)
    const file = store.path(reel.id, 'shot-1.png')
    const removed = await call('reels.shot.remove', { id: reel.id, step: 1 })
    expect(existsSync(file)).toBe(false)
    expect(removed.visit?.steps[0]).toMatchObject({ saw: '', shot: null, shotRemoved: true })
    expect(removed.visuals[0]).toMatchObject({ state: 'removed', approvedAt: null })
    expect(removed.takes.some((t) => t.sceneId === sceneId)).toBe(false)
    expect(removed.approval.state).toBe('stale')
    expect(JSON.stringify(store.get(reel.id).doc)).not.toContain('Secret thing 1')
    await call('reels.recording.remove', { id: reel.id })
    expect(readdirSync(store.folder(reel.id)).some((name) => name.startsWith('recording'))).toBe(false)
  })

  it('a scene turned into an animated one needs the video service, and back again it does not', async () => {
    const reel = await site()
    const visualId = reel.visuals[0]?.id as string
    const drawnOne = await call('reels.visuals.update', { id: reel.id, visualId, source: 'ai' })
    expect(drawnOne.script?.scenes[0]?.kind).toBe('animated')
    expect(drawnOne.visuals[0]).toMatchObject({ kind: 'background', state: 'empty', description: 'Anna in the living room 1' })
    const back = await call('reels.visuals.update', { id: reel.id, visualId, source: 'screenshot' })
    expect(back.script?.scenes[0]?.kind).toBe('screenshot')
    expect(back.visuals[0]?.state).toBe('ready')
  })
})

describe('leaving and coming back', () => {
  it('what the application left in the middle says so and can be started again', async () => {
    const reel = await scripted()
    new ReelStore(world.core).edit(reel.id, (doc) => {
      doc.scriptWork = 'changing'
      doc.making = { state: 'running', voice: { state: 'ready', sceneId: null, problem: null }, scenes: [{ sceneId: 'x', paid: true, state: 'making', problem: null }], assembly: { state: 'waiting', problem: null } }
    })
    const { register } = await import('./index')
    const router = world.core.router as unknown as { register: (handlers: unknown) => void }
    const keep = router.register
    router.register = () => undefined
    register(world.core)
    router.register = keep
    const after = await call('reels.get', { id: reel.id })
    expect(after.scriptWork).toBeNull()
    expect(after.scriptProblem).toContain('was closed')
    expect(after.making).toMatchObject({ state: 'failed', scenes: [{ state: 'failed' }] })
  })

  it('a deleted video takes its files with it and leaves the finished one in the library', async () => {
    await keys()
    const reel = await make((await approved()).id)
    const folder = new ReelStore(world.core).folder(reel.id)
    expect(existsSync(folder)).toBe(true)
    await call('reels.remove', { id: reel.id })
    expect(existsSync(folder)).toBe(false)
    expect((await call('media.list', { productId: world.product.id })).some((item) => item.id === reel.video?.mediaId)).toBe(true)
    await expect(call('reels.get', { id: reel.id })).rejects.toThrow('not kept any more')
  })

  it('another shape keeps the script and asks for every picture again', async () => {
    const reel = await approved()
    const after = await call('reels.shape', { id: reel.id, shape: '1:1' })
    expect(after.script?.acceptedAt).not.toBeNull()
    expect(after.visuals.every((v) => v.state === 'ready' && v.approvedAt === null)).toBe(true)
    expect(after.stage).toBe('visuals')
  })
})

describe('time, frame and words', () => {
  it('gives every scene the time its words need and never more than the video has', () => {
    expect(timing([5, 5], [4, 6], 30)).toEqual({ seconds: [5, 6.3], tempo: 1 })
    const tight = timing([10, 10, 10], [9, 9, 10.5], 30)
    expect(tight?.tempo).toBe(1)
    expect((tight?.seconds ?? []).reduce((a, b) => a + b, 0)).toBeCloseTo(30, 5)
    expect(timing([10, 10, 10], [10.5, 10.5, 10.5], 30)?.tempo).toBeGreaterThan(1)
    expect(timing([10, 10, 10], [12, 12, 12], 30)).toBeNull()
  })

  it('moves the frame only inside the picture', () => {
    for (const move of ['in', 'out', 'left', 'right', 'up', 'down'] as const)
      for (const focus of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.4, y: 0.6 }]) {
        const way = frameWay({ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, move, focus)
        for (const at of [way.from, way.to]) {
          const height = (at.width * 1080 * 1080) / 1920 / 1920
          expect(at.x).toBeGreaterThanOrEqual(0)
          expect(at.x + at.width).toBeLessThanOrEqual(1.0001)
          expect(at.y).toBeGreaterThanOrEqual(0)
          expect(at.y + height).toBeLessThanOrEqual(1.0001)
        }
      }
  })

  it('shows every word once, in order, for the whole time it is spoken', () => {
    const text = 'Завтра у сына день рождения, а дома ещё ничего не готово? Команда приедет утром и сама украсит дом.'
    const parts = subtitlesOf(text, 7, 52)
    expect(parts.map((p) => p.text).join(' ')).toBe(text)
    expect(parts[0]?.from).toBe(0)
    expect(parts.at(-1)?.to).toBe(7)
    expect(parts.every((p) => p.text.length <= 52 && p.to > p.from)).toBe(true)
  })

  it('never repeats a key in what it says about a failure', () => {
    expect(failureOf(400, 'x', 'bad key AIzaSyD-abc_123').message).not.toContain('AIza')
    expect(failureOf(402, 'payment_required', '').kind).toBe('money')
    expect(failureOf(429, '', '').kind).toBe('limit')
    expect(hashOf([1])).toBe(hashOf([1]))
  })
})
