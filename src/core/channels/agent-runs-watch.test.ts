// DEC-042: the watch kind of mission in the AI agent service: started only by the monitor's watch flow, held to six reading tools, never asking the owner
// anything, and ended in a way the flow can tell apart (finished, stopped, timeout, error, busy).

import { describe, expect, it } from 'vitest'
import type { AgentRun } from '../../shared/types'
import { AiError } from '../ports'
import { WATCH_TOOL_NAMES } from '../browser-agent/watch'
import { POST, brief, ready, service, watch, state, tick, asTheAI, signUpPossible, looksUntilStopped, feed } from './agent-runs-watch-fixture'

describe('who may start a watch mission', () => {
  it('is not a kind the owner can start, but is a readiness question the flow asks', async () => {
    const x = await ready()
    expect(await x.w.refusal('agent.start', { accountId: x.w.account.id, kind: 'watch' as never })).toBe('invalid_input')
    expect(await x.w.call('agent.canStart', { accountId: x.w.account.id, kind: 'watch' })).toEqual({ ready: true, reason: null })
    expect(await state(x.w)).toBeNull()
    expect(x.w.t.bridge.opened).toEqual([])
  })

  it('is started through its own service, which exists, and says whether it can start', async () => {
    const x = await ready()
    expect(typeof service(x.w).watch).toBe('function')
    expect(await service(x.w).watchReady(x.w.account.id)).toEqual({ ready: true, reason: null })
  })
})

describe('what a watch mission needs', () => {
  it('needs an account that is signed in', async () => {
    const x = await ready()
    x.w.core.db.prepare("UPDATE accounts SET status = 'login_required' WHERE id = ?").run(x.w.account.id)
    expect(await service(x.w).watchReady(x.w.account.id)).toMatchObject({ ready: false, reason: expect.stringContaining('is not signed in') })
    await expect(watch(x)).rejects.toMatchObject({ code: 'not_ready' })
    expect(x.w.t.bridge.opened).toEqual([])
  })

  it('watches with an engine that cannot be held to the browser tools alone (Codex): any selected engine may, and the run is quiet, not confined', async () => {
    const x = await ready()
    x.w.t.engine.confinesAgent = false
    expect(await service(x.w).watchReady(x.w.account.id)).toEqual({ ready: true, reason: null })
    asTheAI(x.w, async () => undefined)
    await watch(x)
    const agent = x.w.t.engine.calls.find((c) => c.label === 'agent.watch')?.agent
    expect(agent).toMatchObject({ quiet: true })
    expect(agent?.confined).toBeUndefined()
  })

  it('needs an engine that can work the browser, an installed one and a selected one', async () => {
    const x = await ready()
    x.w.t.engine.supportsAgent = false
    await expect(watch(x)).rejects.toMatchObject({ code: 'engine_cannot_drive' })
    x.w.t.engine.supportsAgent = true
    x.w.t.engine.installed = false
    await expect(watch(x)).rejects.toMatchObject({ code: 'engine_unavailable' })
    x.w.t.engine.installed = true
    x.w.core.settings.updateApp({ engineId: null })
    await expect(watch(x)).rejects.toMatchObject({ code: 'no_engine' })
    expect(x.w.t.engine.calls).toEqual([])
  })

  it('does not start beside a mission that acts on the account (a sign-in, a profile, a join, a publication), and does not disturb it', async () => {
    const x = await ready()
    await signUpPossible(x)
    let release = (): void => undefined
    x.w.t.engine.on('agent.signup', async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return 'Done.'
    })
    await x.w.call('agent.start', { accountId: x.w.account.id, kind: 'signup' })
    await tick(5)

    await expect(watch(x)).rejects.toMatchObject({ code: 'agent_running' })
    expect(await service(x.w).watchReady(x.w.account.id)).toMatchObject({ ready: false, reason: expect.stringContaining('already working') })
    expect(await state(x.w)).toMatchObject({ kind: 'signup', status: 'running' })
    release()
  })

  it('gives way to a mission that acts, pressed by the owner: the look is stopped with words that say why, ends as busy, and the mission starts', async () => {
    const x = await ready()
    await signUpPossible(x)
    looksUntilStopped(x.w)
    let release = (): void => undefined
    x.w.t.engine.on('agent.signup', async () => {
      await new Promise<void>((resolve) => (release = resolve))
      return 'Done.'
    })
    const look = watch(x)
    await tick(5)
    // The owner's buttons are not held back by a look: pressing one stops it.
    expect(await x.w.call('agent.canStart', { accountId: x.w.account.id, kind: 'signup' })).toEqual({ ready: true, reason: null })

    expect(await x.w.call('agent.start', { accountId: x.w.account.id, kind: 'signup' })).toMatchObject({ kind: 'signup', status: 'running' })

    expect(await look).toMatchObject({ ended: 'busy' })
    expect(x.w.core.log.list(50).map((e) => e.message)).toContain("Stopped looking at a channel so that the owner's task could start.")
    expect(await state(x.w)).toMatchObject({ kind: 'signup', status: 'running' })
    // The look let go of its window before the sign-up opened its own.
    expect(x.w.t.engine.calls.map((c) => c.label)).toEqual(['agent.watch', 'agent.signup'])
    release()
  })
})

