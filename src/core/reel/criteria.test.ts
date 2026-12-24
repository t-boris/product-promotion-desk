// What the approved requirements of an AI video promise, checked on the whole way from the request to the file: what must be approved, what each service is
// sent and with which key, what may be missing, what a failure keeps, and what the Studio and the post give and get. The services and the program that
// makes the video are played here; the pictures, sounds and lengths of a really made video are in finished-video.test.ts.

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Reel, ReelShape } from '../../shared/reel'
import type { MediaItem } from '../../shared/types'
import { mediaPrompt } from '../media/make'
import { reelServiceKey } from '../vault'
import { sizedMp4Bytes } from '../testing/fakes'
import { NEXT_KEY, PICTURE, VIDEO_KEY, VOICE_KEY, animated, answers, approved, make, prepared, recording, reelWorld, screenshot, scripted, settled, type Captured, type ReelWorld } from './criteria-fixture'

let reels: ReelWorld
const call = ((method: never, args: never) => reels.call(method, args)) as ReelWorld['call']
beforeEach(() => {
  reels = reelWorld()
})
afterEach(() => reels.close())

const TALL = { width: 1080, height: 1920 }
const shots = (): Captured['shots'] => [1, 2].map(() => ({ bytes: readFileSync(PICTURE), ...TALL }))
const film = (): NonNullable<Captured['recording']> => ({ bytes: sizedMp4Bytes(1080, 1920, { tag: 'site' }), seconds: 20, ...TALL })
const site = (extra: Partial<Captured> = {}): { material: Captured } => ({ material: { shots: shots(), recording: film(), ...extra } })
const video = { kind: 'video' } as const
const posts = (): number => reels.sent.filter((request) => request.method === 'POST').length
const sceneOf = (reel: Reel, n: number): string => reel.script?.scenes[n - 1]?.id as string
const visualOf = (reel: Reel, n: number): string => reel.visuals.find((visual) => visual.sceneIds.includes(sceneOf(reel, n)))?.id as string
/** From the script to the approval of everything. */
async function ready(scenes: Parameters<typeof scripted>[1], options: Parameters<typeof scripted>[2] = {}): Promise<Reel> {
  const { id } = await scripted(reels, scenes, options)
  await prepared(reels, id)
  return approved(reels, id)
}

