import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../shared/api'
import type { Account } from '../../shared/types'
import { FakeConnector } from '../testing/fake-connector'
import { makeReadyWorld, makeWorld, OtherConnector, OverlapProbe } from './test-helpers'

describe('accounts.create', () => {
  it('gives every account its own persistent browser partition', async () => {
    const w = makeWorld()
    const accounts = await Promise.all([w.addAccount('One'), w.addAccount('Two'), w.addAccount('Three')])
    const partitions = accounts.map((a) => a.partition)
    expect(new Set(partitions).size).toBe(3)
    expect(partitions.every((p) => /^persist:ppd-account-[0-9a-f-]{36}$/.test(p))).toBe(true)
    expect(accounts.every((a) => a.status === 'login_required' && a.identity === null)).toBe(true)
    expect(await w.call('accounts.list', undefined)).toHaveLength(3)
  })

  it('accepts only platforms that a connector exists for, and sensible names', async () => {
    const w = makeWorld()
    expect(await w.refusal('accounts.create', { productId: w.productId, platform: 'myspace', label: 'Old' })).toBe('invalid_input')
    expect(await w.refusal('accounts.create', { productId: w.productId, platform: 'fake', label: '   ' })).toBe('invalid_input')
    expect(await w.refusal('accounts.create', { productId: w.productId, platform: 'fake', label: 'x'.repeat(81) })).toBe('invalid_input')
    const account = await w.call('accounts.create', { productId: w.productId, platform: 'FAKE', label: '  Brand   account ' })
    expect(account).toMatchObject({ platform: 'fake', label: 'Brand account' })
  })

  it('announces the change so the UI and the attention list refresh', async () => {
    const w = makeWorld()
    await w.addAccount()
    expect(w.changes).toEqual(expect.arrayContaining(['accounts', 'attention']))
  })
})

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

