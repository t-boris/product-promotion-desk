// DEC-105: the account check before a mission, run by the AI agent service on a site that behaves like Facebook (a Page reached by its number, which
// the site sends to a profile.php address; an account menu with the login's profiles; a "You're switching to …" card) and a scripted engine that uses
// the tools of the check as the AI would. What it presses, what it erases and how, when it signs in, what it keeps, and when the mission does not start.

import { describe, expect, it } from 'vitest'
import { PAGE, PAGE_PROFILE, VIVAA, BORIS, SHOP, STRANGER, ready, checkAs, honest, post, labels, count, view, run, identity, minutes } from './account-check-run-fixture'

describe('the account check when the browser is already right', () => {
  it('opens the channel, learns where Facebook sends the Page, presses nothing, keeps the result, and then lets the mission open that place', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    let navigated: { text: string; isError?: boolean } | null = null
    x.w.t.engine.on('agent.post', async () => {
      navigated = await x.w.t.bridge.host.call('browser_navigate', { url: PAGE_PROFILE })
      return 'Done.'
    })

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    expect(x.site.log[0]).toBe(`goto ${PAGE}`)
    expect(x.site.pressed).toEqual([])
    expect(navigated).not.toBeNull()
    expect((navigated as unknown as { isError?: boolean }).isError).toBeFalsy()
    expect(x.w.t.engine.calls.at(-1)?.prompt).toContain('The application has opened this address and checked that the browser acts as the profile this channel posts as')
    expect(await view(x)).toMatchObject({
      places: [{ address: 'https://facebook.com/profile.php?id=61596875050054', how: 'redirect' }],
      postsAs: { label: 'VIVAA', how: 'target' },
      canReject: false,
      lastCheck: { passed: true, result: 'The browser acts as "VIVAA", the profile this channel posts as.', seenName: 'VIVAA' }
    })
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Opening the channel to check the account', 'Reading who the browser acts as', 'Recorded who the browser acts as (the top bar)']))
    // Who the channel posts as is the channel's: the account's identity, which approvals are bound to, is not written.
    expect(identity(x)).toBeNull()
  })

  it('names the channel after the profile a passing check saw, not after a banner the page shows ("Manage Page")', async () => {
    const x = await ready()
    x.site.banner = 'Manage Page'
    checkAs(x, honest(x.site))
    x.w.t.engine.on('agent.post', async () => 'Done.')
    await post(x)
    expect((await view(x)).postsAs).toMatchObject({ label: 'VIVAA', how: 'target' })
  })

  it('refuses the place Facebook sends the Page to in a mission about no channel: nothing was learned for it', async () => {
    const x = await ready()
    let navigated: { text: string; isError?: boolean } | null = null
    x.w.t.engine.on('agent.post', async () => {
      navigated = await x.w.t.bridge.host.call('browser_navigate', { url: PAGE_PROFILE })
      return 'Done.'
    })
    await post(x, { channelId: undefined })
    expect(labels(x)).toEqual(['agent.post'])
    expect((navigated as unknown as { isError?: boolean }).isError).toBe(true)
  })

  it('never learns a sign-in page as a place, and never a page the AI opened', async () => {
    const x = await ready()
    x.site.redirects.set(PAGE, 'https://www.facebook.com/login/?next=x')
    checkAs(x, honest(x.site))
    await post(x)
    expect((await view(x)).places).toEqual([])
    // The AI's own navigation in the mission after the check is not a redirect of the channel's address.
    x.site.redirects.delete(PAGE)
    x.w.t.engine.on('agent.post', async () => {
      await x.w.t.bridge.host.call('browser_navigate', { url: 'https://www.facebook.com/1486598477868133/about' })
      return 'Done.'
    })
    x.w.t.clock.advance(minutes(31))
    await post(x)
    expect((await view(x)).places).toEqual([])
  })

  it('stops for a human check before any look, and says so', async () => {
    const x = await ready()
    x.site.captcha = true
    checkAs(x, honest(x.site))
    const outcome = await post(x)
    expect(outcome.accountCheck).toEqual({ message: 'CAPTCHA required: the site asks for a human check before the account can be checked.', auth: 'captcha' })
    expect(labels(x)).toEqual([])
  })
})