describe('nothing is used before the owner approved it', () => {
  it('neither a drawn picture, nor a screenshot, nor a recording, those kept from a stopped visit included', async () => {
    await reels.keys()
    const { id } = await scripted(reels, [animated(1), screenshot(2, 1), recording(3, 4, 7)], site({ stopped: true }))
    const reel = await prepared(reels, id)
    expect(reel.script?.basis).toBe('site_partial')
    expect(reel.visuals.map((visual) => [visual.source, visual.state, visual.approvedAt])).toEqual([['ai', 'ready', null], ['ai', 'ready', null], ['screenshot', 'ready', null], ['recording', 'ready', null]])
    const film = reel.visuals[3]?.id as string
    // The recording can be played while nothing is approved, and only then approved.
    const played = await call('reels.read', { id, file: { kind: 'recording' }, offset: 0 })
    expect(Buffer.from(played.base64, 'base64').equals(sizedMp4Bytes(1080, 1920, { tag: 'site' }))).toBe(true)
    await expect(call('reels.visuals.approve', { id, visualId: film, approved: true })).rejects.toThrow('Watch the recording')
    await call('reels.recording.approve', { id, approved: true })

    for (const missing of reel.visuals) {
      for (const visual of reel.visuals) await call('reels.visuals.approve', { id, visualId: visual.id, approved: visual.id !== missing.id })
      await expect(call('reels.approve', { id }), missing.name).rejects.toThrow('is not approved yet')
      await expect(call('reels.estimate', { id, scope: video }), missing.name).rejects.toThrow('Approve the script and the visuals first')
      await expect(call('reels.make', { id, scope: video, key: 'x' }), missing.name).rejects.toThrow('Approve the script and the visuals first')
    }
    expect(posts()).toBe(0)
    expect(reels.commands).toHaveLength(0)

    await call('reels.visuals.approve', { id, visualId: film, approved: true })
    await call('reels.approve', { id })
    expect((await make(reels, id)).making?.state).toBe('done')
  })

  it('and everything is approved again after any change: the words, a movement, a screenshot, the recording or a part of it', async () => {
    await reels.keys()
    const scenes = [animated(1), screenshot(2, 1), recording(3, 4, 7)]
    const changes: [string, (reel: Reel) => Promise<unknown>][] = [
      ['the words', (reel) => call('reels.script.save', { id: reel.id, scenes: (reel.script?.scenes ?? []).map((scene) => ({ ...scene, words: 'Other words.' })) })],
      ['a movement', (reel) => call('reels.visuals.update', { id: reel.id, visualId: visualOf(reel, 2), move: 'left' })],
      ['a fragment', (reel) => call('reels.visuals.update', { id: reel.id, visualId: visualOf(reel, 3), from: 8, to: 11 })],
      ['a picture', async (reel) => {
        await call('reels.visuals.redraw', { id: reel.id, visualId: visualOf(reel, 1), remark: 'a yellow dress' })
        await reels.until(reel.id, (now) => now.visuals.every((visual) => visual.state === 'ready'))
      }],
      ['a removed screenshot', (reel) => call('reels.shot.remove', { id: reel.id, step: 1 })],
      ['a cut', (reel) => call('reels.recording.cut', { id: reel.id, from: 0, to: 2 })],
      ['a removed recording', (reel) => call('reels.recording.remove', { id: reel.id })]
    ]
    for (const [what, change] of changes) {
      const done = await make(reels, (await ready(scenes, site())).id)
      expect(done.making?.state, what).toBe('done')
      const before = reels.sent.length
      await change(done)
      const after = await call('reels.get', { id: done.id })
      expect(after.approval.state, what).toBe('stale')
      for (const scope of [video, { kind: 'scene' as const, sceneId: sceneOf(done, 1), remark: '' }]) {
        await expect(call('reels.estimate', { id: done.id, scope }), what).rejects.toThrow(/first/)
        await expect(call('reels.make', { id: done.id, scope, key: 'x' }), what).rejects.toThrow(/first/)
      }
      await expect(call('reels.redoLocal', { id: done.id, sceneId: sceneOf(done, 2), move: 'up' }), what).rejects.toThrow(/first/)
      await expect(call('reels.assemble', { id: done.id }), what).rejects.toThrow(/first/)
      expect(reels.sent, what).toHaveLength(before)
    }
  })

  it('and a scene is not made again from a recording the owner has not approved', async () => {
    await reels.keys('voice')
    const done = await make(reels, (await ready([recording(1, 4, 7)], site())).id)
    await call('reels.recording.approve', { id: done.id, approved: false })
    const again = { id: done.id, sceneId: sceneOf(done, 1), from: 8, to: 11 }
    await expect(call('reels.redoLocal', again)).rejects.toThrow(/first/)
    expect((await call('reels.read', { id: done.id, file: { kind: 'recording' }, offset: 0 })).total).toBeGreaterThan(0)
    await approved(reels, done.id)
    await call('reels.redoLocal', again)
    expect((await settled(reels, done.id)).redo?.state).toBe('compare')
  })
})

describe('personal data is the owner\'s to remove', () => {
  it('the material of the site stays as it was captured, and nobody is asked to look for anything in it', async () => {
    await reels.keys('voice')
    const material = site()
    const reel = await ready([screenshot(1, 1), recording(2, 4, 7)], material)
    await make(reels, reel.id)
    const own = reels.store().get(reel.id).doc.own
    expect(readFileSync(reels.store().path(reel.id, own.shots['1'] as string)).equals(material.material.shots[0]?.bytes as Buffer)).toBe(true)
    expect(readFileSync(reels.store().path(reel.id, own.recording as string)).equals(material.material.recording?.bytes as Buffer)).toBe(true)
    expect(reels.engine.calls.map((task) => task.label)).toEqual(['reel.script'])
  })
})