describe('accounts.checkLogin', () => {
  it('records a confirmed identity when signed in', async () => {
    const w = await makeReadyWorld()
    w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
    const updated = await w.call('accounts.checkLogin', { accountId: w.account.id })
    expect(updated).toMatchObject({ status: 'ready', identity: 'natal_bot' })
    expect(w.fake.calls).toEqual(['checkLogin'])
  })

  it('maps "not signed in" and CAPTCHA to the account status and announces both for the attention list', async () => {
    const w = await makeReadyWorld()
    w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    w.changes.length = 0

    w.fake.login = { loggedIn: false, identity: null, captcha: false }
    expect(await w.call('accounts.checkLogin', { accountId: w.account.id })).toMatchObject({ status: 'login_required', identity: null })
    expect(w.changes).toEqual(expect.arrayContaining(['accounts', 'attention']))

    w.changes.length = 0
    w.fake.login = { loggedIn: false, identity: null, captcha: true }
    expect(await w.call('accounts.checkLogin', { accountId: w.account.id })).toMatchObject({ status: 'captcha', identity: null })
    expect(w.changes).toEqual(expect.arrayContaining(['accounts', 'attention']))
  })

  it('does not trust an identity from a check that found no sign-in', async () => {
    const w = await makeReadyWorld()
    w.fake.login = { loggedIn: false, identity: 'stale_name', captcha: false }
    expect((await w.call('accounts.checkLogin', { accountId: w.account.id })).identity).toBeNull()
  })

  describe('when a different account is signed in than the one confirmed before', () => {
    const CHANGED = 'The signed-in account changed; review before sending'

    async function twoAccountsWithChannels() {
      const w = await makeReadyWorld()
      const other = await w.addAccount('Other')
      const mine = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
      const second = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/tarot' })
      const elsewhere = await w.call('channels.connect', { productId: w.productId, accountId: other.id, target: 'r/astrology' })
      w.core.db.prepare("UPDATE channels SET status = 'active', status_detail = '' WHERE id IN (?, ?, ?)").run(mine.id, second.id, elsewhere.id)
      w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
      await w.call('accounts.checkLogin', { accountId: w.account.id })
      return { w, ids: [mine.id, second.id], elsewhereId: elsewhere.id }
    }

    it('stops every channel of the account for review and announces it', async () => {
      const { w, ids, elsewhereId } = await twoAccountsWithChannels()
      w.changes.length = 0
      w.fake.login = { loggedIn: true, identity: 'someone_else', captcha: false }
      expect(await w.call('accounts.checkLogin', { accountId: w.account.id })).toMatchObject({ status: 'ready', identity: 'someone_else' })
      for (const id of ids) expect(w.core.repos.channel(id)).toMatchObject({ status: 'needs_user', statusDetail: CHANGED })
      expect(w.core.repos.channel(elsewhereId)).toMatchObject({ status: 'active', statusDetail: '' }) // another account is not affected
      expect(w.changes).toEqual(expect.arrayContaining(['channels', 'accounts', 'attention']))
    })

    it('leaves the channels alone when the same account is confirmed again', async () => {
      const { w, ids } = await twoAccountsWithChannels()
      await w.call('accounts.checkLogin', { accountId: w.account.id })
      for (const id of ids) expect(w.core.repos.channel(id)).toMatchObject({ status: 'active', statusDetail: '' })
    })

    it('does not raise an alarm the first time an identity is learned', async () => {
      const w = await makeReadyWorld()
      const channel = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
      w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
      await w.call('accounts.checkLogin', { accountId: w.account.id })
      expect(w.core.repos.channel(channel.id).status).toBe('setup')
    })
  })

  it('hands connectors only the ticket verifier during a sign-in check, so they cannot mint tickets', async () => {
    let seen: Record<string, unknown> | null = null
    class Spy extends FakeConnector {
      override async checkLogin(ctx: Parameters<FakeConnector['checkLogin']>[0]) {
        seen = ctx.tickets as unknown as Record<string, unknown>
        return super.checkLogin(ctx)
      }
    }
    const w = await makeReadyWorld({ fake: new Spy() })
    await w.call('accounts.checkLogin', { accountId: w.account.id })
    expect(seen).not.toBeNull()
    expect(Object.keys(seen as unknown as object)).toEqual(['assertValid'])
    expect('issue' in (seen as unknown as object)).toBe(false)
  })

  it('refuses while the person has taken control of the AI\'s page, without changing the account', async () => {
    const w = await makeReadyWorld()
    await w.call('accounts.takeControl', { accountId: w.account.id })
    expect(await w.refusal('accounts.checkLogin', { accountId: w.account.id })).toBe('browser_busy')
    expect((await w.call('accounts.list', undefined))[0].status).toBe('login_required')
  })

  it('reports a failing check without changing the account', async () => {
    class Broken extends FakeConnector {
      override async checkLogin(): Promise<never> {
        throw new Error('timeout loading the page')
      }
    }
    const w = await makeReadyWorld({ fake: new Broken() })
    try {
      await w.call('accounts.checkLogin', { accountId: w.account.id })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError)
      expect(error).toMatchObject({ code: 'login_check_failed' })
      expect((error as ApiError).message).toContain('timeout loading the page')
    }
    expect((await w.call('accounts.list', undefined))[0].status).toBe('login_required')
  })

  it('asks for a channel first when the platform has no standard sign-in page', async () => {
    class NoLoginPage extends FakeConnector {
      override loginUrl(): string {
        return ''
      }
    }
    const w = await makeReadyWorld({ fake: new NoLoginPage() })
    expect(await w.refusal('accounts.checkLogin', { accountId: w.account.id })).toBe('invalid_input')
  })

  it('persists when sign-in was last checked and what was seen across signed-in, signed-out, CAPTCHA and API checks, and clears it on browser switch (DEC-095)', async () => {
    const w = await makeReadyWorld()
    expect(w.core.repos.account(w.account.id)).toMatchObject({ lastCheckedAt: null, lastCheckSignal: null })

    // Signed out with a signal
    w.fake.login = { loggedIn: false, identity: null, captcha: false, signal: 'a password field is shown' }
    const out = await w.call('accounts.checkLogin', { accountId: w.account.id })
    expect(out.lastCheckedAt).toBe(w.t.clock.now().toISOString())
    expect(out.lastCheckSignal).toBe('Not signed in (a password field is shown)')

    // CAPTCHA with a signal
    w.t.clock.advance(60_000)
    w.fake.login = { loggedIn: false, identity: null, captcha: true, signal: 'recaptcha widget' }
    const cap = await w.call('accounts.checkLogin', { accountId: w.account.id })
    expect(cap.lastCheckedAt).toBe(w.t.clock.now().toISOString())
    expect(cap.lastCheckSignal).toBe('CAPTCHA requested (recaptcha widget)')

    // Signed in with identity
    w.t.clock.advance(60_000)
    w.fake.login = { loggedIn: true, identity: 'natal_bot', captcha: false }
    const ok = await w.call('accounts.checkLogin', { accountId: w.account.id })
    expect(ok.lastCheckedAt).toBe(w.t.clock.now().toISOString())
    expect(ok.lastCheckSignal).toBe('Signed in as natal_bot')
    expect(w.core.repos.account(w.account.id)).toMatchObject({ lastCheckedAt: ok.lastCheckedAt, lastCheckSignal: 'Signed in as natal_bot' })

    // Switching browser clears last-checked history until checked in the new browser
    const switched = await w.call('accounts.setBrowser', { accountId: w.account.id, browser: 'chrome' })
    expect(switched).toMatchObject({ lastCheckedAt: null, lastCheckSignal: null })
  })
})

