// The order and the pace of a post mission: calls in turn, pauses between actions, and the owner's windows on the same session.

import { describe, expect, it } from 'vitest'
import { SESSION_MOVED } from './toolbox'
import { POST, REPLY, look, setup, submitPost, submitReply, type Setup } from './post-toolbox-fixture'

describe('calls that arrive together are taken in turn, and each one is decided when its turn comes', () => {
  it('a click sent together with browser_submit is refused after the press, and presses nothing a second time', async () => {
    const t = setup()
    await look(t)
    const [submitted, clicked] = await Promise.all([submitReply(t), t.toolbox.call('browser_click', { ref: 'e8' })])
    expect(submitted.isError).toBeUndefined()
    expect(clicked).toMatchObject({ isError: true, text: expect.stringContaining('nothing more may be clicked') })
    expect(t.page.clicked).toEqual(['e4']) // the application's own press, once
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.leases).toBe(1)
  })

  it('a call that waited for its turn while the mission ended is refused at once, and does not wait out a pause for nothing', async () => {
    const alone = setup()
    await look(alone)
    await submitReply(alone)
    const together = setup()
    await look(together)
    await Promise.all([submitReply(together), together.toolbox.call('browser_click', { ref: 'e8' }), together.toolbox.call('browser_select', { ref: 'e8', option: 'x' })])
    expect(together.sleeps).toEqual(alone.sleeps)
  })

  it('a click sent together with a browser_submit that failed its read-back finds the text in the form and presses nothing', async () => {
    const t = setup()
    t.page.alter = (_ref, value) => value.replace('Natal Mystic', '***')
    await look(t)
    const [submitted, clicked] = await Promise.all([submitReply(t), t.toolbox.call('browser_click', { ref: 'e8' })])
    expect(submitted).toMatchObject({ isError: true, text: expect.stringContaining('does not hold exactly the approved text') })
    expect(clicked).toMatchObject({ isError: true, text: expect.stringContaining('holds text') })
    expect(t.page.clicked).toEqual([])
    expect(t.page.posted).toEqual([])
  })

  it('a choice sent together with browser_submit, and a second browser_submit, are refused after the press', async () => {
    const t = setup()
    await look(t)
    const [first, chosen, second] = await Promise.all([submitReply(t), t.toolbox.call('browser_select', { ref: 'e8', option: 'x' }), submitReply(t)])
    expect(first.isError).toBeUndefined()
    expect(chosen).toMatchObject({ isError: true })
    expect(second).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.page.clicked).toEqual(['e4'])
    expect(t.authority.leases).toBe(1)
  })

  it('a navigation sent together with browser_submit waits for it and is then refused: the page it would replace has been published', async () => {
    const t = setup()
    await look(t)
    const [submitted, opened] = await Promise.all([submitReply(t), t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })])
    expect(submitted.isError).toBeUndefined()
    expect(opened).toMatchObject({ isError: true, text: expect.stringContaining('submitted') })
    expect(t.page.log.filter((l) => l.startsWith('goto'))).toEqual([])
  })

  it('keeps the pause between actions for calls that arrive together: they are spaced as if they came one after the other', async () => {
    const t = setup()
    await look(t)
    await t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })
    const before = t.sleeps.length
    await Promise.all([t.toolbox.call('browser_click', { ref: 'e5' }), t.toolbox.call('browser_click', { ref: 'e5' })])
    // Each of the two clicks waits out the gap after the one before it (the 1000 is the page settling after each).
    expect(t.sleeps.slice(before).filter((ms) => ms !== 1000)).toEqual([2000, 2000])
  })
})

