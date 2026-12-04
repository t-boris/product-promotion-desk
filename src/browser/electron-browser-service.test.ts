// Runs the service's own logic against a fake 'electron' module (see fake-electron.ts). It verifies how the
// service uses sessions, windows and control; it cannot prove that Electron behaves as assumed.

import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => await import('./fake-electron'))

import type { Account } from '../shared/types'
import { SessionChangedError, TicketError } from '../core/ports'
import { FakeClock } from '../core/testing/fakes'
import { TicketAuthority } from '../core/tickets'
import { created, type FakeSession, type FakeWebContents } from './fake-electron'
import { describeInstagramPublishRequest, ElectronBrowserService } from './electron-browser-service'
import { TOOLBAR_COMMAND_ORIGIN } from './toolbar-state'

const account = (id: string, partition = `persist:ppd-${id}`): Account => ({
  id,
  platform: 'reddit',
  browser: 'internal',
  access: 'browser', signsInVia: null, kind: null,
  label: `Account ${id}`,
  identity: 'natal_bot',
  partition,
  status: 'ready',
  createdAt: '2026-11-08T00:00:00.000Z',
  productId: null,
  role: null,
  loginName: null, email: null, mailboxId: null, profileId: null,
  lastCheckedAt: null, lastCheckSignal: null, identityUrl: null
})

function setup() {
  const clock = new FakeClock()
  const tickets = new TicketAuthority(clock)
  return { service: new ElectronBrowserService(tickets), tickets }
}

const agentContents = (): FakeWebContents => {
  const view = created.views[0]
  if (!view) throw new Error('no view created')
  return view.webContents
}

beforeEach(() => created.reset())

describe('sessions per account (REQ-004: shared accounts cannot get concurrent control)', () => {
  it('returns the same controlled session for the same account and a different one for another account', () => {
    const { service } = setup()
    const a = service.session(account('a'))
    expect(service.session(account('a'))).toBe(a)
    expect(service.session(account('b'))).not.toBe(a)
  })

  it('serializes agent runs of two channels that share the account', async () => {
    const { service } = setup()
    const order: string[] = []
    const run = (name: string, ms: number) =>
      service.session(account('shared')).withAgentControl(name, async () => {
        order.push(`start ${name}`)
        await new Promise((r) => setTimeout(r, ms))
        order.push(`end ${name}`)
      })
    await Promise.all([run('channel-1', 25), run('channel-2', 1)])
    expect(order).toEqual(['start channel-1', 'end channel-1', 'start channel-2', 'end channel-2'])
  })

  it('uses the persistent partition consistently, with or without the prefix', async () => {
    const { service } = setup()
    await service.session(account('p1', 'ppd-p1')).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
    await service.session(account('p2', 'persist:ppd-p2')).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
    expect([...created.sessions.keys()].sort()).toEqual(['persist:ppd-p1', 'persist:ppd-p2'])
    expect(created.views.map((v) => v.options.webPreferences?.partition)).toEqual(['persist:ppd-p1', 'persist:ppd-p2'])
  })

  it('refuses an account whose partition name is not safe', () => {
    const { service } = setup()
    expect(() => service.session(account('x', 'persist:../../escape'))).toThrow(/Invalid browser partition/)
  })
})

