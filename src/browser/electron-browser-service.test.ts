// Runs the service's own logic against a fake 'electron' module (see fake-electron.ts). It verifies how the
// service uses sessions, windows and control; it cannot prove that Electron behaves as assumed.

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', async () => await import('./fake-electron'))

import { TicketError } from '../core/ports'
import { created } from './fake-electron'
import { account, agentContents, setup } from './electron-browser-service-fixture'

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
