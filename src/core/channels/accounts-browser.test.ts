// The browser of an account in the owner's hands: the sign-in window, and browser access beside a platform API key.

import { describe, expect, it, vi } from 'vitest'
import type { ApiError } from '../../shared/api'
import type { Account } from '../../shared/types'
import { FakeConnector } from '../testing/fake-connector'
import { makeReadyWorld, makeWorld } from './test-helpers'
import { FakeApiConnector } from './accounts-fixture'

describe('login hand-off (REQ-002: the person types passwords on the site)', () => {
  it('opens a window of the account at the platform sign-in page, and nobody takes control of anything (DEC-038)', async () => {
    const w = await makeReadyWorld()
    const { tabId } = await w.call('accounts.openBrowser', { accountId: w.account.id })
    expect(tabId).toBeTruthy()
    expect(w.t.browser.opened).toEqual([{ accountId: w.account.id, url: 'https://fake.test/login' }])
    expect(w.t.browser.session(w.account).control().holder).toBe('none')
  })

  it('opens a given address, adding https for bare hosts', async () => {
    const w = await makeReadyWorld()
    await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'fake.test/settings' })
    expect(w.t.browser.opened[0].url).toBe('https://fake.test/settings')
  })

  it.each(['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,hi', 'ftp://fake.test/', 'https://me:hunter2@fake.test/'])('refuses to open %s', async (url) => {
    const w = await makeReadyWorld()
    expect(await w.refusal('accounts.openBrowser', { accountId: w.account.id, url })).toBe('invalid_input')
    expect(w.t.browser.opened).toEqual([])
    expect(w.t.browser.session(w.account).control().holder).toBe('none')
  })

  it('falls back to a channel address when the platform has no standard sign-in page', async () => {
    class NoLoginPage extends FakeConnector {
      override loginUrl(): string {
        return ''
      }
    }
    const w = await makeReadyWorld({ fake: new NoLoginPage() })
    expect(await w.refusal('accounts.openBrowser', { accountId: w.account.id })).toBe('invalid_input')
    await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    await w.call('accounts.openBrowser', { accountId: w.account.id })
    expect(w.t.browser.opened[0].url).toBe('https://fake.test/r/astrology')
  })

  it('lets the person take the AI\'s own page and give it back, shows it in front, and automation yields at once', async () => {
    const w = await makeReadyWorld()
    const session = w.t.browser.session(w.account)
    // The AI has a task open: its window is the page the owner takes.
    const task = session.task('agent-signin')
    await task.show()
    expect(w.t.browser.agentFocused).toEqual([]) // shown beside the owner's work, not in front of it
    await w.call('accounts.takeControl', { accountId: w.account.id })
    expect(session.control().holder).toBe('user')
    expect(w.t.browser.agentFocused).toEqual([w.account.id]) // the page the owner is to finish something in is put in front
    await task.close()
    await expect(session.withAgentControl('monitor', async () => 1)).rejects.toMatchObject({ name: 'TakeoverError' })
    await w.call('accounts.releaseControl', { accountId: w.account.id })
    await expect(session.withAgentControl('monitor', async () => 1)).resolves.toBe(1)
  })

  describe('the account window (the owner works there; the app does not wait, DEC-038)', () => {
    const state = (w: Awaited<ReturnType<typeof makeReadyWorld>>) => w.call('accounts.browser', { accountId: w.account.id })

    it('says that nobody holds the browser, and whether a window of the owner is open; "user" only after an explicit take-over', async () => {
      const w = await makeReadyWorld()
      expect(await state(w)).toEqual({ holder: 'none', windowOpen: false, chromeFound: true })
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      expect(await state(w)).toEqual({ holder: 'none', windowOpen: true, chromeFound: true })
      await w.call('accounts.takeControl', { accountId: w.account.id })
      expect(await state(w)).toEqual({ holder: 'user', windowOpen: true, chromeFound: true })
    })

    it('opens any number of windows; a window that already shows the address is brought to the front instead', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/a' })
      await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/b' })
      expect(w.t.browser.windows.get(w.account.id)).toEqual(['https://fake.test/a', 'https://fake.test/b'])
      await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/a' })
      expect(w.t.browser.windows.get(w.account.id)).toHaveLength(2)
      expect(w.t.browser.shown).toEqual([w.account.id])
    })

    it('does not interrupt a turn of the AI in progress when the owner opens a window, and the turn can still finish', async () => {
      const w = await makeReadyWorld()
      const session = w.t.browser.session(w.account)
      let finished = false
      const turn = session.withAgentControl('mission', async (page) => {
        await page.goto('https://fake.test/r/a')
        await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/login' })
        await page.goto('https://fake.test/r/b')
        finished = true
        return 'done'
      })
      await expect(turn).resolves.toBe('done')
      expect(finished).toBe(true)
      expect(session.control().holder).toBe('none')
    })

    it('does not make the AI wait for the window: the next turn starts while the window is open', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      await expect(w.t.browser.session(w.account).withAgentControl('monitor', async () => 1)).resolves.toBe(1)
    })

    it('brings an open window to the front without opening a page again, and says so when there is none', async () => {
      const w = await makeReadyWorld()
      expect(await w.call('accounts.showBrowser', { accountId: w.account.id })).toEqual({ shown: false })
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      expect(await w.call('accounts.showBrowser', { accountId: w.account.id })).toEqual({ shown: true })
      expect(w.t.browser.shown).toEqual([w.account.id])
      expect(w.t.browser.opened).toHaveLength(1)
    })

    it('gives the page report of the account, and null while nothing is open (DEC-016)', async () => {
      const w = await makeReadyWorld()
      expect(await w.call('accounts.pageReport', { accountId: w.account.id })).toBeNull()
      const report = { takenAt: '2026-11-08T20:00:00.000Z', where: 'owner_window' as const, address: 'www.facebook.com/r.php', title: 'Facebook', alerts: ['We could not create your account'], text: '', requests: [], consoleErrors: [], screenshot: null, savedAs: '/data/diagnostics/a.png' }
      w.t.browser.pageReports.set(w.account.id, report)
      expect(await w.call('accounts.pageReport', { accountId: w.account.id })).toEqual(report)
      const lines = (await w.call('logs.list', {})).map((e) => e.message)
      expect(lines.some((m) => m.includes('Page report of') && m.includes('1 message(s) on the page') && m.includes('/data/diagnostics/a.png'))).toBe(true)
      expect(JSON.stringify(lines)).not.toContain('We could not create your account') // the text of the page stays out of the log
    })

    it('writes a refusal by the site as one line of the log, under the account\'s name', async () => {
      const w = await makeReadyWorld()
      w.t.browser.onPageNote?.(w.account.id, 'POST www.facebook.com/reg/submit/ answered 400 (xhr)')
      const lines = (await w.call('logs.list', {})).map((e) => e.message)
      expect(lines).toContain(`Page of ${w.account.label}: POST www.facebook.com/reg/submit/ answered 400 (xhr)`)
    })

    it('tells the screen when the window opens and closes', async () => {
      const w = await makeReadyWorld()
      const seen: string[] = []
      w.core.events.subscribe((event) => event.type === 'changed' && seen.push(event.scope))
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      expect(seen).toContain('accounts')
      seen.length = 0
      w.t.browser.closeUserWindow(w.account)
      expect(seen).toContain('accounts')
    })

    it('giving control back returns the AI\'s page and leaves the owner\'s windows open', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      const session = w.t.browser.session(w.account)
      await w.call('accounts.takeControl', { accountId: w.account.id })
      expect(session.control().holder).toBe('user')
      await w.call('accounts.releaseControl', { accountId: w.account.id })
      expect(w.t.browser.windows.has(w.account.id)).toBe(true)
      expect(await state(w)).toMatchObject({ holder: 'none', windowOpen: true })
      await expect(session.withAgentControl('monitor', async () => 1)).resolves.toBe(1)
    })

    it('an action that needs the browser works while a window is open, and says what to do only after an explicit take-over', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
      await expect(w.call('accounts.checkLogin', { accountId: w.account.id })).resolves.toMatchObject({ status: 'ready', identity: 'natal_bot' })
      await w.call('accounts.takeControl', { accountId: w.account.id })
      const error = await w.call('accounts.checkLogin', { accountId: w.account.id }).catch((e: unknown) => e)
      expect(error).toMatchObject({ code: 'browser_busy' })
      expect((error as ApiError).message).toContain('took control')
    })

    it('the owner\'s window is not looked at while the AI works on the account: closing it does not take the AI\'s page away', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      w.core.services.agent = { questions: () => [], working: (id) => id === w.account.id }
      w.fake.calls.length = 0
      w.t.browser.closeUserWindow(w.account)
      await new Promise((r) => setTimeout(r, 20))
      expect(w.fake.calls).not.toContain('checkLogin')
    })

    it('tells the core about the first window opening and the last one closing, not about the ones between', async () => {
      const w = await makeReadyWorld()
      const changes: string[] = []
      const before = w.t.browser.onUserWindowChange
      w.t.browser.onUserWindowChange = (id, change) => {
        changes.push(change)
        before?.(id, change)
      }
      await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/a' })
      await w.call('accounts.openBrowser', { accountId: w.account.id, url: 'https://fake.test/b' })
      w.t.browser.closeUserWindow(w.account, 'https://fake.test/a')
      expect(changes).toEqual(['opened'])
      w.t.browser.closeUserWindow(w.account, 'https://fake.test/b')
      expect(changes).toEqual(['opened', 'closed'])
    })

    it('checks the sign-in once when the person closes the window, so no button has to be pressed', async () => {
      const w = await makeReadyWorld()
      w.fake.login = { loggedIn: false, identity: null, captcha: false }
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
      w.fake.calls.length = 0
      w.t.browser.closeUserWindow(w.account)
      await vi.waitFor(() => expect(w.fake.calls.filter((c) => c === 'checkLogin')).toHaveLength(1))
      await vi.waitFor(async () => expect((await w.call('accounts.list', undefined)).find((a) => a.id === w.account.id)?.status).toBe('ready'))
    })

    it('only looks when the window closes: a saved password is not tried behind the person\'s back', async () => {
      const w = await makeReadyWorld()
      await w.call('vault.savePassword', { accountId: w.account.id, loginName: 'natal_bot', password: 'S3cret-Pa$$w0rd!' })
      w.fake.login = { loggedIn: false, identity: null, captcha: false }
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      w.fake.calls.length = 0
      w.t.browser.closeUserWindow(w.account)
      await vi.waitFor(() => expect(w.fake.calls.filter((c) => c === 'checkLogin')).toHaveLength(1))
      await new Promise((r) => setTimeout(r, 20))
      expect(w.t.browser.page(w.account.id).signIns).toEqual([])
    })

    it('does nothing, and reports nothing, when the account was removed with its window open', async () => {
      const w = await makeReadyWorld()
      await w.call('accounts.openBrowser', { accountId: w.account.id })
      await w.call('accounts.remove', { id: w.account.id })
      w.fake.calls.length = 0
      w.t.browser.closeUserWindow(w.account)
      await new Promise((r) => setTimeout(r, 20))
      expect(w.fake.calls).not.toContain('checkLogin')
      expect(w.core.db.prepare("SELECT message FROM log_events WHERE level = 'warn'").all()).toEqual([])
    })
  })

  it('reports an unknown account clearly', async () => {
    const w = makeWorld()
    expect(await w.refusal('accounts.openBrowser', { accountId: 'nope' })).toBe('not_found')
    expect(await w.refusal('accounts.takeControl', { accountId: 'nope' })).toBe('not_found')
    expect(await w.refusal('accounts.checkLogin', { accountId: 'nope' })).toBe('not_found')
  })
})