describe('a signed-out account', () => {
  it('is signed in once with the saved password, and the hourly rule of the automatic sign-in holds', async () => {
    const x = await ready()
    x.site.signedIn = false
    checkAs(x, honest(x.site))

    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(1)
    expect((await run(x))?.lines).toContain('Signing in with the saved password')

    x.site.signedIn = false
    x.w.t.clock.advance(minutes(10))
    const again = await post(x)
    expect(again.accountCheck).toEqual({
      message: 'Sign-in required: the account is signed out on the site. The saved password was not tried: it was tried less than an hour ago, and it is tried at most once an hour.',
      auth: 'login'
    })
    expect(x.site.signIns).toHaveLength(1)
    expect(count(x, 'agent.post')).toBe(1)

    x.w.t.clock.advance(minutes(61))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(2)
    expect(identity(x)).toBeNull()
  })

  it('stops with the sign-in words when the saved password does not sign it in', async () => {
    const x = await ready()
    x.site.signedIn = false
    x.site.signsInTo = null
    checkAs(x, honest(x.site))
    const outcome = await post(x)
    expect(outcome.accountCheck).toMatchObject({ message: expect.stringMatching(/^Sign-in required: the account is signed out on the site\./), auth: 'login' })
    expect(labels(x)).toEqual([])
  })
})

describe('a wrong profile of the right login', () => {
  it('is switched by one press on the entry that names the Page, after one press on the account menu', async () => {
    const x = await ready()
    x.site.actingAs = BORIS
    x.site.login = [BORIS, SHOP, VIVAA]
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(x.site.pressed).toEqual(['e1', 'e11'])
    expect(x.site.actingAs).toBe(VIVAA)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.post'])
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Pressed the account menu', 'Pressed the switch to the profile this channel posts as']))
    expect(identity(x)).toBeNull()
  })

  it('confirms the switch once in the card that names the Page ("You\'re switching to VIVAA")', async () => {
    const x = await ready()
    x.site.actingAs = BORIS
    x.site.confirmFirst = true
    checkAs(x, honest(x.site))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.pressed).toEqual(['e1', 'e10', 'e30'])
    expect((await run(x))?.lines).toContain('Confirmed the switch to the profile this channel posts as')
  })

  it('refuses a switch control that names another identity: nothing more is pressed, and the mission does not start', async () => {
    const x = await ready({ password: false })
    x.site.actingAs = BORIS
    x.site.login = [BORIS, SHOP]
    let refused: { text: string; isError?: boolean } | null = null
    checkAs(x, async (call) => {
      await honest(x.site, 'nobody')(call)
      refused = await call('identity_switch', { ref: 'e10' }) // "Natal Mystic Shop"
    })

    const outcome = await post(x)

    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/Neither this control nor the card it is in names VIVAA/) })
    expect(x.site.pressed).toEqual(['e1'])
    expect(outcome.accountCheck).toEqual({
      message: `The browser is acting as "Boris Marenko", and this channel posts as "VIVAA". The application could not switch: signing in again needs the saved password, and no password is saved for ${x.w.account.label}.`
    })
    expect(labels(x)).toEqual(['agent.accountCheck'])
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(await run(x)).toMatchObject({ status: 'needs_owner', summary: outcome.accountCheck?.message })
    expect((await view(x)).lastCheck).toMatchObject({ passed: false, result: outcome.accountCheck?.message, seenName: 'Boris Marenko' })
  })

  it('never presses a sign-out, a setting or "Create" as the account menu', async () => {
    const x = await ready()
    const answers: { text: string; isError?: boolean }[] = []
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      answers.push(await call('account_menu_open', { ref: 'e4' }))
      answers.push(await call('account_menu_open', { ref: 'e3' }))
      await call('account_menu_open', { ref: 'e1' })
      await call('browser_snapshot')
      answers.push(await call('account_menu_open', { ref: 'e20' }))
      await call('identity_record', { name: 'VIVAA', profile_url: PAGE_PROFILE })
    })
    expect((await post(x)).accountCheck).toBeUndefined()
    for (const answer of answers) expect(answer).toMatchObject({ isError: true, text: expect.stringMatching(/never presses it/) })
    expect(x.site.pressed).toEqual(['e1'])
    expect(x.site.signedIn).toBe(true)
  })
})