describe('accounts.remove', () => {
  it('removes an unused account and erases its stored browser session', async () => {
    const w = await makeReadyWorld()
    const wiped: Account[] = []
    Object.assign(w.t.browser, { forgetAccount: async (a: Account) => void wiped.push(a) })
    await w.call('accounts.remove', { id: w.account.id })
    expect(await w.call('accounts.list', undefined)).toEqual([])
    expect(wiped.map((a) => a.id)).toEqual([w.account.id])
  })

  it('refuses while a channel uses the account', async () => {
    const w = await makeReadyWorld()
    await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    expect(await w.refusal('accounts.remove', { id: w.account.id })).toBe('in_use')
    expect(await w.call('accounts.list', undefined)).toHaveLength(1)
  })

  it('keeps the account when its session cannot be erased, so the person can retry', async () => {
    const w = await makeReadyWorld()
    Object.assign(w.t.browser, {
      forgetAccount: async () => {
        throw new Error('disk busy')
      }
    })
    expect(await w.refusal('accounts.remove', { id: w.account.id })).toBe('session_wipe_failed')
    expect(await w.call('accounts.list', undefined)).toHaveLength(1)
  })
})

describe('platform and shared accounts', () => {
  it('serializes channels that share one account through one browser session', async () => {
    const probe = new OverlapProbe()
    const w = await makeReadyWorld({ fake: probe })
    const second = w.addProduct('Second product')
    const a = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    const b = await w.call('channels.connect', { productId: second, accountId: w.account.id, target: 'r/tarot' })
    await Promise.all([w.call('channels.assess', { channelId: a.id }), w.call('channels.assess', { channelId: b.id })])
    expect(probe.maxActive).toBe(1)
    expect(probe.order).toHaveLength(4)
    expect(probe.order[0].startsWith('start')).toBe(true)
    expect(probe.order[1].startsWith('end')).toBe(true)
    expect(w.t.browser.sessions.size).toBe(1)
  })

  it('keeps accounts of different platforms apart', async () => {
    const w = makeWorld({ extra: [new OtherConnector()] })
    const other = await w.call('accounts.create', { productId: w.productId, platform: 'other', label: 'Other site' })
    const fakeAccount = await w.addAccount()
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: other.id, target: 'r/astrology' })).toBe('platform_mismatch')
    expect(await w.refusal('channels.connect', { productId: w.productId, accountId: fakeAccount.id, target: 'https://other.test/forum' })).toBe('platform_mismatch')
    const channel = await w.call('channels.connect', { productId: w.productId, accountId: other.id, target: 'https://other.test/forum' })
    expect(channel).toMatchObject({ platform: 'other', connectorId: 'other', target: 'forum' })
  })
})

class FakeApiConnector extends FakeConnector {
  override readonly id = 'fake-api'
  readonly api = {
    accountKind: 'Fake API account',
    keyLabel: 'API token',
    steps: [{ text: 'Create an API token.' }],
    keyLooksValid: (key: string) => key.length >= 10
  }
  strictPrefix: string | null = null

