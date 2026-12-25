import type { Db } from '../../core/db/database'
import type {
  ActivityBatch,
  Clock,
  Connector,
  ConnectorContext,
  LoginState,
  NormalizedTarget,
  ProfileAuthoring,
  PublishedRef,
  PublishOutcome,
  PublishRequest,
  RemoteComment,
  RemoteDiscussion,
  SendTicket
} from '../../core/ports'
import type { Capability, Channel, MetricReading } from '../../shared/types'
import { CapabilityBuilder } from '../capabilities'
import { gateProbeScript, type GateProbe } from '../page-scripts'
import { errorMessage } from '../text'
import { addressOf } from './address'
import { assessUnreadChannel, assessWithProfile } from './assessment'
import { findPublishedInBrowser } from './browser-lookup'
import { BROWSER_VERIFY_PLATFORMS } from './browser-verify'
import { describeProfileFormat, summarizeProfile } from './format'
import { matchesAnyGlob } from './glob'
import { findInOwnContent } from './own-content'
import type { SiteProfile } from './profile'
import { readItems, readMetrics, trustedUrl, type LoginProbe } from './profile-page'
import { failed, publishOnPage, publishValues, requestProblem } from './publish-flow'
import { loginProbeScript, type RawItem } from './reader'
import { checkSessionWithoutProfile } from './session-check'
import { ProfileStore, type ProfileProvider, type StoredProfile } from './store'
import { validateProfile } from './validate'

export { addressOf } from './address'

export const UNIVERSAL_VERSION = '1'

export interface UniversalOptions {
  sleep?: (ms: number) => Promise<void>
  /** Pause between page loads while collecting activity. */
  pacingMs?: number
  verifyTimeoutMs?: number
  pollMs?: number
}

/**
 * Connector for sites without a prepared connector. It works only from a validated declarative profile and
 * claims a capability only when it was actually observed. Without a valid profile every capability stays
 * 'needs_check' with guidance — never 'verified'.
 */
export class UniversalConnector implements Connector {
  readonly id = 'universal'
  readonly platform = 'web'
  readonly version = UNIVERSAL_VERSION
  readonly label = 'Other website'

  /** Lets the core describe, validate and store site profiles (DEC-009) without importing this connector's code. */
  readonly authoring: ProfileAuthoring = {
    describeFormat: () => describeProfileFormat(),
    validateDefinition: (definition) => {
      const result = validateProfile(definition)
      const rawHost = typeof (definition as { host?: unknown } | null)?.host === 'string' ? (definition as { host: string }).host.trim().toLowerCase() : ''
      return { valid: result.valid, errors: result.errors, summary: result.profile ? summarizeProfile(result.profile) : [], host: result.profile?.host ?? (rawHost || null) }
    },
    saveDefinition: (host, definition) => {
      if (!this.store) throw new Error('Profile storage is not available')
      const declared = typeof (definition as { host?: unknown } | null)?.host === 'string' ? (definition as { host: string }).host.trim().toLowerCase() : ''
      if (declared !== host.trim().toLowerCase()) throw new Error(`The profile is for ${declared || 'no host'}, not for ${host}.`)
      const saved = this.store.save(definition)
      return { id: saved.id, host: saved.host, version: saved.version, valid: saved.valid, errors: saved.errors }
    },
    hasValidProfile: (host) => Boolean(this.profiles?.forHost(host).valid),
    // What the core checks a draft against: the item selectors the profile relies on for this page. Comments only matter
    // on the pages the profile itself calls discussion pages.
    partsOnPage: (definition, url) => {
      const profile = validateProfile(definition).profile
      if (!profile) return { discussions: null, comments: null }
      return { discussions: profile.discussions.itemSelector, comments: matchesAnyGlob(profile.discussionUrls, url) ? profile.comments.itemSelector : null }
    }
  }

  private profiles: ProfileProvider | null = null
  private store: ProfileStore | null = null
  private readonly sleep: (ms: number) => Promise<void>
  private readonly pacingMs: number
  private readonly verifyTimeoutMs: number
  private readonly pollMs: number

  constructor(options: UniversalOptions = {}) {
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
    this.pacingMs = options.pacingMs ?? 500
    this.verifyTimeoutMs = options.verifyTimeoutMs ?? 15_000
    this.pollMs = options.pollMs ?? 500
  }

  /** Called by the core's channels module: profiles live in the application database (connector_profiles). */
  bindStorage(storage: { db: Db; clock: Clock }): void {
    this.store = new ProfileStore(storage.db, storage.clock)
    this.profiles = this.store
  }

