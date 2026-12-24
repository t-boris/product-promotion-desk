// The visit to a site as its owner lives it: the confirmation, the sign-in, the press that waits for a yes, the stop with its three ways on, and what
// is kept and deleted. The visit itself is played here; its rules in the browser are in visit-runner.test.ts and browser-agent/visit.test.ts.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reel } from '../../shared/reel'
import { closeWorld, makeWorld, type World } from '../pipeline/test-fixture'
import type { ProcessRunner } from '../ports'
import { FakeVisitPage } from '../testing/fakes'
import { ReelStore } from './store'
import type { VisitEnd, VisitHooks, VisitRequest } from './visit-runner'

const PICTURE = join(__dirname, '..', '..', 'ai', 'fixtures', 'words.png')
type Play = (request: VisitRequest, hooks: VisitHooks) => Promise<VisitEnd>
let play: Play
const requests: VisitRequest[] = []
vi.mock('./visit-runner', async (original) => ({
  ...(await original<object>()),
  runVisit: (_core: unknown, request: VisitRequest, hooks: VisitHooks) => {
    requests.push(request)
    hooks.opened(new FakeVisitPage())
    return play(request, hooks)
  }
}))
vi.mock('./recording', async (original) => {
  const seconds = new Map<string, number>()
  const make = (out: string, length: number) => {
    writeFileSync(out, 'video')
    seconds.set(out, length)
    return { seconds: length, width: 1080, height: 1920 }
  }
  return {
    ...(await original<object>()),
    encodeRecording: async (_t: unknown, _f: unknown, out: string) => make(out, 10),
    appendRecording: async (_t: unknown, old: string, _f: unknown, out: string) => make(out, (seconds.get(old) ?? 0) + 10),
    cutRecording: async (_t: unknown, file: string, from: number, to: number, out: string) => make(out, (seconds.get(file) ?? 0) - (to - from))
  }
})

