// Site profiles for the universal connector (DEC-009): saving a reviewed profile, and preparing a draft of one.
//
// A draft is made by reading the site READ-ONLY through the account's own browser session (open a page, describe its
// structure; never type, click or upload), then asking the AI to turn that description into a profile. The AI's answer
// is only ever DATA: it is validated against the connector's schema again here, shown to the owner, and saved only
// when the owner accepts it. Nothing it contains is executed.

import { ApiError } from '../../shared/api'
import type { Account, SavedSiteProfile, SiteProfileDraft } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type AiEngine, type BrowserPage, type Connector, type ProfileAuthoring } from '../ports'
import type { AccountsService } from './accounts'
import { manualInstructions, type draftSiteProfile } from './ai-help'
import { browserError, found, requireText } from './errors'
import { presetFor } from './presets'
import { chooseLinks, countScript, outlineScript, parsePageOutline, publicSite, sameSite } from './site-outline'

/** About how long reading the whole site may take. */
export const DRAFT_BUDGET_MS = 60_000
const PAGE_LOAD_MS = 30_000
const MAX_PAGES = 3

/** About how long checking a draft against the pages that were read may take. */
export const GROUNDING_BUDGET_MS = 30_000

/** What was counted on one page; a missing number was not asked for or could not be counted. */
interface PageCount {
  discussions?: number
  comments?: number
}

/** The selectors of a draft to try on one page that was read; null where the draft names none for such a page. */
interface WantedParts {
  url: string
  discussions: string | null
  comments: string | null
}

export interface ProfileServiceOptions {
  budgetMs?: number
  /** How long checking the draft against the pages may take. */
  groundingBudgetMs?: number
  /** Milliseconds clock for the reading budget (tests replace it). */
  now?: () => number
}

interface ReadPage {
  url: string
  title: string
  outline: string
}

/** The AI helper this service calls (ai-help.ts); injectable so tests can script it and the module stays free of prompts. */
export interface ProfileHelp {
  draftSiteProfile: typeof draftSiteProfile
}

export class ProfileService {
  private readonly budgetMs: number
  private readonly groundingBudgetMs: number
  private readonly now: () => number

  constructor(
    private readonly core: Core,
    private readonly accounts: AccountsService,
    private readonly ai: ProfileHelp,
    options: ProfileServiceOptions = {}
  ) {
    this.budgetMs = options.budgetMs ?? DRAFT_BUDGET_MS
    this.groundingBudgetMs = options.groundingBudgetMs ?? GROUNDING_BUDGET_MS
    this.now = options.now ?? Date.now
  }

  /** The connector that works from site profiles, with its authoring capability. */
  private authoringConnector(): Connector & { authoring: ProfileAuthoring } {
    const connector = this.core.connectors.list().find((c): c is Connector & { authoring: ProfileAuthoring } => c.authoring !== undefined)
    if (!connector) throw new ApiError('no_connector', 'This application has no connector that works from site profiles.')
    return connector
  }

  // ───────────── save ─────────────

  saveProfile(args: { host: string; definition: unknown }): SavedSiteProfile {
    const host = requireText(args.host, 'The site').toLowerCase()
    const { authoring } = this.authoringConnector()
    const check = authoring.validateDefinition(args.definition)
    if (!check.valid) throw new ApiError('profile_invalid', check.errors.join('; ') || 'The profile is not valid.')
    if (check.host !== host) throw new ApiError('invalid_input', `The profile is for ${check.host ?? 'no site'}, not for ${host}.`)
    let saved
    try {
      saved = authoring.saveDefinition(host, args.definition)
    } catch (error) {
      throw new ApiError('profile_invalid', reasonOf(error))
    }
    if (!saved.valid) throw new ApiError('profile_invalid', saved.errors.join('; ') || 'The profile is not valid.')
    this.core.log.info('channels', `Site profile for ${saved.host} saved as version ${saved.version}. Nothing is verified yet: assess a channel on this site to see what works.`)
    this.core.events.changed('channels')
    return saved
  }

  // ───────────── draft ─────────────

  async draftProfile(args: { productId: string; accountId: string; url: string }): Promise<SiteProfileDraft> {
    const productId = requireText(args.productId, 'The product')
    found(() => this.core.repos.product(productId), 'The product') // the product must exist; the account may serve any product (DEC-015)
    const account = this.accounts.account(args.accountId)
    const site = publicSite(args.url)
    const connector = this.authoringConnector()
    if (account.platform !== connector.platform && !presetFor(account.platform)) {
      throw new ApiError('platform_mismatch', `${account.label} is a "${account.platform}" account. Site profiles are for "${connector.platform}" accounts.`)
    }
    const { authoring } = connector

    const ready = await this.readyEngine()
    if ('problem' in ready) return unusableDraft(site.host, ready.problem)
    const { engine } = ready

    // An engine that could use tools on this computer is never shown a website, so the site is not even opened;
    // draftSiteProfile answers such an engine with the manual steps.
    let host = site.host
    let pages: ReadPage[] = []
    if (engine.toolFree) {
      const read = await this.readSite(account, site)
      if ('problem' in read) return unusableDraft(site.host, read.problem)
      host = read.host
      pages = read.pages
    }

    let draft: SiteProfileDraft
    try {
      draft = await this.ai.draftSiteProfile(engine, { url: site.url, host, pages, format: authoring.describeFormat() }, (definition) => authoring.validateDefinition(definition))
    } catch (error) {
      return unusableDraft(host, `The AI could not prepare a profile (${reasonOf(error)}).`)
    }
    const checked = this.checked(draft, host, authoring)
    if (!checked.valid || pages.length === 0 || !authoring.partsOnPage) return checked
    return this.grounded(checked, account, host, pages, authoring.partsOnPage.bind(authoring))
  }

