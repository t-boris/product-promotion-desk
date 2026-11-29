// Assisted sign-in (REQ-012, DEC-014): the saved password is filled into the sign-in form of the account's own browser, once.
//
// What stops it: no saved password, a page outside the platform, a CAPTCHA, a form that did not accept the values, a site
// that did not confirm the sign-in. Then control goes to the owner (the existing hand-off). An automatic attempt (an account
// found signed out) is made at most once an hour per account, so a wrong password cannot lock the account.

import { ApiError } from '../../shared/api'
import type { Account, SignInResult } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type SignInStatus } from '../ports'
import type { AccountsService } from './accounts'
import { browserError } from './errors'
import type { ChannelsStore } from './store'
import type { VaultService } from './vault'

const AUTOMATIC_INTERVAL_MS = 60 * 60 * 1000
/** A form may ask for the name first and the password on the next step: at most this many passes. */
const MAX_STEPS = 3

const STOPPED: Record<Exclude<SignInStatus, 'submitted' | 'next_step'>, string> = {
  no_form: 'The sign-in form was not found or did not accept the values. Sign in in the account browser.',
  captcha: 'The site shows a CAPTCHA. Solve it in the account browser and sign in there.',
  wrong_host: 'The page is not a page of this platform, so nothing was filled in. Open the account browser and sign in there.'
}

export interface SignInOptions {
  openBrowser?: boolean
  url?: string
  fresh?: boolean
}

const sameIdentity = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const clean = (s: string | null | undefined): string => (s ?? '').trim().replace(/^@/, '').toLowerCase()
  const ca = clean(a)
  const cb = clean(b)
  return ca !== '' && cb !== '' && ca === cb
}

