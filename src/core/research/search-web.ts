// A web search of a study: which pages to read, how many at a time, and what the whole search comes to.
import { retryable, type SearchResult } from '../../shared/research'
import { excludedBy } from '../../shared/search-places'
import { askWithRepair } from '../assist/kit'
import { canonicalAddress } from './intake'
import { readLinks } from './search-answers'
import { interrupted, outcome, type Link, type Progress, type ReadIssue, type SearchJob, type SearchServices, type WebScope } from './search-job'
import { findTask } from './search-prompts'

/** How many pages are read at a time. */
const PAGES_AT_ONCE = 3

/** Why a found page gave no story although it held one: its known date is before the plan's period. */
export const OUTSIDE_PERIOD = 'Older than the period of the plan.'

const site = (url: string): string => new URL(url).hostname.replace(/^www\./, '')

/** One reason when every page failed the same way (the engine did not answer in time, for example); otherwise how many gave nothing. */
function unreadDetail(troubled: SearchResult[], pages: number): string | undefined {
  const unread = troubled.filter((result) => !result.found)
  if (!unread.length) return undefined
  const reasons = new Set(unread.map((result) => result.detail ?? ''))
  if (unread.length === pages && reasons.size === 1 && unread[0].detail) return unread[0].detail
  return `Pages that could not be read: ${unread.length} of ${pages}`
}

/** What kept pages closed: a sign-in is said first, because the owner can do something about it. */
function accessIssue(troubled: SearchResult[]): 'login' | 'unreachable' | undefined {
  return (['login', 'unreachable'] as const).find((issue) => troubled.some((result) => result.status === issue || result.issue === issue))
}

/**
 * A web search: one short call finds the addresses, then every page is read by a call of its own, a few at a time. When most of the
 * pages could not be opened (a site that refuses the engine's reader: Reddit does for some), the search is made once more for other sites.
 * With a `scope` (a continued research) it fills one gap, never reads an address the study has, shares closed sites and tried addresses
 * with the other steps of the run and reads at most `scope.pages` pages.
 */
export class WebSearch {
  private readonly today: string
  private readonly results: SearchResult[] = []
  /** Pages of this search, by their canonical address. */
  private readonly tried = new Map<string, string>()
  /** Sites that would not open. */
  private readonly closed: Set<string>
  /** Found addresses the study already has. */
  private readonly skipped = new Set<string>()
  /** Found addresses that belong to an excluded place, by place. */
  private readonly banned = new Map<string, Set<string>>()
  private unplaced = 0
  /** Trouble of the search itself, not of a page. */
  private listIssue: ReadIssue | undefined
  private count = 0
  private stopped = false

  constructor(
    private readonly services: SearchServices,
    private readonly job: SearchJob,
    /** Reads one found page and keeps its stories. */
    private readonly readPage: (link: Link) => Promise<SearchResult>,
    private readonly progress: Progress,
    private readonly scope?: WebScope
  ) {
    this.today = services.core.clock.now().toISOString().slice(0, 10)
    this.closed = scope?.closed ?? new Set<string>()
  }

  async run(): Promise<SearchResult> {
    for (const first of [true, false]) {
      let links: Link[]
      try {
        links = await this.findLinks(first)
      } catch (error) {
        const end = this.findingFailed(error, first)
        if (end) return end
        break
      }
      const pages = this.pagesToRead(links)
      const lookAgain = pages.length ? await this.readPages(pages) : this.onlyExcludedFound()
      if (!lookAgain || this.stopped) break
    }
    return this.result()
  }

  private async findLinks(first: boolean): Promise<Link[]> {
    const { core, studies } = this.services
    const { ref, dispatch } = this.job
    const { scope, closed } = this
    const engine = core.engines.require()
    const avoid = !first || scope?.tried.size || closed.size
      ? { sites: [...closed], tried: [...(scope?.tried.values() ?? []), ...this.tried.values()] } : undefined
    const found = await askWithRepair({
      run: (attempt, options) => dispatch(() => studies.request(ref, () => engine.run(attempt, options)))
    }, findTask({ ...this.job, today: this.today }, avoid, scope), readLinks, {})
    this.listIssue ??= found.issue
    return found.links
  }

  /** How the search ends when no addresses came; null when the stories of the first round stand. */
  private findingFailed(error: unknown, first: boolean): SearchResult | null {
    if (interrupted(error)) return { ...outcome('interrupted', this.count), ...this.leftOut() }
    if (first) return { ...outcome('failed'), detail: this.services.evidence.failure(error) }
    // The first round's stories are kept; the step stays open to a retry.
    this.listIssue ??= 'failed'
    return null
  }

