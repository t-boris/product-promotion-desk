import { beforeEach, describe, expect, it } from 'vitest'
import type { Page } from 'puppeteer-core'
import { account, CHROME_PATH, launches, pageOf, serviceMaker, useChromeDataDir } from './chrome-browser-service-fixture'
import { loseBrowser, navigate, pageAppears, request, type FakePage } from './chrome-fakes'

useChromeDataDir()
let chrome: string | null
const make = serviceMaker(() => chrome)
beforeEach(() => {
  chrome = CHROME_PATH
})

describe('ChromeBrowserService', () => {
  describe('the owner\'s windows (DEC-038)', () => {
    it('opens a window of its own for the owner, in front, without stopping the AI or taking anything from it, and says so once', async () => {
      const { service, events } = make()
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/'))
      const agentPage = pageOf()
      const opened = await service.openForUser(fb, 'https://www.facebook.com/r.php')
      expect(opened).toEqual({ tabId: 'account-a' })
      expect(events).toEqual(['a:opened'])
      expect(service.hasUserWindow(fb)).toBe(true)
      expect(service.session(fb).control()).toEqual({ holder: 'none', owner: null })
      const [ownerPage] = launches[0].browser.pageList.filter((page) => page !== agentPage)
      expect(ownerPage.address).toBe('https://www.facebook.com/r.php')
      expect(ownerPage.fronted).toBeGreaterThan(0)
      expect(launches[0].browser.newPageOptions).toEqual([{ type: 'window' }])
      // The AI keeps working in its own page, which was not touched.
      expect(agentPage.address).toBe('https://www.facebook.com/')
      await expect(task.withAgentControl(async (page) => page.url())).resolves.toBe('https://www.facebook.com/')
      await task.close()
    })

    it('does not interrupt a turn of the AI in progress when the owner opens a window, and the AI page is never the owner\'s', async () => {
      const { service } = make()
      const fb = account('a')
      const turn = service.session(fb).withAgentControl('mission', async (page) => {
        await page.goto('https://www.facebook.com/groups/1/')
        await service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
        await page.goto('https://www.facebook.com/groups/1/about')
        return page.url()
      })
      await expect(turn).resolves.toBe('https://www.facebook.com/groups/1/about')
      const owners = launches[0].browser.pageList.filter((page) => page.address === 'https://www.facebook.com/groups/discover/')
      expect(owners).toHaveLength(1)
      expect(owners[0].gotos.map((goto) => goto.url)).toEqual(['https://www.facebook.com/groups/discover/'])
    })

    it('gives the AI a window of its own, behind the owner\'s, when the owner opened the first page; it never takes the owner\'s', async () => {
      const { service, events } = make()
      const fb = account('a')
      await service.openForUser(fb, 'https://www.facebook.com/r.php')
      expect(events).toEqual(['a:opened'])
      const ownerPage = pageOf()
      expect(ownerPage.address).toBe('https://www.facebook.com/r.php') // Chrome\'s first page is the owner\'s: nothing blank is left behind
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/groups/1/'))
      expect(launches[0].browser.newPageOptions).toEqual([{ type: 'window', background: true }])
      expect(ownerPage.address).toBe('https://www.facebook.com/r.php')
      expect(ownerPage.gotos).toHaveLength(1)
    })

    it('brings a window that already shows the address to the front instead of opening another, and opens one more for another address', async () => {
      const { service, events } = make()
      const fb = account('a')
      await service.openForUser(fb, 'https://www.facebook.com/r.php')
      const first = pageOf()
      first.fronted = 0
      await service.openForUser(fb, 'https://www.facebook.com/r.php')
      expect(first.fronted).toBe(1)
      expect(launches[0].browser.pageList).toHaveLength(1)
      await service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
      expect(launches[0].browser.pageList).toHaveLength(2)
      expect(events).toEqual(['a:opened']) // the second window is not a second "opened"
    })

    it('says "closed" when the last window of the owner\'s is gone, however it went, and not before', async () => {
      const { service, events } = make()
      const fb = account('a')
      await service.openForUser(fb, 'https://www.facebook.com/r.php')
      await service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
      const [one, two] = launches[0].browser.pageList
      await one.close()
      expect(events).toEqual(['a:opened'])
      expect(service.hasUserWindow(fb)).toBe(true)
      await two.close()
      expect(events).toEqual(['a:opened', 'a:closed'])
      expect(service.hasUserWindow(fb)).toBe(false)
      expect(service.showUserWindow(fb)).toBe(false)
    })

    it('closes every window of the owner\'s for the app, once, and leaves the AI\'s page alone', async () => {
      const { service, events } = make()
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/'))
      const agentPage = pageOf()
      await service.openForUser(fb, 'https://www.facebook.com/a')
      await service.openForUser(fb, 'https://www.facebook.com/b')
      service.closeUserWindow(fb)
      service.closeUserWindow(fb)
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(events).toEqual(['a:opened', 'a:closed'])
      expect(agentPage.closed).toBe(false)
      await expect(task.withAgentControl(async (page) => page.url())).resolves.toBe('https://www.facebook.com/')
      await task.close()
    })

    it('treats the owner closing the AI\'s own window as nothing for them: the AI opens a new page, the owner\'s windows stay, and nothing is announced', async () => {
      const { service, events } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      await service.openForUser(fb, 'https://www.facebook.com/r.php')
      const agentPage = launches[0].browser.pageList.find((page) => page.address === 'https://www.facebook.com/') as FakePage & Page
      await agentPage.close()
      expect(events).toEqual(['a:opened'])
      expect(service.hasUserWindow(fb)).toBe(true)
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/again'))
      expect(launches[0].browser.newPageOptions.at(-1)).toEqual({ type: 'window', background: true })
    })

    it('treats the owner quitting Chrome as their windows being gone, and starts a new Chrome for the next use', async () => {
      const { service, events } = make()
      const fb = account('a')
      await service.openForUser(fb, 'https://www.facebook.com/')
      loseBrowser(launches[0].browser)
      expect(events).toEqual(['a:opened', 'a:closed'])
      expect(service.hasUserWindow(fb)).toBe(false)
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      expect(launches).toHaveLength(2)
      expect(launches[1].args).toEqual(launches[0].args)
    })

    it('says why, and announces nothing, when no window can be opened', async () => {
      const { service, events } = make()
      chrome = null
      await expect(service.openForUser(account('a'), 'https://www.facebook.com/')).rejects.toThrow('Google Chrome was not found')
      expect(service.session(account('a')).control().holder).toBe('none')
      expect(service.hasUserWindow(account('a'))).toBe(false)
      expect(events).toEqual([])
    })

    it('does not fail to open because the page is slow: the owner sees it in the window', async () => {
      const { service, notes } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      await expect(service.openForUser(fb, 'https://www.facebook.com/')).resolves.toEqual({ tabId: 'account-a' })
      expect(notes).toEqual([])
      launches[0].browser.nextGotoError = new Error('Navigation timeout of 30000 ms exceeded')
      await expect(service.openForUser(fb, 'https://www.facebook.com/slow')).resolves.toEqual({ tabId: 'account-a' })
      expect(notes.some((note) => note.includes('could not load the page'))).toBe(true)
    })

    it('starts Chrome once when the AI and the owner need it together', async () => {
      let open!: () => void
      const launchGate = new Promise<void>((resolve) => (open = resolve))
      const { service } = make({ launchGate })
      const fb = account('a')
      const turn = service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      const opening = service.openForUser(fb, 'https://www.facebook.com/r.php')
      for (let waited = 0; launches.length === 0 && waited < 100; waited += 1) await new Promise((resolve) => setTimeout(resolve, 2))
      open()
      await Promise.all([turn, opening])
      expect(launches).toHaveLength(1)
      // Chrome\'s first page went to one of them, and the other has a window of its own.
      expect(launches[0].browser.pageList).toHaveLength(2)
    })
  })

  describe('whose page is whose (DEC-038)', () => {
    it('adopts a tab the owner opened themselves as theirs, and a pop-up of the AI\'s page as the AI\'s', async () => {
      const { service, events } = make()
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/'))
      const agentPage = pageOf()
      expect(service.hasUserWindow(fb)).toBe(false)
      const popup = pageAppears(launches[0].browser, agentPage, 'https://www.facebook.com/dialog/oauth')
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(service.hasUserWindow(fb)).toBe(false) // the AI\'s own pop-up is not the owner\'s
      // The browser may announce the new page before the page says it was a pop-up: its opener tells whose it is.
      const late = pageAppears(launches[0].browser, agentPage, 'https://www.facebook.com/dialog/oauth/late', { announced: false })
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(service.hasUserWindow(fb)).toBe(false)
      navigate(late, 'https://www.facebook.com/logout')
      expect(service.session(fb).identityEpoch()).toBe(0) // and what the AI\'s pop-up does is not the owner\'s doing
      pageAppears(launches[0].browser, null, 'https://news.example/')
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(service.hasUserWindow(fb)).toBe(true)
      expect(events).not.toContain('a:opened') // a tab the owner opened by hand is theirs; "opened" is for the window the app opened for them
      popup.address = 'https://www.facebook.com/dialog/oauth2'
      await task.close()
    })

    it('never drives a page it did not create: the AI\'s turn reads its own page, whatever the owner has open', async () => {
      const { service } = make()
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/groups/1/'))
      await service.openForUser(fb, 'https://www.facebook.com/')
      pageAppears(launches[0].browser, null, 'https://news.example/')
      await new Promise((resolve) => setTimeout(resolve, 5))
      await expect(task.withAgentControl(async (page) => page.url())).resolves.toBe('https://www.facebook.com/groups/1/')
      const owners = launches[0].browser.pageList.filter((page) => page.address !== 'https://www.facebook.com/groups/1/')
      for (const owner of owners) expect(owner.input).toEqual([])
      expect(owners.every((owner) => owner.scripts.length === 0)).toBe(true)
      await task.close()
    })
  })

  describe('a sign-in or sign-out page used in an owner\'s window moves the session (DEC-038)', () => {
    async function withOwnerWindow() {
      const made = make()
      const fb = account('a')
      await made.service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      await made.service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
      const agentPage = pageOf()
      const ownerPage = launches[0].browser.pageList.find((page) => page !== agentPage) as FakePage & Page
      return { ...made, fb, agentPage, ownerPage, session: made.service.session(fb) }
    }

    it('counts a navigation of an owner page to a sign-out, sign-in or account-switch address', async () => {
      const { session, ownerPage } = await withOwnerWindow()
      const before = session.identityEpoch()
      navigate(ownerPage, 'https://www.facebook.com/groups/1/')
      expect(session.identityEpoch()).toBe(before)
      navigate(ownerPage, 'https://www.facebook.com/logout.php?h=1')
      expect(session.identityEpoch()).toBe(before + 1)
      navigate(ownerPage, 'https://www.facebook.com/login/')
      expect(session.identityEpoch()).toBe(before + 2)
    })

    it('counts a background request of an owner page to such an address (a sign-out that is a fetch), and not an image or a script', async () => {
      const { session, ownerPage } = await withOwnerWindow()
      const before = session.identityEpoch()
      request(ownerPage, 'https://www.facebook.com/logout', 'image') // an <img> whose address is a sign-out page is not a sign-out
      request(ownerPage, 'https://www.facebook.com/logout', 'script')
      request(ownerPage, 'https://www.facebook.com/api/feed', 'fetch')
      expect(session.identityEpoch()).toBe(before)
      request(ownerPage, 'https://www.facebook.com/api/accounts/logout/', 'fetch')
      expect(session.identityEpoch()).toBe(before + 1)
    })

    it('counts the address the owner asked for the moment the window is asked to open on it, before the page has loaded', async () => {
      const { service, session, fb } = await withOwnerWindow()
      const before = session.identityEpoch()
      await service.openForUser(fb, 'https://www.facebook.com/login/')
      expect(session.identityEpoch()).toBe(before + 1)
    })

    it('counts a page that was already on such an address when it was adopted', async () => {
      const { session, service, fb } = await withOwnerWindow()
      const before = session.identityEpoch()
      pageAppears(launches[0].browser, null, 'https://www.facebook.com/logout')
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(service.hasUserWindow(fb)).toBe(true)
      expect(session.identityEpoch()).toBe(before + 1)
    })

    it('does not count what the AI\'s own page does: it may sign in and out as its missions say', async () => {
      const { service, fb, session, agentPage } = await withOwnerWindow()
      const before = session.identityEpoch()
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/login/'))
      navigate(agentPage, 'https://www.facebook.com/logout')
      request(agentPage, 'https://www.facebook.com/api/accounts/logout/')
      expect(session.identityEpoch()).toBe(before)
    })

    it('counts a pop-up of an owner page, and a tab the owner opened by hand, the same way', async () => {
      const { session, ownerPage } = await withOwnerWindow()
      const before = session.identityEpoch()
      const popup = pageAppears(launches[0].browser, ownerPage, 'https://www.facebook.com/')
      navigate(popup, 'https://accounts.google.com/o/oauth2/v2/auth')
      expect(session.identityEpoch()).toBe(before + 1)
      const tab = pageAppears(launches[0].browser, null, 'https://www.facebook.com/')
      await new Promise((resolve) => setTimeout(resolve, 5))
      navigate(tab, 'https://www.facebook.com/logout')
      expect(session.identityEpoch()).toBe(before + 2)
    })

    it('a mission that checked the sign-in before the owner\'s window used a sign-out page sees that its check is out of date', async () => {
      const { session, ownerPage } = await withOwnerWindow()
      const checkedAt = session.identityEpoch()
      navigate(ownerPage, 'https://www.facebook.com/logout')
      expect(session.identityEpoch()).not.toBe(checkedAt)
    })

    it('a write of the AI\'s turn in progress is refused once the owner\'s window used such a page, and nothing reaches the AI\'s page', async () => {
      const { service, fb, ownerPage, agentPage } = await withOwnerWindow()
      const ticket = { actionId: 'a', contentHash: 'h', accountId: 'a', destination: 'd', signature: 's', expiresAt: 0 } as never
      const turn = service.session(fb).withAgentControl('mission', async (page) => {
        navigate(ownerPage, 'https://www.facebook.com/logout')
        await page.click('#post', ticket)
      })
      await expect(turn).rejects.toMatchObject({ name: 'SessionChangedError' })
      expect(agentPage.input).toEqual([])
    })
  })
})
