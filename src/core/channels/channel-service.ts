// Channels: connecting an address, assessing what the account can do there, settings and modes (REQ-002, REQ-003).

import { ApiError, type PublishingQuotaInfo } from '../../shared/api'
import { CHANNEL_NAME_LIMIT, channelDisplayName, normalizeChannelName } from '../../shared/channel-name'
import { withDefaultPersonalMix } from '../../shared/personal-account'
import type { Account, CapabilityKey, Channel, ChannelMode, ChannelSettings, Product } from '../../shared/types'
import { DEFAULT_CHANNEL_SETTINGS } from '../../shared/types'
import { connectorForPlatform } from './platforms'
import { nextCheckFor } from '../pipeline/scheduler-timing'
import type { Core } from '../core'
import { UNIVERSAL_CONNECTOR_ID } from '../connector-registry'
import type { Connector, ConnectorContext, NormalizedTarget } from '../ports'
import type { RunResult } from '../runs'
import type { AccountsService } from './accounts'
import { blankCapabilities, blockedCapabilities, find, normalizeAssessment, summarize, withInboxVerdict, withVerified } from './capabilities'
import { browserError, found, requireText } from './errors'
import { assertModeAllowed, modeAfterAssessment } from './mode-rules'
import { addressOnPlatform, expandHandle, handleOf, presetFor } from './presets'
import { channelReads, refreshReads } from './reads'
import { applySettingsPatch } from './settings'
import type { ChannelPatch, ChannelsStore } from './store'

/** How long a send stays on record before its channel can be removed: the account's longest sending limit (a day) counts it until then. */
const SEND_MEMORY_MS = 24 * 60 * 60 * 1000
const NEEDS_YOU_DEFAULT = 'The account needs you: sign in or complete the check in the account browser.'

interface AssessRun extends RunResult {
  channelId: string
}

