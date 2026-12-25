import { describe, expect, it } from 'vitest'
import { AiError, type AiTask } from '../ports'
import { FakeVisitPage, makeTestCore, type TestCore } from '../testing/fakes'
import { runVisit, VISIT_LIMITS, type VisitEnd, type VisitHooks, type VisitLimits, type VisitRequest } from './visit-runner'

interface Run {
  test: TestCore
  page: FakeVisitPage
  opened: { partition: string }[]
  log: string[]
  stop: AbortController
  tool(name: string, args?: Record<string, unknown>): Promise<string>
  go(work: (task: AiTask) => Promise<string>, more?: Partial<VisitRequest>, hooks?: Partial<VisitHooks>, limits?: Partial<VisitLimits>): Promise<VisitEnd>
}

const REQUEST: VisitRequest = { reelId: 'r1', partition: 'persist:reel-r1', url: 'https://lumen.example/book', site: 'lumen.example', plan: 'Show the home page', brief: 'Nails', window: { width: 540, height: 960, scale: 2 }, folder: '/f', language: 'en' }

/** An owner who agrees to everything, and a list of what the visit says about itself. */
const agreeing = (log: string[], signal: AbortSignal): VisitHooks => ({
  signal,
  opened: () => void log.push('opened'),
  planned: (titles) => void log.push(`planned ${titles.join(' | ')}`),
  stepStarted: (n) => void log.push(`started ${n}`),
  stepDone: (n, seen) => void log.push(`done ${n} ${JSON.stringify(seen)}`),
  at: (url) => void log.push(`at ${url}`),
  recording: (on, ms) => void log.push(`recording ${on} ${ms}`),
  askSignIn: async () => true,
  askPermission: async () => true
})

function setUp(): Run {
  const test = makeTestCore()
  const page = new FakeVisitPage()
  page.page.responses = [
    { match: 'ppd-press-facts', value: { role: 'button', names: ['Send'], hint: '', submits: true, form: 'other', href: null } },
    { match: 'ppd-secret-refs', value: [] },
    { match: 'ppd-guard', value: false },
    { match: '', value: { url: 'https://lumen.example/book?who=anna', title: 'Lumen', alerts: [], text: 'Welcome', elements: [{ ref: 'e1', role: 'button', name: 'Send' }], scrollY: 0, viewportHeight: 960, pageHeight: 960 } }
  ]
  page.recordedFrames = [{ path: '/f/1.jpg', atMs: 0 }]
  const opened: { partition: string }[] = []
  Object.assign(test.browser, { openVisit: async (options: { partition: string }) => (opened.push(options), page) })
  const log: string[] = []
  const stop = new AbortController()
  return {
    test,
    page,
    opened,
    log,
    stop,
    tool: async (name, args = {}) => (await test.bridge.host.call(name, args)).text,
    go: (work, more = {}, hooks = {}, limits = {}) => {
      test.engine.on('agent.visit', work as never)
      return runVisit(test.core, { ...REQUEST, ...more }, { ...agreeing(log, stop.signal), ...hooks }, { ...VISIT_LIMITS, windDownMs: 50, ...limits })
    }
  }
}

const twoSteps = (run: Run) => async (): Promise<string> => {
  await run.tool('visit_plan', { steps: ['Home', 'Sending'] })
  await run.tool('visit_step', { step: 1 })
  await run.tool('browser_snapshot')
  run.page.now = 4000
  await run.tool('visit_done', { step: 1, saw: 'The home page.' })
  await run.tool('visit_step', { step: 2 })
  await run.tool('browser_snapshot')
  await run.tool('browser_click', { ref: 'e1' })
  await run.tool('browser_snapshot')
  run.page.now = 9000
  await run.tool('visit_done', { step: 2, saw: 'Thank you.' })
  return 'Done.'
}

