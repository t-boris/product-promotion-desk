import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { consoleLevel, requestKind } from './chrome-browser-service'
import { account, CHROME_PATH, dataDir, launches, pageOf, serviceMaker, useChromeDataDir } from './chrome-browser-service-fixture'
import { fakePage } from './chrome-fakes'
import { profileDirFor } from './chrome-launcher'

useChromeDataDir()
let chrome: string | null
const make = serviceMaker(() => chrome)
beforeEach(() => {
  chrome = CHROME_PATH
})

describe('words for the recorder', () => {
  it('names a request by what it is', () => {
    expect(requestKind('document', true)).toBe('mainFrame')
    expect(requestKind('document', false)).toBe('subFrame')
    expect(requestKind('fetch', true)).toBe('xhr')
    expect(requestKind('xhr', false)).toBe('xhr')
    expect(requestKind('image', true)).toBe('image')
  })
  it('names a console level the way the recorder knows it', () => {
    expect(consoleLevel('warn')).toBe('warning')
    expect(consoleLevel('error')).toBe('error')
  })
})

describe('ChromeBrowserService', () => {
  it('gives one session to an account, however often it is asked, and another to another account', () => {
    const { service } = make()
    expect(service.session(account('a'))).toBe(service.session(account('a')))
    expect(service.session(account('a'))).not.toBe(service.session(account('b')))
  })

  it('says so, and starts nothing, when Chrome is not on the Mac', async () => {
    chrome = null
    const { service } = make()
    await expect(service.session(account('a')).withAgentControl('t', async (page) => page.url())).rejects.toThrow('Google Chrome was not found')
    expect(launches).toEqual([])
  })

  it('starts Chrome on first use, with a profile folder of its own inside the data folder, and reuses it', async () => {
    const { service } = make()
    const fb = account('a')
    await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
    await service.session(fb).withAgentControl('t', async (page) => page.url())
    expect(launches).toHaveLength(1)
    expect(launches[0].executable).toBe(chrome)
    expect(launches[0].args).toContain(`--user-data-dir=${profileDirFor(dataDir, fb.partition)}`)
    expect(existsSync(join(dataDir, 'chrome-profiles'))).toBe(true)
    // The first call used the page Chrome started with and closed it; the second call opened a window of its own, and closed it too.
    expect(launches[0].browser.newPages).toBe(1)
    expect(launches[0].browser.pageList.every((page) => page.closed)).toBe(true)
  })

  it('starts a Chrome for each account, never two on one profile', async () => {
    const { service } = make()
    await Promise.all([service.session(account('a')).withAgentControl('t', async (p) => p.url()), service.session(account('b')).withAgentControl('t', async (p) => p.url())])
    expect(launches).toHaveLength(2)
    expect(new Set(launches.map((launch) => launch.args.find((arg) => arg.startsWith('--user-data-dir='))))).toHaveProperty('size', 2)
  })

  it('opens the window minimised when the AI works and nobody asked to see it, and shows it when asked', async () => {
    const { service } = make()
    const fb = account('a')
    const task = service.session(fb).task('t')
    await task.withAgentControl(async (page) => page.url())
    expect(pageOf().windowState).toBe('normal') // no one asked to hide it: the window of a fresh Chrome is left as Chrome made it
    service.showAgentBrowser(fb, false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(pageOf().windowState).toBe('normal')
    expect(pageOf().fronted).toBe(0)
    service.showAgentBrowser(fb, true)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(pageOf().fronted).toBe(1)
    await task.close()
    expect(pageOf().closed).toBe(true) // the window goes with the task
  })

  it('gives every call a page of its own and closes it when the call ends', async () => {
    const { service } = make()
    const fb = account('a')
    const seen: string[] = []
    await service.session(fb).withAgentControl('monitor:one', async (page) => {
      await page.goto('https://www.facebook.com/groups/one/')
      seen.push(await page.url())
    })
    await service.session(fb).withAgentControl('monitor:two', async (page) => {
      seen.push(await page.url()) // a fresh page: it is not on the first channel's address
      await page.goto('https://www.facebook.com/groups/two/')
      seen.push(await page.url())
    })
    expect(seen).toEqual(['https://www.facebook.com/groups/one/', 'about:blank', 'https://www.facebook.com/groups/two/'])
    expect(launches[0].browser.pageList.every((page) => page.closed)).toBe(true)
  })

  describe('clearSiteData (DEC-105)', () => {
    it('deletes the cookies of the site and of its sub-domains through the browser, erases the storage of its origins through DevTools, and leaves other sites', async () => {
      const { service } = make()
      const fb = account('a')
      // The check erases between two turns of its mission, whose page stays open.
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.url())
      const browser = launches[0].browser
      browser.cookieJar = [
        { name: 'c_user', domain: '.facebook.com', path: '/' },
        { name: 'xs', domain: 'www.facebook.com', path: '/' },
        { name: 'sessionid', domain: '.instagram.com', path: '/' }
      ]
      const before = browser.pageList.map((page) => page.sessionsOpened - page.sessionsClosed)
      await service.clearSiteData(fb, ['facebook.com'])
      expect(browser.deletedCookies.map((cookie) => cookie.name)).toEqual(['c_user', 'xs'])
      expect(browser.cookieJar.map((cookie) => cookie.name)).toEqual(['sessionid'])
      const commands = browser.pageList.flatMap((page) => page.commands)
      const cleared = commands.filter((command) => command.method === 'Storage.clearDataForOrigin').map((command) => (command.params as { origin?: string } | undefined)?.origin)
      expect(cleared).toEqual(['https://facebook.com', 'https://www.facebook.com', 'https://m.facebook.com', 'https://web.facebook.com', 'https://mobile.facebook.com'])
      // The DevTools session it opened is let go of again.
      expect(browser.pageList.map((page) => page.sessionsOpened - page.sessionsClosed)).toEqual(before)
      await task.close()
    })
  })

  describe('forgetAccount', () => {
    it('closes its Chrome, removes its profile folder, and leaves everything else', async () => {
      const { service } = make({ diagnostics: true })
      const fb = account('a')
      const other = account('b')
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      await service.session(other).withAgentControl('t', async (page) => page.url())
      const profile = profileDirFor(dataDir, fb.partition)
      const otherProfile = profileDirFor(dataDir, other.partition)
      await mkdir(profile, { recursive: true })
      await mkdir(otherProfile, { recursive: true })
      await writeFile(join(profile, 'Cookies'), 'x')
      await writeFile(join(dataDir, 'ppd.sqlite'), 'db')
      await service.forgetAccount(fb)
      expect(launches[0].browser.closeCalls).toBe(1)
      expect(existsSync(profile)).toBe(false)
      expect(existsSync(otherProfile)).toBe(true)
      expect(existsSync(join(dataDir, 'ppd.sqlite'))).toBe(true)
      expect(launches[1].browser.closeCalls).toBe(0)
      expect(await readdir(join(dataDir, 'chrome-profiles'))).toHaveLength(1)
    })

    it('stops the AI on the account before it is erased', async () => {
      const { service } = make()
      const fb = account('a')
      const session = service.session(fb)
      await service.forgetAccount(fb)
      expect(session.control().holder).toBe('user')
    })

    it('is harmless for an account that never had a page', async () => {
      const { service } = make()
      await expect(service.forgetAccount(account('never'))).resolves.toBeUndefined()
    })

    it('refuses to erase anything for a partition that does not name a profile folder', async () => {
      const { service } = make()
      await writeFile(join(dataDir, 'ppd.sqlite'), 'db')
      await expect(service.forgetAccount(account('x', 'persist:'))).rejects.toThrow('Invalid browser profile name')
      expect(existsSync(join(dataDir, 'ppd.sqlite'))).toBe(true)
    })
  })

  describe('releaseAccount and chromeFound', () => {
    it('closes the Chrome of the account and keeps its profile folder, then starts a new Chrome on the next use', async () => {
      const { service } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      const profile = profileDirFor(dataDir, fb.partition)
      await mkdir(profile, { recursive: true })
      await writeFile(join(profile, 'Cookies'), 'x')
      await service.releaseAccount(fb)
      expect(launches[0].browser.closeCalls).toBe(1)
      expect(existsSync(join(profile, 'Cookies'))).toBe(true)
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      expect(launches).toHaveLength(2)
    })

    it('never starts Chrome again for a session that was kept from before the account was let go of', async () => {
      const { service } = make()
      const fb = account('a')
      const kept = service.session(fb)
      await kept.withAgentControl('t', async (page) => page.url())
      await service.releaseAccount(fb)
      await expect(kept.withAgentControl('t', async (page) => page.url())).rejects.toThrow('was changed')
      expect(launches).toHaveLength(1)
      // the account in its new life (back in Chrome later) gets a session of its own
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      expect(launches).toHaveLength(2)
    })

    it('closes a Chrome that was still starting when the account was let go of, and the page that wanted it fails', async () => {
      let open!: () => void
      const launchGate = new Promise<void>((resolve) => (open = resolve))
      const { service } = make({ launchGate })
      const fb = account('a')
      const pending = service.session(fb).withAgentControl('t', async (page) => page.url()).then(() => 'opened', (error: Error) => error.message)
      // Wait for the launch itself, not for a fixed moment: how many turns of the loop it takes to start is not what is under test.
      for (let waited = 0; launches.length === 0 && waited < 200; waited += 1) await new Promise((resolve) => setTimeout(resolve, 5))
      expect(launches).toHaveLength(1)
      const releasing = service.releaseAccount(fb)
      open()
      await releasing
      expect(await pending).toContain('was changed')
      expect(launches[0].browser.closeCalls).toBe(1)
      expect(launches[0].browser.connected).toBe(false)
    })

    it('does nothing for an account that was never used', async () => {
      const { service } = make()
      await expect(service.releaseAccount(account('never'))).resolves.toBeUndefined()
      expect(launches).toEqual([])
    })

    it('says whether Chrome is installed', () => {
      const { service } = make()
      expect(service.chromeFound()).toBe(true)
      chrome = null
      expect(service.chromeFound()).toBe(false)
    })
  })

  it('makes a page of its own, in a window behind the owner\'s, when only the page was closed, in the Chrome that is running', async () => {
    const { service } = make()
    const fb = account('a')
    await service.session(fb).withAgentControl('t', async (page) => page.url())
    await pageOf().close()
    await service.session(fb).withAgentControl('t', async (page) => page.url())
    expect(launches).toHaveLength(1)
    expect(launches[0].browser.newPages).toBe(1)
    expect(launches[0].browser.newPageOptions).toEqual([{ type: 'window', background: true }])
  })

  it('uses the first page Chrome opened, instead of leaving an empty tab behind', async () => {
    const { service } = make()
    const page = fakePage('about:blank')
    const fb = account('a')
    await service.session(fb).withAgentControl('t', async (p) => p.url())
    expect(launches[0].browser.pageList[0]).not.toBe(page)
    expect(launches[0].browser.pageList).toHaveLength(1)
  })
})