describe('what a watch mission gives the AI, and how it ends', () => {
  it('opens exactly the six reading tools, in a confined engine, with the brief, and records what the AI judged', async () => {
    const x = await ready()
    asTheAI(x.w, async (call) => {
      expect((await call('browser_snapshot')).isError).toBeFalsy()
      expect((await call('watch_open', { place: 2 })).isError).toBeFalsy()
      await call('browser_snapshot')
      expect((await call('watch_open', { ref: 'e1' })).isError).toBeFalsy()
      const recorded = await call('watch_record', { items: [{ url: POST, title: 'A post about natal charts', author: 'someone', label: 'reply', relation: 'Asks how to read a chart.', about: 'Asks how to read a chart.', thread: 'Nobody answers yet.', reply_to: 'The author.', comment: 'Start with the sun, moon and rising signs.' }] })
      expect(recorded.isError).toBeFalsy()
      await call('report_result', { status: 'done', reason: 'Looked at the search.' })
    })

    const outcome = await watch(x)

    expect(outcome).toEqual({ ended: 'finished', reported: { status: 'done', reason: 'Looked at the search.' }, humanCheck: null, error: null, said: 'Done.', outOfCalls: false })
    expect(x.stored).toEqual([{ url: 'https://www.instagram.com/p/Abc123', title: 'A post about natal charts', author: 'someone', label: 'notice', relation: 'Worth a reply: Asks how to read a chart.', about: 'Asks how to read a chart.', thread: 'Nobody answers yet.', replyTo: 'The author.', comment: 'Start with the sun, moon and rising signs.', comments: [], analysis: '', topics: [], images: [], own: false, replies: null, score: null }])
    const task = x.w.t.engine.calls.at(-1)
    expect(task?.label).toBe('agent.watch')
    expect(task?.agent?.confined).toBe(true)
    expect(task?.prompt).toContain('GOAL: Look at what Instagram shows')
    expect(x.w.t.bridge.opened).toHaveLength(1)
    expect(x.w.t.bridge.closed).toBe(1)
    expect(x.w.t.bridge.host.tools.map((tool) => tool.name)).toEqual([...WATCH_TOOL_NAMES])
    // the AI only opened pages by address: nothing was clicked, typed or run
    const log = x.w.t.browser.page(x.w.account.id).log
    expect(log.filter((line) => line.startsWith('goto '))).toEqual(['goto https://www.instagram.com/explore/search/keyword/?q=astrology', `goto ${POST}`])
    expect(log.filter((line) => /^(click|fill|upload)/.test(line))).toEqual([])
    expect(x.w.t.browser.page(x.w.account.id).steps).toEqual([])
    expect(await state(x.w)).toMatchObject({ kind: 'watch', status: 'done', channelId: 'channel-1' })
  })

  it('cannot be made to click, type, run a script or ask the owner, whatever the AI calls', async () => {
    const x = await ready()
    const refused: string[] = []
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      for (const [name, args] of [
        ['browser_click', { ref: 'e2' }],
        ['browser_type', { ref: 'e2', value: 'x' }],
        ['browser_evaluate', { script: 'document.cookie' }],
        ['browser_navigate', { url: 'https://evil.example' }],
        ['ask_owner', { question: 'May I?' }],
        ['browser_press_key', { key: 'Enter' }]
      ] as const) {
        const result = await call(name, { ...args })
        if (result.isError) refused.push(name)
      }
      await call('report_result', { status: 'done', reason: 'Nothing to do.' })
    })

    await watch(x)

    expect(refused).toEqual(['browser_click', 'browser_type', 'browser_evaluate', 'browser_navigate', 'ask_owner', 'browser_press_key'])
    expect(x.w.t.browser.page(x.w.account.id).steps).toEqual([])
    expect(await x.w.call('agent.questions', undefined)).toEqual([])
  })

  it('shows the owner what it does while it works, and nothing about the AI to the owner afterwards beyond its own words', async () => {
    const x = await ready()
    let running: AgentRun | null = null
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      running = await state(x.w)
      await call('report_result', { status: 'done', reason: 'Looked.' })
    })
    await watch(x)
    expect(running).toMatchObject({ kind: 'watch', status: 'running', channelId: 'channel-1' })
    expect(x.w.t.browser.agentShown).toContain(x.w.account.id)
  })

  it('opens a window for the look, shows it without the focus, and closes it when the look is over, however it ends', async () => {
    const x = await ready()
    const page = x.w.t.browser.page(x.w.account.id)
    let whileRunning = -1
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      whileRunning = page.disposed
      await call('report_result', { status: 'done', reason: 'Looked.' })
    })
    await watch(x)
    expect(whileRunning).toBe(0) // the window stays through the look
    expect(x.w.t.browser.agentShown).toEqual([x.w.account.id])
    expect(x.w.t.browser.agentFocused).toEqual([]) // it is never put in front of what the owner is doing
    expect(page.disposed).toBe(1) // and goes with the look

    const failing = await ready()
    asTheAI(failing.w, async () => {
      throw new Error('the engine broke')
    })
    await watch(failing)
    expect(failing.w.t.browser.page(failing.w.account.id).disposed).toBe(1)
  })

  it('ends as stopped when the owner presses Stop, and nothing the AI does afterwards is done', async () => {
    const x = await ready()
    let release = (): void => undefined
    let late: { text: string; isError?: boolean } | null = null
    asTheAI(x.w, async (call) => {
      await new Promise<void>((resolve) => (release = resolve))
      late = await call('watch_open', { place: 1 })
      throw new AiError('cancelled', 'cancelled')
    })
    const running = watch(x)
    await tick(5)
    expect(await x.w.call('agent.stop', { accountId: x.w.account.id })).toMatchObject({ status: 'stopped' })
    release()

    expect(await running).toMatchObject({ ended: 'stopped' })
    expect(late).toMatchObject({ isError: true, text: expect.stringContaining('The owner stopped this task') })
    expect(x.w.t.browser.page(x.w.account.id).log.filter((line) => line.startsWith('goto '))).toEqual([])
  })

  it('ends as busy, and is made again later, when the owner takes the browser: the AI is told to stop and does nothing more', async () => {
    const x = await ready()
    let after: { text: string; isError?: boolean } | null = null
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      x.w.t.browser.session(x.w.account).takeControl()
      const taken = await call('watch_open', { place: 1 })
      expect(taken.isError).toBe(true)
      x.w.t.browser.session(x.w.account).releaseControl()
      after = await call('watch_open', { place: 2 })
      await call('report_result', { status: 'done', reason: 'Looked.' })
    })

    const outcome = await watch(x)

    expect(outcome.ended).toBe('busy')
    expect(after).toMatchObject({ isError: true })
    expect(x.w.t.browser.page(x.w.account.id).log.filter((line) => line.startsWith('goto '))).toEqual([])
    expect(await state(x.w)).toMatchObject({ kind: 'watch', status: 'stopped' })
  })

  it('reports a timeout and an error of the engine, as what they are', async () => {
    const x = await ready()
    x.w.t.engine.on('agent.watch', async () => {
      throw new AiError('timeout', 'too slow')
    })
    expect(await watch(x)).toMatchObject({ ended: 'timeout', reported: null })
    expect(await state(x.w)).toMatchObject({ status: 'failed' })

    x.w.t.engine.on('agent.watch', async () => {
      throw new Error('the engine fell over')
    })
    expect(await watch(x)).toMatchObject({ ended: 'error', error: 'the engine fell over' })
    expect(await state(x.w)).toMatchObject({ status: 'failed' })
  })

  it('tells what the AI reported, whatever it was: the flow decides what counts', async () => {
    const x = await ready()
    for (const status of ['needs_owner', 'failed'] as const) {
      asTheAI(x.w, async (call) => {
        await call('report_result', { status, reason: 'A page asked for something.' })
      })
      expect(await watch(x)).toMatchObject({ ended: 'finished', reported: { status, reason: 'A page asked for something.' } })
    }
    asTheAI(x.w, async () => undefined)
    expect(await watch(x)).toMatchObject({ ended: 'finished', reported: null })
  })

  it('keeps in the log how far a look got when it ends without saying how it went, and tells the flow its last words', async () => {
    const x = await ready()
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      await call('watch_open', { place: 2 })
      return 'I read the newest posts of the community and none of them is about the product.'
    })

    const outcome = await watch(x)

    expect(outcome).toMatchObject({ ended: 'finished', reported: null, said: 'I read the newest posts of the community and none of them is about the product.' })
    const line = x.w.core.log.list(50).find((entry) => /ended without a report/.test(entry.message))
    expect(line?.level).toBe('warn')
    expect(line?.message).toContain('2 tool calls, 0 posts recorded')
    expect(line?.message).toContain('The last page: www.instagram.com/explore/search/keyword/')
    expect(line?.message).toContain('The AI\'s last words: "I read the newest posts of the community and none of them is about the product."')
    // the address is logged without its query, and the page's own text is never logged
    expect(line?.message).not.toContain('q=astrology')
    expect(line?.message).not.toContain('Some posts')
  })

  it('does not log a look that said how it went as one that did not', async () => {
    const x = await ready()
    asTheAI(x.w, async (call) => {
      await call('report_result', { status: 'done', reason: 'Looked.' })
    })
    await watch(x)
    expect(x.w.core.log.list(50).some((entry) => /ended without a report/.test(entry.message))).toBe(false)
  })

  it('tells the flow of a human check the last page showed', async () => {
    const x = await ready()
    x.w.t.browser.page(x.w.account.id).responses = [{ match: 'agent-snapshot', value: { ...feed, humanCheck: 'a CAPTCHA' } }]
    asTheAI(x.w, async (call) => {
      await call('browser_snapshot')
      await call('report_result', { status: 'needs_owner', reason: 'A check.' })
    })
    expect(await watch(x)).toMatchObject({ reported: { status: 'needs_owner' }, humanCheck: expect.stringContaining('CAPTCHA') })
  })
})

