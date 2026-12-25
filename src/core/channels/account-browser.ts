// The browser of an account: which one it is, the windows the owner opens in it and where they land, and the AI's page when the owner takes it over.

import { ApiError } from '../../shared/api'
import type { Account, BrowserChoice, BrowserState, PageReport } from '../../shared/types'
import type { Core } from '../core'
import type { Connector } from '../ports'
import { accountOf, connectorOf } from './account-lookup'
import { canForget, hasOpenUserWindow, observe, showUserWindow } from './browser-abilities'
import { BROWSER_BUSY, browserError, found, requireText } from './errors'
import { MAILBOX_BROWSER_ID_PREFIX } from './mailboxes'
import { addressOnPlatform, expandHandle, hostMatches, presetFor, type PlatformPreset } from './presets'
import type { ChannelsStore } from './store'
import { parseBrowserUrl, publicAddress } from './urls'

/** The page of a profile, on the platforms where its handle is its address. */
const PROFILE_PAGES = new Map<string, (handle: string) => string>([
  ['instagram', (handle) => `https://www.instagram.com/${handle}/`],
  ['threads', (handle) => `https://www.threads.com/@${handle}`],
  ['x', (handle) => `https://x.com/${handle}`]
])

/** The account's own profile page, when its handle is known and is its address on the platform. */
function profilePageOf(account: Account): string | null {
  const handle = account.identity?.startsWith('@') ? account.identity.slice(1).trim() : ''
  if (!handle) return null
  return PROFILE_PAGES.get(account.platform)?.(handle) ?? null
}

const noPageToOpen = (typed: string): ApiError =>
  new ApiError(
    'no_browse_url',
    typed
      ? `"${typed}" is not an address of a page. Type the full address of the site, for example https://forum.example.com/c/general.`
      : 'Type the address of the site first: this kind of account has no page of its own where channels are found.'
  )

function browserChangedLine(account: Account, browser: BrowserChoice): string {
  const name = browser === 'chrome' ? 'Chrome' : 'internal'
  return account.access === 'api'
    ? `${account.label} now opens browser windows in the ${name} browser. Its API connection stays active.`
    : `${account.label} now works in the ${name} browser. Its sign-in has to be made there; the one in the other browser stays where it is.`
}

