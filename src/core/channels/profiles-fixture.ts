// Shared set-up of the tests of site profiles: a connector that works from them and a scripted site. Not imported by production code.
import type { ProfileAuthoring } from '../ports'
import { FakeConnector } from '../testing/fake-connector'
import { FakePage } from '../testing/fakes'
import { AccountsService } from './accounts'
import { draftSiteProfile } from './ai-help'
import { ProfileService } from './profiles'
import { ChannelsStore } from './store'
import { makeWorld, type World } from './test-helpers'

// ───────────── a connector that works from site profiles, with a small stand-in validator ─────────────

export const GOOD = { schema: 1, name: 'Example forum', host: 'forum.example.com' }

export class SiteConnector extends FakeConnector {
  readonly saved: { host: string; definition: unknown; version: number }[] = []
  readonly authoring: ProfileAuthoring & { partsOnPage(definition: unknown, url: string): { discussions: string | null; comments: string | null } } = {
    // The stand-in profile may name the item selectors it relies on; comments only matter on pages like /t/1.
    partsOnPage: (definition, url) => {
      const d = (typeof definition === 'object' && definition !== null ? definition : {}) as { discussions?: unknown; comments?: unknown }
      const pick = (value: unknown): string | null => (typeof value === 'string' ? value : null)
      return { discussions: pick(d.discussions), comments: url.includes('/t/') ? pick(d.comments) : null }
    },
    describeFormat: () => 'FORMAT: a profile has schema, name and host. Never include code.',
    validateDefinition: (definition) => {
      const d = typeof definition === 'object' && definition !== null ? (definition as Record<string, unknown>) : null
      if (!d) return { valid: false, errors: ['profile: must be an object'], summary: [], host: null }
      const errors: string[] = []
      if (d.schema !== 1) errors.push('profile.schema: must be 1')
      if (typeof d.name !== 'string') errors.push('profile.name: required')
      const host = typeof d.host === 'string' ? d.host : null
      if (host === null) errors.push('profile.host: required')
      return { valid: errors.length === 0, errors, summary: errors.length === 0 ? [`Site: ${String(d.name)} (${host})`, 'Reads discussions'] : [], host }
    },
    saveDefinition: (host, definition) => {
      const check = this.authoring.validateDefinition(definition)
      const version = this.saved.length + 1
      this.saved.push({ host, definition, version })
      return { id: `profile-${version}`, host, version, valid: check.valid, errors: check.errors }
    },
    hasValidProfile: (host) => this.saved.some((p) => p.host === host)
  }
  constructor() {
    super({ id: 'sites', platform: 'web' })
  }
}

export interface SiteSpec {
  title?: string
  outline: string
  links?: { href: string; text: string }[]
}

/** A page that serves a scripted site and records every call. */
export class SitePage extends FakePage {
  readonly timeouts: (number | undefined)[] = []
  onGoto: () => void = () => undefined
  failOn = new Set<string>()
  /** url → selector → how many elements match; a selector that is not listed matches nothing. */
  matches: Record<string, Record<string, number>> = {}
  /** What a count answers instead of a number (to see how an unusable answer is handled). */
  countAnswer: unknown = undefined
  constructor(readonly site: Record<string, SiteSpec>, readonly redirects: Record<string, string> = {}) {
    super()
  }
  override async goto(url: string, options?: { timeoutMs?: number }): Promise<void> {
    this.log.push(`goto ${url}`)
    this.timeouts.push(options?.timeoutMs)
    this.onGoto()
    if (this.failOn.has(url)) throw new Error(`net::ERR_FAILED ${url}`)
    this.currentUrl = this.redirects[url] ?? url
  }
  override async read<T>(script: string): Promise<T> {
    this.log.push(`read ${script.slice(0, 20)}`)
    if (script.includes('querySelectorAll(cfg.selector)')) {
      this.log.push('count')
      if (this.countAnswer !== undefined) return this.countAnswer as T
      const selector = JSON.parse(/\}\)\(\{"selector":("(?:[^"\\]|\\.)*")\}\)$/.exec(script)?.[1] ?? '""') as string
      return (this.matches[this.currentUrl]?.[selector] ?? 0) as T
    }
    const spec = this.site[this.currentUrl]
    return (spec ? { title: spec.title ?? 'Page', outline: spec.outline, links: spec.links ?? [] } : null) as T
  }
}

export const HOME = 'https://forum.example.com/'
export const FORUM_SITE: Record<string, SiteSpec> = {
  [HOME]: {
    title: 'Example forum',
    outline: 'body\n  nav\n    a[href=/c/general] "General"\n  ul.topics\n    li.topic',
    links: [
      { href: 'https://forum.example.com/c/general', text: 'General discussion' },
      { href: 'https://forum.example.com/new-topic', text: 'New topic' },
      { href: 'https://forum.example.com/logout', text: 'Log out' },
      { href: 'https://forum.example.com/t/9/delete', text: 'Delete my topic' },
      { href: 'https://elsewhere.example.org/forum', text: 'Partner forum' },
      { href: 'https://forum.example.com/latest', text: 'Latest' }
    ]
  },
  'https://forum.example.com/c/general': { title: 'General', outline: 'body\n  div.posts\n    div.post' },
  'https://forum.example.com/new-topic': { title: 'New topic', outline: 'body\n  form#new\n    textarea[name=text]\n    button.submit "Post"' },
  'https://forum.example.com/latest': { title: 'Latest', outline: 'body\n  ul.latest' }
}

export interface Setup {
  w: World
  connector: SiteConnector
  accountId: string
  page: SitePage
  profiles: ProfileService
}

export async function setup(options: { site?: Record<string, SiteSpec>; redirects?: Record<string, string>; ai?: ConstructorParameters<typeof ProfileService>[2]; now?: () => number; groundingBudgetMs?: number } = {}): Promise<Setup> {
  const connector = new SiteConnector()
  const w = makeWorld({ extra: [connector] })
  const web = await w.call('accounts.create', { productId: w.productId, platform: 'web', label: 'Forum login' })
  const page = new SitePage(options.site ?? FORUM_SITE, options.redirects)
  w.t.browser.pages.set(web.id, page)
  const store = new ChannelsStore(w.core.db, w.core.clock, w.core.repos)
  const profiles = new ProfileService(w.core, new AccountsService(w.core, store), options.ai ?? { draftSiteProfile }, { now: options.now, groundingBudgetMs: options.groundingBudgetMs })
  return { w, connector, accountId: web.id, page, profiles }
}

export const draftArgs = (s: Setup, url = HOME) => ({ productId: s.w.productId, accountId: s.accountId, url })
export const writes = (page: FakePage): string[] => page.log.filter((entry) => /^(fill|click|upload)\b/.test(entry))
export const opened = (page: FakePage): string[] => page.log.filter((entry) => entry.startsWith('goto ')).map((entry) => entry.slice(5))
export const refused = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work
  } catch (error) {
    return (error as { code?: string }).code ?? String(error)
  }
  throw new Error('expected a refusal')
}