describe('agent page', () => {
  it('works in a hidden window with a real viewport and restricted capabilities', async () => {
    const { service } = setup()
    await service.session(account('a')).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/r/test/'))
    expect(created.windows).toHaveLength(1)
    expect(created.windows[0].visible).toBe(false)
    expect(created.windows[0].options).toMatchObject({ show: false, width: 1280, height: 900 })
    expect(created.views[0].bounds).toEqual({ x: 0, y: 0, width: 1280, height: 900 })
    expect(agentContents().loaded).toEqual(['https://www.reddit.com/r/test/'])
    expect(agentContents().muted).toBe(true)
    expect(created.views[0].options.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false })
    expect(agentContents().windowOpenHandler?.({ url: 'https://popup.example/' })).toEqual({ action: 'deny' })
  })

  it('draws the page of a plain call while the owner sees nothing: the window is shown but transparent, click-through, unfocusable (a hidden window draws nothing, and Pinterest stayed blank in it)', async () => {
    const { service } = setup()
    await service.session(account('a')).withAgentControl('login:a', async (page) => page.goto('https://www.pinterest.com/login/'))
    const win = created.windows[0]
    expect(win.rendering).toBe(true)
    expect(win.visible).toBe(false)
    expect(win).toMatchObject({ opacity: 0, mouseIgnored: true, focusable: false, hiddenInMissionControl: true })
    expect(win.focused).toBe(0)
  })

  it('shows the window of a task to the owner without the focus, brings it forward on request, and closing it only hides it (DEC-018)', async () => {
    const { service } = setup()
    const a = account('a')
    const task = service.session(a).task('agent-watch')
    await task.show()
    const win = created.windows[0]
    expect(win.visible).toBe(true)
    expect(win).toMatchObject({ opacity: 1, mouseIgnored: false, focusable: true, hiddenInMissionControl: false })
    expect(win.focused).toBe(0) // shown beside the owner's work, never in front of it
    expect(win.raised).toBe(0)
    expect(service.session(a).control()).toEqual({ holder: 'none', owner: null })

    let prevented = false
    win.emit('close', { preventDefault: () => (prevented = true) })
    expect(prevented).toBe(true)
    expect(win.visible).toBe(false)
    expect(win.rendering).toBe(true) // out of sight, but the page keeps drawing
    expect(win.destroyed).toBe(false)

    service.showAgentBrowser(a, true)
    await vi.waitFor(() => expect(win.focused).toBe(1))
    expect(win.visible).toBe(true)
    expect(win.raised).toBe(1)
    // The page is the one the task works in: showing it creates no second page.
    expect(created.views).toHaveLength(1)
    await task.close()
    expect(win.destroyed).toBe(true) // the window goes with the task
  })

  it('gives every call a page and window of its own, and closes them when the call ends, so two channels never share a page', async () => {
    const { service } = setup()
    const session = service.session(account('a'))
    await session.withAgentControl('monitor:r-one', async (page) => page.goto('https://www.reddit.com/r/one/'))
    await session.withAgentControl('monitor:r-two', async (page) => page.goto('https://www.reddit.com/r/two/'))
    expect(created.views).toHaveLength(2)
    expect(created.views[0].webContents.loaded).toEqual(['https://www.reddit.com/r/one/'])
    expect(created.views[1].webContents.loaded).toEqual(['https://www.reddit.com/r/two/'])
    expect(created.windows.every((w) => w.destroyed)).toBe(true)
    expect(created.windows.every((w) => !w.visible || w.destroyed)).toBe(true)
  })

  it('does not close a task\'s page between its turns, and no other call moves it', async () => {
    const { service } = setup()
    const session = service.session(account('a'))
    const task = session.task('agent-watch')
    await task.withAgentControl(async (page) => page.goto('https://www.reddit.com/r/one/'))
    await session.withAgentControl('monitor:r-two', async (page) => page.goto('https://www.reddit.com/r/two/'))
    await task.withAgentControl(async (page) => expect(await page.url()).toBe('https://www.reddit.com/r/one/'))
    expect(created.windows[0].destroyed).toBe(false)
    await task.close()
    expect(created.windows[0].destroyed).toBe(true)
    await expect(task.withAgentControl(async () => 1)).rejects.toThrow(/has ended/)
  })

  it('leaves the window the owner watches the AI in exactly as it is while the owner has windows of their own (DEC-038)', async () => {
    const { service } = setup()
    const a = account('a')
    await service.session(a).task('agent-watch').show()
    const watched = created.windows[0]
    await service.openForUser(a, 'https://www.reddit.com/')
    expect(watched.visible).toBe(true) // nothing is hidden for the owner's window
    created.windows[1].close()
    expect(watched.visible).toBe(true)

    // A window that was never shown stays hidden.
    const b = account('b')
    const quiet = service.session(b).task('monitor')
    await quiet.withAgentControl(async (page) => page.goto('https://b.test/'))
    await service.openForUser(b, 'https://b.test/')
    created.windows.at(-1)?.close()
    expect(created.windows[2].visible).toBe(false)
    await quiet.close()
  })

  it('recreates the page after it crashed or was destroyed, and releases the old window', async () => {
    const { service } = setup()
    const task = service.session(account('a')).task('t')
    await task.withAgentControl(async (page) => page.goto('https://a.test/'))
    const firstView = created.views[0]
    firstView.webContents.emit('render-process-gone')
    expect(firstView.webContents.destroyed).toBe(true)
    expect(created.windows[0].destroyed).toBe(true)
    await task.withAgentControl(async (page) => page.goto('https://b.test/'))
    expect(created.views).toHaveLength(2)
    expect(created.views[1].webContents.loaded).toEqual(['https://b.test/'])
    expect(created.windows[1].destroyed).toBe(false)
    await task.close()
    expect(created.windows[1].destroyed).toBe(true)
  })

  it('configures the session once: no permissions, no downloads, plain Chromium user agent', async () => {
    const { service } = setup()
    await service.session(account('a')).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
    const ses = created.sessions.get('persist:ppd-a')!
    const granted: boolean[] = []
    ses.permissionRequest?.({}, 'geolocation', (ok) => granted.push(ok))
    expect(granted).toEqual([false])
    expect(ses.permissionCheck?.()).toBe(false)
    ses.emitDownload()
    expect(ses.downloadPrevented).toBe(true)
    expect(ses.userAgent).not.toMatch(/Electron|product-promotion-desk/)
    expect(ses.userAgent).toMatch(/Chrome\/140/)
  })

  it('refuses to navigate to non-web addresses', async () => {
    const { service } = setup()
    await expect(service.session(account('a')).withAgentControl('t', async (page) => page.goto('file:///etc/passwd'))).rejects.toThrow(/http and https/)
    expect(created.views).toHaveLength(0)
  })

  it('times out a page that never finishes loading and stops it', async () => {
    const { service } = setup()
    const task = service.session(account('a')).task('t')
    await task.withAgentControl(async (page) => page.goto('https://a.test/'))
    agentContents().loadResult = new Promise(() => undefined)
    await expect(task.withAgentControl(async (page) => page.goto('https://slow.test/', { timeoutMs: 20 }))).rejects.toThrow(/Timed out/)
    expect(agentContents().stopped).toBe(1)
    await task.close()
  })

  it('treats ERR_ABORTED caused by a redirect as success once the page has loaded', async () => {
    const { service } = setup()
    const task = service.session(account('a')).task('t')
    await task.withAgentControl(async (page) => page.goto('https://a.test/'))
    agentContents().loadResult = Promise.reject(new Error("ERR_ABORTED (-3) loading 'https://b.test/'"))
    await expect(task.withAgentControl(async (page) => page.goto('https://b.test/'))).resolves.toBeUndefined()
    await task.close()
  })

  it('reads through executeJavaScript without a user gesture and polls for selectors', async () => {
    const { service } = setup()
    const task = service.session(account('a')).task('t')
    await task.withAgentControl(async (page) => page.goto('https://a.test/'))
    agentContents().results = [{ value: 1 }]
    expect(await task.withAgentControl(async (page) => page.read<{ value: number }>('1+1'))).toEqual({ value: 1 })
    agentContents().results = [false, true]
    expect(await task.withAgentControl(async (page) => page.waitForSelector('#x', 2000))).toBe(true)
    await task.close()
  })

  it('requires a ticket for fill and click, and reports a missing element', async () => {
    const { service, tickets } = setup()
    const task = service.session(account('a')).task('t')
    await task.withAgentControl(async (page) => page.goto('https://a.test/'))
    agentContents().results = [{ ok: false, reason: 'not_found' }]
    await expect(task.withAgentControl(async (page) => page.fill('#x', 'text', undefined as never))).rejects.toBeInstanceOf(TicketError)
    const ticket = tickets.issue({ actionId: 'a', contentHash: 'h', accountId: 'a', destination: 'd' })
    await expect(task.withAgentControl(async (page) => page.fill('#x', 'text', ticket))).rejects.toThrow(/Could not fill "#x": the element was not found/)
    agentContents().results = [{ ok: true }]
    await expect(task.withAgentControl(async (page) => page.click('#x', ticket))).resolves.toBeUndefined()
    await task.close()
  })
})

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

