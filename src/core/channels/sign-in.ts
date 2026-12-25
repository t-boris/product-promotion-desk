// Assisted sign-in (REQ-012, DEC-014): the saved password is filled into the sign-in form of the account's own browser, once.
//
// What stops it: no saved password, a page outside the platform, a CAPTCHA, a form that did not accept the values, a site
// that did not confirm the sign-in. Then control goes to the owner (the existing hand-off). An automatic attempt (an account
// found signed out) is made at most once an hour per account, so a wrong password cannot lock the account.

import { ApiError } from '../../shared/api'
import type { Account, BrowserLoginCheck, SignInResult } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type BrowserPage, type SignInStatus } from '../ports'
import type { AccountsService } from './accounts'
import { browserError } from './errors'
import { hostMatches } from './presets'
import type { ChannelsStore } from './store'
import type { VaultService } from './vault'

const AUTOMATIC_INTERVAL_MS = 60 * 60 * 1000
/** A form may ask for the name first and the password on the next step: at most this many passes. */
const MAX_STEPS = 3
/** After submitting the sign-in form, poll briefly so we capture redirects (2FA/challenge) or inline error alerts before any login check navigates away. */
const POST_SUBMIT_POLLS = 10
const POST_SUBMIT_POLL_MS = 500

const STOPPED: Record<Exclude<SignInStatus, 'submitted' | 'next_step'>, string> = {
  no_form: 'The sign-in form was not found or did not accept the values. Sign in in the account browser.',
  captcha: 'The site shows a CAPTCHA. Solve it in the account browser and sign in there.',
  wrong_host: 'The page is not a page of this platform, so nothing was filled in. Open the account browser and sign in there.'
}

export interface SignInOptions {
  openBrowser?: boolean
  url?: string
  fresh?: boolean
  /**
   * The account check before a mission (DEC-105): the owner's window is opened only when the sign-in needs the owner (a code, a check, a form the
   * application could not fill), at the page where it stopped; a sign-in that worked opens nothing.
   */
  handOff?: boolean
}

interface SignInFeedback {
  alerts?: string[]
  hasCodeInput?: boolean
}

interface FillOutcome {
  stopped: string | null
  afterUrl: string
  alerts: string[]
  hasCodeInput: boolean
}

/** What is typed into the sign-in form, and the site it may be typed on. */
interface SavedLogin {
  username: string
  password: string
  hosts: string[]
}

/** How the work with the form ended: with an answer for the owner already, or with a submitted form whose result the site still has to confirm. */
type FormAttempt = { ended: SignInResult } | { submitted: FillOutcome }

/**
 * Read-only probe run immediately after submitting a sign-in form, before checkLogin navigates away:
 * reads visible error/alert text and detects whether a 2FA / verification code field appeared. Never reads `.value`.
 */
export function signInFeedbackScript(): string {
  return `(() => {
  /* sign-in-feedback */
  const all = (selector, root) => {
    const found = [...root.querySelectorAll(selector)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...all(selector, el.shadowRoot));
    return found;
  };
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    }
    return true;
  };
  const clean = (t) => String(t || '').replace(/\\s+/g, ' ').trim();
  const seen = new Set();
  const alerts = [];
  const push = (t) => {
    if (alerts.length >= 4 || t.length < 6 || t.length > 220 || seen.has(t)) return;
    seen.add(t);
    alerts.push(t);
  };
  for (const el of all('[role=alert],[aria-live=assertive],[aria-live=polite],[data-error],[class*=error i],[id*=error i]', document)) {
    if (!shown(el)) continue;
    push(clean(el.innerText));
  }
  if (alerts.length === 0) {
    const errRe = /incorrect|wrong password|problem logging|couldn.?t find|doesn.?t belong|try again|security code|verification code|two-factor|confirm it.?s you|unusual login|suspicious|suspended|locked|temporarily blocked/i;
    for (const el of all('form p, form span, form div, main p, main span', document)) {
      if (alerts.length >= 2) break;
      if (el.children.length > 2 || !shown(el)) continue;
      const t = clean(el.innerText);
      if (errRe.test(t)) push(t);
    }
  }
  const hasCodeInput = all('input', document).some((i) => {
    if (!shown(i) || i.type === 'password' || i.type === 'hidden') return false;
    const hint = (i.autocomplete || '') + ' ' + (i.name || '') + ' ' + (i.id || '') + ' ' + (i.getAttribute('aria-label') || '') + ' ' + (i.getAttribute('placeholder') || '');
    return /one-time-code|otp|verification|security.?code|2fa|totp|confirmation.?code/i.test(hint);
  });
  return { alerts, hasCodeInput };
})()`
}

