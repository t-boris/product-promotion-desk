// The browser service that works in the owner's installed Google Chrome (DEC-025), the same contract as the built-in one (REQ-002, REQ-004, DEC-038).
//
//  - one Chrome profile folder for each account, inside the application's data folder, and exactly one ControlledSession for each account, so
//    every channel and product sharing the account is serialized through the same object (as in the built-in service);
//  - the AI works in a page it opened itself, in a window of its own, through the application's tools only. The owner's windows are other
//    windows of the same Chrome profile (the same session): "Open browser" opens one more, any page the owner opens themselves is theirs, and
//    the AI never drives a page it did not create. Opening a window takes nothing from the AI and nobody waits. Only an explicit take-over of the
//    AI's own page stops it (ControlledSession);
//  - an owner page that goes to a sign-in, sign-out or account-switch address tells the session (`noteIdentityActivity`);
//  - Chrome is started when the account's page is first needed and ends when the application does (a pipe, no network port).
//
// Nothing here is Electron's: the page is a puppeteer page. The rules of the core (send ticket, takeover, hosts) are in the core.

import { mkdir, rm } from 'node:fs/promises'
import type { Browser } from 'puppeteer-core'
import type { Account, PageReport } from '../shared/types'
import { ControlledSession } from '../core/browser-session'
import type { BrowserService, BrowserSession, OwnerPage, PageObserver, TicketVerifier } from '../core/ports'
import { AccountPages, pickOwnerPage } from './chrome-account-pages'
import { evaluateOn, titleOf } from './chrome-devtools'
import { chromeArguments, findChrome, isProfileDir, launchChrome, openPlainChrome, profileDirFor, profilesRoot, type LaunchChrome, type OpenPlainChrome } from './chrome-launcher'
import { ChromeRawPage, chromeHandle, type ChromeHandle } from './chrome-page'
import { takeReport, type ReportedPage } from './chrome-page-report'
import { recordPage } from './chrome-recording'
import { PageRecorder } from './page-recorder'
import { forgetReports, saveReport, withoutQueries } from './page-report'
import { cookieOfHosts, normalizeBrowserUrl, siteOrigins } from './targets'

export { chooseOwnerPage, OWNER_TAB_PROBE } from './chrome-account-pages'
export { consoleLevel, requestKind } from './chrome-recording'

/** What a session says that was kept somewhere after its account was let go of. */
const RETIRED = 'The browser of this account was changed (or the account was removed), so this page is not used any more.'

export interface ChromeServiceOptions {
  /** The application's data folder: the profiles of the accounts live in `chrome-profiles` inside it. */
  dataDir: string
  /** Where page reports are saved (DEC-016); without it they are only returned. */
  diagnosticsDir?: string
  /** For tests: where Chrome is, and how it is started. */
  find?: () => string | null
  launch?: LaunchChrome
  openPlain?: OpenPlainChrome
  env?: NodeJS.ProcessEnv
}

interface AccountChrome {
  session: ControlledSession
  /** The AI's pages that are open now: one for each running task and each call. Each is a window of its own in the account's Chrome. */
  agentRaw: Set<ChromeRawPage>
  recorder: PageRecorder
  profileDir: string
  browser: Browser | null
  /** Chrome being started now: two callers that arrive together share the one start (a second Chrome on the same profile would hand over to the first and exit). */
  starting: Promise<Browser> | null
  /** The open pages of that Chrome, the AI's and the owner's. */
  pages: AccountPages
}

export class ChromeBrowserService implements BrowserService, PageObserver {
  private readonly accounts = new Map<string, AccountChrome>()
  /** Set by the core: the person's window for an account opened or closed. */
  onUserWindowChange?: (accountId: string, change: 'opened' | 'closed') => void
  /** Set by the core: a request of the page failed or was refused by the site. */
  onPageNote?: (accountId: string, note: string) => void
  private readonly find: () => string | null
  private readonly launch: LaunchChrome
  private readonly openPlain: OpenPlainChrome
  private readonly env: NodeJS.ProcessEnv