let world: World
let dataDir: string
let id: string
const program: ProcessRunner = async () => ({ outcome: 'exited', exitCode: 0, stdout: '', stderr: '' })
const call = ((method: never, args: never) => world.core.router.call(method, args)) as World['core']['router']['call']
const store = (): ReelStore => new ReelStore(world.core)
async function until(done: (reel: Reel) => boolean): Promise<Reel> {
  for (let i = 0; i < 300; i++) {
    const reel = await call('reels.get', { id })
    if (done(reel)) return reel
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(JSON.stringify((await call('reels.get', { id })).visit))
}
const TITLES = ['Open the home page', 'Open the calendar', 'Send the request']
/** Does a step as the runner reports it: the screenshot lies in the folder of the visit and is taken from there. */
function step(request: VisitRequest, hooks: VisitHooks, n: number, from: number): void {
  hooks.stepStarted(n)
  mkdirSync(request.folder, { recursive: true })
  const path = join(request.folder, `step-${n}.png`)
  writeFileSync(path, readFileSync(PICTURE))
  hooks.stepDone(n, { saw: `Seen at step ${n}`, url: `https://example.com/${n}`, shot: { path, width: 1080, height: 1920 }, fromMs: from, toMs: from + 3000 })
}
const end = (ended: VisitEnd['ended'], at: number | null = null, reason = ''): VisitEnd => ({ ended, step: at, reason, frames: [{ path: '/f.jpg', atMs: 0 }], recordedMs: 10_000 })
const refusedAtThree: Play = async (request, hooks) => {
  hooks.planned(TITLES)
  step(request, hooks, 1, 0)
  step(request, hooks, 2, 4000)
  hooks.stepStarted(3)
  const yes = await hooks.askPermission({ step: 3, press: 'Send', url: 'https://example.com/3' } as never)
  if (!yes) return end('refused', 3, 'You did not allow this press.')
  step(request, hooks, 3, 7000)
  return end('done')
}

beforeEach(async () => {
  requests.length = 0
  dataDir = mkdtempSync(join(tmpdir(), 'ppd-visits-'))
  world = makeWorld({ deps: { dataDir, reel: { ffmpeg: '/app/ffmpeg', run: program, subtitle: async () => Buffer.from('') } } })
  world.engine.on('reel.script', JSON.stringify({ title: 'Booking', scenes: [{ kind: 'screenshot', seconds: 5, title: 'Home', shown: 'The home page', happens: '', words: 'Choose a date.', step: 1, move: 'in' }] }))
  id = (await call('reels.create', { productId: world.product.id, origin: { kind: 'none' } })).id
  await call('reels.update', { id, brief: 'How to book', site: { on: true, url: 'https://example.com', plan: 'Choose a date and send the request' } })
})
afterEach(async () => {
  await closeWorld(world)
  rmSync(dataDir, { recursive: true, force: true })
})
async function visit(played: Play): Promise<void> {
  play = played
  await call('reels.shape', { id, shape: '9:16' })
  await call('reels.visit.start', { id, confirmed: true })
}

describe('a visit to a site', () => {
  it('does not begin without the shape and the confirmation, and opens a window of that shape in a session of its own', async () => {
    play = refusedAtThree
    await expect(call('reels.visit.start', { id, confirmed: true })).rejects.toThrow('Choose the shape')
    await call('reels.shape', { id, shape: '9:16' })
    await expect(call('reels.visit.start', { id, confirmed: false } as never)).rejects.toThrow('Confirm which AI')
    expect(requests).toHaveLength(0)
    await call('reels.visit.start', { id, confirmed: true })
    await until((r) => r.visit?.state === 'permission')
    expect(requests[0]?.partition).toBe(`persist:reel-${id}`)
    expect((requests[0]?.window.height ?? 0) > (requests[0]?.window.width ?? 0)).toBe(true)
    await expect(call('reels.visit.start', { id, confirmed: true })).rejects.toThrow(/already|being done/)
    await call('reels.visit.stop', { id })
    expect((await until((r) => r.visit?.state === 'stopped')).visit?.stop?.kind).toBe('owner')
  })

  it('waits for the owner to sign in and to allow a press, and writes the script from what was seen', async () => {
    await visit(async (request, hooks) => {
      hooks.planned(TITLES)
      hooks.stepStarted(1)
      if (!(await hooks.askSignIn())) return end('no_sign_in', 1)
      return refusedAtThree(request, hooks)
    })
    const waiting = await until((r) => r.visit?.state === 'sign_in')
    expect(waiting.visit?.steps[0]?.state).toBe('owner')
    await call('reels.visit.signedIn', { id, signedIn: true })
    const asked = await until((r) => r.visit?.state === 'permission')
    expect(asked.visit?.permission).toMatchObject({ step: 3 })
    await call('reels.visit.allow', { id, allow: true })
    const done = await until((r) => r.script !== null && r.scriptWork === null)
    expect(done.visit?.state).toBe('done')
    expect(done.visit?.steps.map((s) => [s.state, s.saw])).toEqual([['done', 'Seen at step 1'], ['done', 'Seen at step 2'], ['done', 'Seen at step 3']])
    expect(done.visit?.recording).toMatchObject({ seconds: 10, approvedAt: null })
    expect(done.script?.basis).toBe('site')
    const asking = world.engine.calls.find((c) => c.label === 'reel.script')
    expect(asking?.prompt).toContain('Seen at step 3')
    expect(asking?.images?.length).toBe(3)
    expect(existsSync(requests[0]?.folder ?? '')).toBe(false)
  })

  it('stops at a refused step, keeps what there is, and goes on with it without presenting the rest as seen', async () => {
    await visit(refusedAtThree)
    await until((r) => r.visit?.state === 'permission')
    await call('reels.visit.allow', { id, allow: false })
    const stopped = await until((r) => r.visit?.state === 'stopped')
    expect(stopped.visit?.stop).toMatchObject({ step: 3, kind: 'refused', reason: 'You did not allow this press.' })
    expect(stopped.visit?.steps.map((s) => s.state)).toEqual(['done', 'done', 'refused'])
    expect(stopped.script).toBeNull()
    expect(world.engine.calls).toHaveLength(0)
    await call('reels.visit.next', { id, next: 'captured' })
    const reel = await until((r) => r.script !== null && r.scriptWork === null)
    expect(reel.script?.basis).toBe('site_partial')
    const prompt = world.engine.calls.find((c) => c.label === 'reel.script')?.prompt ?? ''
    expect(prompt).toContain('Seen at step 2')
    expect(prompt).not.toContain('Seen at step 3')
  })

  it('writes the script without the site when the owner says so', async () => {
    world.engine.on('reel.script', JSON.stringify({ title: 'T', scenes: [{ kind: 'animated', seconds: 5, title: 'Home', shown: 'A room', happens: 'A curtain moves', words: 'Choose a date.' }] }))
    await visit(refusedAtThree)
    await until((r) => r.visit?.state === 'permission')
    await call('reels.visit.allow', { id, allow: false })
    await until((r) => r.visit?.state === 'stopped')
    await call('reels.visit.next', { id, next: 'without' })
    const reel = await until((r) => r.script !== null && r.scriptWork === null)
    expect(reel.script?.basis).toBe('brief')
    expect(world.engine.calls.at(-1)?.prompt).not.toContain('Seen at step')
  })

  it('tries the step again and goes on with the same recording', async () => {
    await visit(refusedAtThree)
    await until((r) => r.visit?.state === 'permission')
    await call('reels.visit.allow', { id, allow: false })
    await until((r) => r.visit?.state === 'stopped')
    play = async (request, hooks) => {
      step(request, hooks, 3, 1000)
      return end('done')
    }
    await call('reels.visit.next', { id, next: 'retry' })
    const done = await until((r) => r.visit?.state === 'done')
    expect(requests[1]).toMatchObject({ stepTitles: TITLES, doneSteps: [{ n: 1 }, { n: 2 }] })
    expect(done.visit?.recording?.seconds).toBe(20)
    expect(done.visit?.steps[2]).toMatchObject({ from: 11, to: 14 })
  })

  it('captures the site again in another shape only when the owner asks, with the consent, the sign-in and the permission asked anew', async () => {
    const whole: Play = async (request, hooks) => {
      hooks.planned(TITLES)
      hooks.stepStarted(1)
      if (!(await hooks.askSignIn())) return end('no_sign_in', 1)
      return refusedAtThree(request, hooks)
    }
    const answered = async (): Promise<void> => {
      await until((r) => r.visit?.state === 'sign_in')
      await call('reels.visit.signedIn', { id, signedIn: true })
      await until((r) => r.visit?.state === 'permission')
      await call('reels.visit.allow', { id, allow: true })
    }
    await visit(whole)
    await answered()
    const first = await until((r) => r.script !== null && r.scriptWork === null)
    const old = store().path(id, store().get(id).doc.own.recording as string)

    const changed = await call('reels.shape', { id, shape: '16:9' })
    expect(changed.visit).toEqual(first.visit)
    expect(requests).toHaveLength(1)
    await expect(call('reels.visit.start', { id, confirmed: false } as never)).rejects.toThrow('Confirm which AI')
    expect(requests).toHaveLength(1)

    await call('reels.visit.start', { id, confirmed: true })
    // Nothing of the answers of the first visit is taken over.
    await answered()
    const again = await until((r) => r.visit?.state === 'done' && r.scriptWork === null)
    expect(requests).toHaveLength(2)
    expect(requests[1]?.doneSteps ?? []).toEqual([])
    expect((requests[1]?.window.width ?? 0) > (requests[1]?.window.height ?? 0)).toBe(true)
    expect(again.visit).toMatchObject({ shape: '16:9', recording: { approvedAt: null } })
    expect(existsSync(old)).toBe(false)
  })

  it('begins a new recording when the one before was removed', async () => {
    await visit(refusedAtThree)
    await until((r) => r.visit?.state === 'permission')
    await call('reels.visit.allow', { id, allow: false })
    await until((r) => r.visit?.state === 'stopped')
    const removed = await call('reels.recording.remove', { id })
    expect(removed.visit?.steps.every((s) => s.from === null && s.to === null)).toBe(true)
    play = async (request, hooks) => {
      step(request, hooks, 3, 1000)
      return end('done')
    }
    await call('reels.visit.next', { id, next: 'retry' })
    const done = await until((r) => r.visit?.state === 'done')
    expect(done.visit?.recording).toMatchObject({ seconds: 10, cuts: [], removed: false })
    expect(done.visit?.steps[2]).toMatchObject({ from: 1, to: 4 })
  })

  it('says why the site did not open, and offers nothing to go on with', async () => {
    await visit(async () => ({ ...end('failed', null, 'The site did not open: no answer'), frames: [] }))
    const stopped = await until((r) => r.visit?.state === 'stopped')
    expect(stopped.visit?.stop).toMatchObject({ kind: 'failed', reason: 'The site did not open: no answer' })
    await expect(call('reels.visit.next', { id, next: 'captured' })).rejects.toThrow('Nothing was captured')
  })

  it('cuts a fragment out: the file before is deleted, the steps move, and the recording waits for the owner again', async () => {
    await visit(async (request, hooks) => {
      hooks.planned(TITLES.slice(0, 2))
      step(request, hooks, 1, 0)
      step(request, hooks, 2, 6000)
      return end('done')
    })
    await until((r) => r.script !== null && r.scriptWork === null)
    await call('reels.recording.approve', { id, approved: true })
    const old = store().path(id, store().get(id).doc.own.recording as string)
    const cut = await call('reels.recording.cut', { id, from: 1, to: 3 })
    expect(cut.visit?.recording).toMatchObject({ seconds: 8, cuts: [1], approvedAt: null })
    expect(cut.visit?.steps.map((s) => [s.from, s.to])).toEqual([[0, 1], [4, 7]])
    expect(existsSync(old)).toBe(false)
  })

  it('keeps what was captured when the application is closed in the middle of a visit', async () => {
    await visit(refusedAtThree)
    await until((r) => r.visit?.state === 'permission')
    const kept: unknown[] = []
    const stored = store()
    const close = world.core.db.close.bind(world.core.db)
    world.core.db.close = (() => {
      kept.push(stored.get(id).doc)
      return close()
    }) as never
    await world.core.shutdown()
    expect(kept[0]).toMatchObject({ visit: { state: 'stopped', stop: { kind: 'interrupted', step: 3 }, recording: { seconds: 10 } } })
    world = makeWorld({ deps: { dataDir } })
  })

  it('asks for the choice again when the application was closed in the middle', async () => {
    await visit((_request, hooks) => new Promise((resolve) => (hooks.signal.aborted ? resolve(end('owner')) : hooks.signal.addEventListener('abort', () => resolve(end('owner'))))))
    await until((r) => r.visit?.state === 'running')
    const { doc } = store().get(id)
    const { ReelVisits } = await import('./visits')
    new ReelVisits(world.core, store(), () => undefined).recover(doc)
    expect(doc.visit).toMatchObject({ state: 'stopped', stop: { kind: 'interrupted' }, recordingNow: false })
  })
})