const sameIdentity = (a: string | null | undefined, b: string | null | undefined): boolean => {
  const clean = (s: string | null | undefined): string => (s ?? '').trim().replace(/^@/, '').toLowerCase()
  const ca = clean(a)
  const cb = clean(b)
  return ca !== '' && cb !== '' && ca === cb
}

/** Both names are known and they are different people. */
const isWrongPerson = (account: Account, browser: BrowserLoginCheck): boolean => Boolean(account.identity && browser.identity && !sameIdentity(account.identity, browser.identity))

/** The owner's window is opened when the sign-in stops at something only the owner can do. */
const opensWhenStopped = (options: SignInOptions): boolean => Boolean(options.openBrowser || options.handOff)

const samePagePath = (a: string, b: string): boolean => {
  try {
    const ua = new URL(a)
    const ub = new URL(b)
    return ua.origin === ub.origin && ua.pathname.replace(/\/+$/, '') === ub.pathname.replace(/\/+$/, '')
  } catch {
    return a === b
  }
}

const isSafeHandoffUrl = (url: string, loginUrl: string, hosts: string[]): boolean => {
  if (!url || samePagePath(url, loginUrl)) return false
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && hostMatches(parsed.hostname.replace(/^www\./, ''), hosts)
  } catch {
    return false
  }
}

const sanitizeAlerts = (raw: string[] | undefined, password: string): string[] => {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    .map((entry) => (password ? entry.replaceAll(password, '[hidden]') : entry).trim().slice(0, 220))
}