  constructor(
    private readonly tickets: TicketVerifier,
    private readonly options: ChromeServiceOptions
  ) {
    this.env = options.env ?? process.env
    this.find = options.find ?? (() => findChrome(this.env))
    this.launch = options.launch ?? launchChrome
    this.openPlain = options.openPlain ?? openPlainChrome
  }

  /** Opens a non-automated, isolated Chrome profile window for providers like Google/Apple that block embedded/automated sign-in. */
  async openPlainBrowser(account: Account, url: string): Promise<{ tabId: string }> {
    const executable = this.find()
    if (!executable) throw new Error('Google Chrome was not found on this Mac.')
    const target = normalizeBrowserUrl(url)
    const profileDir = profileDirFor(this.options.dataDir, account.partition)
    await this.openPlain(executable, profileDir, target)
    return { tabId: `plain-${account.id}` }
  }

  session(account: Account): BrowserSession {
    return this.entry(account).session
  }

  private entry(account: Account): AccountChrome {
    const existing = this.accounts.get(account.id)
    if (existing) return existing
    const recorder = new PageRecorder(
      () => Date.now(),
      () => this.pageHost(entry),
      (note) => this.onPageNote?.(account.id, note)
    )
    const entry: AccountChrome = {
      agentRaw: new Set(),
      profileDir: profileDirFor(this.options.dataDir, account.partition),
      browser: null,
      starting: null,
      recorder,
      pages: new AccountPages(recorder, {
        identityActivity: () => entry.session.noteIdentityActivity(),
        ownerGone: () => this.onUserWindowChange?.(account.id, 'closed')
      }),
      session: new ControlledSession(account.id, async () => this.newAgentPage(account, entry), this.tickets)
    }
    this.accounts.set(account.id, entry)
    return entry
  }

  /** A page for one call or one mission of the AI: Chrome opens its window when the page is first used, and the window is closed with it. */
  private newAgentPage(account: Account, entry: AccountChrome): ChromeRawPage {
    const page: ChromeRawPage = new ChromeRawPage(
      () => this.openPage(account, entry),
      () => entry.agentRaw.delete(page)
    )
    entry.agentRaw.add(page)
    return page
  }

  /** The AI page that was made last and is open: where the AI is looking now. */
  private latestAgent(entry: AccountChrome): ChromeRawPage | null {
    return [...entry.agentRaw].reverse().find((page) => page.existing() !== null) ?? null
  }

  /**
   * The AI works in the account's own Chrome and the owner watches (DEC-018): brings the windows of the AI's open tasks to the front, for the
   * moment the owner has to act in the page the AI is waiting on (a CAPTCHA, a code). A window opens by itself behind the owner's (`task.show`).
   */
  showAgentBrowser(account: Account, focus = false): void {
    this.entry(account)
      .session.revealTasks(focus)
      .catch((error: unknown) => this.onPageNote?.(account.id, `Chrome could not be shown: ${withoutQueries(error instanceof Error ? error.message : String(error))}`))
  }

  /**
   * One more window of the account's Chrome profile for the owner (DEC-038). A window that already shows exactly this address is brought to the
   * front instead. The AI's page is not touched and nothing waits. The core is told when the first window opens.
   */
  async openForUser(account: Account, url?: string): Promise<{ tabId: string }> {
    const entry = this.entry(account)
    const target = normalizeBrowserUrl(url ?? this.latestAgent(entry)?.currentUrl() ?? '')
    const tabId = `account-${account.id}`

    const same = entry.pages.openOwnerPages().find((page) => page.url() === target)
    if (same) {
      entry.pages.lastOwnerPage = same
      await same.bringToFront().catch(() => undefined)
      return { tabId }
    }

    const browser = await this.running(account, entry)
    const first = entry.pages.openOwnerPages().length === 0
    const page = await entry.pages.openForOwner(browser, target)
    // A page that is slow to load is not a failure to open: the owner sees it in the window.
    await page.goto(target).catch((error: unknown) => this.onPageNote?.(account.id, `Chrome could not load the page: ${withoutQueries(error instanceof Error ? error.message : String(error))}`))
    await page.bringToFront().catch(() => undefined)
    if (first) this.onUserWindowChange?.(account.id, 'opened')
    return { tabId }
  }