export class ChannelService {
  private readonly assessing = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly accounts: AccountsService
  ) {}

  /** All channels, or those of one product (DEC-009: channels belong to the product). */
  list(args?: { productId?: string }): Channel[] {
    const all = this.core.repos.listChannels()
    return args?.productId ? all.filter((c) => c.productId === args.productId) : all
  }

  channel(id: unknown): Channel {
    return found(() => this.core.repos.channel(requireText(id, 'The channel')), 'The channel')
  }

  // ───────────── connect ─────────────

  connect(args: { productId: string; accountId: string; target: string; name?: string | null }): Channel {
    const productId = requireText(args.productId, 'The product')
    const product = found(() => this.core.repos.product(productId), 'The product')
    const account = this.accounts.account(args.accountId)
    // A named platform (DEC-013) accepts a short handle: "@brand" is the address of that handle on the platform.
    const preset = presetFor(account.platform)
    const typed = requireText(args.target, 'The channel address')
    const raw = preset ? expandHandle(preset, typed) : typed

    // An account connected with a key works through its platform's API connector, whatever else could serve the address (DEC-055).
    const api = account.access === 'api' ? connectorForPlatform(this.core.connectors, account.platform, 'api') : undefined
    if (account.access === 'api' && (!api || !api.matches(raw))) {
      const guide = api?.channelGuide?.()
      const takes = guide ? ` It takes ${guide.hint.charAt(0).toLowerCase()}${guide.hint.slice(1)} For example: ${guide.example}` : ''
      throw new ApiError('platform_mismatch', `${account.label} works through the ${account.platform} API, and this is not an address it can work with.${takes}`)
    }
    const connector = api ?? this.core.connectors.resolve(raw)
    if (!connector) throw new ApiError('no_connector', 'No connector can handle this address.')
    if (!api && (preset ? connector.id !== UNIVERSAL_CONNECTOR_ID : connector.platform !== account.platform)) {
      throw new ApiError(
        'platform_mismatch',
        `This address belongs to "${connector.platform}", but ${account.label} is a "${account.platform}" account. Create or choose an account for "${connector.platform}".`
      )
    }
    let normalized: NormalizedTarget
    try {
      normalized = connector.normalizeTarget(raw)
    } catch (error) {
      throw new ApiError('invalid_target', error instanceof Error ? error.message : 'This address cannot be used.')
    }
    if (!normalized.target || !normalized.url) throw new ApiError('invalid_target', 'This address cannot be used.')
    if (preset && !addressOnPlatform(preset, normalized.url)) {
      throw new ApiError('platform_mismatch', `This address is not on ${preset.label} (${preset.hosts[0]}), but ${account.label} is a ${preset.label} account. Create or choose an account for the platform the address belongs to.`)
    }

    // A page of one handle on a named platform is called by its handle ("@brand"), the way its owner says it, not by the address's host and path.
    const target = (preset && handleOf(preset, normalized.url)) || normalized.target
    if (this.store.findDuplicate(productId, account.id, target) || this.store.findDuplicate(productId, account.id, normalized.target)) {
      throw new ApiError('duplicate', `${target} is already connected for this product with ${account.label}.`)
    }
    this.requireFreeRole(account, product)
    this.noteSharedUse(account, product)
    const initialSettings = structuredClone(DEFAULT_CHANNEL_SETTINGS)
    const profileKind = account.profileId ? (this.store.profile(account.profileId)?.profile.kind ?? null) : null
    initialSettings.mix = withDefaultPersonalMix(initialSettings.mix, account, profileKind)
    const name = parseChannelName(args.name, target)
    const connected = this.store.insertChannel({
      productId,
      accountId: account.id,
      platform: account.platform,
      connectorId: connector.id,
      target,
      name,
      url: normalized.url,
      settings: initialSettings,
      capabilities: blankCapabilities(),
      statusDetail: 'Not assessed yet. Assess the channel to see what this account can do here.'
    })
    const channel = refreshReads(this.core, this.store, connected)
    this.core.log.info('channels', `Channel connected: ${channelDisplayName(channel)} with ${account.label}. Nothing was posted.`, channel.id)
    this.core.events.changed('channels', 'attention')
    return channel
  }

  /** Sets or clears (null / empty) the owner's display name for a channel. The underlying address (`target` / `url`) stays untouched. */
  rename(args: { channelId: string; name: string | null }): Channel {
    const channel = this.channel(args.channelId)
    const name = parseChannelName(args.name, channel.target)
    if (name === (channel.name ?? null)) return channel
    const updated = this.store.updateChannel(channel.id, { name })
    this.core.log.info('channels', name ? `Channel ${channel.target} renamed to "${name}".` : `Channel ${channel.target} custom name cleared.`, channel.id)
    this.core.events.changed('channels', 'opportunities', 'attention', 'results')
    return updated
  }

  /** Two logins of one product on one platform may not play the same role (DEC-010, checked here since DEC-015). */
  private requireFreeRole(account: Account, product: Product): void {
    if (!account.role) return
    const clash = this.accounts.roleClash(product.id, account.platform, account.id, account.role.name)
    if (clash) {
      throw new ApiError(
        'role_exists',
        `${clash.label}, another login of "${product.name}" on the same platform, already has the role "${clash.role?.name}". Give ${account.label} a different role, or choose another login.`
      )
    }
  }

  /**
   * Accounts are one library (DEC-015): any product's channel may use any account. When the account already serves another
   * product, the shared-account rules apply unchanged: the SendGate counts limits per account across all its channels, and
   * the account has one browser session that only one party (the app for one channel at a time, or the person) controls.
   */
  private noteSharedUse(account: Account, product: Product): void {
    const others = this.core.repos.listChannels().filter((c) => c.accountId === account.id && c.productId !== product.id)
    if (others.length === 0) return
    const names = [...new Set(others.map((c) => this.core.repos.product(c.productId).name))].join('", "')
    this.core.log.warn(
      'channels',
      `${account.label} also serves "${names}" and is now used by "${product.name}". Their sends share one allowance and only one of them can control its browser at a time.`
    )
  }

  // ───────────── assess ─────────────

  /**
   * Looks at the channel through the account's own browser session and records what is possible. It reads only:
   * no test message is ever published (REQ-002), so sending abilities cannot come out 'verified' here.
   */
  async assess(channelId: unknown): Promise<Channel> {
    const channel = this.channel(channelId)
    if (this.assessing.has(channel.id)) throw new ApiError('busy', `${channel.target} is already being assessed.`)
    this.assessing.add(channel.id)
    try {
      const { connector, ctx } = this.core.connectorContext(channel.id)
      await this.core.runs.track<AssessRun>('assess', { channelId: channel.id, productId: channel.productId }, () => this.runAssessment(connector, ctx), { rethrow: true })
    } catch (error) {
      throw browserError(error, { code: 'assess_failed', message: (reason) => `The assessment of ${channel.target} failed: ${reason}` })
    } finally {
      this.assessing.delete(channel.id)
    }
    return this.core.repos.channel(channel.id)
  }

  private async runAssessment(connector: Connector, ctx: ConnectorContext): Promise<AssessRun> {
    const { channel } = ctx
    const at = this.core.clock.now().toISOString()
    const assessed = await connector.assess(ctx)
    const capabilities = withInboxVerdict(normalizeAssessment(channel.capabilities, assessed, at), typeof connector.readInbox === 'function', at)
    const reading = find(capabilities, 'read_posts')

    // Without the ability to even read, the cause is the account (not signed in, a check to solve).
    if (reading?.status === 'needs_user') {
      const detail = reading.detail || NEEDS_YOU_DEFAULT
      await this.classifyLogin(connector, ctx)
      const blocked = blockedCapabilities(channel.capabilities, detail, at)
      this.save(channel, { capabilities: blocked, ...(channel.status === 'paused' ? {} : { status: 'needs_user', statusDetail: detail }) })
      this.core.log.warn('channels', `Assessment of ${channel.target} needs you: ${detail}`, channel.id)
      return { channelId: channel.id, status: 'suspended', summary: `Needs you: ${detail}` }
    }

    // What the connector can read may have changed since the channel was connected (a site profile was added): the channel is told again.
    // Asked with what was just seen: a connector may decide from it (Reddit's refused post list makes the community one the AI watches, DEC-045).
    const reads = channelReads(this.core, { ...channel, capabilities })
    const patch: ChannelPatch = { capabilities, reads }
    if (channel.status === 'needs_user') {
      // The reason it needed the person is gone; monitoring resumes if it had started, else it awaits activation. The answer just given
      // decides, not the stored one: a channel that is read now has no baseline yet and awaits activation, a channel that is not read never will.
      patch.status = channel.baselineDoneAt || !reads ? 'active' : 'setup'
      // A channel the app only looks at in the browser says nothing about itself (DEC-042, DEC-045).
      patch.statusDetail = ''
    }
    if ((patch.status ?? channel.status) === 'setup') patch.statusDetail = 'Assessed. Review the settings, then activate the channel when ready.'
    const fallback = modeAfterAssessment({ mode: channel.mode, capabilities })
    if (fallback.reason) {
      patch.mode = fallback.mode
      this.core.log.warn('channels', `${channel.target} was switched to drafting only. ${fallback.reason}`, channel.id)
    }
    this.save(channel, patch)
    const summary = `Assessed ${channel.target}: ${summarize(capabilities)}.${fallback.reason ? ` Switched to drafting only: ${fallback.reason}` : ''}`
    this.core.log.info('channels', summary, channel.id)
    return { channelId: channel.id, status: 'ok', summary }
  }

  /** Best effort: tells a missing sign-in from a CAPTCHA and updates the account, which feeds the attention list. */
  private async classifyLogin(connector: Connector, ctx: ConnectorContext): Promise<void> {
    try {
      const state = await connector.checkLogin(ctx)
      this.accounts.applyLogin(ctx.account, state)
    } catch (error) {
      this.core.log.warn('channels', `Could not tell why ${ctx.channel.target} needs you: ${error instanceof Error ? error.message : String(error)}`, ctx.channel.id)
    }
  }

  private save(channel: Channel, patch: ChannelPatch): Channel {
    const updated = this.store.updateChannel(channel.id, patch)
    this.core.events.changed('channels', 'attention')
    return updated
  }

  /** Called by the sending service after a confirmed publication: the only way a sending ability becomes 'verified'. */
  markCapabilityVerified(channelId: string, key: CapabilityKey, detail: string): void {
    let channel: Channel
    try {
      channel = this.core.repos.channel(channelId)
    } catch {
      this.core.log.warn('channels', `Could not record a verified capability: the channel ${channelId} no longer exists.`)
      return
    }
    const capabilities = withVerified(channel.capabilities, key, detail.trim() || 'Confirmed by an authorized send.', this.core.clock.now().toISOString())
    this.save(channel, { capabilities })
    this.core.log.info('channels', `${channel.target}: ${key.replace('_', ' ')} is now verified by a real, confirmed send.`, channel.id)
  }

  // ───────────── settings and mode ─────────────

  updateSettings(args: { channelId: string; settings: Partial<ChannelSettings> }): Channel {
    const channel = this.channel(args.channelId)
    const settings = applySettingsPatch(channel.settings, args.settings)
    if (channel.mode === 'auto' && settings.autoCategories.length === 0) {
      throw new ApiError('mode_not_allowed', 'Automatic mode needs at least one automatic category. Switch to another mode first, or keep a category.')
    }
    const updated = this.save(channel, { settings, ...this.rescheduleForInterval(channel, settings) })
    this.core.log.info('channels', `Settings of ${channel.target} updated.`, channel.id)
    return updated
  }

  /**
   * A shorter interval takes effect at once: a channel on "once a day" that the owner moves to "every hour" must not wait out the day. The planned time only ever
   * moves earlier (a longer interval keeps the time already planned and applies from the check after it), and a channel with no planned time (paused, in setup,
   * waiting for the owner) keeps none: the scheduler and the monitor decide those.
   */
  private rescheduleForInterval(channel: Channel, settings: ChannelSettings): Partial<Pick<ChannelPatch, 'nextCheckAt'>> {
    if (settings.checkIntervalMin === channel.settings.checkIntervalMin || channel.nextCheckAt === null) return {}
    const planned = nextCheckFor({ id: channel.id, lastRunAt: channel.lastRunAt, settings }, this.core.clock.now().getTime(), this.core.scheduleJitter)
    return planned < channel.nextCheckAt ? { nextCheckAt: planned } : {}
  }

  setMode(args: { channelId: string; mode: ChannelMode }): Channel {
    const channel = this.channel(args.channelId)
    assertModeAllowed(channel, args.mode)
    if (channel.mode === args.mode) return channel
    const updated = this.save(channel, { mode: args.mode })
    this.core.log.info('channels', `${channel.target} mode: ${channel.mode} -> ${args.mode}.`, channel.id)
    return updated
  }

  /** Remaining daily publishing allowance from the platform API (Threads, Instagram — DEC-096). Read-only. */
  async publishingQuota(channelId: unknown): Promise<PublishingQuotaInfo> {
    const channel = this.channel(channelId)
    let connector: Connector
    let ctx: ConnectorContext
    try {
      const bound = this.core.connectorContext(channel.id)
      connector = bound.connector
      ctx = bound.ctx
    } catch {
      return { supported: false, quota: null, problem: null }
    }
    if (typeof connector.readPublishingQuota !== 'function') return { supported: false, quota: null, problem: null }
    try {
      const quota = await connector.readPublishingQuota(ctx)
      return { supported: true, quota, problem: quota ? null : 'The platform did not report a publishing limit.' }
    } catch (error) {
      return { supported: true, quota: null, problem: error instanceof Error ? error.message : String(error) }
    }
  }

  // ───────────── remove ─────────────

  remove(id: unknown): void {
    const channel = this.channel(id)
    if (this.assessing.has(channel.id)) throw new ApiError('busy', `${channel.target} is being assessed. Try again in a moment.`)
    const open = this.store.unresolvedSends(channel.id)
    if (open > 0) {
      throw new ApiError(
        'unresolved_sends',
        `${channel.target} has ${open} send${open === 1 ? '' : 's'} whose result is not known yet. Check them with the platform first: removing the channel would erase the only record of a message that may be published.`
      )
    }
    // Removal cascades to opportunities, drafts, approvals and sends. The account's hourly and daily limits count the sends of all its channels, so a send
    // of the last day must stay on record until it no longer counts: only then can the channel go with its history (the owner, 2026-11-21: "I can't
    // delete the old channel"). An older send changes no limit, and a channel that is gone can no longer send the same thing twice.
    const last = this.store.latestSendAt(channel.id)
    const memory = last === null ? 0 : Date.parse(last) + SEND_MEMORY_MS
    if (memory > this.core.clock.now().getTime()) {
      throw new ApiError(
        'sent_recently',
        `${channel.target} sent something in the last 24 hours, and the account's limits still count it. It can be removed after ${new Date(memory).toISOString()}. Until then it can be paused.`
      )
    }
    this.store.deleteChannel(channel.id)
    this.core.log.info('channels', `Channel removed: ${channel.target}. Its discussions, drafts and history were deleted with it.`)
    this.core.events.changed('channels', 'attention', 'opportunities', 'results')
  }
}

function parseChannelName(raw: unknown, target: string): string | null {
  if (raw === undefined || raw === null) return null
  if (typeof raw !== 'string') throw new ApiError('invalid_input', 'The channel name must be text.')
  const cleaned = normalizeChannelName(raw)
  if ([...cleaned].some((char) => char.charCodeAt(0) < 32)) {
    throw new ApiError('invalid_input', 'The channel name must not contain control characters.')
  }
  if (cleaned.length > CHANNEL_NAME_LIMIT) {
    throw new ApiError('invalid_input', `The channel name is too long (limit ${CHANNEL_NAME_LIMIT} characters).`)
  }
  if (cleaned === '' || cleaned === target) return null
  return cleaned
}