  private pagesToRead(links: Link[]): Link[] {
    const { scope } = this
    const pages = links.filter((link) => this.isNew(link)).slice(0, scope ? Math.max(0, scope.pages - this.tried.size) : undefined)
    if (scope) scope.skipped = this.skipped.size
    return pages
  }

  /** Whether a found page is to be read. One of an excluded place, or one the study has, is counted and left out. */
  private isNew(link: Link): boolean {
    const { scope } = this
    const address = canonicalAddress(link.url)!
    const place = this.excludedPlaceOf(link, address)
    if (place) {
      this.ban(place, address)
      return false
    }
    if (scope?.known.has(address)) {
      this.skipped.add(address)
      return false
    }
    return !this.tried.has(address) && !scope?.tried.has(address) && !this.closed.has(site(link.url))
  }

  /**
   * The address as given names the community of a Reddit thread, the canonical one does not: a ban of either form counts, and so does
   * the community the search result names.
   */
  private excludedPlaceOf({ given, community }: Link, address: string): string | null {
    const { excluded } = this.job.plan
    if (!excluded) return null
    return excludedBy(given, excluded) ?? excludedBy(address, excluded) ?? (community ? excludedBy(community, excluded) : null)
  }

  private ban(place: string, address: string): void {
    this.banned.set(place, (this.banned.get(place) ?? new Set()).add(address))
  }

  /** Nothing but excluded sites came back: the search is made once more, as when the found sites would not open. */
  private onlyExcludedFound(): boolean {
    return this.banned.size > 0 && !this.tried.size
  }

  /** Reads the pages, a few at a time. True when other sites are to be looked for, because most of these would not open. */
  private async readPages(pages: Link[]): Promise<boolean> {
    const { scope } = this
    for (const { url } of pages) {
      this.tried.set(canonicalAddress(url)!, url)
      scope?.tried.set(canonicalAddress(url)!, url)
    }
    this.report()
    const queue = pages.slice()
    let unopened = 0
    const worker = async (): Promise<void> => {
      for (let link = queue.shift(); link !== undefined && !this.stopped; link = queue.shift()) {
        const opened = this.pageRead(link, await this.readPage(link))
        if (!opened) unopened += 1
      }
    }
    await Promise.all(Array.from({ length: Math.min(PAGES_AT_ONCE, pages.length) }, worker))
    // Most pages opened: what was found stands. Otherwise other sites are looked for, once.
    return unopened * 2 >= pages.length && !(scope && this.tried.size >= scope.pages)
  }

  /** Counts what a page gave. False when it would not open. */
  private pageRead({ url }: Link, result: SearchResult): boolean {
    for (const { place } of result.excluded ?? []) this.ban(place, canonicalAddress(url)!)
    this.unplaced += result.unplaced ?? 0
    if (result.status === 'interrupted') this.stopped = true
    const opened = result.status !== 'unreachable' && result.status !== 'login'
    if (!opened) this.closed.add(site(url))
    this.results.push(result)
    this.count += result.found
    if (!this.stopped) this.report()
    return opened
  }

  private report(): void {
    this.progress({ found: this.count, detail: `Pages read: ${this.results.length} of ${this.tried.size}` })
  }

  /** What the program discarded, for the owner to see. */
  private leftOut(): Pick<SearchResult, 'excluded' | 'unplaced'> {
    const { banned, unplaced } = this
    return {
      ...(banned.size ? { excluded: [...banned].map(([place, addresses]) => ({ place, count: addresses.size })) } : {}), ...(unplaced ? { unplaced } : {})
    }
  }

  private result(): SearchResult {
    const { count, results, scope } = this
    if (this.stopped) return { ...outcome('interrupted', count), ...this.leftOut() }
    if (!this.tried.size) return { ...outcome(this.listIssue ?? 'empty'), ...this.leftOut() }
    const troubled = results.filter((result) => retryable(result.status))
    if (scope) scope.opened = this.tried.size - troubled.filter((result) => !result.found).length
    const issue = accessIssue(troubled) ?? this.listIssue
    if (troubled.length || issue) return this.troubledResult(troubled, issue)
    const outside = results.filter((result) => result.detail === OUTSIDE_PERIOD).length
    return { ...outcome(count ? 'found' : 'empty', count), ...this.leftOut(), ...(outside ? { detail: `Older than the period, left out: ${outside}` } : {}) }
  }

  private troubledResult(troubled: SearchResult[], issue: ReadIssue | undefined): SearchResult {
    const { count } = this
    const detail = unreadDetail(troubled, this.tried.size)
    const status = count ? 'partial' : issue ?? 'failed'
    return { ...outcome(status, count), ...(count && issue && issue !== 'failed' ? { issue } : {}), ...(detail ? { detail } : {}), ...this.leftOut() }
  }
}
