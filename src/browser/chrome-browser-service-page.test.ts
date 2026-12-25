import { describe, expect, it } from 'vitest'
import { chooseOwnerPage, OWNER_TAB_PROBE } from './chrome-browser-service'
import { account, launches, pageOf, serviceMaker, useChromeDataDir } from './chrome-browser-service-fixture'
import { fakePage } from './chrome-fakes'

useChromeDataDir()
const make = serviceMaker()

describe('ChromeBrowserService', () => {
  describe('the page of the owner (DEC-028, DEC-038)', () => {
    it('is known only while the owner has a window open: its address and the title Chrome records, no script run in the page', async () => {
      const { service } = make()
      const fb = account('a')
      expect(await service.ownerPage(fb)).toBeNull()
      expect(launches).toEqual([]) // asking never starts Chrome
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/groups/discover/'))
      expect(await service.ownerPage(fb)).toBeNull() // the page of the app is not the owner's
      await service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
      const page = launches[0].browser.pageList[1]
      page.tabTitle = 'Discover groups'
      page.address = 'https://www.facebook.com/groups/yourgroup/?ref=x'
      const scriptsBefore = page.scripts.length
      expect(await service.ownerPage(fb)).toEqual({ url: 'https://www.facebook.com/groups/yourgroup/?ref=x', title: 'Discover groups' })
      expect(page.scripts.length).toBe(scriptsBefore)
      expect(page.sessionsClosed).toBe(page.sessionsOpened) // the DevTools session used for the title is closed again
      service.closeUserWindow(fb)
      await new Promise((resolve) => setTimeout(resolve, 5))
      expect(await service.ownerPage(fb)).toBeNull()
    })

    it('with several pages open asks each, once, whether it is showing and has the focus, and answers with the one that is', async () => {
      const { service } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      await service.openForUser(fb, 'https://www.facebook.com/groups/one/')
      await service.openForUser(fb, 'https://www.facebook.com/groups/two/')
      const [, one, two] = launches[0].browser.pageList
      one.answers.push(['document.visibilityState', { visible: false, focused: false }])
      two.answers.push(['document.visibilityState', { visible: true, focused: false }])
      one.tabTitle = 'One'
      two.tabTitle = 'Two'
      expect(await service.ownerPage(fb)).toEqual({ url: 'https://www.facebook.com/groups/two/', title: 'Two' })
      expect(one.scripts).toEqual([OWNER_TAB_PROBE])
      expect(two.scripts).toEqual([OWNER_TAB_PROBE])
    })

    it('says how many pages there are, and gives no address, when the browser cannot tell which one the owner is on', async () => {
      const { service } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      await service.openForUser(fb, 'https://www.facebook.com/groups/one/')
      await service.openForUser(fb, 'https://www.facebook.com/groups/two/')
      const [, one, two] = launches[0].browser.pageList
      one.answers.push(['document.visibilityState', { visible: true, focused: false }])
      two.answers.push(['document.visibilityState', { visible: true, focused: false }])
      expect(await service.ownerPage(fb)).toEqual({ url: '', title: '', tabs: 2 })
    })

    it('says how many pages there are when a page cannot be asked', async () => {
      const { service } = make()
      const fb = account('a')
      await service.openForUser(fb, 'https://www.facebook.com/groups/one/')
      await service.openForUser(fb, 'https://www.facebook.com/groups/two/')
      const [one, two] = launches[0].browser.pageList
      one.answers.push(['document.visibilityState', new Error('gone')])
      two.answers.push(['document.visibilityState', { visible: true, focused: true }])
      expect(await service.ownerPage(fb)).toMatchObject({ url: 'https://www.facebook.com/groups/two/' })
      two.answers.length = 0
      two.answers.push(['document.visibilityState', new Error('gone')])
      expect(await service.ownerPage(fb)).toEqual({ url: '', title: '', tabs: 2 })
    })

    it('finds a tab the owner opened by hand, even when it appeared while the app was creating a page of its own', async () => {
      const { service } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.goto('https://www.facebook.com/'))
      launches[0].browser.pageList.push(fakePage('https://news.example/')) // appeared without a "target created" the service could use
      expect((await service.ownerPage(fb))?.url).toBe('https://news.example/')
    })
  })

  describe('which page of several is the owner\'s (pure)', () => {
    const seen = (...answers: Array<[boolean, boolean]>) => answers.map(([visible, focused], index) => ({ page: `p${index}`, visible, focused }))
    it('is the one that is showing, when only one is', () => {
      expect(chooseOwnerPage(seen([false, false], [true, false], [false, false]))).toBe('p1')
    })
    it('is the one that has the keyboard focus, when several are showing', () => {
      expect(chooseOwnerPage(seen([true, false], [true, true]))).toBe('p1')
    })
    it('is nobody when several are showing and none or several have the focus, or none is showing', () => {
      expect(chooseOwnerPage(seen([true, false], [true, false]))).toBeNull()
      expect(chooseOwnerPage(seen([true, true], [true, true]))).toBeNull()
      expect(chooseOwnerPage(seen([false, false], [false, false]))).toBeNull()
    })
  })

  describe('what is written about a page that did not load', () => {
    it('keeps the host and the path of an address in the message, not its query or fragment', async () => {
      const { service, notes } = make()
      const fb = account('a')
      await service.session(fb).withAgentControl('t', async (page) => page.url())
      launches[0].browser.nextGotoError = new Error('net::ERR_NAME_NOT_RESOLVED at https://www.facebook.com/groups/yours?token=SECRET#frag')
      await service.openForUser(fb, 'https://www.facebook.com/groups/yours?token=SECRET')
      const note = notes.find((line) => line.includes('could not load the page')) ?? ''
      expect(note).toContain('www.facebook.com/groups/yours')
      expect(note).not.toContain('SECRET')
      expect(note).not.toContain('frag')
    })
  })

  describe('the page report', () => {
    it('is null while no page is open, and never starts Chrome', async () => {
      const { service } = make()
      expect(await service.pageReport(account('a'))).toBeNull()
      expect(launches).toEqual([])
    })

    it('says what the page shows and did, without a query string, and whose window it is', async () => {
      const { service } = make({ diagnostics: true })
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/r.php?token=secret'))
      const page = pageOf()
      page.answers.push(['page-reading', { title: 'Sign up', text: 'Create a new account', alerts: ['An error occurred during your registration.'] }], ['window.innerWidth', [1280, 900]])
      page.emit('response', { request: () => ({ method: () => 'POST', resourceType: () => 'xhr', frame: () => 'main-frame' }), url: () => 'https://www.facebook.com/reg/submit/?token=secret', status: () => 400 })
      page.emit('requestfailed', { method: () => 'GET', resourceType: () => 'document', frame: () => 'main-frame', url: () => 'https://www.facebook.com/x', failure: () => ({ errorText: 'net::ERR_CONNECTION_RESET' }) })
      page.emit('console', { type: () => 'error', text: () => 'Uncaught TypeError at https://www.facebook.com/' })
      const report = await service.pageReport(fb)
      expect(report).toMatchObject({ where: 'app_page', address: 'www.facebook.com/r.php', title: 'Sign up', alerts: ['An error occurred during your registration.'] })
      expect(JSON.stringify(report)).not.toContain('secret')
      expect(report?.requests.map((request) => request.target)).toContain('www.facebook.com/reg/submit/')
      expect(report?.consoleErrors).toHaveLength(1)
      expect(report?.screenshot?.startsWith('data:image/png;base64,')).toBe(true)
      expect(report?.savedAs).not.toBeNull()
      expect(page.shots.length).toBeGreaterThan(0)

      await service.openForUser(fb, 'https://www.facebook.com/groups/discover/')
      const owner = launches[0].browser.pageList[1]
      owner.answers.push(['page-reading', { title: 'Discover', text: 'Groups', alerts: [] }])
      expect(await service.pageReport(fb)).toMatchObject({ where: 'owner_window', title: 'Discover' })
      await task.close()
    })

    it('keeps the report when the picture cannot be taken', async () => {
      const { service } = make()
      const fb = account('a')
      const task = service.session(fb).task('t')
      await task.withAgentControl(async (page) => page.goto('https://www.facebook.com/'))
      pageOf().screenshot = async () => {
        throw new Error('no picture')
      }
      const report = await service.pageReport(fb)
      expect(report).not.toBeNull()
      expect(report?.screenshot).toBeNull()
      await task.close()
    })
  })
})