describe('the voice and the words', () => {
  it('the voice service says exactly the words of the script in the chosen voice, with its own key, and the subtitles show the same words', async () => {
    await reels.keys()
    const { id } = await scripted(reels, [animated(1, { words: 'The party is tomorrow!' }), animated(2, { words: 'Nothing is ready, and that is fine.' })])
    const offered = (await call('reels.services', undefined)).voice[0]
    const voice = offered?.voices.at(-1)?.id as string
    expect((await call('reels.get', { id })).voice).not.toBe(voice)
    await call('reels.update', { id, voice })
    await expect(call('reels.update', { id, voice: 'Somebody' })).rejects.toThrow('no such voice')
    await expect(call('reels.update', { id, language: 'tlh' })).rejects.toThrow('does not speak that language')
    await prepared(reels, id)
    const words = (await approved(reels, id)).script?.scenes.map((scene) => scene.words)
    await make(reels, id)
    expect(reels.spokenWords()).toEqual(words)
    expect(reels.subtitles.map((line) => line.text)).toEqual(words)
    const spoken = reels.sent.filter((request) => JSON.stringify(request.json ?? '').includes('speech_config'))
    expect(spoken).toHaveLength(2)
    for (const request of spoken) {
      expect(request.headers?.['x-goog-api-key']).toBe(VOICE_KEY)
      expect(request.json).toMatchObject({ generation_config: { speech_config: [{ voice }] } })
    }
    expect(reels.orders().map((order) => order.key)).toEqual([VIDEO_KEY, VIDEO_KEY])
  })

  it('there is no music: the script is asked for without it, holds none, and the video service is told to make none', async () => {
    await reels.keys()
    const reel = await ready([animated(1)])
    await make(reels, reel.id)
    expect(reels.engine.calls.find((task) => task.label === 'reel.script')?.prompt).toContain('No background music')
    expect(Object.keys(reel.script?.scenes[0] ?? {}).sort()).toEqual(['happens', 'id', 'kind', 'seconds', 'shown', 'title', 'words'])
    expect(JSON.stringify(await call('reels.get', { id: reel.id }))).not.toMatch(/music/i)
    expect(reels.orders()[0]?.prompt).toContain('No music')
  })
})

describe('the pictures', () => {
  it('are drawn for the shape of the video, which is chosen before them, and show fictional people', async () => {
    answers(reels.engine, [animated(1)])
    const { id } = await call('reels.create', { productId: reels.world.product.id, origin: { kind: 'none' } })
    await call('reels.update', { id, brief: 'A party' })
    await expect(call('reels.script.write', { id })).rejects.toThrow('Choose the shape')
    const said: Record<ReelShape, string> = { '9:16': '9 by 16', '16:9': '16 by 9', '1:1': 'square', '4:5': '4 by 5' }
    for (const shape of Object.keys(said) as ReelShape[]) {
      const reel = await scripted(reels, [animated(1)], { shape })
      await prepared(reels, reel.id)
      const drawn = reels.engine.calls.filter((task) => task.label === 'reel.picture').slice(-2)
      for (const task of drawn) {
        expect(task.prompt).toContain(said[shape])
        expect(task.prompt).toContain('people are fictional, never the likeness of a real or famous person')
      }
    }
  })

  it('of posts are still never the likeness of a real person', () => {
    for (const shape of ['square', 'wide', 'tall'] as const) expect(mediaPrompt('A singer everybody knows', shape)).toContain('it must not be the likeness of a real or famous person')
  })

  it('of the owner are animated by the video service or not shown at all: a refusal leaves no still in their place', async () => {
    await reels.keys()
    const { id } = await scripted(reels, [animated(1)])
    const accepted = await call('reels.script.accept', { id })
    const source = join(reels.dataDir, 'anna.png')
    writeFileSync(source, readFileSync(PICTURE))
    const media = await call('media.addPath', { productId: reels.world.product.id, path: source, origin: 'picked' })
    await call('reels.visuals.update', { id, visualId: accepted.visuals[0]?.id as string, source: 'own', mediaId: media.id, person: 'no' })
    await prepared(reels, id)
    await approved(reels, id)
    reels.play.film = () => null
    const failed = await make(reels, id)
    expect(failed.making).toMatchObject({ state: 'failed', scenes: [{ paid: true, state: 'refused' }] })
    expect([failed.video, failed.takes]).toEqual([null, []])
    expect(reels.commands.length).toBeGreaterThan(0)
    expect(reels.subtitles).toHaveLength(0)
    reels.play.film = () => sizedMp4Bytes(720, 1280)
    expect((await make(reels, id)).video).toMatchObject({ siteOnly: false })
    expect(reels.orders()[1]?.pictures[0]).toBe(readFileSync(PICTURE).toString('base64'))
  })
})

