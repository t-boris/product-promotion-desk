// The rules of the Accounts section and of the status row that names the accounts, the engine and the automation.
// The renderer has no test runner of its own (see renderer-logic.test.ts), so these rules are tested from here.

import { describe, expect, it } from 'vitest'
import { keyNameOf } from '../shared/types'
import type { Account } from '../shared/types'
import { afterCreateNote, nextStep } from '../renderer/src/pages/channels/next-step'
import { chosenVia, contactLine, eligibleVia, viaBlocker, viaOption } from '../renderer/src/pages/channels/account-link'
import { defaultDeveloperBrowserId, developerBrowserCandidates, isMetaDeveloperUrl, pageManagerCandidates, platformBrowserCandidates, setupBrowserForUrl } from '../renderer/src/pages/channels/setup-browser'
import { ACCOUNT_NAME_LIMIT, normalizeName, renameProblem } from '../renderer/src/pages/channels/account-name'
import { platformMismatch } from '../renderer/src/pages/channels/platform-hint'
import { accountHref, accountsNewHref, parseAccountsHash, resolveRoute } from '../renderer/src/route'
import { accountText, accountsGroupName, accountsSummary, automationText, engineGroupName } from '../renderer/src/status-labels'
import { resolveAccountsSurface } from '../renderer/src/pages/accounts/accounts-view-mode'

describe('the new-account form of the Accounts section', () => {
  it('is reached by a link, with or without a role', () => {
    expect(accountsNewHref()).toBe('#/accounts/new')
    // The platform the owner chose in the add-a-channel flow starts the form on it; without one the key is not there at all.
    expect(accountsNewHref(undefined, 'p1', 'reddit')).toBe('#/accounts/new?product=p1&platform=reddit')
    expect(parseAccountsHash('#/accounts/new?product=p1&platform=reddit')).toEqual({ adding: true, accountId: null, productId: 'p1', role: null, platform: 'reddit' })
    expect(parseAccountsHash('#/accounts/a1?platform=reddit')).toEqual({ adding: false, accountId: 'a1', productId: null, role: null })
    expect(parseAccountsHash('#/accounts')).toEqual({ adding: false, accountId: null, productId: null, role: null })
    expect(parseAccountsHash('#/accounts/new')).toEqual({ adding: true, accountId: null, productId: null, role: null })
    expect(parseAccountsHash('#/products/p1/channels')).toEqual({ adding: false, accountId: null, productId: null, role: null })
  })

  it('names an account by #/accounts/<id>, whatever characters the id holds, and "new" stays the form (BUG-043)', () => {
    expect(accountHref('a1')).toBe('#/accounts/a1')
    expect(parseAccountsHash('#/accounts/a1')).toEqual({ adding: false, accountId: 'a1', productId: null, role: null })
    expect(accountHref('a b/c')).toBe('#/accounts/a%20b%2Fc')
    expect(parseAccountsHash(accountHref('a b/c'))).toEqual({ adding: false, accountId: 'a b/c', productId: null, role: null })
    // An id that is not valid percent-encoding is taken as written instead of throwing.
    expect(parseAccountsHash('#/accounts/100%')).toEqual({ adding: false, accountId: '100%', productId: null, role: null })
    // Only the Accounts page reads an account id; the form is never an account.
    expect(parseAccountsHash('#/products/a1')).toEqual({ adding: false, accountId: null, productId: null, role: null })
    expect(parseAccountsHash('#/accounts/new').accountId).toBeNull()
    // The page is still Accounts for the shell.
    expect(resolveRoute(accountHref('a1')).page).toBe('accounts')
  })

  it('carries the product it was opened from, alone or together with a role (BUG-063)', () => {
    expect(accountsNewHref(undefined, 'p1')).toBe('#/accounts/new?product=p1')
    expect(parseAccountsHash(accountsNewHref(undefined, 'p1'))).toEqual({ adding: true, accountId: null, productId: 'p1', role: null })
    // An id that needs escaping round-trips.
    expect(parseAccountsHash(accountsNewHref(undefined, 'a b/c&d=1'))).toMatchObject({ adding: true, productId: 'a b/c&d=1' })
    // The role and the product travel together, and the role-only link is unchanged.
    const role = { name: 'Astro & Co', voice: 'Calm, plain words' }
    expect(parseAccountsHash(accountsNewHref(role, 'p1'))).toEqual({ adding: true, accountId: null, productId: 'p1', role })
    expect(accountsNewHref(role)).toBe(`#/accounts/new?${new URLSearchParams({ name: role.name, voice: role.voice }).toString()}`)
    expect(parseAccountsHash(accountsNewHref(role))).toMatchObject({ productId: null, role })
    // No product: no query. An empty or blank product is no product, and only the form reads one.
    expect(accountsNewHref(undefined, '')).toBe('#/accounts/new')
    expect(parseAccountsHash('#/accounts/new?product=%20')).toMatchObject({ adding: true, productId: null })
    expect(parseAccountsHash('#/accounts?product=p1')).toMatchObject({ adding: false, productId: null })
    expect(parseAccountsHash('#/accounts/a1?product=p1')).toMatchObject({ adding: false, accountId: 'a1', productId: null })
  })

  it('carries a role through the address, whatever characters it holds', () => {
    const role = { name: 'Astro & Co', voice: 'Calm, "plain" words: no jargon / no ?marks=1' }
    expect(parseAccountsHash(accountsNewHref(role))).toEqual({ adding: true, accountId: null, productId: null, role })
    expect(parseAccountsHash('#/accounts/new?name=%20&voice=x')).toEqual({ adding: true, accountId: null, productId: null, role: null })
    expect(parseAccountsHash('#/accounts?name=Dev')).toEqual({ adding: false, accountId: null, productId: null, role: null })
  })
})