  /**
   * The address and title of the page the owner is on, from the browser's own record of the tab (DEC-028, DEC-038). With one owner page there is
   * no doubt. With several, one fixed read-only expression (OWNER_TAB_PROBE) asks each whether it is showing and has the keyboard focus; the
   * answer is used when exactly one is showing, or exactly one has the focus. Otherwise nobody can tell which one the owner is on: `tabs`
   * says how many, and the core refuses to guess.
   */
  async ownerPage(account: Account): Promise<OwnerPage | null> {
    const entry = this.accounts.get(account.id)
    if (!entry) return null
    await entry.pages.reconcile(entry.browser).catch(() => undefined)
    const pages = entry.pages.openOwnerPages()
    if (pages.length === 0) return null
    const chosen = pages.length === 1 ? pages[0] : await pickOwnerPage(pages)
    if (!chosen) return { url: '', title: '', tabs: pages.length }
    return { url: chosen.url(), title: (await titleOf(chosen)) ?? '' }
  }

  /** True while the owner has a window or a tab of this account's Chrome open. */
  hasUserWindow(account: Account): boolean {
    const entry = this.accounts.get(account.id)
    return entry !== undefined && entry.pages.openOwnerPages().length > 0
  }

  /** Brings the owner's page last used to the front. False when the owner has none open. */
  showUserWindow(account: Account): boolean {
    const entry = this.accounts.get(account.id)
    if (!entry) return false
    const page = entry.pages.lastOpenOwnerPage() ?? entry.pages.openOwnerPages().at(-1)
    if (!page) return false
    page.bringToFront().catch(() => undefined)
    return true
  }

  /** Closes every page of the owner's on the account (the AI's page stays). */
  closeUserWindow(account: Account): void {
    const entry = this.accounts.get(account.id)
    for (const page of entry ? entry.pages.openOwnerPages() : []) void page.close().catch(() => undefined)
  }

  private pageHost(entry: AccountChrome): string {
    try {
      return new URL(entry.pages.lastOpenOwnerPage()?.url() ?? this.latestAgent(entry)?.currentUrl() ?? '').host
    } catch {
      return ''
    }
  }

  /**
   * What the account's page shows and did (DEC-016), taken when the owner asks: the readable text and the messages the site shows, a
   * screenshot, and the requests and console errors the page produced. Read-only: nothing is clicked or typed, and the value of a form
   * field is never read.
   */
  async pageReport(account: Account): Promise<PageReport | null> {
    const entry = this.accounts.get(account.id)
    if (!entry) return null
    const shown = await this.shownPage(entry)
    if (!shown) return null
    const { report, png } = await takeReport(shown, entry.recorder)
    if (this.options.diagnosticsDir) report.savedAs = await saveReport(this.options.diagnosticsDir, account.id, report, png)
    return report
  }

  /** The page a report is about: the owner's window when they have one, for that is what they are looking at, else the page the AI is in. */
  private async shownPage(entry: AccountChrome): Promise<ReportedPage | null> {
    const owners = entry.pages.openOwnerPages()
    if (owners.length === 0) {
      const agent = this.latestAgent(entry)
      const page = agent?.existing()?.page
      return agent && page ? { page, where: 'app_page', read: (script) => agent.read(script) } : null
    }
    // Among several, the one they are on when that can be told, else the last one opened for them.
    const page = owners.length === 1 ? owners[0] : ((await pickOwnerPage(owners)) ?? entry.pages.lastOwnerPage ?? owners.at(-1))
    if (!page) return null
    return { page, where: 'owner_window', read: <T>(script: string) => evaluateOn(page, script) as Promise<T> }
  }