describe('a visit to a website for a video', () => {
  it('films the steps, takes their screenshots and pauses for the owner', async () => {
    const run = setUp()
    const end = await run.go(twoSteps(run))
    expect(end).toEqual({ ended: 'done', step: null, reason: '', frames: [{ path: '/f/1.jpg', atMs: 0 }], recordedMs: 9000 })
    expect(run.opened).toEqual([expect.objectContaining({ partition: 'persist:reel-r1', window: { width: 540, height: 960, scale: 2 } })])
    expect(run.page.log).toEqual(['record', 'screenshot step-1.png', 'pause', 'resume', 'screenshot step-2.png', 'pause'])
    expect(run.log).toContain('at https://lumen.example/book')
    const shot = { width: 1080, height: 1920 }
    expect(run.log.filter((line) => line.startsWith('done'))).toEqual([
      `done 1 ${JSON.stringify({ saw: 'The home page.', url: 'https://lumen.example/book', shot: { path: '/f/step-1.png', ...shot }, fromMs: 0, toMs: 4000 })}`,
      `done 2 ${JSON.stringify({ saw: 'Thank you.', url: 'https://lumen.example/book', shot: { path: '/f/step-2.png', ...shot }, fromMs: 4000, toMs: 9000 })}`
    ])
    expect(run.log.filter((line) => line.startsWith('recording'))).toEqual(['recording true 0', 'recording true 4000', 'recording false 4000', 'recording true 4000', 'recording true 9000', 'recording false 9000'])
    expect(run.page.closed).toBe(1)
    expect(run.test.bridge.closed).toBe(1)
  })

  it('runs the engine quiet, and held to the tools when it can be', async () => {
    const run = setUp()
    await run.go(async () => 'x')
    expect(run.test.engine.calls[0]?.agent).toMatchObject({ server: 'ppd', quiet: true, confined: true })
    const free = setUp()
    free.test.engine.confinesAgent = false
    await free.go(async () => 'x')
    expect(free.test.engine.calls[0]?.agent).not.toHaveProperty('confined')
  })

  it('ends refused, and without a sign-in, at the step', async () => {
    const no = setUp()
    expect(await no.go(twoSteps(no), {}, { askPermission: async () => false })).toMatchObject({ ended: 'refused', step: 2 })
    expect(no.page.page.log.filter((line) => line.startsWith('pageStep'))).toEqual([])
    expect(no.page.log).not.toContain('resume')
    const out = setUp()
    expect(await out.go(async () => out.tool('visit_sign_in'), {}, { askSignIn: async () => false })).toMatchObject({ ended: 'no_sign_in', step: null })
  })

  it('stops waiting for an owner who does not answer', async () => {
    const run = setUp()
    const end = await run.go(twoSteps(run), {}, { askPermission: () => new Promise(() => undefined) }, { answerMs: 30 })
    expect(end).toMatchObject({ ended: 'refused', step: 2, reason: expect.stringContaining('no answer from you') })
  })

  it('does not count the time of the owner as the time of the visit', async () => {
    const run = setUp()
    const slow = await run.go(twoSteps(run), {}, { askPermission: () => new Promise((resolve) => setTimeout(() => resolve(true), 1500)) }, { workMs: 1000 })
    expect(slow.ended).toBe('done')
    const long = setUp()
    expect(await long.go(() => new Promise(() => undefined), {}, {}, { workMs: 1000 })).toMatchObject({ ended: 'failed', reason: expect.stringContaining('too long') })
    expect(long.page.closed).toBe(1)
  })

  it('is stopped by the owner, here and in the panel of the AI', async () => {
    const run = setUp()
    setTimeout(() => run.stop.abort(), 20)
    expect(await run.go(() => new Promise(() => undefined))).toMatchObject({ ended: 'owner', reason: '' })
    expect(run.page.closed).toBe(1)
    const panel = setUp()
    expect(await panel.go(async () => Promise.reject(new AiError('cancelled', 'stopped')))).toMatchObject({ ended: 'owner' })
  })

  it('says why it failed: the engine, an engine that leaves, a site that does not open', async () => {
    const broken = setUp()
    expect(await broken.go(async () => Promise.reject(new AiError('failed', 'exit code 1')))).toMatchObject({ ended: 'failed', reason: 'Fake engine could not go on: exit code 1' })
    const gone = setUp()
    expect(await gone.go(async () => 'Bye')).toMatchObject({ ended: 'failed', step: null, reason: 'The AI stopped before the visit was finished.' })
    const closed = setUp()
    closed.page.page.goto = async () => Promise.reject(new Error('ERR_NAME_NOT_RESOLVED'))
    expect(await closed.go(async () => 'x')).toMatchObject({ ended: 'failed', reason: 'The site did not open: ERR_NAME_NOT_RESOLVED' })
    expect(closed.test.engine.calls).toEqual([])
    expect(closed.page.closed).toBe(1)
  })

  it('gives no picture and no place in the recording for a step with a password on the page', async () => {
    const run = setUp()
    run.page.password = true
    await run.go(async () => {
      await run.tool('visit_plan', { steps: ['Sign in'] })
      await run.tool('visit_step', { step: 1 })
      await run.tool('browser_snapshot')
      return run.tool('visit_done', { step: 1, saw: 'A form.' })
    })
    expect(run.log.find((line) => line.startsWith('done 1'))).toContain('"shot":null,"fromMs":null,"toMs":null')
  })

  it('goes on from the steps that were done', async () => {
    const run = setUp()
    await run.go(async () => run.tool('visit_step', { step: 2 }), { stepTitles: ['Home', 'Sending'], doneSteps: [{ n: 1, title: 'Home' }] })
    expect(run.log).toContain('started 2')
    expect(run.log.some((line) => line.startsWith('planned'))).toBe(false)
    expect(run.test.engine.calls[0]?.prompt).toContain('1. Home (done)')
  })

  it('does not begin without an engine that can work in the browser', async () => {
    const run = setUp()
    run.test.engine.supportsAgent = false
    await expect(run.go(async () => 'x')).rejects.toThrow(/cannot work in a browser/)
    expect(run.opened).toEqual([])
  })
})
