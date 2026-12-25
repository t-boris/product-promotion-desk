// The browser of a base mailbox (DEC-100): its own isolated persistent session (`persist:ppd-mailbox-<id>`), never mixed with other mailboxes
// or accounts, and the assisted sign-in to the provider's webmail.

import { ApiError } from '../../shared/api'
import { guessImapPreset, mailboxBrowserUrl, mailboxLoginTarget, mailboxPrefersPlainBrowser, sanitizeMailError } from '../../shared/mail'
import type { Id, Mailbox, MailboxSignInResult } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type BrowserPage, type SignInForm, type SignInStatus } from '../ports'
import { browserError } from './errors'
import { mailboxBrowserAccount, type MailboxService } from './mailboxes'
import type { MailboxSecrets } from './mailbox-secrets'
import { parseBrowserUrl } from './urls'

const MAX_SIGN_IN_STEPS = 3

const MAILBOX_SIGN_IN_STOPPED: Record<Exclude<SignInStatus, 'submitted' | 'next_step'>, string> = {
  no_form: 'The sign-in form was not found (you may already be signed in, or the provider wants manual sign-in). Continue in the opened mailbox browser.',
  captcha: 'The mail provider shows a CAPTCHA or security check. Complete it in the opened mailbox browser.',
  wrong_host: 'The page redirected away from the mail provider, so nothing was filled in. Sign in in the opened mailbox browser.'
}

type LoginTarget = NonNullable<ReturnType<typeof mailboxLoginTarget>>

/** The address asked for by the caller, checked; null when none was given. */
const askedUrl = (url: string | undefined): string | null => (url && url.trim() !== '' ? parseBrowserUrl(url) : null)

/** Where the window goes once the login was submitted: the provider's app-password page when it has one, because that is what the owner needs next. */
const afterLoginUrl = (mailbox: Mailbox, target: LoginTarget): string =>
  guessImapPreset(mailbox.address)?.steps.find((s) => s.url?.includes('apppasswords'))?.url ?? mailboxBrowserUrl(mailbox) ?? target.url