  /** Validates and stores a profile definition as the next version of its host. */
  saveProfile(definition: unknown): StoredProfile {
    if (!this.store) throw new Error('Profile storage is not available')
    return this.store.save(definition)
  }

  listProfiles(host?: string): StoredProfile[] {
    return this.store?.list(host) ?? []
  }

  matches(input: string): boolean {
    return /^https?:\/\//i.test(input.trim())
  }

  normalizeTarget(input: string): NormalizedTarget {
    const text = input.trim()
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^https?:\/\//i.test(text)) throw new Error('Only http and https addresses are supported')
    if (/^(javascript|data|file|blob|about|mailto|vbscript):/i.test(text)) throw new Error('Only http and https addresses are supported')
    let url: URL
    try {
      url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
    } catch {
      throw new Error(`Not a valid web address: ${input}`)
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http and https addresses are supported')
    if (url.username || url.password) throw new Error('Addresses with embedded credentials are not accepted')
    url.hash = ''
    return { target: addressOf(url.href), url: url.href }
  }

  /** The login page depends on the site's profile; the channels module falls back to the channel address. */
  loginUrl(): string {
    return ''
  }

  /**
   * It reads a channel its site profile describes: a valid profile for the host whose channel pages include the channel's address. Any other
   * channel is for the owner's own posts (DEC-034): a profile written for the groups of a site says nothing about a page of the same site.
   */
  readsChannel(channel: Channel): boolean {
    try {
      const profile = this.profiles?.forHost(new URL(channel.url).hostname).valid?.profile
      return profile != null && matchesAnyGlob(profile.channelUrls, channel.url)
    } catch {
      return false
    }
  }

  /**
   * Browser-only social channels (Facebook profiles/groups, Instagram profiles, browser Threads/X/LinkedIn) have no CSS site profile
   * for monitoring, yet the application can open the destination page read-only in the account browser to check whether an approved
   * standalone post appeared after it was sent.
   */
  findsOwnPosts(channel: Channel): boolean {
    return BROWSER_VERIFY_PLATFORMS.has(channel.platform)
  }

  // ───────────────────────────── Profile lookup ─────────────────────────────

  private lookup(ctx: ConnectorContext): { valid: StoredProfile | null; latest: StoredProfile | null } {
    const hostname = new URL(ctx.channel.url).hostname
    return this.profiles?.forHost(hostname) ?? { valid: null, latest: null }
  }

  private requireProfile(ctx: ConnectorContext): SiteProfile {
    const { valid, latest } = this.lookup(ctx)
    if (valid?.profile) return valid.profile
    throw new Error(
      latest && !latest.valid
        ? `The newest site profile for this site is invalid (${latest.errors[0] ?? 'see validation errors'}); fix it first.`
        : 'There is no site profile for this site yet, so nothing can be read or sent automatically.'
    )
  }

  // ───────────────────────────── Login ─────────────────────────────

  async checkLogin(ctx: ConnectorContext): Promise<LoginState> {
    // An account of a named platform is checked before any channel exists, so before any site profile does: the browser itself
    // is asked, by looking at where the platform's page lets it in.
    const { valid, latest } = this.lookup(ctx)
    if (!valid && !latest) {
      return ctx.session.withAgentControl(`login:${ctx.account.id}`, (page) => checkSessionWithoutProfile(page, ctx.channel.url, this.sleep))
    }
    const profile = this.requireProfile(ctx)
    return ctx.session.withAgentControl(`login:${ctx.account.id}`, async (page) => {
      await page.goto(ctx.channel.url, { timeoutMs: 30_000 })
      const gate = await page.read<GateProbe>(gateProbeScript())
      const probe = await page.read<LoginProbe>(loginProbeScript(profile.login))
      if (gate.captcha || probe.captcha) return { loggedIn: false, identity: null, captcha: true, signal: gate.captcha ? gate.signal : 'the site profile\'s own check marker is on the page' }
      return { loggedIn: probe.loggedIn, identity: probe.loggedIn && probe.identity ? probe.identity : null, captcha: false }
    })
  }

  // ───────────────────────────── Assessment ─────────────────────────────

  async assess(ctx: ConnectorContext): Promise<Capability[]> {
    const b = new CapabilityBuilder(ctx.clock.now())
    const { valid, latest } = this.lookup(ctx)
    const profile = valid?.profile
    if (!profile || !this.readsChannel(ctx.channel)) {
      return assessUnreadChannel(b, { host: new URL(ctx.channel.url).hostname, valid, latest, canVerifyOwn: this.findsOwnPosts(ctx.channel) })
    }
    return ctx.session.withAgentControl(`assess:${ctx.channel.id}`, (page) => assessWithProfile(b, page, profile, ctx))
  }

  // ───────────────────────────── Reading ─────────────────────────────

  async fetchActivity(ctx: ConnectorContext, options: { limit: number }): Promise<ActivityBatch> {
    const profile = this.requireProfile(ctx)
    return ctx.session.withAgentControl(`monitor:${ctx.channel.id}`, async (page) => {
      const items = (await readItems(page, profile, profile.discussions, ctx.channel.url, options.limit)).filter((i) => i.id)
      const discussions: RemoteDiscussion[] = []
      const seen = new Set<string>()
      for (const item of items) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
        const url = trustedUrl(profile, item.permalink) ? item.permalink : ctx.channel.url
        let comments: RemoteComment[] = []
        if (url !== ctx.channel.url) {
          if (this.pacingMs > 0) await this.sleep(this.pacingMs)
          // A thread that cannot be read fails the batch: a partial baseline would make old comments look new.
          comments = this.toComments(profile, await readItems(page, profile, profile.comments, url, 500), url)
        }
        discussions.push({ externalId: item.id, url, title: item.title, author: item.author, body: item.body, postedAt: isoTime(item.time), comments })
      }
      return { discussions, fetchedAt: ctx.clock.now().toISOString() }
    })
  }