export class SignInService {
  private readonly running = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly accounts: AccountsService,
    private readonly vault: VaultService,
    private readonly store: ChannelsStore
  ) {}

  /** "Sign in with saved password" / "Open & sign in": always the owner's own action, so it is not held back by the hourly limit. */
  async signIn(accountId: unknown, options: SignInOptions = {}): Promise<SignInResult> {
    const account = this.accounts.account(accountId)
    if (account.signsInVia) throw new ApiError('signs_in_through_another', `${account.label} has no password of its own: it signs in through ${this.accounts.account(account.signsInVia).label}. Let the AI sign in, or sign in yourself in its browser.`)
    return this.run(account, options)
  }

  /**
   * An account was found signed out: try the saved password, but only if the hour is up and nobody is using the browser. With no saved
   * password (a lookup in the vault file) nothing here asks the keychain; a keychain that already refused the app is not asked again.
   */
  async maybeAutomatic(account: Account): Promise<void> {
    if (account.access === 'api' || account.signsInVia || !account.loginName || !this.vault.has(account) || this.core.secrets.blocked() !== null) return
    const last = this.store.lastLoginAttempt(account.id)
    if (last !== null && this.core.clock.now().getTime() - Date.parse(last) < AUTOMATIC_INTERVAL_MS) return
    try {
      const result = await this.run(account)
      this.core.log.info('accounts', `Automatic sign-in of ${account.label}: ${result.outcome === 'signed_in' ? 'signed in' : result.detail}`)
    } catch (error) {
      // Not an error for the owner: the account stays "sign-in needed" and appears on the attention list as before.
      if (!(error instanceof ApiError && error.code === 'user_window_open')) this.core.log.warn('accounts', `Automatic sign-in of ${account.label} did not run: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  private async openWindow(account: Account, url: string): Promise<void> {
    await this.accounts.openBrowser({ accountId: account.id, url })
  }

  private async run(account: Account, options: SignInOptions = {}): Promise<SignInResult> {
    const username = account.loginName
    const password = await this.vault.password(account)
    if (!username || password === null) throw new ApiError('no_password', `No password is saved for ${account.label}. Save one first.`)
    if (this.running.has(account.id)) throw new ApiError('sign_in_running', `${account.label} is being signed in already.`)
    const target = this.accounts.signInTarget(account)

    this.running.add(account.id)
    // Counted before the attempt: a crash in the middle must not allow an immediate second try.
    this.store.markLoginAttempt(account.id, this.core.clock.now().toISOString())
    try {
      if (options.fresh) {
        await this.accounts.resetBrowserSession(account.id)
      }
      let stopped = await this.fill(account, { username, password, hosts: target.hosts }, target.url)
      if (stopped === STOPPED.no_form && options.openBrowser && !options.fresh) {
        // No login form on the login page usually means the partition is already signed in.
        // Check who is signed in; if a different account is stuck in this partition, wipe and sign in fresh.
        const currentBrowser = await this.accounts.checkBrowserLogin(account.id).catch(() => null)
        if (currentBrowser?.loggedIn) {
          const wrongPerson = Boolean(account.identity && currentBrowser.identity && !sameIdentity(account.identity, currentBrowser.identity))
          if (wrongPerson) {
            this.core.log.info('accounts', `Browser of ${account.label} was signed in as ${currentBrowser.identity} instead of ${account.identity}; resetting its session to sign in fresh.`)
            await this.accounts.resetBrowserSession(account.id)
            stopped = await this.fill(account, { username, password, hosts: target.hosts }, target.url)
          } else {
            const refreshed = account.access === 'api' ? this.accounts.account(account.id) : await this.accounts.checkLogin(account.id, { signInAgain: false })
            await this.openWindow(refreshed, this.accounts.postSignInUrl(refreshed, options.url))
            return { account: refreshed, outcome: 'signed_in', detail: currentBrowser.detail }
          }
        }
      }
      if (stopped) {
        if (options.openBrowser) await this.openWindow(account, target.url)
        return this.needsYou(account, stopped)
      }
      await this.core.sleep(4000)
    } catch (error) {
      if (error instanceof ApiError) throw error
      if (error instanceof TakeoverError) throw new ApiError('user_window_open', 'You took control of this account\'s browser. Give control back first, then sign in with the saved password.')
      const failure = browserError(error, { code: 'sign_in_failed', message: (reason) => `Could not sign in: ${reason}` })
      this.core.log.warn('accounts', `Sign-in of ${account.label} failed: ${failure.message}`)
      throw failure
    } finally {
      this.running.delete(account.id)
    }

    // For API accounts, verify the web browser session without altering the API connection's status or identity.
    if (account.access === 'api') {
      const browser = await this.accounts.checkBrowserLogin(account.id)
      const current = this.accounts.account(account.id)
      if (browser.loggedIn) {
        this.core.log.info('accounts', `${account.label} was signed in in its browser with the saved password.`)
        if (options.openBrowser) await this.openWindow(current, this.accounts.postSignInUrl(current, options.url))
        return { account: current, outcome: 'signed_in', detail: browser.detail }
      }
      if (options.openBrowser) await this.openWindow(current, target.url)
      const why = browser.captcha
        ? 'The site asks for a CAPTCHA. Solve it in the account browser.'
        : 'The site did not confirm the browser sign-in: the password may be wrong, or it wants a code or another check. Open the account browser to finish.'
      return { account: current, outcome: 'needs_you', detail: why }
    }

    // The site's own answer decides: the connector's login check, not the fact that a form was submitted.
    const checked = await this.accounts.checkLogin(account.id)
    if (checked.status === 'ready') {
      this.core.log.info('accounts', `${account.label} was signed in with the saved password.`)
      if (options.openBrowser) await this.openWindow(checked, this.accounts.postSignInUrl(checked, options.url))
      return { account: checked, outcome: 'signed_in', detail: checked.identity ? `Signed in as ${checked.identity}.` : 'Signed in.' }
    }
    if (options.openBrowser) await this.openWindow(checked, target.url)
    const why = checked.status === 'captcha' ? 'The site asks for a CAPTCHA. Solve it in the account browser.' : 'The site did not confirm the sign-in: the password may be wrong, or it wants a code or another check. Open the account browser to finish.'
    return { account: checked, outcome: 'needs_you', detail: why }
  }

  /** Runs the form step(s) on the account's own page; returns the reason it stopped, or null when the form was submitted. */
  private async fill(account: Account, form: { username: string; password: string; hosts: string[] }, url: string): Promise<string | null> {
    return this.core.browser.session(account).withAgentControl('sign-in', async (page) => {
      await page.goto(url)
      for (let step = 0; step < MAX_STEPS; step++) {
        const { status } = await page.signIn(form)
        if (status === 'submitted') return null
        if (status === 'next_step') {
          await this.core.sleep(2500)
          continue
        }
        return STOPPED[status]
      }
      return STOPPED.no_form
    })
  }

  private needsYou(account: Account, detail: string): SignInResult {
    this.core.log.info('accounts', `Sign-in of ${account.label} stopped: ${detail}`)
    return { account: this.accounts.account(account.id), outcome: 'needs_you', detail }
  }
}