describe('parallel browser access and saved credentials on API accounts', () => {
  it('keeps API key and web password side-by-side, signs in via browser without altering API status, and never auto-fills on API expiry', async () => {
    const apiConn = new FakeApiConnector()
    apiConn.login = { loggedIn: true, identity: '@brand_api', captcha: false }
    const w = await makeReadyWorld({ extra: [apiConn] })
    const apiAcc = await w.call('accounts.create', {
      productId: w.productId,
      platform: 'fake',
      label: 'Brand API',
      access: 'api',
      email: 'brand@example.com'
    })
    expect(apiAcc.email).toBe('brand@example.com')

    // Save both an API key and a web login password on the same API account.
    const ready = await w.call('vault.saveApiKey', { accountId: apiAcc.id, key: 'valid-api-key-1234567890' })
    expect(ready).toMatchObject({ status: 'ready', identity: '@brand_api' })
    const withPwd = await w.call('vault.savePassword', { accountId: apiAcc.id, loginName: 'brand@example.com', password: 'WebPassword!99' })
    expect(withPwd.loginName).toBe('brand@example.com')
    const vault = await w.call('vault.status', undefined)
    expect(vault.apiKeyAccountIds).toContain(apiAcc.id)
    expect(vault.accountIds).toContain(apiAcc.id)
    expect(await w.call('vault.revealPassword', { accountId: apiAcc.id })).toEqual({ password: 'WebPassword!99' })

    // Opening and closing a companion browser window does not disturb the API connection or re-run API checkLogin.
    const opened = await w.call('accounts.openBrowser', { accountId: apiAcc.id })
    expect(opened.tabId).toBeTruthy()
    apiConn.login = { loggedIn: false, identity: null, captcha: false }
    w.t.browser.closeUserWindow(apiAcc)
    await new Promise((r) => setTimeout(r, 20))
    expect((await w.call('accounts.list', undefined)).find((a) => a.id === apiAcc.id)).toMatchObject({ status: 'ready', identity: '@brand_api' })
    apiConn.login = { loggedIn: true, identity: '@brand_api', captcha: false }

    // checkBrowserLogin queries the browser connector without mutating API status/identity.
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    const browserOut = await w.call('accounts.checkBrowserLogin', { accountId: apiAcc.id })
    expect(browserOut).toMatchObject({ loggedIn: false, captcha: false })
    expect((await w.call('accounts.list', undefined)).find((a) => a.id === apiAcc.id)).toMatchObject({ status: 'ready', identity: '@brand_api' })

    // accounts.signIn checks browser state (not API state): returns needs_you when browser stays signed out even though API is ready.
    const failedSignIn = await w.call('accounts.signIn', { accountId: apiAcc.id })
    expect(failedSignIn.outcome).toBe('needs_you')
    expect(failedSignIn.account).toMatchObject({ status: 'ready', identity: '@brand_api' })

    // When browser sign-in succeeds, returns signed_in and still leaves API status/identity untouched (even if API is expired).
    apiConn.login = { loggedIn: false, identity: null, captcha: false }
    const expired = await w.call('accounts.checkLogin', { accountId: apiAcc.id })
    expect(expired.status).toBe('login_required')
    // Wait briefly and verify maybeAutomatic did NOT auto-submit browser login for an expired API token.
    const apiPage = w.t.browser.page(apiAcc.id)
    const signInsBefore = apiPage.signIns.length
    await new Promise((r) => setTimeout(r, 25))
    expect(apiPage.signIns.length).toBe(signInsBefore)

    w.fake.login = { loggedIn: true, identity: 'brand_web_user', captcha: false }
    const okSignIn = await w.call('accounts.signIn', { accountId: apiAcc.id })
    expect(okSignIn.outcome).toBe('signed_in')
    expect(okSignIn.detail).toContain('brand_web_user')
    // API status remains login_required until API key is fixed.
    expect(okSignIn.account.status).toBe('login_required')

    // Switching browser engine on an API account preserves API ready status & identity.
    apiConn.login = { loggedIn: true, identity: '@brand_api', captcha: false }
    await w.call('accounts.checkLogin', { accountId: apiAcc.id })
    Object.assign(w.t.browser, { chromeFound: () => true })
    const moved = await w.call('accounts.setBrowser', { accountId: apiAcc.id, browser: 'chrome' })
    expect(moved).toMatchObject({ browser: 'chrome', status: 'ready', identity: '@brand_api' })

    const logs = JSON.stringify(w.core.db.prepare('SELECT * FROM log_events').all())
    expect(logs).not.toContain('WebPassword!99')
    expect(logs).not.toContain('valid-api-key-1234567890')
  })

  it('resets only this account\'s browser session without losing API keys or saved passwords, and supports fresh & auto-remediating openBrowser sign-in', async () => {
    const apiConn = new FakeApiConnector()
    apiConn.login = { loggedIn: true, identity: '@natalmystic.official', captcha: false }
    const w = await makeReadyWorld({ extra: [apiConn] })
    const forgotten: string[] = []
    Object.assign(w.t.browser, {
      forgetAccount: async (acc: Account) => {
        forgotten.push(acc.id)
      }
    })
    const apiAcc = await w.call('accounts.create', { productId: w.productId, platform: 'fake', label: 'Brand API', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: apiAcc.id, key: 'valid-api-key-1234567890' })
    await w.call('vault.savePassword', { accountId: apiAcc.id, loginName: 'natalmystic.official', password: 'BrandPassword!77' })
    const ch = await w.call('channels.connect', { productId: w.productId, accountId: apiAcc.id, target: 'r/natalmystic' })

    // resetBrowserSession wipes only browser cookies/storage, preserving API status, API identity, API key, and web password.
    const afterReset = await w.call('accounts.resetBrowserSession', { accountId: apiAcc.id })
    expect(forgotten).toEqual([apiAcc.id])
    expect(afterReset).toMatchObject({ status: 'ready', identity: '@natalmystic.official' })
    expect(await w.call('vault.revealPassword', { accountId: apiAcc.id })).toEqual({ password: 'BrandPassword!77' })

    // On a browser account, resetBrowserSession also resets status to login_required while keeping the saved password.
    await w.call('vault.savePassword', { accountId: w.account.id, loginName: 'natal_bot', password: 'BrowserPassword!1' })
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    const browserReset = await w.call('accounts.resetBrowserSession', { accountId: w.account.id })
    expect(browserReset).toMatchObject({ status: 'login_required', identity: null })
    expect(await w.call('vault.revealPassword', { accountId: w.account.id })).toEqual({ password: 'BrowserPassword!1' })

    // fresh: true + openBrowser: true clears session first, signs in, and opens the window directly on the connected channel URL.
    w.fake.login = { loggedIn: true, identity: 'natalmystic.official', captcha: false }
    const freshOut = await w.call('accounts.signIn', { accountId: apiAcc.id, openBrowser: true, fresh: true })
    expect(freshOut.outcome).toBe('signed_in')
    expect(forgotten.filter((id) => id === apiAcc.id)).toHaveLength(2)
    expect(w.t.browser.opened.at(-1)).toMatchObject({ accountId: apiAcc.id, url: ch.url })

    // openBrowser: true when no login form is found AND a WRONG person is signed in automatically resets the session and re-signs in with the right account.
    const apiPage = w.t.browser.page(apiAcc.id)
    let attempts = 0
    apiPage.signIn = async (form) => {
      apiPage.signIns.push(form)
      attempts += 1
      if (attempts === 1) return { status: 'no_form' }
      w.fake.login = { loggedIn: true, identity: 'natalmystic.official', captcha: false }
      return { status: 'submitted' }
    }
    w.fake.login = { loggedIn: true, identity: 'wrong_personal_account', captcha: false }
    const healed = await w.call('accounts.signIn', { accountId: apiAcc.id, openBrowser: true })
    expect(healed.outcome).toBe('signed_in')
    expect(forgotten.filter((id) => id === apiAcc.id)).toHaveLength(3)
    expect(attempts).toBe(2)
  })

  it('auto-links Threads to the same business profile\'s Instagram API account when switching Threads to browser mode', async () => {
    const igApi = new FakeApiConnector()
    Object.assign(igApi, { id: 'instagram-api', platform: 'instagram' })
    const thApi = new FakeApiConnector()
    Object.assign(thApi, { id: 'threads-api', platform: 'threads' })
    const igBrowser = new FakeApiConnector()
    Object.assign(igBrowser, { id: 'instagram-browser', platform: 'instagram', api: undefined })
    const thBrowser = new FakeApiConnector()
    Object.assign(thBrowser, { id: 'threads-browser', platform: 'threads', api: undefined })
    const w = await makeReadyWorld({ extra: [igApi, thApi, igBrowser, thBrowser] })

    const biz = await w.call('profiles.create', { kind: 'business', label: 'Natal Mystic', platforms: ['instagram', 'threads'], productId: w.productId })
    const bizIg = await w.call('accounts.create', { productId: w.productId, platform: 'instagram', label: 'Natal Mystic · Instagram', profileId: biz.id, access: 'api' })
    const bizTh = await w.call('accounts.create', { productId: w.productId, platform: 'threads', label: 'Natal Mystic · Threads', profileId: biz.id, access: 'api' })

    const switched = await w.call('accounts.setAccess', { accountId: bizTh.id, access: 'browser' })
    expect(switched).toMatchObject({ access: 'browser', signsInVia: bizIg.id })
  })

  it('surfaces inline error alerts from the site and opens 2FA/challenge URLs directly instead of blank login pages', async () => {
    const apiConn = new FakeApiConnector()
    apiConn.login = { loggedIn: true, identity: '@natalmystic.official', captcha: false }
    const w = await makeReadyWorld({ extra: [apiConn] })
    const apiAcc = await w.call('accounts.create', { productId: w.productId, platform: 'fake', label: 'Brand API', access: 'api' })
    await w.call('vault.saveApiKey', { accountId: apiAcc.id, key: 'valid-api-key-1234567890' })
    await w.call('vault.savePassword', { accountId: apiAcc.id, loginName: 'brand@example.com', password: 'SecretPassword!42' })

    // 1) Inline error message is captured before checkBrowserLogin navigates away, and password is sanitized out if ever echoed.
    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    const apiPage = w.t.browser.page(apiAcc.id)
    apiPage.responses.push({
      match: 'sign-in-feedback',
      value: { alerts: ['Sorry, your password SecretPassword!42 was incorrect.'], hasCodeInput: false }
    })
    const errRes = await w.call('accounts.signIn', { accountId: apiAcc.id, openBrowser: true })
    expect(errRes.outcome).toBe('needs_you')
    expect(errRes.detail).toContain('Sorry, your password [hidden] was incorrect.')
    expect(errRes.detail).not.toContain('SecretPassword!42')

    // 2) Redirect to a 2FA/challenge page opens the user's browser window right on the challenge URL!
    apiPage.responses.length = 0
    apiPage.signIn = async (form) => {
      apiPage.signIns.push(form)
      apiPage.currentUrl = 'https://fake.test/challenge/two_factor'
      return { status: 'submitted' }
    }
    apiPage.responses.push({ match: 'sign-in-feedback', value: { alerts: [], hasCodeInput: true } })
    const challengeRes = await w.call('accounts.signIn', { accountId: apiAcc.id, openBrowser: true })
    expect(challengeRes.outcome).toBe('needs_you')
    expect(challengeRes.detail).toMatch(/verification or 2FA code/i)
    expect(w.t.browser.opened.at(-1)).toMatchObject({ accountId: apiAcc.id, url: 'https://fake.test/challenge/two_factor' })
  })
})