  /** The engine the owner chose, when it can work now; otherwise the reason in words. */
  private async readyEngine(): Promise<{ engine: AiEngine } | { problem: string }> {
    const engine = this.core.engines.selected()
    if (!engine) return { problem: 'No AI engine is selected. Select one in Settings (Codex or Claude Code) and try again.' }
    const status = await engine.check()
    if (!status.installed || !status.ready) return { problem: status.detail || `${engine.label} is not available.` }
    return { engine }
  }

  // ───────────── is the draft about this site? ─────────────

  /**
   * A draft that passes the schema can still describe a site that does not exist: selectors that match nothing on the pages
   * that were read. They are tried again on those pages (counting matches, read-only). A discussions selector that matches
   * nothing anywhere makes the draft invalid; matches become a summary line the owner can check.
   */
  private async grounded(draft: SiteProfileDraft, account: Account, host: string, pages: ReadPage[], partsOnPage: NonNullable<ProfileAuthoring['partsOnPage']>): Promise<SiteProfileDraft> {
    const wanted: WantedParts[] = pages.map((page) => ({ url: page.url, ...partsOnPage(draft.definition, page.url) }))
    const discussionSelector = firstSelector(wanted, 'discussions')
    const commentSelector = firstSelector(wanted, 'comments')
    if (discussionSelector === null && commentSelector === null) return draft

    let counts: PageCount[]
    try {
      counts = await this.core.browser.session(account).withAgentControl(`ground:${host}`, (page) => this.countParts(page, wanted, host))
    } catch (error) {
      return this.ungrounded(draft, `The draft could not be checked against the site (${reasonOf(error)}). Try again.`)
    }

    const summary = [...draft.summary]
    if (discussionSelector !== null) {
      const asked = wanted.filter((w) => w.discussions !== null).length
      const discussions = discussionsFound(counts, asked, discussionSelector)
      if ('problem' in discussions) return this.ungrounded(draft, discussions.problem)
      summary.push(discussions.line)
    }
    if (commentSelector !== null) summary.push(commentsLine(counts))
    return { ...draft, summary }
  }

  /** The draft as the owner sees it when it could not be tied to the site: not valid, nothing to save, the reason first. */
  private ungrounded(draft: SiteProfileDraft, reason: string): SiteProfileDraft {
    this.core.log.warn('channels', `A draft profile for ${draft.host} was not accepted: ${reason}`)
    return { host: draft.host, definition: draft.definition, valid: false, problems: [reason], summary: [], instructions: manualInstructions(draft.host, reason) }
  }

  /** Opens the pages that were read once more and counts matches of the draft's selectors: goto and read only. */
  private async countParts(page: BrowserPage, wanted: WantedParts[], host: string): Promise<PageCount[]> {
    const deadline = this.now() + this.groundingBudgetMs
    const counts: PageCount[] = []
    for (const target of wanted) {
      const remaining = deadline - this.now()
      const count: PageCount = {}
      counts.push(count)
      if (remaining <= 1_000) continue
      try {
        await page.goto(target.url, { timeoutMs: Math.min(PAGE_LOAD_MS, remaining) })
        await page.waitForSelector('body', Math.min(3_000, Math.max(0, deadline - this.now())))
        const landed = hostOf(await page.url())
        if (!landed || !sameSite(landed, host)) continue // another site says nothing about this one
        if (target.discussions !== null) count.discussions = await this.matches(page, target.discussions)
        if (target.comments !== null) count.comments = await this.matches(page, target.comments)
      } catch (error) {
        if (error instanceof TakeoverError) throw error
        // A page that does not load again stays unchecked; the others still count.
      }
    }
    return counts
  }

  /** How many elements match; undefined when the page gave no usable number. A selector the page rejects matches nothing. */
  private async matches(page: BrowserPage, selector: string): Promise<number | undefined> {
    const value = await page.read<unknown>(countScript(selector))
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
    return value > 0 ? Math.floor(value) : 0
  }