export class AccountBrowser {
  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore
  ) {}

  /**
   * Chooses the browser an account works in (DEC-026). The session of the account stays in the browser it was made in, so the account is
   * signed out here until it signs in again in the new one; the old browser's page and window are let go (Chrome is closed, its profile
   * kept). Not while the AI works on the account, while the owner took control of it, or while a window of the owner's is open (the switch would
   * close it), and not for Chrome when Chrome is not installed.
   */
  async setBrowser(args: { accountId: string; browser: BrowserChoice }): Promise<Account> {
    const account = accountOf(this.core, args.accountId)
    if (args.browser !== 'internal' && args.browser !== 'chrome') throw new ApiError('invalid_input', 'The browser is Internal or Chrome.')
    if (args.browser === account.browser) return account
    this.assertBrowserCanChange(account, args.browser)
    // The new setting is stored first: from here every call routes to the new browser, so nothing can start a page in the one that is being let go of.
    this.store.setAccountBrowser(account.id, args.browser)
    // For browser accounts, nothing is known about sign-in in the new browser until it is checked there; for API accounts the API connection stays intact.
    const updated =
      account.access === 'api'
        ? accountOf(this.core, account.id)
        : this.store.setLogin(account.id, 'login_required', null, null)
    try {
      // `account` still carries the old setting, which is how the old browser is told apart from the new one.
      await this.core.browser.releaseAccount?.(account)
    } catch (error) {
      // A page that would not close must not hold the owner's choice back; the old browser ends with the application.
      this.core.log.warn('accounts', `The old browser of ${account.label} did not let go cleanly: ${error instanceof Error ? error.message : String(error)}`)
    }
    this.core.log.info('accounts', browserChangedLine(account, args.browser))
    this.core.events.changed('accounts', 'attention')
    return updated
  }

  private assertBrowserCanChange(account: Account, browser: BrowserChoice): void {
    if (browser === 'chrome' && this.core.browser.chromeFound?.() === false) {
      throw new ApiError('chrome_missing', 'Google Chrome was not found on this Mac. Install it, or keep the internal browser.')
    }
    if (this.core.services.agent?.working(account.id)) throw new ApiError('agent_running', `The AI is working on ${account.label}. Change its browser when it is done.`)
    if (this.core.browser.session(account).control().holder === 'user') {
      throw new ApiError('browser_busy', `${BROWSER_BUSY} The browser of an account is changed when nobody uses it.`)
    }
    // Switching lets go of the old browser, windows included: closing a window of the owner's behind their back is not done.
    if (hasOpenUserWindow(this.core.browser, account)) {
      throw new ApiError('browser_busy', 'A browser window of this account is open. Close it, then change the browser: the change would close it.')
    }
  }

  private defaultUrl(account: Account): string {
    const login = presetFor(account.platform)?.loginUrl ?? connectorOf(this.core, account)?.loginUrl() ?? ''
    if (login) return login
    const channel = this.store.channelsOfAccount(account.id)[0]
    if (channel) return channel.url
    throw new ApiError('invalid_input', 'Enter the address of the site to open: this kind of account has no standard sign-in page.')
  }

  /**
   * Clears only the stored browser cookies/storage of this account (keeps the account, API keys, and saved password intact).
   * Useful when a wrong or mixed platform session (e.g. Meta Accounts Center) is stuck in this account's browser partition.
   */
  async resetBrowserSession(accountId: unknown): Promise<Account> {
    const account = accountOf(this.core, accountId)
    if (this.core.services.agent?.working(account.id)) {
      throw new ApiError('agent_running', `The AI is working on ${account.label}. Reset its browser session when it is done.`)
    }
    if (this.core.browser.session(account).control().holder === 'user') {
      throw new ApiError('browser_busy', `${BROWSER_BUSY} Release control before resetting the browser session.`)
    }
    if (canForget(this.core.browser)) {
      try {
        await this.core.browser.forgetAccount(account)
      } catch (error) {
        throw new ApiError('session_wipe_failed', `Could not clear the browser session of ${account.label}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const updated =
      account.access === 'api'
        ? accountOf(this.core, account.id)
        : this.store.setLogin(account.id, 'login_required', null, {
            checkedAt: this.core.clock.now().toISOString(),
            signal: 'Browser session cleared'
          })
    this.core.log.info('accounts', `Cleared the browser session (cookies and storage) of ${account.label}.`)
    this.core.events.changed(...(account.access === 'api' ? (['accounts'] as const) : (['accounts', 'attention'] as const)))
    return updated
  }

  /** Where to land after a browser sign-in succeeds: explicit URL, else the account's own channel/profile page, else platform home. */
  postSignInUrl(account: Account, explicitUrl?: string): string {
    if (explicitUrl !== undefined && explicitUrl.trim() !== '') return parseBrowserUrl(explicitUrl)
    const channel = this.store.channelsOfAccount(account.id)[0]
    if (channel?.url) return parseBrowserUrl(channel.url)
    const profile = profilePageOf(account)
    if (profile) return profile
    const presetLogin = presetFor(account.platform)?.loginUrl
    if (presetLogin && URL.canParse(presetLogin)) return `${new URL(presetLogin).origin}/`
    return this.defaultUrl(account)
  }

  /** The page to sign in on and the hosts it may be on: a password is only ever put on a page of the account's own platform. */
  signInTarget(account: Account): { url: string; hosts: string[] } {
    const url = parseBrowserUrl(this.defaultUrl(account))
    const preset = presetFor(account.platform)
    const own = new URL(url).hostname.replace(/^www\./, '')
    const hosts = preset ? [...preset.hosts] : [own]
    if (!hostMatches(own, hosts)) hosts.push(own)
    return { url, hosts }
  }

  /** Where the browser agent starts to register an account and the hosts it may work on. A platform with no web registration says where its accounts are made. */
  signUpTarget(account: Account): { url: string; hosts: string[] } {
    const preset = presetFor(account.platform)
    if (preset && preset.signupUrl === '') throw new ApiError('no_web_signup', preset.signupNote ?? `${preset.label} accounts are not made on the web.`)
    const target = this.signInTarget(account)
    return { url: preset ? parseBrowserUrl(preset.signupUrl) : target.url, hosts: target.hosts }
  }

  async openBrowser(args: { accountId: string; url?: string }): Promise<{ tabId: string }> {
    const account = accountOf(this.core, args.accountId)
    const url = args.url !== undefined && args.url.trim() ? parseBrowserUrl(args.url) : parseBrowserUrl(this.defaultUrl(account))
    try {
      const result = await this.core.browser.openForUser(account, url)
      this.core.log.info('accounts', `A browser window of ${account.label} was opened on ${new URL(url).host}. It is one more window of the account's session: the AI keeps its own page, and the app never clicks or types in your window.`)
      this.core.events.changed('accounts')
      return result
    } catch (error) {
      throw browserError(error, { code: 'open_failed', message: (reason) => `Could not open the browser: ${reason}` })
    }
  }

  /**
   * An address a screen links to (a post, a comment, a result, a page the AI saw), opened in the app's own browser and never in the system's. The account
   * it opens in: the one named; else the one of the channel named; else one whose platform owns the address; else any account (the sign-in of another
   * site is harmless on a page that does not belong to it). Refused only when there is no account at all, because the app's browser is always an account's.
   */
  async openAddress(args: { url: string; accountId?: string; channelId?: string }): Promise<{ tabId: string }> {
    const url = parseBrowserUrl(args.url)
    return this.openBrowser({ accountId: this.accountForAddress(url, args).id, url })
  }

  private accountForAddress(url: string, args: { accountId?: string; channelId?: string }): Account {
    if (args.accountId) return accountOf(this.core, args.accountId)
    if (args.channelId) return accountOf(this.core, found(() => this.core.repos.channel(requireText(args.channelId, 'The channel')), 'The channel').accountId)
    const accounts = this.core.repos.listAccounts()
    const owner = accounts.find((account) => {
      const preset = presetFor(account.platform)
      return preset !== undefined && addressOnPlatform(preset, url)
    })
    const chosen = owner ?? accounts[0]
    if (!chosen) throw new ApiError('no_account', "Add an account first: every address opens in the app's own browser, as one of your accounts.")
    return chosen
  }

  /**
   * "Open browser" from a place where a channel is chosen or shown (DEC-028): the typed address when it reads as a channel of the account's
   * platform, else the page of the platform where channels are found. The owner looks around there, signed in as the account.
   */
  async browseChannels(args: { accountId: string; address?: string }): Promise<{ tabId: string }> {
    const account = accountOf(this.core, args.accountId)
    return this.openBrowser({ accountId: account.id, url: this.browseTarget(account, args.address) })
  }

  private browseTarget(account: Account, address: string | undefined): string {
    const typed = address?.trim() ?? ''
    const preset = presetFor(account.platform)
    const connector = connectorOf(this.core, account)
    const channel = this.typedChannel(typed, preset, connector)
    if (channel) return channel
    const browse = preset?.browseUrl || connector?.channelGuide?.().browseUrl || ''
    if (browse) return browse
    throw noPageToOpen(typed)
  }

  /** The page of the channel the owner typed; null when the text is not an address of the platform. */
  private typedChannel(typed: string, preset: PlatformPreset | null | undefined, connector: Connector | undefined): string | null {
    if (!typed || !connector) return null
    try {
      const normalized = connector.normalizeTarget(preset ? expandHandle(preset, typed) : typed)
      if (normalized.url && (!preset || addressOnPlatform(preset, normalized.url))) return normalized.url
    } catch (error) {
      // Not an address of this platform: the page where channels are found is opened instead.
      this.core.log.info('accounts', `The page where channels are found is opened instead of the address typed: ${error instanceof Error ? error.message : String(error)}`)
    }
    return null
  }

  /**
   * The address of the page the owner was last on in their windows of the account, for "Use the page I'm on" (DEC-028, DEC-038). Only while
   * the owner has a window open, and only the address (no query, no fragment) and the title: the page itself is not read, and nothing is stored.
   * Null when no window is open; refused when the browser cannot tell which of several pages the owner is on.
   */
  async currentPage(accountId: unknown): Promise<{ url: string; title: string; trimmed: boolean } | null> {
    const account = accountOf(this.core, accountId)
    if (!hasOpenUserWindow(this.core.browser, account) || typeof this.core.browser.ownerPage !== 'function') return null
    const page = await this.core.browser.ownerPage(account).catch((error: unknown) => {
      // The reason may carry an address: only that it failed is written down.
      this.core.log.warn('accounts', `The address of the page open in the browser of ${account.label} could not be read (${error instanceof Error ? error.name : 'error'}).`)
      throw new ApiError('read_failed', 'The address of the page could not be read. Try again in a moment.')
    })
    if (!page) return null
    if ((page.tabs ?? 1) > 1) {
      throw new ApiError('several_tabs', 'Several tabs are open in this browser and the app cannot tell which one you are on. Close the others, keep the page you want, and try again.')
    }
    const url = publicAddress(page.url)
    if (!url) throw new ApiError('not_a_page', 'The page open now is not a web page (a web address starts with http or https). Open the page of the channel and try again.')
    this.core.log.info('accounts', `The address of the page open in the browser of ${account.label} was taken (${new URL(url).host}) because you asked for it.`)
    return { url, title: page.title.slice(0, 200), trimmed: new URL(page.url).href !== url }
  }

  /**
   * The owner takes the AI's OWN page to finish something in it (a CAPTCHA, a question of the AI): the AI stops using it until control is given
   * back, and the page is shown in front. This is the only thing that stops the AI; opening a window of the owner's does not (DEC-038).
   */
  takeControl(accountId: unknown): void {
    const account = accountOf(this.core, accountId)
    this.core.browser.session(account).takeControl()
    this.core.browser.showAgentBrowser?.(account, true)
    this.core.log.info('accounts', `You took control of the AI's page of ${account.label}; the AI stopped using it.`)
    this.core.events.changed('accounts')
  }

  /** Gives the AI's page back to the app. Windows the owner opened are theirs and stay open. */
  releaseControl(accountId: unknown): void {
    const account = accountOf(this.core, accountId)
    this.core.browser.session(account).releaseControl()
    this.core.log.info('accounts', `Control of the AI's page of ${account.label} returned to the app.`)
    this.core.events.changed('accounts')
  }

  /** Whether the owner took control of the AI's page (`holder` is "user" then), and whether a window of the owner's is open. */
  browserState(accountId: unknown): BrowserState {
    const account = accountOf(this.core, accountId)
    return { holder: this.core.browser.session(account).control().holder, windowOpen: hasOpenUserWindow(this.core.browser, account), chromeFound: this.core.browser.chromeFound?.() ?? false }
  }

  /** What the page of the account shows and did, taken now because the owner asked (DEC-016). `null`: nothing is open. */
  async pageReport(accountId: unknown): Promise<PageReport | null> {
    const account = accountOf(this.core, accountId)
    const observer = observe(this.core.browser)
    if (typeof observer.pageReport !== 'function') return null
    try {
      const report = await observer.pageReport(account)
      if (report) this.core.log.info('accounts', `Page report of ${account.label} (${report.address}): ${report.alerts.length} message(s) on the page, ${report.requests.length} request(s) noted, ${report.consoleErrors.length} console error(s).${report.savedAs ? ` Saved as ${report.savedAs}.` : ''}`)
      return report
    } catch (error) {
      throw browserError(error, { code: 'page_report_failed', message: (reason) => `Could not read the page: ${reason}` })
    }
  }

  /** A request of the account's page failed or was refused: one short line, so a silent refusal by a site shows up in the log. */
  pageNote(accountId: string, note: string): void {
    let label: string
    if (accountId.startsWith(MAILBOX_BROWSER_ID_PREFIX)) {
      const mailboxId = accountId.slice(MAILBOX_BROWSER_ID_PREFIX.length)
      const mailbox = this.store.listMailboxes().find((m) => m.id === mailboxId)
      label = mailbox ? `mailbox ${mailbox.address}` : 'mailbox'
    } else {
      // The account may be gone; the note still helps.
      label = this.core.repos.listAccounts().find((a) => a.id === accountId)?.label ?? accountId
    }
    this.core.log.info('accounts', `Page of ${label}: ${note}`)
  }

  /** Brings the open window to the front (the main window is usually on top of it and hides it). */
  showBrowser(accountId: unknown): { shown: boolean } {
    return { shown: showUserWindow(this.core.browser, accountOf(this.core, accountId)) }
  }
}