const failureDetail = (captcha: boolean, fill: FillOutcome): string => {
  if (captcha) return 'The site asks for a CAPTCHA. Solve it in the account browser.'
  if (fill.alerts.length > 0) return `The site did not confirm the sign-in — it said: “${fill.alerts[0]}” Open the account browser to finish.`
  if (fill.hasCodeInput || /challenge|two_factor|checkpoint|verify|otp/i.test(fill.afterUrl)) {
    return 'The site did not confirm the sign-in yet because it asks for a verification or 2FA code. Complete it in the opened browser window (you can use “Check verification code” under E-mail).'
  }
  return 'The site did not confirm the sign-in: the password may be wrong, or it wants a code or manual sign-in in the opened browser window (use Copy on E-mail and Password).'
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
    if (this.automaticRefusal(account) !== null) return
    try {
      const result = await this.run(account)
      this.core.log.info('accounts', `Automatic sign-in of ${account.label}: ${result.outcome === 'signed_in' ? 'signed in' : result.detail}`)
    } catch (error) {
      // Not an error for the owner: the account stays "sign-in needed" and appears on the attention list as before.
      if (!(error instanceof ApiError && error.code === 'user_window_open')) this.core.log.warn('accounts', `Automatic sign-in of ${account.label} did not run: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /**
   * Why the saved password is not tried on the application's own initiative now, in words that end a sentence; null when it may be. The same rule for the
   * automatic sign-in of an account found signed out and for the account check before a mission (DEC-105): at most once an hour per account.
   */
  automaticRefusal(account: Account): string | null {
    if (account.access === 'api') return `${account.label} is connected through its key, and its browser is signed in by you`
    if (account.signsInVia) return `${account.label} has no password of its own: it signs in through another account`
    if (!account.loginName || !this.vault.has(account)) return `no password is saved for ${account.label}`
    if (this.core.secrets.blocked() !== null) return 'the keychain refused the application'
    const last = this.store.lastLoginAttempt(account.id)
    if (last !== null && this.core.clock.now().getTime() - Date.parse(last) < AUTOMATIC_INTERVAL_MS) return 'it was tried less than an hour ago, and it is tried at most once an hour'
    return null
  }

  /** Why the account check may not sign the account in now (DEC-105): the rule of the automatic sign-in, and no sign-in of the account under way. */
  checkRefusal(account: Account): string | null {
    return this.automaticRefusal(account) ?? (this.running.has(account.id) ? `${account.label} is being signed in already` : null)
  }

  /**
   * The saved password, typed by the application for the account check before a mission (DEC-105), under the rule of the automatic sign-in. A code or a
   * check the site asks for goes to the owner's window. Never throws: how it went is in `detail`, in words for the owner.
   */
  async forCheck(account: Account): Promise<{ signedIn: boolean; detail: string }> {
    const refused = this.checkRefusal(account)
    if (refused) return { signedIn: false, detail: `The saved password was not tried: ${refused}.` }
    try {
      const result = await this.run(account, { handOff: true })
      this.core.log.info('accounts', `Sign-in of ${account.label} for the account check: ${result.outcome === 'signed_in' ? 'signed in' : result.detail}`)
      return { signedIn: result.outcome === 'signed_in', detail: result.outcome === 'signed_in' ? '' : result.detail }
    } catch (error) {
      return { signedIn: false, detail: error instanceof Error ? error.message : String(error) }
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
    let attempt: FormAttempt
    try {
      attempt = await this.attemptForm(account, { username, password, hosts: target.hosts }, target.url, options)
    } catch (error) {
      throw this.attemptFailure(account, error)
    } finally {
      this.running.delete(account.id)
    }
    if ('ended' in attempt) return attempt.ended

    const outcome = attempt.submitted
    const handoffUrl = isSafeHandoffUrl(outcome.afterUrl, target.url, target.hosts) ? outcome.afterUrl : target.url
    return account.access === 'api' ? this.confirmInBrowser(account, outcome, handoffUrl, options) : this.confirmLogin(account, outcome, handoffUrl, options)
  }

  /** Fills the form in, and once more from a clean session when another person turns out to be signed in to this browser. */
  private async attemptForm(account: Account, login: SavedLogin, url: string, options: SignInOptions): Promise<FormAttempt> {
    if (options.fresh) await this.accounts.resetBrowserSession(account.id)
    let outcome = await this.fill(account, login, url)
    if (outcome.stopped === STOPPED.no_form && options.openBrowser && !options.fresh) {
      // No login form on the login page usually means the partition is already signed in.
      // Check who is signed in; if a different account is stuck in this partition, wipe and sign in fresh.
      const browser = await this.accounts.checkBrowserLogin(account.id).catch(() => null)
      if (browser?.loggedIn) {
        if (!isWrongPerson(account, browser)) return { ended: await this.alreadySignedIn(account, browser, options) }
        this.core.log.info('accounts', `Browser of ${account.label} was signed in as ${browser.identity} instead of ${account.identity}; resetting its session to sign in fresh.`)
        await this.accounts.resetBrowserSession(account.id)
        outcome = await this.fill(account, login, url)
      }
    }
    if (!outcome.stopped) return { submitted: outcome }
    if (opensWhenStopped(options)) await this.openWindow(account, url)
    return { ended: this.needsYou(account, outcome.stopped) }
  }

  private async alreadySignedIn(account: Account, browser: BrowserLoginCheck, options: SignInOptions): Promise<SignInResult> {
    const refreshed = account.access === 'api' ? this.accounts.account(account.id) : await this.accounts.checkLogin(account.id, { signInAgain: false })
    await this.openWindow(refreshed, this.accounts.postSignInUrl(refreshed, options.url))
    return { account: refreshed, outcome: 'signed_in', detail: browser.detail }
  }

  /** What the owner is told when the attempt broke off; a failure nobody expected is also said in the log. */
  private attemptFailure(account: Account, error: unknown): ApiError {
    if (error instanceof ApiError) return error
    if (error instanceof TakeoverError) return new ApiError('user_window_open', 'You took control of this account\'s browser. Give control back first, then sign in with the saved password.')
    const failure = browserError(error, { code: 'sign_in_failed', message: (reason) => `Could not sign in: ${reason}` })
    this.core.log.warn('accounts', `Sign-in of ${account.label} failed: ${failure.message}`)
    return failure
  }

  /** For API accounts, verify the web browser session without altering the API connection's status or identity. */
  private async confirmInBrowser(account: Account, outcome: FillOutcome, handoffUrl: string, options: SignInOptions): Promise<SignInResult> {
    const browser = await this.accounts.checkBrowserLogin(account.id)
    const current = this.accounts.account(account.id)
    if (browser.loggedIn) {
      this.core.log.info('accounts', `${account.label} was signed in in its browser with the saved password.`)
      if (options.openBrowser) await this.openWindow(current, this.accounts.postSignInUrl(current, options.url))
      return { account: current, outcome: 'signed_in', detail: browser.detail }
    }
    const why = failureDetail(browser.captcha, outcome)
    this.core.log.info('accounts', `Browser sign-in of ${account.label} needs attention: ${why}`)
    if (opensWhenStopped(options)) await this.openWindow(current, handoffUrl)
    return { account: current, outcome: 'needs_you', detail: why }
  }

  /** The site's own answer decides: the connector's login check, not the fact that a form was submitted. */
  private async confirmLogin(account: Account, outcome: FillOutcome, handoffUrl: string, options: SignInOptions): Promise<SignInResult> {
    const checked = await this.accounts.checkLogin(account.id)
    if (checked.status === 'ready') {
      this.core.log.info('accounts', `${account.label} was signed in with the saved password.`)
      if (options.openBrowser) await this.openWindow(checked, this.accounts.postSignInUrl(checked, options.url))
      return { account: checked, outcome: 'signed_in', detail: checked.identity ? `Signed in as ${checked.identity}.` : 'Signed in.' }
    }
    const why = failureDetail(checked.status === 'captcha', outcome)
    this.core.log.info('accounts', `Sign-in of ${account.label} needs attention: ${why}`)
    if (opensWhenStopped(options)) await this.openWindow(checked, handoffUrl)
    return { account: checked, outcome: 'needs_you', detail: why }
  }

  /**
   * Runs the form step(s) on the account's own page. After submission, briefly observes the page before
   * returning so redirects (2FA/challenge) and inline error alerts are captured before checkLogin navigates away.
   */
  private async fill(account: Account, login: SavedLogin, url: string): Promise<FillOutcome> {
    return this.core.browser.session(account).withAgentControl('sign-in', async (page) => {
      await page.goto(url)
      const stopped = await this.submitForm(page, login)
      return stopped === null ? this.watchAfterSubmit(page, url, login.password) : { stopped, afterUrl: url, alerts: [], hasCodeInput: false }
    })
  }

  /** Goes through the steps of the form; null when it was submitted, otherwise what stopped it. */
  private async submitForm(page: BrowserPage, login: SavedLogin): Promise<string | null> {
    for (let step = 0; step < MAX_STEPS; step++) {
      const { status } = await page.signIn(login)
      if (status === 'submitted') return null
      if (status !== 'next_step') return STOPPED[status]
      await this.core.sleep(2500)
    }
    return STOPPED.no_form
  }

  /** Looks at the page until it moves on, says something or asks for a code, or until the polls are used up. */
  private async watchAfterSubmit(page: BrowserPage, url: string, password: string): Promise<FillOutcome> {
    let afterUrl = url
    let alerts: string[] = []
    let hasCodeInput = false
    for (let poll = 0; poll < POST_SUBMIT_POLLS; poll += 1) {
      await this.core.sleep(POST_SUBMIT_POLL_MS)
      afterUrl = (await page.url().catch(() => '')) || url
      const feedback = await page.read<SignInFeedback | null | undefined>(signInFeedbackScript()).catch(() => null)
      alerts = sanitizeAlerts(feedback?.alerts, password)
      hasCodeInput = feedback?.hasCodeInput === true
      if (!samePagePath(afterUrl, url) || alerts.length > 0 || hasCodeInput) break
    }
    return { stopped: null, afterUrl, alerts, hasCodeInput }
  }

  private needsYou(account: Account, detail: string): SignInResult {
    this.core.log.info('accounts', `Sign-in of ${account.label} stopped: ${detail}`)
    return { account: this.accounts.account(account.id), outcome: 'needs_you', detail }
  }
}