describe('what a video needs', () => {
  it.each([
    ['only screenshots', [screenshot(1, 1), screenshot(2, 2)]],
    ['only recordings', [recording(1, 0, 3), recording(2, 6, 9)]],
    ['both', [screenshot(1, 1), recording(2, 6, 9)]]
  ])('%s of the site: the voice service alone, and nothing is said to be missing', async (_, scenes) => {
    await reels.keys('voice')
    const { id } = await ready(scenes, site())
    expect((await call('reels.services', undefined)).video[0]).toMatchObject({ chosen: false, key: 'none' })
    expect(await call('reels.estimate', { id, scope: video })).toMatchObject({ missing: null, video: null, voice: { sceneNumbers: [1, 2] }, localSceneNumbers: [1, 2] })
    expect(await make(reels, id)).toMatchObject({ making: { state: 'done' }, video: { siteOnly: true } })
    expect(reels.orders()).toHaveLength(0)
  })

  it('a video service with a working key as soon as one scene is animated, one added later too', async () => {
    await reels.keys('voice')
    const { id, script } = await ready([screenshot(1, 1)], site())
    answers(reels.engine, [screenshot(1, 1), animated(2)])
    await call('reels.script.save', { id, scenes: [...(script?.scenes ?? []), { kind: 'animated', seconds: 3, title: 'Anna', shown: 'Anna in the room', happens: 'She smiles', words: 'Come and see.' }] })
    await prepared(reels, id)
    await approved(reels, id)
    const refused = async (missing: string): Promise<void> => {
      const estimate = await call('reels.estimate', { id, scope: video })
      expect(estimate).toMatchObject({ missing, video: { sceneNumbers: [2] } })
      await expect(call('reels.make', { id, scope: video, key: estimate.key })).rejects.toThrow('Choose the video service in Settings and add its key')
      expect(posts()).toBe(0)
    }
    await refused('video_service')
    await call('reels.services.choose', { role: 'video', serviceId: 'google-gemini' })
    await refused('video_key')
    // A key that was taken and does not work any more is as good as none.
    await reels.secrets.set(reelServiceKey('video', 'google-gemini'), 'AQ.withdrawn-key-0123456789abcd')
    await call('reels.services.check', { role: 'video', serviceId: 'google-gemini' })
    await refused('video_key')
    await reels.keys('video')
    expect((await make(reels, id)).making?.state).toBe('done')
    expect(reels.orders()).toHaveLength(1)
  })

  it('the voice service, or nothing is made; the script and the visuals are prepared all the same', async () => {
    const { id } = await ready([screenshot(1, 1)], site())
    const refused = async (missing: string): Promise<void> => {
      const estimate = await call('reels.estimate', { id, scope: video })
      expect(estimate.missing).toBe(missing)
      await expect(call('reels.make', { id, scope: video, key: estimate.key })).rejects.toThrow('Choose the voice service in Settings and add its key')
    }
    await refused('voice_service')
    await call('reels.services.choose', { role: 'voice', serviceId: 'google-gemini' })
    await refused('voice_key')
    await reels.secrets.set(reelServiceKey('voice', 'google-gemini'), 'AQ.withdrawn-key-0123456789abcd')
    await call('reels.services.check', { role: 'voice', serviceId: 'google-gemini' })
    await refused('voice_key')
    expect(posts()).toBe(0)
  })
})