describe('a reading of people in the watch mission', () => {
  it('gives the AI people_record in place of watch_record, names the run by what it reads, and hands the people to the caller', async () => {
    const x = await ready()
    const profile = { ...feed, url: 'https://www.instagram.com/natalmystic/followers/', elements: [{ ref: 'e1', role: 'link', name: 'moon.reader', to: '/moon.reader/', href: 'https://www.instagram.com/moon.reader/' }, { ref: 'e2', role: 'button', name: 'Remove' }] }
    x.w.t.browser.page(x.w.account.id).responses = [{ match: 'agent-snapshot', value: profile }]
    const batches: unknown[] = []
    const titles: (string | undefined)[] = []
    x.w.t.browser.page(x.w.account.id).onReveal = (_focus, title) => titles.push(title)
    asTheAI(x.w, async (call) => {
      expect(x.w.t.bridge.host.tools.map((tool) => tool.name)).toEqual(['browser_snapshot', 'browser_scroll', 'watch_open', 'watch_back', 'people_record', 'report_result'])
      expect((await call('browser_click', { ref: 'e2' })).isError).toBe(true)
      await call('browser_snapshot')
      expect((await call('people_record', { people: [{ name: 'Moon Reader', profileUrl: 'https://www.instagram.com/moon.reader/' }] })).isError).toBeFalsy()
      await call('report_result', { status: 'done', reason: 'Read the list.' })
    })
    const outcome = await service(x.w).watch({
      ...x.request,
      brief: brief({ mode: 'followers', maxCalls: 300, places: [{ label: 'The profile', url: 'https://www.instagram.com/natalmystic/' }] }),
      people: { kind: 'followers', platform: 'instagram', posts: 0, record: (batch) => (batches.push(batch), { stored: batch.people.length }) }
    })
    expect(outcome).toMatchObject({ ended: 'finished', reported: { status: 'done' } })
    expect(batches).toEqual([{ people: [{ handle: 'moon.reader', profileUrl: 'https://www.instagram.com/moon.reader/' }], post: null, end: false, pages: [] }])
    const task = x.w.t.engine.calls.find((c) => c.label === 'agent.watch')
    expect(task?.title).toBe('Reading who follows @natalmystic')
    expect(task?.prompt).toContain('open the list of the people who FOLLOW it')
    expect(titles).toContain('the AI is reading who follows @natalmystic')
  })

  it('names a reading of likes so, and an ordinary look keeps no title of its own', async () => {
    const x = await ready()
    asTheAI(x.w, async (call) => void (await call('report_result', { status: 'done', reason: 'Nothing.' })))
    await service(x.w).watch({ ...x.request, brief: brief({ mode: 'likers', ownPosts: [] }), people: { kind: 'likers', platform: 'instagram', posts: 0, record: () => ({ stored: 0 }) } })
    expect(x.w.t.engine.calls.at(-1)?.title).toBe('Reading who liked the posts of @natalmystic')
    await watch(x)
    expect(x.w.t.engine.calls.at(-1)?.title).toBeUndefined()
  })
})