  private toComments(profile: SiteProfile, items: RawItem[], discussionUrl: string): RemoteComment[] {
    const seen = new Set<string>()
    const out: RemoteComment[] = []
    for (const item of items) {
      if (!item.id || seen.has(item.id) || !item.body) continue
      seen.add(item.id)
      out.push({
        externalId: item.id,
        parentExternalId: item.parentId || null,
        author: item.author,
        body: item.body,
        url: trustedUrl(profile, item.permalink) ? item.permalink : `${discussionUrl}#${item.id}`,
        postedAt: isoTime(item.time)
      })
    }
    return out
  }

  async fetchThread(ctx: ConnectorContext, discussionExternalId: string): Promise<RemoteDiscussion | null> {
    // Threads are located through the channel listing: the profile does not promise stable per-thread addresses.
    const batch = await this.fetchActivity(ctx, { limit: 100 })
    return batch.discussions.find((d) => d.externalId === discussionExternalId) ?? null
  }

  async fetchMetrics(ctx: ConnectorContext): Promise<MetricReading[]> {
    const profile = this.requireProfile(ctx)
    if (!profile.metrics || profile.metrics.length === 0) return []
    return ctx.session.withAgentControl(`metrics:${ctx.channel.id}`, (page) => readMetrics(page, profile, ctx.channel.url))
  }

  // ───────────────────────────── Publishing ─────────────────────────────

  async publish(ctx: ConnectorContext, ticket: SendTicket, request: PublishRequest): Promise<PublishOutcome> {
    ctx.tickets.assertValid(ticket, { accountId: ctx.account.id, destination: request.destination })
    let profile: SiteProfile
    try {
      profile = this.requireProfile(ctx)
    } catch (error) {
      return failed(errorMessage(error))
    }
    const flow = request.kind === 'post' ? profile.publish?.post : profile.publish?.reply
    if (!flow) return failed(`The site profile defines no steps for publishing a ${request.kind}.`)
    const problem = requestProblem(profile, request)
    if (problem) return failed(problem)

    const send = { profile, flow, values: publishValues(ctx, request), ticket, identity: ctx.account.identity }
    const wait = { sleep: this.sleep, pollMs: this.pollMs, verifyTimeoutMs: this.verifyTimeoutMs }
    try {
      return await ctx.session.withAgentControl(`publish:${ctx.channel.id}`, (page) => publishOnPage(page, request.destination, send, wait))
    } catch (error) {
      return failed(errorMessage(error))
    }
  }

  async findPublished(ctx: ConnectorContext, request: PublishRequest): Promise<PublishedRef | null> {
    const { valid } = this.lookup(ctx)
    if ((!valid?.profile || !this.readsChannel(ctx.channel)) && this.findsOwnPosts(ctx.channel)) {
      return findPublishedInBrowser(ctx, request, { sleep: this.sleep, lookWaitMs: this.pollMs * 2 })
    }
    return findInOwnContent(ctx, this.requireProfile(ctx), request)
  }
}

function isoTime(value: string): string | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}