describe('a failure', () => {
  it('says why and keeps the script, the visuals, the material of the site and the scenes that were made', async () => {
    await reels.keys()
    const before = await ready([animated(1), animated(2), screenshot(3, 1), recording(4, 4, 7)], site())
    reels.play.film = (prompt) => (prompt.includes('Direction of scene 2') ? null : sizedMp4Bytes(720, 1280, { tag: prompt }))
    const failed = await make(reels, before.id)
    expect(failed.making).toMatchObject({ state: 'failed', scenes: [{ state: 'ready' }, { state: 'refused', problem: expect.stringContaining('recognizable') }, {}, {}] })
    expect(failed.script).toEqual(before.script)
    expect(failed.visuals).toEqual(before.visuals)
    expect(failed.visit).toEqual(before.visit)
    expect(failed.approval.state).toBe('approved')
    expect(failed.takes.map((take) => take.sceneId)).toEqual([sceneOf(before, 1)])
    for (const file of [{ kind: 'shot' as const, step: 1 }, { kind: 'take' as const, takeId: failed.takes[0]?.id as string }, { kind: 'recording' as const }]) expect((await call('reels.read', { id: before.id, file, offset: 0 })).total).toBeGreaterThan(0)

    reels.play.film = (prompt) => sizedMp4Bytes(720, 1280, { tag: prompt })
    expect(await call('reels.estimate', { id: before.id, scope: video })).toMatchObject({ voice: null, video: { sceneNumbers: [2] }, keptSceneNumbers: [1] })
    expect((await make(reels, before.id)).making?.state).toBe('done')
    expect(reels.orders()).toHaveLength(3)
  })

  it('of the voice says why and keeps everything too', async () => {
    await reels.keys()
    const before = await ready([animated(1), screenshot(2, 1)], site())
    reels.play.say = () => null
    const failed = await make(reels, before.id)
    expect(failed.making).toMatchObject({ state: 'failed', voice: { state: 'refused', problem: 'The words are not allowed.' } })
    expect([failed.script, failed.visuals, failed.visit, failed.approval.state]).toEqual([before.script, before.visuals, before.visit, 'approved'])
    expect(reels.orders()).toHaveLength(0)
  })

  it.each([
    ['screenshot', () => screenshot(1, 1), { move: 'left' as const }],
    ['recording', () => recording(1, 4, 7), { from: 8, to: 11 }]
  ])('of a %s scene made again leaves the version before in the video, and it can still be chosen', async (_, scene, change) => {
    await reels.keys('voice')
    const reel = await make(reels, (await ready([scene()], site())).id)
    const sceneId = sceneOf(reel, 1)
    reels.play.clips = false
    await call('reels.redoLocal', { id: reel.id, sceneId, ...change })
    const failed = await settled(reels, reel.id)
    expect(failed.redo).toMatchObject({ state: 'failed', problem: expect.stringMatching(/\w/) })
    expect([failed.current, failed.video, failed.takes]).toEqual([reel.current, reel.video, reel.takes])
    const kept = await call('reels.chooseTake', { id: reel.id, sceneId, takeId: failed.redo?.previousTakeId as string })
    expect([kept.redo, kept.current, kept.video, kept.approval.state]).toEqual([null, reel.current, reel.video, 'approved'])
  })
})

describe('another shape after the site was captured', () => {
  it('keeps the material and does not visit the site again', async () => {
    await reels.keys('voice')
    const { id, visit } = await ready([screenshot(1, 1), recording(2, 4, 7)], site())
    const changed = await call('reels.shape', { id, shape: '1:1' })
    expect(changed.shape).toBe('1:1')
    expect(changed.visit).toEqual(visit)
    await approved(reels, id)
    expect((await make(reels, id)).video).toMatchObject({ width: 1080, height: 1080 })
    expect(reels.browserVisits()).toBe(0)
  })
})

describe('the services in Settings', () => {
  const id = 'google-gemini'
  const view = async (): Promise<unknown[]> => {
    const { video: [video], voice: [voice] } = await call('reels.services', undefined)
    return [video?.chosen, video?.key, voice?.chosen, voice?.key]
  }
  const kept = (): string[] => [...reels.secrets.values.values()].sort()

  it('are chosen and given their keys one apart from the other, and are the same after a restart', async () => {
    await call('reels.services.setKey', { role: 'voice', serviceId: id, key: VOICE_KEY })
    expect(await view()).toEqual([false, 'none', true, 'works'])
    await call('reels.services.setKey', { role: 'video', serviceId: id, key: VIDEO_KEY })
    expect(kept()).toEqual([VIDEO_KEY, VOICE_KEY].sort())
    await call('reels.services.setKey', { role: 'video', serviceId: id, key: NEXT_KEY })
    expect(kept()).toEqual([NEXT_KEY, VOICE_KEY].sort())
    await reels.restart()
    expect(await view()).toEqual([true, 'works', true, 'works'])
    const { id: made } = await ready([animated(1)])
    await make(reels, made)
    expect(reels.orders()[0]?.key).toBe(NEXT_KEY)
    await call('reels.services.removeKey', { role: 'voice', serviceId: id })
    expect(await view()).toEqual([true, 'works', true, 'none'])
    expect(kept()).toEqual([NEXT_KEY])
    await call('reels.services.removeKey', { role: 'video', serviceId: id })
    expect(kept()).toEqual([])
    await reels.restart()
    expect(await view()).toEqual([true, 'none', true, 'none'])
  })

  it('never show a key, and write it into no log, database or file', async () => {
    const wrong = 'AQ.wrong-key-0123456789abcdefghij'
    await expect(call('reels.services.setKey', { role: 'video', serviceId: id, key: wrong })).rejects.toThrow('did not accept the key')
    await reels.keys()
    reels.play.film = () => null
    const { id: made } = await ready([animated(1)])
    const shown = [await make(reels, made), await call('reels.services', undefined), await call('reels.services.check', { role: 'voice', serviceId: id })]
    await reels.restart()
    const secret = [wrong, VIDEO_KEY, VOICE_KEY]
    const files = readdirSync(reels.dataDir, { recursive: true, encoding: 'utf8' }).map((name) => join(reels.dataDir, name)).filter((path) => statSync(path).isFile())
    expect(files.some((path) => path.endsWith('test.db'))).toBe(true)
    for (const key of secret) {
      expect(JSON.stringify(shown)).not.toContain(key)
      for (const path of files) expect(readFileSync(path).includes(key), path).toBe(false)
      expect(reels.sent.some((request) => request.url.includes(key))).toBe(false)
    }
  })
})