  override matches(input: string): boolean {
    if (this.strictPrefix && !input.includes(this.strictPrefix)) return false
    return super.matches(input)
  }
}

describe('accounts.setAccess (switch between Web browser and Platform API)', () => {
  it('switches browser ↔ API, keeps saved credentials intact, re-binds compatible channels, and releases browser', async () => {
    const apiConn = new FakeApiConnector()
    const w = await makeReadyWorld({ extra: [apiConn] })
    const released: string[] = []
    Object.assign(w.t.browser, {
      releaseAccount: async (acc: Account) => {
        released.push(acc.id)
      }
    })
    // Save a browser password and connect a channel before switching.
    await w.call('vault.savePassword', { accountId: w.account.id, loginName: 'owner', password: 'browser-password-123' })
    const ch = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    expect(ch.connectorId).toBe('fake')

    const toApi = await w.call('accounts.setAccess', { accountId: w.account.id, access: 'api' })
    expect(toApi).toMatchObject({ access: 'api', status: 'login_required', signsInVia: null, kind: null })
    expect(released).toEqual([w.account.id])
    // Saved browser password stays in vault so switching back keeps it.
    expect(await w.call('vault.revealPassword', { accountId: w.account.id })).toEqual({ password: 'browser-password-123' })
    // Channel was re-bound to the API connector and reset for re-assessment.
    const rebound = (await w.call('channels.list', { productId: w.productId }))[0]!
    expect(rebound.connectorId).toBe('fake-api')
    expect(rebound.status).toBe('setup')

    // Switch back to web browser cleanly.
    const backToBrowser = await w.call('accounts.setAccess', { accountId: w.account.id, access: 'browser' })
    expect(backToBrowser).toMatchObject({ access: 'browser', status: 'login_required' })
    const reboundBack = (await w.call('channels.list', { productId: w.productId }))[0]!
    expect(reboundBack.connectorId).toBe('fake')
  })

  it('refuses switching to API for platforms without an API connector, or when a channel address is incompatible', async () => {
    // No API connector registered for 'fake'
    const noApi = await makeReadyWorld()
    expect(await noApi.refusal('accounts.setAccess', { accountId: noApi.account.id, access: 'api' })).toBe('invalid_input')

    // API connector that only accepts '/boards/' URLs rejects incompatible channel before mutating anything.
    const strictApi = new FakeApiConnector()
    strictApi.strictPrefix = '/boards/'
    const w = await makeReadyWorld({ extra: [strictApi] })
    const ch = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    expect(await w.refusal('accounts.setAccess', { accountId: w.account.id, access: 'api' })).toBe('in_use')
    expect((await w.call('accounts.list', undefined)).find((a) => a.id === w.account.id)?.access).toBe('browser')
    expect((await w.call('channels.list', { productId: w.productId })).find((c) => c.id === ch.id)?.connectorId).toBe('fake')
  })

  it('refuses switching away from browser while the owner holds control of the browser', async () => {
    const w = await makeReadyWorld({ extra: [new FakeApiConnector()] })
    await w.call('accounts.takeControl', { accountId: w.account.id })
    expect(await w.refusal('accounts.setAccess', { accountId: w.account.id, access: 'api' })).toBe('browser_busy')
  })

  it('unlinks an account from a profile without removing the account or its channels', async () => {
    const w = await makeReadyWorld()
    const profile = await w.call('profiles.create', { label: 'Nata Mysti', platforms: ['fake'], accountIds: [w.account.id] })
    const ch = await w.call('channels.connect', { productId: w.productId, accountId: w.account.id, target: 'r/astrology' })
    const unlinked = await w.call('accounts.setProfile', { accountId: w.account.id, profileId: null })
    expect(unlinked.profileId).toBeNull()
    // Account and channel remain intact and reusable.
    expect((await w.call('accounts.list', undefined)).some((a) => a.id === w.account.id)).toBe(true)
    expect((await w.call('channels.list', { productId: w.productId })).some((c) => c.id === ch.id)).toBe(true)
    // Re-attaching works cleanly too.
    expect((await w.call('accounts.setProfile', { accountId: w.account.id, profileId: profile.id })).profileId).toBe(profile.id)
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