  /** The draft as the owner will see it: validated again here, whatever the AI helper claimed, and tied to the site that was read. */
  private checked(draft: SiteProfileDraft, readHost: string, authoring: ProfileAuthoring): SiteProfileDraft {
    if (draft.definition === null || draft.definition === undefined) return { ...draft, host: draft.host || readHost, valid: false, summary: [] }
    const check = authoring.validateDefinition(draft.definition)
    const host = check.host ?? readHost
    const problems = [...check.errors]
    if (check.host && !sameSite(check.host, readHost)) problems.push(`The profile is for ${check.host}, but the site that was read is ${readHost}.`)
    if (check.valid && problems.length === 0) {
      return { host, definition: draft.definition, valid: true, problems: [], summary: check.summary, instructions: [] }
    }
    const instructions = draft.instructions.length > 0 ? draft.instructions : manualInstructions(readHost, 'The AI prepared a profile, but it does not pass the checks, so it cannot be saved.')
    return { host, definition: draft.definition, valid: false, problems, summary: [], instructions }
  }

  // ───────────── reading the site (read-only) ─────────────

  private async readSite(account: Account, site: { url: string; host: string }): Promise<{ host: string; pages: ReadPage[] } | { problem: string }> {
    let read: { host: string; pages: ReadPage[] } | { problem: string }
    try {
      read = await this.core.browser.session(account).withAgentControl(`draft:${site.host}`, (page) => this.readPages(page, site))
    } catch (error) {
      // The person holding the browser is not a failure of the site: say so instead of drafting from nothing.
      if (error instanceof TakeoverError) throw browserError(error, { code: 'browser_busy', message: (reason) => reason })
      return { problem: `The site could not be read: ${reasonOf(error)}` }
    }
    if ('problem' in read) return read
    const { host, pages } = read
    this.core.log.info('channels', `Read ${pages.length} page${pages.length === 1 ? '' : 's'} of ${host} through ${account.label} to prepare a site profile. Nothing was typed, clicked or changed on the site.`)
    return read
  }

  /** Opens the address and at most two same-site links worth looking at. Only goto, url, read and waitForSelector are used. */
  private async readPages(page: BrowserPage, site: { url: string; host: string }): Promise<{ host: string; pages: ReadPage[] } | { problem: string }> {
    const deadline = this.now() + this.budgetMs
    const first = await this.readOne(page, site.url, deadline)
    if (!first) return { problem: 'The site did not load in time.' }
    const landed = hostOf(first.page.url)
    if (!landed || !sameSite(landed, site.host)) {
      return { problem: `The address leads to ${landed ?? 'another place'}, which is a different site. Enter the address of the site itself.` }
    }
    const pages = [first.page]
    for (const link of chooseLinks(first.links, first.page.url, landed, MAX_PAGES - 1)) {
      const next = await this.readOne(page, link, deadline).catch((error: unknown) => {
        if (error instanceof TakeoverError) throw error
        return null // one page that fails to load does not spoil the others
      })
      const nextHost = next ? hostOf(next.page.url) : null
      if (next && nextHost && sameSite(nextHost, landed)) pages.push(next.page)
    }
    return { host: landed, pages }
  }

  private async readOne(page: BrowserPage, url: string, deadline: number): Promise<{ page: ReadPage; links: { href: string; text: string }[] } | null> {
    const remaining = deadline - this.now()
    if (remaining <= 1_000) return null
    await page.goto(url, { timeoutMs: Math.min(PAGE_LOAD_MS, remaining) })
    await page.waitForSelector('body', Math.min(3_000, Math.max(0, deadline - this.now())))
    const outline = parsePageOutline(await page.read<unknown>(outlineScript()))
    if (!outline) return null
    return { page: { url: await page.url(), title: outline.title, outline: outline.outline }, links: outline.links }
  }
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** No draft at all: the owner gets the reason and the steps to write the profile by hand. */
function unusableDraft(host: string, reason: string): SiteProfileDraft {
  return { host, definition: null, valid: false, problems: [], summary: [], instructions: manualInstructions(host, reason) }
}

const firstSelector = (wanted: WantedParts[], part: 'discussions' | 'comments'): string | null => wanted.find((w) => w[part] !== null)?.[part] ?? null

/** The most matches seen on any one page; 0 when nothing was counted. */
const mostOf = (counted: number[]): number => Math.max(0, ...counted)

/** What the counted pages say about the discussions part of a draft. `asked` is on how many pages it should have been counted. */
function discussionsFound(counts: PageCount[], asked: number, selector: string): { line: string } | { problem: string } {
  const counted = counts.flatMap((c) => (c.discussions === undefined ? [] : [c.discussions]))
  const most = mostOf(counted)
  if (most > 0) return { line: `Found ${most} discussion${most === 1 ? '' : 's'} on the page that was read.` }
  if (counted.length < asked) return { problem: 'The draft could not be checked against the site. Try again.' }
  return { problem: `The draft names parts of the page that do not exist on the pages that were read: ${selector}` }
}

/** A discussion without replies is normal, so comments that are not there are said, not held against the draft. */
function commentsLine(counts: PageCount[]): string {
  const most = mostOf(counts.flatMap((c) => (c.comments === undefined ? [] : [c.comments])))
  if (most === 0) return 'No comments were visible on the discussion page that was read, so the comment part of the profile is not confirmed.'
  return `Found ${most} comment${most === 1 ? '' : 's'} on the discussion page that was read.`
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return null
  }
}
