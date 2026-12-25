// The AI video from the request to the finished file, against services that are played here: the order that is held (no picture before the script is
// accepted, nothing sent before the approval and the price), what is paid for once, what a failure keeps, who may be drawn, and what is deleted.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Reel, ReelScope } from '../../shared/reel'
import { readScript } from './prompts'
import { approved, call, closeReels, dataDir, drawn, engine, KEY, keys, make, openReels, paid, PICTURE, play, scene, scripted, sent, until, world } from './reel-fixture'
import { ReelStore } from './store'

beforeEach(openReels)
afterEach(closeReels)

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