export class MailboxBrowser {
  private readonly signingIn = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly mailboxes: MailboxService,
    private readonly secrets: MailboxSecrets
  ) {}

  /**
   * Opens a URL inside this mailbox's own isolated persistent browser session (`persist:ppd-mailbox-<id>`),
   * never in the system browser and never sharing cookies with other mailboxes or social accounts.
   * For providers that refuse embedded Electron WebViews or automated browsers (Google, Apple), launches a
   * dedicated, non-automated Google Chrome window with its own isolated profile folder when Chrome is installed.
   */
  async open(args: { id: Id; url?: string }): Promise<{ tabId: string }> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const rawUrl = args.url !== undefined && args.url.trim() !== '' ? args.url : mailboxBrowserUrl(mailbox)
    if (!rawUrl) {
      throw new ApiError('invalid_input', `Enter a Webmail URL for ${mailbox.address} first so the app knows which page to open.`)
    }
    const url = parseBrowserUrl(rawUrl)
    const browserAccount = mailboxBrowserAccount(mailbox)
    const usePlainChrome =
      mailboxPrefersPlainBrowser(mailbox) &&
      typeof this.core.browser.openPlainBrowser === 'function' &&
      this.core.browser.chromeFound?.() !== false
    try {
      const result = usePlainChrome
        ? await this.core.browser.openPlainBrowser!(browserAccount, url)
        : await this.core.browser.openForUser(browserAccount, url)
      this.core.log.info(
        'accounts',
        `${usePlainChrome ? 'A dedicated Chrome window' : 'A browser window'} of mailbox ${mailbox.address} was opened on ${new URL(url).host}.`
      )
      return result
    } catch (error) {
      throw browserError(error, { code: 'open_failed', message: (reason) => `Could not open the mailbox browser: ${reason}` })
    }
  }

  /**
   * Signs into the mailbox provider in this mailbox's isolated browser session.
   * Providers that block automated/embedded sign-in (Google, Apple) open directly in a dedicated, non-automated
   * Chrome profile window so the owner signs in natively without triggering "This browser or app may not be secure".
   * Other HTTPS providers use the saved webmail login password to fill the login form and then hand the window to the owner.
   */
  async signIn(args: { id: Id; url?: string }): Promise<MailboxSignInResult> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const target = mailboxLoginTarget(mailbox)
    if (!target) {
      throw new ApiError('invalid_input', `Enter an https:// Webmail URL for ${mailbox.address} first so the app knows where to sign in.`)
    }
    if (mailboxPrefersPlainBrowser(mailbox)) return this.openForManualSignIn(mailbox, askedUrl(args.url) ?? target.url)

    const password = await this.secrets.webPassword(mailbox)
    if (password === null) {
      throw new ApiError('no_password', `No webmail login password is saved for ${mailbox.address}. Save one first, or press Open browser to sign in manually.`)
    }
    if (this.signingIn.has(mailbox.id)) {
      throw new ApiError('sign_in_running', `${mailbox.address} is already signing in.`)
    }
    const postLoginUrl = askedUrl(args.url) ?? afterLoginUrl(mailbox, target)

    const stopped = await this.submitLogin(mailbox, target, password)
    try {
      await this.core.browser.openForUser(mailboxBrowserAccount(mailbox), stopped === null ? postLoginUrl : target.url)
    } catch (error) {
      throw browserError(error, { code: 'open_failed', message: (reason) => `Could not open the mailbox browser: ${reason}` })
    }
    return this.signInResult(mailbox, stopped)
  }

  /** The provider refuses sign-in in a driven browser, so nothing is filled in: the owner signs in by hand in a dedicated window. */
  private async openForManualSignIn(mailbox: Mailbox, url: string): Promise<MailboxSignInResult> {
    await this.open({ id: mailbox.id, url })
    const presetLabel = guessImapPreset(mailbox.address)?.label ?? 'This provider'
    const detail = `${presetLabel} blocks sign-in in embedded or automated browsers, so a dedicated isolated Chrome window was opened for ${mailbox.address}. Sign in there (you can use Copy login password if saved) and complete 2-Step Verification.`
    this.core.log.info('accounts', `Dedicated Chrome sign-in window opened for mailbox ${mailbox.address}.`)
    return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'needs_you', detail }
  }

  /** Fills the provider's login form in the mailbox's own session. Null when it was submitted, otherwise why the owner has to go on by hand. */
  private async submitLogin(mailbox: Mailbox, target: LoginTarget, password: string): Promise<string | null> {
    const form: SignInForm = { username: mailbox.imapUser || mailbox.address, password, hosts: target.hosts }
    this.signingIn.add(mailbox.id)
    try {
      const stopped = await this.core.browser
        .session(mailboxBrowserAccount(mailbox))
        .withAgentControl('mailbox-sign-in', (page) => this.fillLoginSteps(page, target.url, form))
      if (stopped === null) await this.core.sleep(2500)
      return stopped
    } catch (error) {
      if (error instanceof TakeoverError) {
        throw new ApiError('user_window_open', `You hold control of the browser for ${mailbox.address}. Finish signing in there.`)
      }
      const failure = browserError(error, { code: 'sign_in_failed', message: (reason) => `Could not sign in: ${sanitizeMailError(reason, password)}` })
      this.core.log.warn('accounts', `Mailbox sign-in of ${mailbox.address} failed: ${failure.message}`)
      throw failure
    } finally {
      this.signingIn.delete(mailbox.id)
    }
  }

  /** A provider may ask for the user name and the password on separate pages, so the form is filled step by step. */
  private async fillLoginSteps(page: BrowserPage, url: string, form: SignInForm): Promise<string | null> {
    await page.goto(url)
    for (let step = 0; step < MAX_SIGN_IN_STEPS; step += 1) {
      const { status } = await page.signIn(form)
      if (status === 'submitted') return null
      if (status !== 'next_step') return MAILBOX_SIGN_IN_STOPPED[status]
      await this.core.sleep(2500)
    }
    return MAILBOX_SIGN_IN_STOPPED.no_form
  }

  private signInResult(mailbox: Mailbox, stopped: string | null): MailboxSignInResult {
    if (stopped === null) {
      const detail = `Credentials were submitted for ${mailbox.address} and its browser window is open. Complete any 2-Step Verification or security prompt there.`
      this.core.log.info('accounts', `Mailbox browser sign-in submitted for ${mailbox.address}.`)
      return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'opened', detail }
    }
    this.core.log.info('accounts', `Mailbox browser sign-in for ${mailbox.address} needs manual completion: ${stopped}`)
    return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'needs_you', detail: stopped }
  }
}