describe('a wrong login', () => {
  it('erases the site\'s data in the account\'s browser by a call, never by "Log out", signs in with the saved password and looks again', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    x.site.login = [STRANGER]
    x.site.signsInTo = [VIVAA, BORIS]
    x.w.t.browser.onClearSite = () => {
      x.site.signedIn = false
      x.site.login = []
    }
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    expect(outcome.accountCheck).toBeUndefined()
    expect(x.w.t.browser.clearedSites).toEqual([{ accountId: x.w.account.id, hosts: ['facebook.com'] }])
    expect(x.site.pressed).not.toContain('e4')
    expect(x.site.pressed).toEqual(['e1'])
    expect(x.site.signIns).toHaveLength(1)
    expect(labels(x)).toEqual(['agent.accountCheck', 'agent.accountCheck', 'agent.post'])
    expect((await run(x))?.lines).toEqual(expect.arrayContaining(['Erasing this site’s data in the account’s browser', 'Signing in with the saved password']))
    expect(x.w.core.log.list(50).some((e) => /no control of its account menu names "VIVAA": the site's data is erased/.test(e.message))).toBe(true)
  })

  it('erases nothing when the AI did not look in the account menu: it may only have read the page wrong', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    checkAs(x, async (call) => {
      await call('browser_snapshot')
      await call('identity_record', { name: STRANGER.name, profile_url: STRANGER.url })
    })
    const outcome = await post(x)
    expect(outcome.accountCheck?.message).toBe('The browser is acting as "Someone Else", and this channel posts as "VIVAA". The application could not switch: the AI did not open the account menu, so nothing was switched.')
    expect(x.w.t.browser.clearedSites).toEqual([])
    expect(x.site.signIns).toEqual([])
  })

  it('still wrong after signing in again: the mission does not start, and the owner is told why in plain words', async () => {
    const x = await ready()
    x.site.actingAs = STRANGER
    x.site.login = [STRANGER]
    x.site.signsInTo = [STRANGER]
    checkAs(x, honest(x.site))

    const outcome = await post(x)

    const message =
      "The browser is acting as \"Someone Else\", and this channel posts as \"VIVAA\". The application could not switch: it signed this site out of the account's browser and in again with the saved password, and the browser still acts as the other one."
    expect(outcome.accountCheck).toEqual({ message })
    expect(outcome.committed).toBe(false)
    expect(count(x, 'agent.post')).toBe(0)
    expect(x.w.t.browser.clearedSites).toHaveLength(1)
    expect(await run(x)).toMatchObject({ status: 'needs_owner', summary: message })
    expect((await view(x)).lastCheck).toMatchObject({ passed: false, result: message })
    expect(x.w.core.log.list(50).some((e) => e.message === `Account check of VIVAA (${x.w.account.label}): stopped. ${message}`)).toBe(true)
  })
})

describe('a check that passed', () => {
  it('is trusted for half an hour (the channel is still opened), and not after the owner used a sign-in page of the account', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(1)

    x.w.t.clock.advance(minutes(10))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(1)
    expect(x.site.log.filter((line) => line === `goto ${PAGE}`)).toHaveLength(2)
    expect(x.w.core.log.list(50).some((e) => /passed less than half an hour ago/.test(e.message))).toBe(true)

    x.w.t.browser.ownerNavigated(x.w.account, 'https://www.facebook.com/login/')
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(2)

    x.w.t.clock.advance(minutes(31))
    await post(x)
    expect(count(x, 'agent.accountCheck')).toBe(3)
  })

  it('is not trusted when the page asks to sign in again', async () => {
    const x = await ready()
    checkAs(x, honest(x.site))
    await post(x)
    x.site.signedIn = false
    x.w.t.clock.advance(minutes(61))
    expect((await post(x)).accountCheck).toBeUndefined()
    expect(x.site.signIns).toHaveLength(1)
    expect(count(x, 'agent.accountCheck')).toBe(2)
  })
})