  /**
   * Erases the cookies and storage of these sites in the account's Chrome, and nothing of any other site (DEC-105): the cookies through the browser's
   * own cookie store, the storage of each of the sites' origins through DevTools. The site's session of the account ends without a press on a page.
   */
  async clearSiteData(account: Account, hosts: string[]): Promise<void> {
    const origins = siteOrigins(hosts)
    if (origins.length === 0) return
    const entry = this.entry(account)
    const browser = await this.running(account, entry)
    const cookies = (await browser.cookies()).filter((cookie) => cookieOfHosts(cookie.domain, hosts))
    if (cookies.length > 0) await browser.deleteCookie(...cookies)
    // DevTools is reached through an open page: the check erases between two turns of its mission, whose page is open. Without one, the cookies,
    // which hold the session, are gone already.
    const page = (await browser.pages()).find((open) => !open.isClosed())
    if (!page) return
    const cdp = await page.createCDPSession()
    try {
      for (const origin of origins) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage,indexeddb,service_workers,cache_storage,websql,file_systems' })
    } finally {
      await cdp.detach().catch(() => undefined)
    }
  }

  /**
   * Called when an account is deleted: closes its Chrome and removes its profile folder (cookies, storage). Only a folder that is a profile
   * folder of this application is ever removed.
   */
  async forgetAccount(account: Account): Promise<void> {
    this.accounts.get(account.id)?.session.takeControl() // nothing may start on a session that is being erased
    await this.releaseAccount(account)
    if (this.options.diagnosticsDir) await forgetReports(this.options.diagnosticsDir, account.id)
    const dir = profileDirFor(this.options.dataDir, account.partition)
    if (isProfileDir(this.options.dataDir, dir)) await rm(dir, { recursive: true, force: true })
  }

  /** Whether Google Chrome is installed: what the account screen needs to offer it. */
  chromeFound(): boolean {
    return this.find() !== null
  }

  /** Lets go of the account's page and closes its Chrome, keeping the profile folder (the account moves to the other browser, or is being erased). */
  async releaseAccount(account: Account): Promise<void> {
    const entry = this.accounts.get(account.id)
    if (!entry) return
    entry.pages.retire()
    this.accounts.delete(account.id)
    await Promise.all([...entry.agentRaw].map((page) => page.dispose()))
    await entry.browser?.close().catch(() => undefined)
    entry.browser = null
  }

  /**
   * Opens the AI's own page: in a window of its own, behind the owner's (nothing is brought to the front), and never one of the owner's pages.
   * Starts Chrome when it is not running; the page Chrome started with is the AI's when the owner has not taken it.
   */
  private async openPage(account: Account, entry: AccountChrome): Promise<ChromeHandle> {
    const browser = await this.running(account, entry)
    const page = await entry.pages.openForAgent(browser)
    const cdp = await page.createCDPSession()
    recordPage(entry.recorder, page)
    return chromeHandle(page, cdp, browser, () => entry.pages.releaseAgentPage(page))
  }

  private running(account: Account, entry: AccountChrome): Promise<Browser> {
    if (entry.pages.retired) return Promise.reject(new Error(RETIRED))
    if (entry.browser?.connected) return Promise.resolve(entry.browser)
    entry.starting ??= this.start(account, entry).finally(() => {
      entry.starting = null
    })
    return entry.starting
  }

  private async start(account: Account, entry: AccountChrome): Promise<Browser> {
    const executable = this.find()
    if (!executable) throw new Error('Google Chrome was not found on this Mac.')
    await mkdir(profilesRoot(this.options.dataDir), { recursive: true })
    const browser = await this.launch(executable, chromeArguments(entry.profileDir, this.env))
    if (entry.pages.retired) {
      // The account was let go of while Chrome was starting: this Chrome is nobody's.
      await browser.close().catch(() => undefined)
      throw new Error(RETIRED)
    }
    entry.browser = browser
    entry.pages.startedWith((await browser.pages().catch(() => [])).find((page) => !page.isClosed()) ?? null)
    // A page that appears without this service creating it: the owner opened a tab (or a page of theirs opened one), or the AI's page opened a pop-up.
    browser.on('targetcreated', (target) => entry.pages.appeared(target))
    browser.on('disconnected', () => {
      // The next use starts a new one.
      if (entry.browser === browser) entry.browser = null
      entry.pages.browserLost()
    })
    return browser
  }
}
