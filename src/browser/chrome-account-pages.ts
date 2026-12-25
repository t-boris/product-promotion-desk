// Whose page is whose in the Chrome of one account (DEC-038). The AI's pages are the ones it opened and the pop-ups of those; every other page is the
// owner's: the windows opened for them, the tabs they opened themselves, and the pop-ups of those. The AI never drives an owner's page; this file
// only listens to where such a page goes, because a sign-in, sign-out or account-switch address changes who is signed in for the AI too.

import type { Browser, Page, Target } from 'puppeteer-core'
import { isSessionAddress } from '../core/session-address'
import { evaluateOn } from './chrome-devtools'
import { kindOf, recordPage } from './chrome-recording'
import type { PageRecorder } from './page-recorder'

/** The kinds of request an owner's page makes in the background that can sign an account out or in (a fetch, a form post, a beacon). */
const BACKGROUND_KINDS = new Set(['xhr', 'ping', 'other', 'subFrame'])

/**
 * The one script that ever runs in an owner's tab (DEC-038): a fixed, read-only expression that asks whether the tab is showing and has the
 * keyboard focus. It runs only when the owner has more than one page open and presses "Use the page I'm on", and nothing of the page is read.
 */
export const OWNER_TAB_PROBE = '({ visible: document.visibilityState === "visible", focused: document.hasFocus() })'

/** Who is told what the owner's pages do. */
export interface OwnerPagesListener {
  /** One of the owner's pages went to, or asked for, an address that signs in, signs out or switches the account. */
  identityActivity(): void
  /** The last of the owner's pages is gone. */
  ownerGone(): void
}

/** The page of a target, or null when it is gone or cannot be opened. */
const pageOf = (target: Target): Promise<Page | null> => target.page().catch(() => null)

export class AccountPages {
  /** The AI's own pages: the one it opened, and the pop-ups that page opened. The AI drives these and nothing else. */
  private readonly agentPages = new Set<Page>()
  /** The owner's pages: the windows opened for them, the tabs they opened, and the pop-ups of those. The AI never drives these. */
  private readonly ownerPages = new Set<Page>()
  /** The last owner page opened for them or brought to the front for them. */
  lastOwnerPage: Page | null = null
  /** The page Chrome started with: the first of the AI and the owner to need a page takes it, the other opens a window of its own. */
  private initial: Page | null = null
  /** How many pages are being created here just now: a page that appears meanwhile is registered by its creator, not guessed at. */
  private creating = 0
  private readonly watched = new WeakSet<Page>()
  private isRetired = false

  constructor(
    private readonly recorder: PageRecorder,
    private readonly listener: OwnerPagesListener
  ) {}

  /** True when the account was let go of (it moved to the other browser, or was erased): a session that is still held somewhere never starts Chrome again. */
  get retired(): boolean {
    return this.isRetired
  }

  /** The account is let go of: its pages are nobody's from now on, and nobody is told about them any more. */
  retire(): void {
    this.isRetired = true
    this.forgetPages()
  }

  /** The owner quit Chrome (or it crashed): every window of theirs is gone with it. */
  browserLost(): void {
    const had = this.ownerPages.size > 0
    this.forgetPages()
    this.initial = null
    if (had && !this.isRetired) this.listener.ownerGone()
  }

  private forgetPages(): void {
    this.ownerPages.clear()
    this.agentPages.clear()
    this.lastOwnerPage = null
  }

  /** Chrome was started, with this page open in it. */
  startedWith(page: Page | null): void {
    this.initial = page
  }

  /** The owner's pages that are open. */
  openOwnerPages(): Page[] {
    return [...this.ownerPages].filter((page) => !page.isClosed())
  }

  /** The owner page last opened or brought to the front for them, when it is still open. */
  lastOpenOwnerPage(): Page | null {
    return this.lastOwnerPage && !this.lastOwnerPage.isClosed() ? this.lastOwnerPage : null
  }

  /** A page for the owner, about to go to `target`. */
  async openForOwner(browser: Browser, target: string): Promise<Page> {
    this.creating += 1
    let page: Page
    try {
      page = this.takeInitial() ?? (await browser.newPage({ type: 'window' }))
      this.adoptOwner(page)
    } finally {
      this.creating -= 1
    }
    this.lastOwnerPage = page
    // The address counts from the moment the owner asked for it, before the page has loaded anything.
    this.ownerAddress(target, 'page')
    return page
  }

