// Runs the service's own logic against a fake 'electron' module (see fake-electron.ts). It verifies how the
// service uses sessions, windows and control; it cannot prove that Electron behaves as assumed.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => await import('./fake-electron'))

import { created, type FakeWebContents } from './fake-electron'
import type { ElectronBrowserService } from './electron-browser-service'
import { account, agentContents, setup } from './electron-browser-service-fixture'

beforeEach(() => created.reset())

describe('sign-in form that the page draws late (Reddit builds it from web components)', () => {
  const form = { username: 'natal_bot', password: 'S3cret-Pa$$w0rd!', hosts: ['reddit.com'] }
  /** Opens the login page, lets the page answer with `results` to successive looks for the form, and signs in. */
  const signIn = (service: ElectronBrowserService, results: unknown[], prepare?: (contents: FakeWebContents) => void) =>
    service.session(account('a')).withAgentControl('sign-in', async (page) => {
      await page.goto('https://www.reddit.com/login/')
      agentContents().results = results
      prepare?.(agentContents())
      return page.signIn(form)
    })

  it('asks again while there is no form, and answers once the form is there', async () => {
    vi.useFakeTimers()
    try {
      const { service } = setup()
      const done = signIn(service, [{ status: 'no_form' }, { status: 'no_form' }, { status: 'no_form' }, { status: 'submitted' }])
      await vi.advanceTimersByTimeAsync(5_000)
      await expect(done).resolves.toEqual({ status: 'submitted' })
      expect(agentContents().scripts.length).toBe(4) // the form was sent once, on the fourth look
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives up with "no_form" after the wait when the form never appears', async () => {
    vi.useFakeTimers()
    try {
      const { service } = setup()
      const done = signIn(service, [{ status: 'no_form' }])
      await vi.advanceTimersByTimeAsync(20_000)
      await expect(done).resolves.toEqual({ status: 'no_form' })
      expect(agentContents().scripts.length).toBeGreaterThan(5)
      expect(agentContents().scripts.length).toBeLessThanOrEqual(35)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['submitted', 'next_step', 'captcha', 'wrong_host'] as const)('does not ask again after "%s"', async (answer) => {
    const { service } = setup()
    await expect(signIn(service, [{ status: answer }])).resolves.toEqual({ status: answer })
    expect(agentContents().scripts.length).toBe(1)
  })

  it('does not ask again when the page fails to answer, and the error cannot contain the password', async () => {
    const { service } = setup()
    const error = await signIn(service, [], (contents) => {
      contents.executeJavaScript = async (script: string) => {
        contents.scripts.push(script)
        throw new Error(`boom ${form.password}`)
      }
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('The sign-in page did not answer.')
    expect(agentContents().scripts.length).toBe(1)
  })
})

describe('page steps of the browser agent (DEC-017): real input first, a script only as the fallback', () => {
  const hosts = ['facebook.com']
  /** Opens a Facebook page, then carries out one step; `results` are the answers of the page's scripts, in order. */
  const step = async (service: ElectronBrowserService, results: unknown[], page: Parameters<Parameters<ReturnType<ElectronBrowserService['session']>['withAgentControl']>[1]>[0] extends infer P ? (p: P) => Promise<unknown> : never) => {
    const session = service.session(account('a'))
    return session.withAgentControl('step', async (raw) => {
      await raw.goto('https://www.facebook.com/r.php')
      // Each call has a page of its own: the one just opened is the newest.
      created.views.at(-1)!.webContents.results = results
      return page(raw)
    })
  }

  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout'] }))
  afterEach(() => vi.useRealTimers())
  // A click glides, rests and presses like a hand, so it takes most of a second of the page's time; a drop-down is two clicks.
  const settled = async <T>(pending: Promise<T>): Promise<T> => {
    await vi.advanceTimersByTimeAsync(8_000)
    return pending
  }

  it('clicks with a real mouse click at the centre of the element', async () => {
    const { service } = setup()
    // the element, the element looked at again once the pointer is on it, the watch on the page's mouse (armed right before the press), did the press arrive
    const where = { ok: true, x: 120, y: 340, hit: true, tag: 'button' }
    const done = step(service, [where, where, { ok: true }, { ok: true }], (page) => page.pageStep({ do: 'click', ref: 'e3' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'Clicked e3 with a mouse click.' })
    // The pointer glides to the element in small moves and arrives on it, then the button goes down and up.
    const events = agentContents().inputEvents
    expect(events.filter((e) => e.type !== 'mouseMove').map((e) => e.type)).toEqual(['mouseDown', 'mouseUp'])
    expect(events.filter((e) => e.type === 'mouseMove').length).toBeGreaterThan(5)
    expect(events.filter((e) => e.type === 'mouseMove').at(-1)).toMatchObject({ x: 120, y: 340 })
    expect(events.find((e) => e.type === 'mouseDown')).toMatchObject({ x: 120, y: 340, button: 'left', clickCount: 1 })
    expect(events.at(-1)?.type).toBe('mouseUp')
  })

  it('clicks by script when the real click did not reach the tab (it is not drawn), and says so', async () => {
    const { service } = setup()
    const where = { ok: true, x: 120, y: 340, hit: true }
    const done = step(service, [where, where, { ok: true }, { ok: false }, { ok: true }], (page) => page.pageStep({ do: 'click', ref: 'e5' }, hosts))
    const result = (await settled(done)) as { status: string; detail: string }
    expect(result.status).toBe('done')
    expect(result.detail).toMatch(/by script \(a real click does not reach a tab that is not drawn/)
    expect(agentContents().inputEvents.filter((e) => e.type !== 'mouseMove').map((e) => e.type)).toEqual(['mouseDown', 'mouseUp'])
    expect(agentContents().scripts.some((s) => s.includes("'pointerdown'"))).toBe(true)
  })

  it('clicks by script when something covers the element, and says so', async () => {
    const { service } = setup()
    // covered: the browser's own scroll-to is tried (it moves nothing here), the element is looked at again, and the page's own event is the last resort
    const covered = { ok: true, x: 1, y: 1, hit: false }
    const done = step(service, [covered, { ok: true }, covered, { ok: true }], (page) => page.pageStep({ do: 'click', ref: 'e3' }, hosts))
    const result = (await settled(done)) as { status: string; detail: string }
    expect(result.status).toBe('done')
    expect(result.detail).toMatch(/by script/)
    expect(agentContents().inputEvents).toEqual([])
  })

  it('turns the wheel with Electron\'s sign: a NEGATIVE deltaY scrolls the page DOWN (measured on a real window), a notch at a time over the middle of the page', async () => {
    const { service } = setup()
    const probe = { ok: true, top: 0, max: 2000, inner: false, vw: 1000, vh: 700 }
    const done = step(service, [probe, probe, { ...probe, top: 560 }], (page) => page.pageStep({ do: 'scroll', direction: 'down', amount: 'screen' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'It is now 28% of the way down. There is more below.' })
    const wheels = agentContents().inputEvents.filter((e) => e.type === 'mouseWheel') as { deltaY: number; x: number; y: number }[]
    expect(wheels.length).toBeGreaterThan(4)
    expect(wheels.every((e) => e.deltaY < 0 && e.deltaY >= -100)).toBe(true)
    expect(wheels.reduce((sum, e) => sum + e.deltaY, 0)).toBe(-560) // 0.8 of a 700 px window
    expect(wheels.every((e) => e.x === 500 && e.y === 350)).toBe(true)
    // and up is the other way
    const up = step(service, [probe, { ...probe, top: 560 }, { ...probe, top: 280 }], (page) => page.pageStep({ do: 'scroll', direction: 'up', amount: 'half' }, hosts))
    await settled(up)
    // Every step of this helper is a call of its own, so the second one has a page of its own.
    const more = created.views.at(-1)!.webContents.inputEvents.filter((e) => e.type === 'mouseWheel') as { deltaY: number }[]
    expect(more.length).toBeGreaterThan(0)
    expect(more.every((e) => e.deltaY > 0)).toBe(true)
  })

  it('refuses a disabled button without clicking', async () => {
    const { service } = setup()
    const done = step(service, [{ ok: true, x: 1, y: 1, hit: true, disabled: true }], (page) => page.pageStep({ do: 'click', ref: 'e3' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'refused', detail: 'e3 is disabled.' })
    expect(agentContents().inputEvents).toEqual([])
  })

  it('types with real input: the field is focused and selected first, then the text is inserted, then it is checked', async () => {
    const { service } = setup()
    const done = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }, { ok: true }, { ok: true }], (page) => page.pageStep({ do: 'type', ref: 'e1', text: 'Natal' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'Typed into e1.' })
    expect(agentContents().inserted).toEqual(['Natal'])
    // The page's own script focuses the field; the window is never given OS focus (it would pull the owner out of what they are doing),
    // while Blink focus emulation is enabled via CDP so focus/blur fire natively inside the page.
    expect(agentContents().focused).toBe(0)
    expect(created.windows[0].focused).toBe(0)
    expect(agentContents().debuggerCommands).toContainEqual({ method: 'Emulation.setFocusEmulationEnabled', params: { enabled: true } })
    expect(agentContents().scripts.some((s) => s.includes('el.select()'))).toBe(true)
  })

  it('falls back to keystrokes via the debugger when insertText did not land', async () => {
    const { service } = setup()
    // locate, prepare, guard, typed(false), retry prepare, retry guard, typed(true)
    const done = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }, { ok: true }, { ok: false }, { ok: true }, { ok: true }, { ok: true }], (page) => page.pageStep({ do: 'type', ref: 'e1', text: 'Natal' }, hosts))
    const result = (await settled(done)) as { status: string; detail: string }
    expect(result).toEqual({ status: 'done', detail: 'Typed into e1 with keystrokes.' })
  })

  it('falls back to a script when both insertText and keystrokes did not land, and says so', async () => {
    const { service } = setup()
    // locate, prepare, guard, typed(false), retry prepare, retry guard, typedAfterKeys(false), setValue(true)
    const done = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }, { ok: true }, { ok: false }, { ok: true }, { ok: true }, { ok: false }, { ok: true }], (page) => page.pageStep({ do: 'type', ref: 'e1', text: 'Natal' }, hosts))
    const result = (await settled(done)) as { status: string; detail: string }
    expect(result).toMatchObject({ status: 'done' })
    expect(result.detail).toMatch(/by script \(real typing did not take\)/)
  })

  const refusedBeforeTyping = async (guard: unknown): Promise<{ status: string; detail: string }> => {
    const { service } = setup()
    const done = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }, guard], (page) => page.pageStep({ do: 'type', ref: 'e2', text: 'S3cret-Pa$$w0rd!' }, hosts))
    const result = (await settled(done)) as { status: string; detail: string }
    expect(JSON.stringify(result)).not.toContain('S3cret')
    expect(agentContents().inserted).toEqual([])
    return result
  }

  it('types nothing when the page says it is no longer the platform\'s (the guard right before the text)', async () => {
    expect((await refusedBeforeTyping({ ok: false, reason: 'wrong_host', host: 'evil.example' })).status).toBe('wrong_host')
  })

  it('types nothing when the cursor is not in the element (the guard right before the text)', async () => {
    expect((await refusedBeforeTyping({ ok: false, reason: 'not_focused' })).status).toBe('refused')
  })

  it('does not put a password anywhere in its answer, and never in an error', async () => {
    const { service } = setup()
    const done = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }, { ok: true }, { ok: false }, { ok: false, reason: 'disabled' }], (page) => page.pageStep({ do: 'type', ref: 'e2', text: 'S3cret-Pa$$w0rd!' }, hosts))
    const result = await settled(done)
    expect(JSON.stringify(result)).not.toContain('S3cret')
    expect(result).toMatchObject({ status: 'refused' })
  })

  it('chooses an option of a plain list', async () => {
    const { service } = setup()
    const chosen = step(service, [{ ok: true, x: 5, y: 5, hit: true }, { ok: true }], (page) => page.pageStep({ do: 'select', ref: 'e4', text: 'March' }, hosts))
    await expect(settled(chosen)).resolves.toEqual({ status: 'done', detail: 'Chose an option in e4.' })
  })

  const located = { ok: true, x: 5, y: 5, hit: true }
  const notAList = { ok: false, reason: 'not_a_list' }

  it('opens a drop-down that is not a plain list, finds the option with that text and clicks it', async () => {
    const { service } = setup()
    // locate the drop-down, "not a list", click it (look again, arm the watch, the click arrives), find the option, locate it, click it (arrives).
    const done = step(service, [located, notAList, located, { ok: true }, { ok: true }, { ok: true, ref: 'e41' }, located, located, { ok: true }, { ok: true }], (page) => page.pageStep({ do: 'select', ref: 'e5', text: 'March' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'Chose an option in e5.' })
    expect(agentContents().inputEvents.filter((e) => e.type === 'mouseDown')).toHaveLength(2)
    expect(agentContents().scripts.some((s) => s.includes('aria-controls') && s.includes('"March"'))).toBe(true)
  })

  it('clicks the drop-down and its option by script when real clicks do not reach the tab', async () => {
    const { service } = setup()
    const done = step(service, [located, notAList, located, { ok: true }, { ok: false }, { ok: true }, { ok: true, ref: 'e41' }, located, located, { ok: true }, { ok: false }, { ok: true }], (page) => page.pageStep({ do: 'select', ref: 'e5', text: 'March' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'Chose an option in e5.' })
  })

  it('says what a drop-down offers when it has no option like that, and when it showed none', async () => {
    const { service } = setup()
    const missing = step(service, [located, notAList, located, { ok: true }, { ok: true }, { ok: false, reason: 'no_such_option', options: ['January', 'February'] }], (page) => page.pageStep({ do: 'select', ref: 'e5', text: 'Smarch' }, hosts))
    expect(await settled(missing)).toMatchObject({ status: 'refused', detail: 'e5 has no option like that. It offers: January, February.' })
  })

  it('says so when a drop-down showed no options after it was opened', async () => {
    const { service } = setup()
    const none = step(service, [located, notAList, located, { ok: true }, { ok: true }, { ok: false, reason: 'no_options' }], (page) => page.pageStep({ do: 'select', ref: 'e5', text: 'March' }, hosts))
    expect(await settled(none)).toMatchObject({ status: 'refused', detail: 'e5 showed no options after it was opened.' })
  })

  it('presses keys with real key events', async () => {
    const { service } = setup()
    const done = step(service, [], (page) => page.pageStep({ do: 'key', key: 'Enter' }, hosts))
    await expect(settled(done)).resolves.toEqual({ status: 'done', detail: 'Pressed Enter.' })
    expect(agentContents().inputEvents.map((e) => `${e.type}:${e.keyCode}`)).toEqual(['keyDown:Enter', 'char:\r', 'keyUp:Enter'])
  })

  it('says "not_found" when the element is gone', async () => {
    const { service } = setup()
    const done = step(service, [{ ok: false, reason: 'not_found' }], (page) => page.pageStep({ do: 'click', ref: 'e9' }, hosts))
    expect(await settled(done)).toMatchObject({ status: 'not_found' })
  })

  it('does nothing on a page outside the hosts of the task', async () => {
    const { service } = setup()
    const session = service.session(account('a'))
    const result = await session.withAgentControl('step', async (raw) => {
      await raw.goto('https://evil.example.net/login')
      return raw.pageStep({ do: 'click', ref: 'e1' }, hosts)
    })
    expect(result).toMatchObject({ status: 'wrong_host', detail: expect.stringContaining('evil.example.net') })
    expect(agentContents().scripts).toEqual([])
    expect(agentContents().inputEvents).toEqual([])
  })
})