describe('the Studio and the post', () => {
  it('a video started from an idea or its session is written from the idea, the chosen angle and the material; the owner can leave them out', async () => {
    const productId = reels.world.product.id
    const idea = await call('studio.ideas.add', { productId, title: 'A proposal on a yacht', detail: 'Show the route and the sunset.' })
    const session = await call('studio.sessions.open', { productId, ideaId: idea.id })
    await call('studio.materials.addNote', { sessionId: session.id, text: 'She said yes at 19:42, off the lighthouse.' })
    const score = { value: 5, reason: 'r' }
    const angle = { title: 'The route', hook: 'Three bays, one question', sketch: 'From the pier to the lighthouse.', audience: 'Couples', format: 'video', platforms: ['fake'], scores: { appeal: score, clickbait: score, honesty: score, effort: score }, risks: '', needs: '' }
    reels.engine.on('studio.talk', JSON.stringify({ reply: 'Here it is.', angles: [angle], summary: 'Angles.' }))
    const talked = await call('studio.sessions.say', { id: session.id, ask: 'angles' })
    await call('studio.sessions.choose', { id: session.id, angleId: talked.angles[0]?.id as string })
    answers(reels.engine, [animated(1)])
    const said = ['A proposal on a yacht', 'Show the route and the sunset.', 'Three bays, one question', 'She said yes at 19:42']
    for (const origin of [{ kind: 'idea' as const, originId: idea.id }, { kind: 'session' as const, originId: session.id }]) {
      const reel = await call('reels.create', { productId, origin })
      expect(reel.origin).toMatchObject({ kind: origin.kind, id: origin.originId, materials: 1 })
      expect((await call('reels.of', origin))?.id).toBe(reel.id)
      await call('reels.shape', { id: reel.id, shape: '9:16' })
      for (const use of [true, false]) {
        await call('reels.update', { id: reel.id, brief: use ? '' : 'Only this', useOrigin: use })
        await call('reels.script.write', { id: reel.id })
        await reels.until(reel.id, (now) => now.scriptWork === null)
        const prompt = reels.engine.calls.filter((task) => task.label === 'reel.script').at(-1)?.prompt ?? ''
        for (const words of said) expect(prompt.includes(words), `${origin.kind}, ${use}: ${words}`).toBe(use)
      }
    }
  })

  it('a finished video is published nowhere; put into a post it waits for the approval of the post as any other', async () => {
    await reels.keys()
    const reel = await make(reels, (await ready([animated(1)])).id)
    const { connector, core, product } = reels.world
    const count = (): number => (core.db.prepare('SELECT COUNT(*) AS n FROM opportunities').get() as { n: number }).n
    expect([count(), connector.published.length]).toEqual([0, 0])
    const item = (await call('media.item', { id: reel.video?.mediaId as string })) as MediaItem
    expect(item).toMatchObject({ productId: product.id, mime: 'video/mp4' })
    const channel = reels.world.addChannel({ platform: 'instagram', reads: false, target: '@brand' })
    const attachment = { name: item.name, path: item.path, mime: item.mime, sha256: item.sha256, mediaId: item.id }
    const { opportunity } = await call('publications.create', { channelId: channel.id, draft: { postType: 'quick', text: 'Our party', attachments: [attachment] } })
    expect(core.repos.latestDraft(opportunity.id)).toMatchObject({ text: 'Our party', attachments: [{ mediaId: item.id, sha256: item.sha256 }] })
    await expect(reels.world.sending.send(opportunity.id)).rejects.toThrow('Only approved items can be sent')
    expect(core.db.prepare('SELECT COUNT(*) AS n FROM send_actions').get()).toEqual({ n: 0 })
    expect(connector.published).toHaveLength(0)
  })
})