  /** A page for the AI, in a window behind the owner's (nothing is brought to the front). */
  async openForAgent(browser: Browser): Promise<Page> {
    this.creating += 1
    let page: Page
    try {
      page = this.takeInitial() ?? (await browser.newPage({ type: 'window', background: true }))
      this.agentPages.add(page)
    } finally {
      this.creating -= 1
    }
    // A page the AI's page opens (a sign-in pop-up) is the AI's own, to be driven by it.
    page.on('popup', (popup) => {
      if (popup) this.agentPages.add(popup)
    })
    return page
  }

  /** The AI lets go of a page of its own. */
  releaseAgentPage(page: Page): void {
    this.agentPages.delete(page)
  }

  /** The page Chrome started with, when nobody has taken it and it is still open. */
  private takeInitial(): Page | null {
    const page = this.initial
    this.initial = null
    return page && !page.isClosed() ? page : null
  }

  /** An address one of the owner's pages went to or asked for; the AI's own page never reports here. */
  private ownerAddress(address: string, use: 'page' | 'request'): void {
    if (isSessionAddress(address, use)) this.listener.identityActivity()
  }

  /** Makes `page` one of the owner's: listens to where it goes, and tells the listener when the last of them is closed. */
  private adoptOwner(page: Page): void {
    if (this.ownerPages.has(page) || this.agentPages.has(page)) return
    this.ownerPages.add(page)
    if (this.lastOwnerPage === null) this.lastOwnerPage = page
    if (!this.watched.has(page)) this.watchOwner(page)
    // Where the page is now counts too: a page adopted after it was already on a sign-in address.
    this.ownerAddress(page.url(), 'page')
  }

  private watchOwner(page: Page): void {
    this.watched.add(page)
    recordPage(this.recorder, page)
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) this.ownerAddress(frame.url(), 'page')
    })
    page.on('request', (request) => {
      if (BACKGROUND_KINDS.has(kindOf(page, request))) this.ownerAddress(request.url(), 'request')
    })
    // A page the owner's page opened is the owner's too.
    page.on('popup', (popup) => {
      if (popup) this.adoptOwner(popup)
    })
    page.on('close', () => this.ownerPageClosed(page))
  }

  private ownerPageClosed(page: Page): void {
    if (!this.ownerPages.delete(page)) return
    if (this.lastOwnerPage === page) this.lastOwnerPage = this.openOwnerPages().at(-1) ?? null
    if (this.ownerPages.size === 0 && !this.isRetired) this.listener.ownerGone()
  }

  /** A page appeared in the browser. One that is being created here is registered by its creator. */
  appeared(target: Target): void {
    if (this.creating === 0) void this.classify(target)
  }

  /**
   * Whether a page that appeared is the AI's (a pop-up of its page) or the owner's (everything else: a window opened for them, a tab they opened
   * themselves, a pop-up of those). The page Chrome started with is not decided here: whoever needs a page first takes it.
   */
  private async classify(target: Target): Promise<void> {
    if (target.type() !== 'page' || this.isRetired) return
    const page = await pageOf(target)
    if (!page || page.isClosed() || this.isKnown(page)) return
    const opener = target.opener()
    const openerPage = opener ? await pageOf(opener) : null
    if (openerPage && this.agentPages.has(openerPage)) {
      this.agentPages.add(page)
      return
    }
    this.adoptOwner(page)
  }

  private isKnown(page: Page): boolean {
    return this.agentPages.has(page) || this.ownerPages.has(page) || page === this.initial
  }

  /** Looks at every page of the browser once, for the ones that appeared while a page was being created here. */
  async reconcile(browser: Browser | null): Promise<void> {
    if (!browser?.connected) return
    for (const page of await browser.pages()) {
      if (!page.isClosed()) await this.classify(page.target())
    }
  }
}

/** The page of several that the owner is on, or null when the browser cannot say. */
export async function pickOwnerPage(pages: Page[]): Promise<Page | null> {
  const seen: Array<{ page: Page; visible: boolean; focused: boolean }> = []
  for (const page of pages) {
    const answer = await evaluateOn(page, OWNER_TAB_PROBE).catch(() => null)
    const { visible, focused } = (answer ?? {}) as { visible?: unknown; focused?: unknown }
    seen.push({ page, visible: visible === true, focused: focused === true })
  }
  return chooseOwnerPage(seen)
}

/**
 * The owner's page among several that were each asked whether they are showing and have the keyboard focus (DEC-038), or null when that does
 * not settle it: exactly one is showing, else exactly one has the focus. Pure.
 */
export function chooseOwnerPage<T>(seen: Array<{ page: T; visible: boolean; focused: boolean }>): T | null {
  const showing = seen.filter((candidate) => candidate.visible)
  if (showing.length === 1) return showing[0]?.page ?? null
  const focused = seen.filter((candidate) => candidate.focused)
  return focused.length === 1 ? (focused[0]?.page ?? null) : null
}
