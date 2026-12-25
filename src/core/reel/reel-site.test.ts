// An AI video made of the site alone: its screenshots and its recording, without the video service.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Reel } from '../../shared/reel'
import { call, closeReels, engine, KEY, make, openReels, paid, PICTURE, scene, until, world } from './reel-fixture'
import { ReelStore } from './store'

beforeEach(openReels)
afterEach(closeReels)

/** A step of a finished visit, with its screenshot and its part of the recording. */
const stepDone = (n: number) => ({ n, title: `Step ${n}`, state: 'done' as const, saw: `Secret thing ${n}`, url: null, shot: { width: 900, height: 200 }, shotRemoved: false, from: n * 5, to: n * 5 + 4 })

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
      steps: [1, 2].map(stepDone)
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