describe('pacing: a post mission does not act in milliseconds', () => {
  const during = async (t: Setup, work: () => Promise<unknown>): Promise<number[]> => {
    const before = t.sleeps.length
    await work()
    return t.sleeps.slice(before)
  }

  it('waits out the rest of the gap before each action on the page, and not before looking', async () => {
    const t = setup()
    expect(await during(t, () => look(t))).toEqual([])
    // The first action needs no wait; the 1000 is the page settling after it.
    expect(await during(t, () => t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' }))).toEqual([1000])
    t.time.now += 500
    expect(await during(t, () => t.toolbox.call('browser_click', { ref: 'e5' }))).toEqual([1500, 1000])
    expect(await during(t, () => look(t))).toEqual([])
    // Five seconds have passed since the last action: no wait.
    t.time.now += 5000
    expect(await during(t, () => t.toolbox.call('browser_click', { ref: 'e5' }))).toEqual([1000])
  })

  it('spaces the typing and the press of one submission, too', async () => {
    const t = setup(POST)
    await look(t)
    await t.toolbox.call('browser_click', { ref: 'e5' })
    const waits = await during(t, () => submitPost(t))
    // Before the submission, between the three typings, and before the press: 1 + 2 + 1 gaps; the 1000 is the page settling after it.
    expect(waits.filter((ms) => ms === 2000)).toHaveLength(4)
    expect(t.authority.committed).toBe(true)
  })

  it('does not wait between the last look at the page and the press: what was checked is what is pressed', async () => {
    // Also on a clock that does not move: there every wait that is asked for is taken, so a wait added after the last look would show.
    for (const [content, frozen] of [[REPLY, false], [POST, false], [REPLY, true], [POST, true]] as const) {
      const t = setup(content)
      if (frozen) Object.defineProperty(t.time, 'now', { get: () => 10_000, set: () => undefined })
      await look(t)
      await t.toolbox.call('browser_click', { ref: 'e5' })
      expect((content.kind === 'post' ? await submitPost(t) : await submitReply(t)).isError).toBeUndefined()
      const press = t.page.log.lastIndexOf('pageStep click')
      const lastLook = t.page.log.slice(0, press).reduce((last, entry, i) => (entry.startsWith('read') ? i : last), -1)
      expect(lastLook).toBeGreaterThan(-1)
      expect(t.page.log.slice(lastLook + 1, press)).toEqual([]) // nothing at all, not a wait, not another read, between the look and the press
      expect(t.page.log.slice(lastLook, press)).not.toContain('sleep')
      // The wait is still taken, just before that look: the typing of the last field is followed by one.
      expect(t.page.log.slice(0, lastLook)).toContain('sleep')
    }
  })

  it('refuses an action that the mission was ended for while it waited out the pause: stopped, over, or already pressed', async () => {
    const calls: [string, (t: Setup) => Promise<{ isError?: boolean; text: string }>][] = [
      ['a click', (t) => t.toolbox.call('browser_click', { ref: 'e5' })],
      ['a choice', (t) => t.toolbox.call('browser_select', { ref: 'e5', option: 'x' })],
      ['a navigation', (t) => t.toolbox.call('browser_navigate', { url: 'https://fake.test/r/test/comments/abc/slug/' })]
    ]
    const endings: [string, string, (t: Setup, abort: AbortController) => void][] = [
      ['Stop', 'The owner stopped this task', (_t, abort) => abort.abort()],
      ['the end of the mission', 'This mission is over', (t) => t.authority.seal()],
      ['the press of another call', 'submitted', (t) => void (t.authority.committed = true)]
    ]
    for (const [what, call] of calls) {
      for (const [ending, words, end] of endings) {
        const abort = new AbortController()
        let armed = false
        let happen = (): void => undefined
        const t = setup(REPLY, {
          signal: abort.signal,
          sleep: async () => {
            // The first wait of the second call is the pause between actions: that is where the mission ends (not in the settling after the first).
            if (armed) {
              armed = false
              happen()
            }
          }
        })
        happen = () => end(t, abort)
        await look(t)
        expect((await t.toolbox.call('browser_click', { ref: 'e5' })).isError).toBeUndefined() // an action: the next one must wait
        armed = true
        const done = t.page.log.filter((l) => l.startsWith('pageStep') || l.startsWith('goto')).length
        expect(await call(t), `${what} after ${ending}`).toMatchObject({ isError: true, text: expect.stringContaining(words) })
        expect(t.page.log.filter((l) => l.startsWith('pageStep') || l.startsWith('goto')), `${what} after ${ending}`).toHaveLength(done)
      }
    }
  })

  it('does not pace the sign-up and profile missions', async () => {
    const t = setup(REPLY, { post: undefined })
    await look(t)
    const waits = await during(t, async () => {
      await t.toolbox.call('browser_navigate', { url: 'https://fake.test/a' })
      await t.toolbox.call('browser_click', { ref: 'e5' })
      await t.toolbox.call('browser_navigate', { url: 'https://fake.test/b' })
    })
    expect(waits.filter((ms) => ms !== 1000)).toEqual([])
  })
})

describe('the owner\'s windows share the session with the mission (DEC-038)', () => {
  /** The authority asks the real session, the way the send flow's does: moved when the epoch is not the one at the sign-in check. */
  const watchSession = (t: Setup): void => {
    const checkedAt = t.session.identityEpoch()
    Object.defineProperty(t.authority, 'sessionMoved', { get: () => t.session.identityEpoch() !== checkedAt })
  }

  it('an owner window that opens a page that is not a sign-in page changes nothing: the mission presses as before', async () => {
    const t = setup()
    watchSession(t)
    await look(t)
    // The owner opens a window on their own business: the service sees an address that signs nothing in or out and says nothing to the session.
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.page.posted).toEqual([{ e1: REPLY.text }])
    expect(t.authority.committed).toBe(true)
  })

  it('refuses every action that changes the page once the owner used a sign-in or sign-out page (looking is still allowed), and presses nothing', async () => {
    const t = setup()
    watchSession(t)
    await look(t)
    t.session.noteIdentityActivity()
    for (const [name, args] of [
      ['browser_click', { ref: 'e5' }],
      ['browser_navigate', { url: REPLY.destination }],
      ['browser_select', { ref: 'e5', option: 'x' }],
      ['browser_submit', { text_ref: 'e1', submit_ref: 'e4' }]
    ] as const) {
      expect(await t.toolbox.call(name, { ...args })).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    }
    expect((await look(t)).isError).toBeUndefined()
    expect(t.page.steps).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.leases).toBe(0)
    expect(t.authority.committed).toBe(false)
  })

  it('still lets the AI call report_result and ask the owner after that: the mission ends in words, not in silence', async () => {
    const t = setup()
    watchSession(t)
    t.session.noteIdentityActivity()
    expect((await t.toolbox.call('report_result', { status: 'needs_owner', reason: 'The account may have changed.' })).isError).toBeUndefined()
    expect(t.reports).toEqual([{ status: 'needs_owner', reason: 'The account may have changed.' }])
  })

  it('the owner signing out between the typing and the press stops the press itself: the point of no return is taken back and nothing is posted', async () => {
    const t = setup()
    await look(t)
    // The owner's window goes to a sign-out page while this very turn is typing: the authority has not heard yet, the session has.
    t.page.beforeStep = (step) => {
      if (step.do === 'type') t.session.noteIdentityActivity()
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.posted).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false) // never pressed, so the mission may still be told what to do, and no send is counted
  })

  it('the owner signing out while the approved text is being typed stops the typing itself: the session refuses the write before it reaches the page, and the mission is told', async () => {
    const t = setup()
    await look(t)
    // The look inside the submit comes first: the owner's window goes to a sign-out page then. The authority has not heard (it is not watching here).
    t.page.beforeRead = () => t.session.noteIdentityActivity()
    const result = await submitReply(t)
    t.page.beforeRead = null
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.steps.filter((s) => s.step.do === 'type')).toEqual([])
    expect(t.page.posted).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('a mission whose authority has heard of a sign-out page right before the press does not press: the point of no return is not taken', async () => {
    const t = setup()
    let moved = false
    Object.defineProperty(t.authority, 'sessionMoved', { get: () => moved })
    await look(t)
    // While the text is typed, before the control is pressed.
    t.page.beforeStep = (step) => {
      if (step.do === 'type') moved = true
    }
    const result = await submitReply(t)
    expect(result).toMatchObject({ isError: true, text: expect.stringContaining(SESSION_MOVED) })
    expect(t.page.posted).toEqual([])
    expect(t.page.clicked).toEqual([])
    expect(t.authority.committed).toBe(false)
  })

  it('a press that the application could not stop (the page answered) is still a press: nothing is taken back', async () => {
    const t = setup()
    await look(t)
    expect((await submitReply(t)).isError).toBeUndefined()
    expect(t.authority.committed).toBe(true)
    t.session.noteIdentityActivity()
    expect(t.authority.committed).toBe(true)
  })
})