describe('the owner\'s windows (DEC-038)', () => {
  it('opens a window of the owner\'s without taking anything from the AI: a turn in progress goes on', async () => {
    const { service } = setup()
    const acc = account('a')
    const session = service.session(acc)
    const turn = session.withAgentControl('assess', async (page) => {
      await page.goto('https://www.reddit.com/')
      await service.openForUser(acc, 'https://www.reddit.com/login/')
      await page.goto('https://www.reddit.com/other')
      return 'finished'
    })
    await expect(turn).resolves.toBe('finished')
    expect(session.control()).toEqual({ holder: 'none', owner: null })
    expect(agentContents().loaded).toEqual(['https://www.reddit.com/', 'https://www.reddit.com/other'])
  })

  it('opens one window in the account partition with the toolbar, showing the login page, next to the AI\'s own page', async () => {
    const { service } = setup()
    await service.session(account('a')).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
    const result = await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    expect(result.tabId).toBe('account-a')
    expect(created.windows).toHaveLength(2) // the AI\'s hidden one and the owner\'s
    const [, site, bar] = created.views
    expect(site.options.webPreferences).toMatchObject({ partition: 'persist:ppd-a', sandbox: true, nodeIntegration: false })
    expect(bar.options.webPreferences?.partition).toBe('ppd-toolbar') // not persistent, not shared with any site
    expect(site.webContents.loaded).toEqual(['https://www.reddit.com/login/'])
    expect(bar.webContents.loaded[0]).toMatch(/^data:text\/html/)
    expect(decodeURIComponent(bar.webContents.loaded[0])).toContain('Close window')
    expect(created.windows[1].children).toEqual([site, bar])
    expect(created.windows[0].visible).toBe(false) // the AI\'s page is still its own, hidden unless it was shown
  })

  it('opens another window for another address, and brings the one that already shows an address to the front instead of opening it again', async () => {
    const { service } = setup()
    await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    await service.openForUser(account('a'), 'https://www.reddit.com/settings/')
    expect(created.windows).toHaveLength(2)
    await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    expect(created.windows).toHaveLength(2)
    expect(created.windows[0].focused).toBe(1)
    expect(created.windows[1].focused).toBe(0)
    expect(created.views.filter((view) => view.options.webPreferences?.partition === 'persist:ppd-a').map((view) => view.webContents.loaded)).toEqual([['https://www.reddit.com/login/'], ['https://www.reddit.com/settings/']])
  })

  it('closes a window from the toolbar button: only that window, and nothing is handed back because nothing was taken', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    await service.openForUser(acc, 'https://www.reddit.com/settings/')
    const bar = created.views[1].webContents
    expect(bar.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/close` })).toEqual({ action: 'deny' })
    expect(created.windows[0].destroyed).toBe(true)
    expect(created.windows[1].destroyed).toBe(false)
    expect(service.hasUserWindow(acc)).toBe(true)
    expect(service.session(acc).control().holder).toBe('none')
    // The old hand-back command is gone.
    created.views[3].webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/release` })
    expect(created.windows[1].destroyed).toBe(false)
  })

  it('tells the address and title of the owner\'s window used last, and only while a window is open (DEC-028)', async () => {
    const { service } = setup()
    const acc = account('a')
    expect(await service.ownerPage(acc)).toBeNull()
    await service.session(acc).withAgentControl('read', async (page) => page.goto('https://www.reddit.com/r/app-page/'))
    expect(await service.ownerPage(acc)).toBeNull() // the page of the app is not the owner's
    await service.openForUser(acc, 'https://www.reddit.com/subreddits/')
    await service.openForUser(acc, 'https://www.reddit.com/r/yoga/')
    const first = created.views.find((view) => view.webContents.loaded.includes('https://www.reddit.com/subreddits/'))
    const second = created.views.find((view) => view.webContents.loaded.includes('https://www.reddit.com/r/yoga/'))
    if (!first || !second) throw new Error('no site view')
    first.webContents.pageTitle = 'Communities'
    first.webContents.url = 'https://www.reddit.com/subreddits/?q=astro'
    second.webContents.pageTitle = 'Yoga'
    // The one the owner used last is the one that came to the front last.
    created.windows.find((window) => window.children.includes(second))?.emit('focus')
    expect(await service.ownerPage(acc)).toEqual({ url: 'https://www.reddit.com/r/yoga/', title: 'Yoga' })
    created.windows.find((window) => window.children.includes(first))?.emit('focus')
    expect(await service.ownerPage(acc)).toEqual({ url: 'https://www.reddit.com/subreddits/?q=astro', title: 'Communities' })
    expect(await service.ownerPage(account('other'))).toBeNull()
    created.windows.find((window) => window.children.includes(first))?.close()
    expect((await service.ownerPage(acc))?.url).toBe('https://www.reddit.com/r/yoga/') // the other one is the owner\'s now
    created.windows.find((window) => window.children.includes(second))?.close()
    expect(await service.ownerPage(acc)).toBeNull()
  })

  it('tells whether a window of the owner\'s is open', async () => {
    const { service } = setup()
    const acc = account('a')
    expect(service.hasUserWindow(acc)).toBe(false)
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    expect(service.hasUserWindow(acc)).toBe(true)
    expect(service.hasUserWindow(account('other'))).toBe(false)
    created.windows[0].close()
    expect(service.hasUserWindow(acc)).toBe(false)
  })

  it('brings the owner\'s window used last above the application window, without loading anything', async () => {
    const { service } = setup()
    const acc = account('a')
    expect(service.showUserWindow(acc)).toBe(false)
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    const loaded = [...created.views[0].webContents.loaded]
    expect(service.showUserWindow(acc)).toBe(true)
    expect(created.windows[0].raised).toBe(1)
    expect(created.windows[0].focused).toBe(1)
    expect(created.views[0].webContents.loaded).toEqual(loaded)
    created.windows[0].close()
    expect(service.showUserWindow(acc)).toBe(false)
  })

  it('closes every window of the owner\'s for the app, and says "closed" once', async () => {
    const { service } = setup()
    const acc = account('a')
    const changes: string[] = []
    service.onUserWindowChange = (id, change) => changes.push(`${id}:${change}`)
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    await service.openForUser(acc, 'https://www.reddit.com/settings/')
    service.closeUserWindow(acc)
    expect(created.windows.every((window) => window.destroyed)).toBe(true)
    expect(service.hasUserWindow(acc)).toBe(false)
    expect(changes).toEqual(['a:opened', 'a:closed'])
    service.closeUserWindow(acc) // nothing is open any more: no error
    expect(changes).toEqual(['a:opened', 'a:closed'])
  })

  it('tells the core about the first window opening and the last one closing, however it was closed, and not about the ones between', async () => {
    const { service } = setup()
    const changes: string[] = []
    service.onUserWindowChange = (id, change) => changes.push(`${id}:${change}`)
    const acc = account('a')
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    await service.openForUser(acc, 'https://www.reddit.com/settings/')
    await service.openForUser(acc, 'https://www.reddit.com/login/') // already open: nothing new
    expect(changes).toEqual(['a:opened'])
    created.windows[0].close()
    expect(changes).toEqual(['a:opened'])
    created.windows[1].close()
    expect(changes).toEqual(['a:opened', 'a:closed'])
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    service.closeUserWindow(acc)
    expect(changes).toEqual(['a:opened', 'a:closed', 'a:opened', 'a:closed'])
  })

  it('does not touch the control of the session when a window closes: only an explicit take-over holds it, and a window cannot give it back', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    service.session(acc).takeControl()
    created.windows[0].close()
    expect(service.session(acc).control().holder).toBe('user')
    service.session(acc).releaseControl()
    expect(service.session(acc).control().holder).toBe('none')
  })

  it('handles toolbar back and reload, and ignores unknown commands', async () => {
    const { service } = setup()
    await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    const [site, bar] = created.views.map((v) => v.webContents)
    site.canGoBack = true
    bar.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/back` })
    bar.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/reload` })
    bar.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/format-disk` })
    bar.windowOpenHandler?.({ url: 'https://evil.example/close' })
    expect([site.wentBack, site.reloaded]).toEqual([1, 1])
    expect(created.windows[0].destroyed).toBe(false)
  })

  it('shows the account label and identity in the toolbar once it has loaded', async () => {
    const { service } = setup()
    await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    const bar = created.views[1].webContents
    bar.emit('did-finish-load')
    const update = bar.scripts.at(-1) ?? ''
    expect(update).toContain('window.ppdUpdate(')
    expect(update).toContain('Account a')
    expect(update).toContain('signed in as natal_bot')
  })

  it('refuses a credential-bearing address without opening a window', async () => {
    const { service } = setup()
    const acc = account('a')
    await expect(service.openForUser(acc, 'https://me:secret@www.reddit.com/')).rejects.toThrow(/credentials/)
    expect(created.windows).toHaveLength(0)
    expect(service.session(acc).control().holder).toBe('none')
  })

  it('needs an address when the agent has not loaded anything yet', async () => {
    const { service } = setup()
    await expect(service.openForUser(account('a'))).rejects.toThrow(/No address/)
  })

  it('does not touch the page content of the owner\'s window (no scripts run in the site)', async () => {
    const { service } = setup()
    await service.openForUser(account('a'), 'https://www.reddit.com/login/')
    expect(created.views[0].webContents.scripts).toEqual([])
  })

  describe('a sign-in or sign-out page used in an owner\'s window moves the session', () => {
    async function withWindow() {
      const { service, tickets } = setup()
      const acc = account('a')
      await service.session(acc).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
      await service.openForUser(acc, 'https://www.reddit.com/r/yoga/')
      const site = created.views.find((view) => view.webContents.loaded.includes('https://www.reddit.com/r/yoga/'))?.webContents as FakeWebContents
      return { service, tickets, acc, site, session: service.session(acc), ses: created.sessions.get('persist:ppd-a') as FakeSession }
    }

    it('counts a navigation of the window to a sign-out, sign-in or account-switch address, and a redirect on the way', async () => {
      const { site, session } = await withWindow()
      const before = session.identityEpoch()
      site.navigateTo('https://www.reddit.com/r/astrology/')
      expect(session.identityEpoch()).toBe(before)
      site.navigateTo('https://www.reddit.com/logout')
      expect(session.identityEpoch()).toBeGreaterThan(before)
      const afterLogout = session.identityEpoch()
      site.navigateTo('https://www.reddit.com/login/', { redirect: true })
      expect(session.identityEpoch()).toBeGreaterThan(afterLogout)
    })

    it('counts the first hop of a navigation and every hop of a redirect, not only the page it ends on, and nothing a frame inside the page does', async () => {
      const { site, session } = await withWindow()
      const before = session.identityEpoch()
      // A sign-out that sends the window on to the home page: the page it ends on is an ordinary one.
      site.emit('did-start-navigation', { url: 'https://www.reddit.com/logout', isMainFrame: true })
      site.emit('did-navigate', {}, 'https://www.reddit.com/')
      expect(session.identityEpoch()).toBe(before + 1)
      site.emit('did-start-navigation', { url: 'https://www.reddit.com/r/yoga/', isMainFrame: true })
      site.emit('did-redirect-navigation', { url: 'https://www.reddit.com/login/', isMainFrame: true })
      site.emit('did-navigate', {}, 'https://www.reddit.com/r/yoga/')
      expect(session.identityEpoch()).toBe(before + 2)
      site.emit('did-start-navigation', { url: 'https://www.reddit.com/logout', isMainFrame: false })
      site.emit('did-redirect-navigation', { url: 'https://www.reddit.com/logout', isMainFrame: false })
      expect(session.identityEpoch()).toBe(before + 2)
    })

    it('counts the address the window is opened on, before it has loaded anything', async () => {
      const { service, acc, session } = await withWindow()
      const before = session.identityEpoch()
      await service.openForUser(acc, 'https://www.reddit.com/login/')
      expect(session.identityEpoch()).toBeGreaterThan(before)
    })

    it('counts a background request of the window to such an address, not an image and not a request of the AI\'s own page', async () => {
      const { site, session, ses } = await withWindow()
      const before = session.identityEpoch()
      ses.emitSendHeaders({ url: 'https://www.reddit.com/logout', webContentsId: site.id, resourceType: 'image' }) // an <img> whose address is a sign-out page is not a sign-out
      ses.emitSendHeaders({ url: 'https://www.reddit.com/api/me', webContentsId: site.id })
      ses.emitSendHeaders({ url: 'https://www.reddit.com/api/accounts/logout/', webContentsId: agentContents().id })
      expect(session.identityEpoch()).toBe(before)
      ses.emitSendHeaders({ url: 'https://www.reddit.com/api/accounts/logout/', webContentsId: site.id })
      expect(session.identityEpoch()).toBe(before + 1)
    })

    it('does not count what the AI\'s own page does: it may sign in and out as its missions say', async () => {
      const { service, acc, session } = await withWindow()
      const before = session.identityEpoch()
      agentContents().navigateTo('https://www.reddit.com/login/')
      await service.session(acc).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/logout'))
      expect(session.identityEpoch()).toBe(before)
    })

    it('stops a write of the AI\'s turn in progress, before it reaches the page, once the owner\'s window used such a page', async () => {
      const { service, tickets, acc, site, session } = await withWindow()
      const ticket = tickets.issue({ actionId: 'a', contentHash: 'h', accountId: 'a', destination: 'd' })
      const turn = session.withAgentControl('mission', async (page) => {
        site.navigateTo('https://www.reddit.com/logout')
        await page.click('#x', ticket)
      })
      await expect(turn).rejects.toBeInstanceOf(SessionChangedError)
      expect(agentContents().inputEvents).toEqual([])
      expect(service.session(acc).control().holder).toBe('none')
    })
  })
})

describe('removing an account', () => {
  it('closes its windows, stops the agent and wipes the stored session', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.session(acc).withAgentControl('t', async (page) => page.goto('https://www.reddit.com/'))
    await service.openForUser(acc, 'https://www.reddit.com/login/')
    await service.forgetAccount(acc)
    expect(created.windows.every((w) => w.destroyed)).toBe(true)
    expect(created.views.every((v) => v.webContents.destroyed)).toBe(true)
    const ses = created.sessions.get('persist:ppd-a')!
    expect([ses.cleared, ses.cacheCleared]).toEqual([1, 1])
  })
})

describe('erasing one site of an account (DEC-105)', () => {
  it('erases the cookies and storage of the site\'s origins in the account\'s partition, and nothing else of it', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.session(acc).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
    await service.clearSiteData(acc, ['facebook.com'])
    const ses = created.sessions.get('persist:ppd-a')!
    expect(ses.clearedData).toEqual([
      {
        origins: ['https://facebook.com', 'https://www.facebook.com', 'https://m.facebook.com', 'https://web.facebook.com', 'https://mobile.facebook.com'],
        dataTypes: ['cookies', 'localStorage', 'indexedDB', 'serviceWorkers', 'fileSystems', 'webSQL', 'cache']
      }
    ])
    // The whole partition is not wiped: that is what removing the account does.
    expect([ses.cleared, ses.cacheCleared]).toEqual([0, 0])
  })
})

describe('what the account\'s page shows and did (DEC-016)', () => {
  const dirs: string[] = []
  afterEach(async () => {
    while (dirs.length) await rm(dirs.pop()!, { recursive: true, force: true })
  })
  const reading = { title: 'Facebook', text: 'Get started', alerts: ['We could not create your account'] }

  it('has nothing to report while no page is open', async () => {
    const { service } = setup()
    expect(await service.pageReport(account('a'))).toBeNull()
    service.session(account('a'))
    expect(await service.pageReport(account('a'))).toBeNull()
  })

  it('reports the owner\'s window: its messages, a screenshot, the requests and the console errors; the query is dropped', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.facebook.com/r.php?token=secret')
    const site = created.views[0].webContents
    site.results = [reading]
    created.sessions.get('persist:ppd-a')!.emitRequest({ method: 'POST', url: 'https://www.facebook.com/reg/submit/?x=1', statusCode: 200 })
    site.emit('console-message', { level: 'error', message: 'Uncaught TypeError' })

    const report = await service.pageReport(acc)
    expect(report).toMatchObject({
      where: 'owner_window',
      address: 'www.facebook.com/r.php',
      title: 'Facebook',
      alerts: ['We could not create your account'],
      requests: [{ method: 'POST', target: 'www.facebook.com/reg/submit/', status: 200 }],
      consoleErrors: ['Uncaught TypeError'],
      screenshot: 'data:image/png;base64,cG5nLWJ5dGVz',
      savedAs: null
    })
    expect(JSON.stringify(report)).not.toContain('secret')
  })

  it('runs a script in the owner\'s window only when asked, and only the reading script', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.facebook.com/r.php')
    const site = created.views[0].webContents
    site.results = [reading]
    created.sessions.get('persist:ppd-a')!.emitRequest({ method: 'POST', url: 'https://www.facebook.com/ajax/bz', statusCode: 500 })
    site.emit('console-message', { level: 'error', message: 'x' })
    expect(site.scripts).toEqual([]) // watching the network and the console runs nothing in the page
    await service.pageReport(acc)
    expect(site.scripts).toHaveLength(1)
    expect(site.scripts[0]).toContain('page-reading')
  })

  it('reports the page the app works in when the owner has no window, and says so', async () => {
    const { service } = setup()
    const acc = account('a')
    const task = service.session(acc).task('t')
    await task.withAgentControl(async (page) => page.goto('https://www.reddit.com/'))
    agentContents().results = [reading]
    expect((await service.pageReport(acc))?.where).toBe('app_page')
    await task.close()
    // Nothing is open once the AI is done: there is no page to report.
    expect(await service.pageReport(acc)).toBeNull()
  })

  it('still reports when the page could not be drawn or read', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.facebook.com/r.php')
    const site = created.views[0].webContents
    site.picture = null
    site.executeJavaScript = async () => {
      throw new Error('page crashed')
    }
    expect(await service.pageReport(acc)).toMatchObject({ title: '', alerts: [], screenshot: null })
  })

  it('tells the core when the site refuses a request of the page, once, without the query', async () => {
    const { service } = setup()
    const notes: string[] = []
    service.onPageNote = (_id, note) => notes.push(note)
    const acc = account('a')
    await service.openForUser(acc, 'https://www.facebook.com/r.php')
    created.sessions.get('persist:ppd-a')!.emitRequest({ method: 'POST', url: 'https://www.facebook.com/reg/submit/?x=1', statusCode: 400 })
    created.sessions.get('persist:ppd-a')!.emitRequest({ method: 'POST', url: 'https://tracker.example.net/p', statusCode: 500 })
    expect(notes).toEqual(['POST www.facebook.com/reg/submit/ answered 400 (xhr)'])
  })

  it('saves the report to the diagnostics folder and removes it with the account', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ppd-diag-'))
    dirs.push(dir)
    const service = new ElectronBrowserService(new TicketAuthority(new FakeClock()), { diagnosticsDir: dir })
    const acc = account('a')
    await service.openForUser(acc, 'https://www.facebook.com/r.php')
    created.views[0].webContents.results = [reading]
    const report = await service.pageReport(acc)
    expect(report?.savedAs?.startsWith(join(dir, 'a'))).toBe(true)
    expect((await readdir(join(dir, 'a'))).sort()).toHaveLength(2)
    await service.forgetAccount(acc)
    expect(await readdir(dir)).toEqual([])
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

describe('tabbed account browser window (DEC-099)', () => {
  it('opens new tabs via toolbar +, opens target=_blank links in new tabs, switches active tab for ownerPage/pageReport, and closes tabs cleanly', async () => {
    const { service } = setup()
    const acc = account('a')
    await service.openForUser(acc, 'https://www.reddit.com/r/astrology/')
    const win = created.windows[0]
    const tab1 = created.views[0]
    const bar = created.views[1]
    tab1.webContents.pageTitle = 'r/astrology'

    // Clicking '+' in toolbar opens a second tab at the active tab's origin inside the same window.
    bar.webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/new-tab` })
    expect(created.windows).toHaveLength(1)
    const tab2 = created.views[2]
    expect(tab2.webContents.loaded).toEqual(['https://www.reddit.com/'])
    tab2.webContents.pageTitle = 'Reddit Home'
    expect(win.children).toEqual([tab2, bar])
    expect(await service.ownerPage(acc)).toEqual({ url: 'https://www.reddit.com/', title: 'Reddit Home' })

    // A site popup / target=_blank opens a third tab instead of replacing tab2.
    expect(tab2.webContents.windowOpenHandler?.({ url: 'https://www.reddit.com/settings/' })).toEqual({ action: 'deny' })
    const tab3 = created.views[3]
    expect(tab3.webContents.loaded).toEqual(['https://www.reddit.com/settings/'])
    tab3.webContents.pageTitle = 'Settings'
    expect(await service.ownerPage(acc)).toEqual({ url: 'https://www.reddit.com/settings/', title: 'Settings' })

    // Switching back to tab1 updates ownerPage and visible children.
    bar.webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/tab/t1` })
    expect(win.children).toEqual([tab1, bar])
    expect(await service.ownerPage(acc)).toEqual({ url: 'https://www.reddit.com/r/astrology/', title: 'r/astrology' })

    // openForUser for a URL already open in an inactive tab switches to that tab without opening a new window.
    await service.openForUser(acc, 'https://www.reddit.com/settings/')
    expect(created.windows).toHaveLength(1)
    expect(win.children).toEqual([tab3, bar])

    // Closing tab3 switches back cleanly and destroys tab3's WebContents; window stays open.
    bar.webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/close-tab/t3` })
    expect(tab3.webContents.destroyed).toBe(true)
    expect(win.destroyed).toBe(false)

    // Closing the remaining two tabs closes the window when the last tab closes.
    bar.webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/close-tab/t2` })
    expect(win.destroyed).toBe(false)
    bar.webContents.windowOpenHandler?.({ url: `${TOOLBAR_COMMAND_ORIGIN}/close-tab/t1` })
    expect(win.destroyed).toBe(true)
    expect(service.hasUserWindow(acc)).toBe(false)
  })
})

describe('publishing task visibility and Instagram publish request diagnostics', () => {
  it('creates a publishing task window directly opaque without ghosting it first and without stealing focus', async () => {
    const { service } = setup()
    const a = account('ig')
    const task = service.session(a).task('agent-post')
    await task.show('publishing the approved post')
    const win = created.windows[0]
    expect(win.visible).toBe(true)
    expect(win.opacity).toBe(1)
    expect(win.focused).toBe(0)
    expect(win.raised).toBe(0)
    await task.close()
  })

  it('logs numeric captionLen on Instagram publish POSTs without ever including the caption text', async () => {
    const { service } = setup()
    const notes: string[] = []
    service.onPageNote = (_id, note) => notes.push(note)
    const acc = account('ig')
    await service.openForUser(acc, 'https://www.instagram.com/boris_chart_notebook/')
    const ses = created.sessions.get('persist:ppd-ig')!

    const secret = 'Every year I forget how early it gets dark in Chicago.'
    ses.emitBeforeRequest({
      url: 'https://www.instagram.com/api/v1/media/configure/',
      method: 'POST',
      uploadData: [{ bytes: Buffer.from(`upload_id=123&caption=${encodeURIComponent(secret)}`) }]
    })
    ses.emitBeforeRequest({
      url: 'https://www.instagram.com/api/graphql',
      method: 'POST',
      uploadData: [{ bytes: Buffer.from(`fb_api_req_friendly_name=PolarisCreatePostMutation&variables=${encodeURIComponent(JSON.stringify({ input: { caption: '' } }))}`) }]
    })
    // Unrelated feed GraphQL query must not emit a note.
    ses.emitBeforeRequest({
      url: 'https://www.instagram.com/api/graphql',
      method: 'POST',
      uploadData: [{ bytes: Buffer.from('fb_api_req_friendly_name=PolarisProfilePostsQuery&variables=%7B%7D') }]
    })

    expect(notes).toEqual([
      `POST www.instagram.com/api/v1/media/configure/ captionLen=${secret.length}`,
      'POST www.instagram.com/api/graphql friendly=PolarisCreatePostMutation captionLen=0'
    ])
    expect(JSON.stringify(notes)).not.toContain('Chicago')
    expect(describeInstagramPublishRequest('https://www.facebook.com/api/graphql', 'POST')).toBeNull()
  })
})