describe('the next step of an account', () => {
  const account = (over: Partial<Account>): Account => ({ id: 'a', platform: 'reddit', label: 'A', identity: null, partition: 'p', status: 'login_required', createdAt: '', productId: null, role: null, loginName: null, email: null, mailboxId: null, browser: 'internal', access: 'browser', signsInVia: null, kind: null, profileId: null, lastCheckedAt: null, lastCheckSignal: null, identityUrl: null, ...over })

  it('goes through address, password and sign-in, in that order', () => {
    expect(nextStep(account({}), false, true).block).toBe('email')
    expect(nextStep(account({ email: 'a@b.co' }), false, true).block).toBe('password')
    expect(nextStep(account({ email: 'a@b.co' }), true, true)).toMatchObject({ block: 'signin' })
    expect(nextStep(account({ email: 'a@b.co', status: 'captcha' }), true, true).text).toMatch(/check/)
    expect(nextStep(account({ email: 'a@b.co', status: 'ready' }), true, true)).toMatchObject({ block: null })
  })

  it('asks an account that works through an API for its key and nothing else (DEC-055)', () => {
    expect(nextStep(account({ access: 'api' }), false, true)).toMatchObject({ block: 'key', text: expect.stringMatching(/save its key/) })
    expect(nextStep(account({ access: 'api' }), true, true).text).toMatch(/does not accept/)
    expect(nextStep(account({ access: 'api', status: 'ready', identity: '@bot' }), true, true)).toMatchObject({ block: null, text: expect.stringMatching(/no browser/) })
    // An account whose platform is signed in to through its own window (X) is told to press that button, never to paste a key.
    expect(nextStep(account({ access: 'api' }), false, true, undefined, 'Sign in with X').text).toBe('Next: press “Sign in with X” (the steps are below).')
    expect(nextStep(account({ access: 'api' }), true, true, undefined, 'Sign in with X').text).toMatch(/does not accept the saved sign-in\. Press “Sign in with X” again/)
    expect(nextStep(account({ access: 'api', status: 'ready', identity: '@x' }), true, true, undefined, 'Sign in with X')).toMatchObject({ block: null })
    expect(afterCreateNote(null, false, 'sign-in with X', 'Sign in with X')).toMatch(/you press “Sign in with X” on the account's page/)
    expect(afterCreateNote(null, false, keyNameOf({ keyLabel: 'Bot token' }))).toMatch(/paste its bot token/)
    expect(afterCreateNote(null, false, keyNameOf({ keyLabel: 'Threads access token', keyName: 'Threads access token' }))).toMatch(/paste its Threads access token/)
  })

  it('does not ask for a password where the Mac keeps none', () => {
    expect(nextStep(account({ email: 'a@b.co' }), false, false).block).toBe('signin')
  })

  it('the note under "Add account" tells where the owner goes next, and from a product that is back to its channels, not into sign-in setup (BUG-063)', () => {
    expect(afterCreateNote(null)).toMatch(/^After adding it you are told what to do next: set the address and the password/)
    const fromProduct = afterCreateNote({ name: 'Natal Mystic' })
    expect(fromProduct).toContain('Channels screen of Natal Mystic')
    expect(fromProduct).toMatch(/connect a channel/i)
    // The address, the password and the sign-in are named as later work, not as the next step.
    expect(fromProduct).not.toMatch(/you are told what to do next/)
    expect(fromProduct).toMatch(/later/i)
    // A product whose name has not arrived yet is still a product.
    expect(afterCreateNote({ name: undefined })).toContain('Channels screen of this product')
  })
})

describe('an account that signs in through another account (DEC-027)', () => {
  const base = { id: 'a', platform: 'reddit', label: 'A', identity: null, partition: 'p', status: 'login_required' as const, createdAt: '', productId: null, role: null, loginName: null, email: null, mailboxId: null, browser: 'internal' as const, access: 'browser' as const, signsInVia: null, kind: null, profileId: null, lastCheckedAt: null, lastCheckSignal: null, identityUrl: null }
  const account = (over: Partial<Account>): Account => ({ ...base, ...over })
  const threads = (over: Partial<Account> = {}): Account => account({ id: 't', platform: 'threads', label: 'Brand on Threads', signsInVia: 'i', ...over })
  const instagram = (over: Partial<Account> = {}): Account => account({ id: 'i', platform: 'instagram', label: 'Brand on Instagram', email: 'brand@example.com', loginName: 'brand', ...over })

  describe('nextStep', () => {
    it('asks for the account to sign in through first, and never for an address or a password', () => {
      const step = nextStep(threads({ access: 'browser', signsInVia: null }), false, true, { account: null, label: 'Instagram', hasPassword: false })
      expect(step.block).toBe('via')
      expect(step.text).toMatch(/choose the Instagram account/)
      expect(step.text).not.toMatch(/e-mail address|save its password/)
    })

    it('then goes straight to the sign-in, whatever the account itself holds', () => {
      const through = { account: instagram(), label: 'Instagram', hasPassword: true }
      const step = nextStep(threads(), false, true, through)
      expect(step.block).toBe('signin')
      expect(step.text).toMatch(/step 4/)
      expect(step.text).toMatch(/Brand on Instagram/)
    })

    it('says what the account it signs in through is missing, because it signs in through it', () => {
      const noPassword = nextStep(threads(), false, true, { account: instagram(), label: 'Instagram', hasPassword: false })
      expect(noPassword.block).toBe('via')
      expect(noPassword.text).toMatch(/Brand on Instagram needs its login/)
      expect(noPassword.text).toMatch(/saved password/)
      expect(noPassword.text).toMatch(/Brand on Threads signs in through it/)
      const noLogin = nextStep(threads(), false, true, { account: instagram({ email: null, loginName: null }), label: 'Instagram', hasPassword: true })
      expect(noLogin.text).toMatch(/needs its login/)
    })

    it('asks to solve a check, and is done once signed in', () => {
      const through = { account: instagram(), label: 'Instagram', hasPassword: true }
      expect(nextStep(threads({ status: 'captcha' }), false, true, through).text).toMatch(/solve the check/)
      expect(nextStep(threads({ status: 'ready' }), false, true, through)).toMatchObject({ block: null })
    })

    it('leaves every other account exactly as it was', () => {
      expect(nextStep(account({}), false, true).block).toBe('email')
      expect(nextStep(account({ email: 'a@b.co' }), false, true).block).toBe('password')
      expect(nextStep(account({ email: 'a@b.co' }), true, true).text).toMatch(/step 5/)
    })

    it('has a note after "Add account" that promises no address and no password', () => {
      expect(afterCreateNote(null, true)).toMatch(/sign in through the account you chose/)
      expect(afterCreateNote(null, true)).not.toMatch(/set the address/)
      expect(afterCreateNote({ name: 'Natal Mystic' }, true)).toContain('Channels screen of Natal Mystic')
      expect(afterCreateNote(null, false)).toBe(afterCreateNote(null))
    })
  })

  describe('which accounts it may sign in through', () => {
    const accounts = [
      instagram({ id: 'i1', label: 'Brand', profileId: 'p1' }),
      instagram({ id: 'i2', label: 'Founder', profileId: 'p2' }),
      instagram({ id: 'i3', label: 'Loose', profileId: null }),
      account({ id: 'r1', platform: 'reddit', label: 'Not Instagram', profileId: 'p1' })
    ]

    it('lists only the accounts of that platform', () => {
      expect(eligibleVia(accounts, 'instagram', null).map((a) => a.id)).toEqual(['i1', 'i2', 'i3'])
    })

    it('leaves out accounts of another profile than the login\'s own, and keeps those without a profile', () => {
      expect(eligibleVia(accounts, 'instagram', 'p1').map((a) => a.id)).toEqual(['i1', 'i3'])
      expect(eligibleVia(accounts, 'instagram', 'p3').map((a) => a.id)).toEqual(['i3'])
    })

    it('says the state of an account beside its name', () => {
      expect(viaOption(instagram({ status: 'ready' }))).toBe('Brand on Instagram · Signed in')
    })

    it('preselects the only candidate, keeps a choice that is still possible, and never guesses between several', () => {
      const one = [instagram({ id: 'i1' })]
      const two = [instagram({ id: 'i1' }), instagram({ id: 'i2' })]
      expect(chosenVia(one, '')).toBe('i1')
      expect(chosenVia(two, '')).toBe('')
      expect(chosenVia(two, 'i2')).toBe('i2')
      expect(chosenVia(two, 'gone')).toBe('')
      expect(chosenVia([], 'i1')).toBe('')
    })

    it('says why the account cannot be added yet', () => {
      expect(viaBlocker('Threads', 'Instagram', [], '')).toBe('Threads signs in with an Instagram account. Add the Instagram account first.')
      expect(viaBlocker('Pinterest', 'Facebook', [], '')).toBe('Pinterest signs in with a Facebook account. Add the Facebook account first.')
      expect(viaBlocker('Threads', 'Instagram', [instagram(), instagram({ id: 'i2' })], '')).toBe('Choose the Instagram account Threads signs in through.')
      expect(viaBlocker('Threads', 'Instagram', [instagram()], 'i')).toBeNull()
    })

    it('says how a list line reaches such an account, never "no e-mail address yet"', () => {
      expect(contactLine(account({ email: 'a@b.co' }), false)).toBe('a@b.co')
      expect(contactLine(account({}), false)).toBe('no e-mail address yet')
      expect(contactLine(threads(), true)).toBe('signs in through another account')
      expect(contactLine(threads({ access: 'browser', signsInVia: null }), true)).toBe('no account to sign in through yet')
    })

    it('isolates Meta Developer URLs from brand Instagram/Threads browsers and picks the business profile Instagram for Threads API setup', () => {
      const personalFb = account({ id: 'fb-p', platform: 'facebook', label: 'Boris FB', access: 'browser', status: 'ready', profileId: 'personal' })
      const personalIg = instagram({ id: 'ig-p', label: 'Boris IG', access: 'browser', status: 'ready', profileId: 'personal' })
      const bizFb = account({ id: 'fb-b', platform: 'facebook', label: 'Brand FB Page', access: 'api', status: 'ready', profileId: 'biz' })
      const bizIg = instagram({ id: 'ig-b', label: 'Brand IG', access: 'api', status: 'ready', profileId: 'biz' })
      const bizTh = threads({ id: 'th-b', label: 'Brand Threads', access: 'api', signsInVia: null, profileId: 'biz' })
      const all = [personalFb, personalIg, bizFb, bizIg, bizTh]

      expect(isMetaDeveloperUrl('https://developers.facebook.com/apps/')).toBe(true)
      expect(isMetaDeveloperUrl('https://www.facebook.com/pages/creation/')).toBe(true)
      expect(isMetaDeveloperUrl('https://www.instagram.com/accounts/edit/')).toBe(false)
      expect(isMetaDeveloperUrl('https://www.threads.com/settings/account')).toBe(false)

      // Instagram API: developer links go to personal Facebook, Instagram links NEVER go to personal Instagram.
      const igDevs = developerBrowserCandidates(bizIg, all)
      expect(igDevs[0]?.id).toBe('fb-p')
      expect(platformBrowserCandidates(bizIg, all)).toEqual([])
      expect(setupBrowserForUrl(bizIg, 'https://developers.facebook.com/apps/', igDevs[0]!, null).id).toBe('fb-p')
      expect(setupBrowserForUrl(bizIg, 'https://www.instagram.com/accounts/edit/', igDevs[0]!, null).id).toBe('ig-b')

      // Threads API: Threads links prioritize same-profile Business Instagram (even when access==='api'!), developer links use personal Facebook.
      const thDevs = developerBrowserCandidates(bizTh, all)
      const thPlats = platformBrowserCandidates(bizTh, all)
      expect(thDevs[0]?.id).toBe('fb-p')
      expect(thPlats.map((a) => a.id)).toEqual(['ig-b', 'ig-p'])
      expect(setupBrowserForUrl(bizTh, 'https://developers.facebook.com/apps/', thDevs[0]!, thPlats[0]!).id).toBe('fb-p')
      expect(setupBrowserForUrl(bizTh, 'https://www.threads.com/settings/account', thDevs[0]!, thPlats[0]!).id).toBe('ig-b')
    })

    it('keeps Facebook Page Studio and API setup inside the right product instead of hijacking another product’s Facebook login', () => {
      const natalPersonalFb = account({
        id: 'fb-natal-personal',
        productId: 'natal',
        profileId: 'prof-natal-boris',
        platform: 'facebook',
        label: 'Boris Velnarov - Facebook',
        kind: 'profile',
        access: 'browser',
        status: 'ready'
      })
      const natalPageFb = account({
        id: 'fb-natal-page',
        productId: 'natal',
        profileId: 'prof-natal-biz',
        platform: 'facebook',
        label: 'Natal Mystic · Facebook',
        access: 'api',
        status: 'ready'
      })
      const vivaaPersonalFb = account({
        id: 'fb-vivaa-personal',
        productId: 'vivaa',
        profileId: 'prof-vivaa-founder',
        platform: 'facebook',
        label: 'Personal Boris',
        access: 'api',
        status: 'ready'
      })
      const vivaaBrowserPage = account({
        id: 'fb-vivaa-browser',
        productId: 'vivaa',
        profileId: 'prof-vivaa-other',
        platform: 'facebook',
        label: 'Vivaa Founder Browser',
        kind: 'page',
        access: 'browser',
        status: 'ready'
      })
      const all = [natalPersonalFb, natalPageFb, vivaaPersonalFb]

      // Vivaa's Personal Boris (API with its own Chrome browser) MUST pick itself first — NEVER Natal Mystic's Boris Velnarov!
      const vivaaManagers = pageManagerCandidates(vivaaPersonalFb, all)
      expect(vivaaManagers[0]?.id).toBe('fb-vivaa-personal')
      expect(vivaaManagers.map((a) => a.id)).toEqual(['fb-vivaa-personal', 'fb-natal-personal', 'fb-natal-page'])

      // For API setup links on Vivaa's Personal Boris, do NOT silently default to Natal Mystic's Facebook browser.
      const vivaaDev = developerBrowserCandidates(vivaaPersonalFb, all)
      expect(defaultDeveloperBrowserId(vivaaPersonalFb, vivaaDev)).toBe('')

      // Natal Mystic's Business Page (API) HAS a ready same-product personal browser login -> picks Boris Velnarov first, then itself.
      const natalManagers = pageManagerCandidates(natalPageFb, all)
      expect(natalManagers[0]?.id).toBe('fb-natal-personal')
      expect(natalManagers[1]?.id).toBe('fb-natal-page')
      expect(defaultDeveloperBrowserId(natalPageFb, developerBrowserCandidates(natalPageFb, all))).toBe('fb-natal-personal')

      // A Facebook browser account ALWAYS picks itself first even when other browser logins exist.
      const browserManagers = pageManagerCandidates(vivaaBrowserPage, [...all, vivaaBrowserPage])
      expect(browserManagers[0]?.id).toBe('fb-vivaa-browser')
    })
  })
})

describe('the name of an account', () => {
  it('is spaces folded and trimmed, as the core keeps it', () => {
    expect(normalizeName('  Brand   on  Reddit ')).toBe('Brand on Reddit')
  })

  it('cannot be saved empty, unchanged or too long', () => {
    expect(renameProblem('Brand', '   ')).toBe('empty')
    expect(renameProblem('Brand', '')).toBe('empty')
    expect(renameProblem('Brand', 'Brand')).toBe('unchanged')
    expect(renameProblem('Brand', '  Brand ')).toBe('unchanged')
    expect(renameProblem('Brand', 'B'.repeat(ACCOUNT_NAME_LIMIT + 1))).toBe('too_long')
  })

  it('can be saved when it is a new name, up to the limit', () => {
    expect(renameProblem('Brand', 'Brand on Reddit')).toBeNull()
    expect(renameProblem('Brand', 'brand')).toBeNull()
    expect(renameProblem('Brand', 'B'.repeat(ACCOUNT_NAME_LIMIT))).toBeNull()
    expect(ACCOUNT_NAME_LIMIT).toBe(80)
  })
})

describe('platformMismatch: an account whose name says one platform while it is on another', () => {
  const platforms = [
    { platform: 'reddit', label: 'Reddit' },
    { platform: 'facebook', label: 'Facebook' },
    { platform: 'x', label: 'X' },
    { platform: 'web', label: 'Website' }
  ]

  it('says so when the name mentions another platform (the account the owner added as "Facebook" was on Reddit)', () => {
    const text = platformMismatch('Natal Mystic @ Facebook', 'reddit', platforms)
    expect(text).toContain('mentions Facebook')
    expect(text).toContain('on Reddit')
    expect(text).toContain('add it again')
  })

  it('is quiet when the name matches the platform, mentions none, or mentions both', () => {
    expect(platformMismatch('Natal Mystic @ Facebook', 'facebook', platforms)).toBeNull()
    expect(platformMismatch('Brand account', 'reddit', platforms)).toBeNull()
    expect(platformMismatch('Reddit and Facebook voice', 'reddit', platforms)).toBeNull()
  })

  it('matches whole words in any case and ignores platforms with one- or two-letter names', () => {
    expect(platformMismatch('natal mystic facebook', 'reddit', platforms)).not.toBeNull()
    expect(platformMismatch('Facebooking account', 'reddit', platforms)).toBeNull()
    expect(platformMismatch('Natal Mystic X', 'reddit', platforms)).toBeNull()
    expect(platformMismatch('Natal Mystic @ Facebook', 'unknown', platforms)).toContain('on unknown')
  })
})

describe('status row words (BUG-003)', () => {
  // The top bar names its state in the accessibility tree with these strings, and a UI test tool reads them from there.
  it('names the AI engine as one statement, with or without an engine', () => {
    expect(engineGroupName({ label: 'Codex' })).toBe('AI engine: Codex')
    expect(engineGroupName(undefined)).toBe('AI engine: None selected')
  })

  it('names the accounts as one statement, with the login name after the account name', () => {
    expect(accountsGroupName(undefined)).toBe('Accounts: None connected')
    expect(accountsGroupName([])).toBe('Accounts: None connected')
    expect(accountsGroupName([{ label: 'Brand', identity: 'brand_user' }, { label: 'Second', identity: null }])).toBe(
      'Accounts: Brand · brand_user, Second'
    )
    expect(accountText({ label: 'Brand' })).toBe('Brand')
  })

  it('Top bar (BUG-023): one badge sums up the accounts, its tooltip lists every one, and none keeps "None connected"', () => {
    const acc = (label: string, status: 'ready' | 'login_required' | 'captcha' | 'suspended', identity: string | null = null) => ({ label, identity, status })
    expect(accountsSummary([])).toBeNull()
    expect(accountsSummary([acc('A', 'ready'), acc('B', 'ready'), acc('C', 'ready')])).toMatchObject({ text: '3 ready', tone: 'good' })
    expect(accountsSummary([acc('A', 'ready'), acc('B', 'login_required'), acc('C', 'ready')])).toMatchObject({ text: '3 · 1 needs sign-in', tone: 'warn' })
    expect(accountsSummary([acc('A', 'login_required'), acc('B', 'login_required')])).toMatchObject({ text: '2 · 2 need sign-in', tone: 'warn' })
    expect(accountsSummary([acc('A', 'captcha'), acc('B', 'ready')])).toMatchObject({ text: '2 · 1 needs you', tone: 'warn' })
    expect(accountsSummary([acc('A', 'suspended')])).toMatchObject({ text: '1 · 1 needs you', tone: 'bad' })
    expect(accountsSummary([acc('Brand', 'ready', 'brand_user'), acc('Second', 'login_required')])?.title).toBe('Brand · brand_user: Signed in\nSecond: Sign-in needed')
  })

  it('reads the automation state as one sentence, and shows an ellipsis until the state has arrived', () => {
    expect(automationText({ paused: false })).toBe('Automation running')
    expect(automationText({ paused: true })).toBe('Automation paused')
    expect(automationText(null)).toBe('Automation …')
    expect(automationText(undefined)).toBe('Automation …')
  })

  it('localizes top-bar engine, accounts, and automation labels into Russian', () => {
    const acc = (label: string, status: 'ready' | 'login_required' | 'captcha' | 'suspended', identity: string | null = null) => ({ label, identity, status })
    expect(engineGroupName(undefined, 'ru')).toBe('ИИ-движок: Не выбран')
    expect(engineGroupName({ label: 'Claude Code' }, 'ru')).toBe('ИИ-движок: Claude Code')
    expect(accountsGroupName([], 'ru')).toBe('Аккаунты: Не подключены')
    expect(automationText({ paused: false }, 'ru')).toBe('Автоматизация работает')
    expect(automationText({ paused: true }, 'ru')).toBe('Автоматизация на паузе')
    expect(accountsSummary([acc('A', 'ready')], 'ru')).toMatchObject({ text: '1 готов', tone: 'good' })
    expect(accountsSummary([acc('A', 'ready'), acc('B', 'ready'), acc('C', 'ready')], 'ru')).toMatchObject({ text: '3 готовы', tone: 'good' })
    expect(accountsSummary([acc('A', 'ready'), acc('B', 'login_required')], 'ru')).toMatchObject({
      text: '2 · 1 (требуется вход)',
      tone: 'warn',
      title: 'A: Вход выполнен\nB: Требуется вход'
    })
  })

  it('starts an empty Accounts screen on New profile and keeps New profile reachable from New account', () => {
    expect(resolveAccountsSurface({ loading: false, routeAdding: false, empty: true, makingProfile: false, section: 'accounts' })).toEqual({
      surface: 'empty-new-profile',
      newProfileDisabled: true,
      addAccountDisabled: false,
      showSectionSwitch: false
    })
    // Even on `#/accounts/new` (explicit Add account), New profile remains clickable so the owner can create a profile first.
    expect(resolveAccountsSurface({ loading: false, routeAdding: true, empty: true, makingProfile: false, section: 'accounts' })).toEqual({
      surface: 'new-account',
      newProfileDisabled: false,
      addAccountDisabled: true,
      showSectionSwitch: false
    })
    // Once a profile or account exists, both header actions work normally.
    expect(resolveAccountsSurface({ loading: false, routeAdding: false, empty: false, makingProfile: false, section: 'accounts' })).toEqual({
      surface: 'split',
      newProfileDisabled: false,
      addAccountDisabled: false,
      showSectionSwitch: true
    })
    expect(resolveAccountsSurface({ loading: false, routeAdding: false, empty: false, makingProfile: true, section: 'accounts' })).toEqual({
      surface: 'split',
      newProfileDisabled: true,
      addAccountDisabled: false,
      showSectionSwitch: true
    })
  })
})
