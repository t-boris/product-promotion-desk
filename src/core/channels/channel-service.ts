// Channels: connecting an address, assessing what the account can do there, settings and modes (REQ-002, REQ-003).

import { ApiError, type PublishingQuotaInfo } from '../../shared/api'
import type { AccountAddressOffer } from '../../shared/channel-address'
import { CHANNEL_NAME_LIMIT, channelDisplayName, normalizeChannelName } from '../../shared/channel-name'
import { withDefaultPersonalMix } from '../../shared/personal-account'
import type { CapabilityKey, Channel, ChannelMode, ChannelSettings } from '../../shared/types'
import { DEFAULT_CHANNEL_SETTINGS } from '../../shared/types'
import { nextCheckFor } from '../pipeline/scheduler-timing'
import type { Core } from '../core'
import type { Connector, ConnectorContext } from '../ports'
import { noteSharedUse, requireFreeRole } from './account-sharing'
import type { AccountsService } from './accounts'
import { blankCapabilities, withVerified } from './capabilities'
import { ChannelAssessment } from './channel-assessment'
import { ChannelMoves } from './channel-moves'
import { ChannelPlaces } from './channel-places'
import { requireChannel, saveChannel } from './channel-records'
import { found, requireText } from './errors'
import { assertModeAllowed } from './mode-rules'
import { refreshReads } from './reads'
import { applySettingsPatch } from './settings'
import type { ChannelPatch, ChannelsStore } from './store'

/** How long a send stays on record before its channel can be removed: the account's longest sending limit (a day) counts it until then. */
const SEND_MEMORY_MS = 24 * 60 * 60 * 1000

export class ChannelService {
  private readonly places: ChannelPlaces
  private readonly assessment: ChannelAssessment
  private readonly moves: ChannelMoves
  /** Told when a channel took the address of another profile: what the account checks kept of the old address is forgotten (set where the services are wired). */
  onAddressCorrected: ((channelId: string) => void) | null = null

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly accounts: AccountsService
  ) {
    this.places = new ChannelPlaces(core, store)
    this.assessment = new ChannelAssessment(core, store, accounts)
    this.moves = new ChannelMoves(core, store, { accounts, places: this.places, assessment: this.assessment }, (channelId) => this.onAddressCorrected?.(channelId))
  }

  /** All channels, or those of one product (DEC-009: channels belong to the product). */
  list(args?: { productId?: string }): Channel[] {
    const all = this.core.repos.listChannels()
    return args?.productId ? all.filter((c) => c.productId === args.productId) : all
  }

  channel(id: unknown): Channel {
    return requireChannel(this.core, id)
  }

  // ───────────── connect ─────────────

  connect(args: { productId: string; accountId: string; target: string; name?: string | null }): Channel {
    const productId = requireText(args.productId, 'The product')
    const product = found(() => this.core.repos.product(productId), 'The product')
    const account = this.accounts.account(args.accountId)
    const { connector, target, url, alias } = this.places.placeFor(account, args.target)
    if (this.store.findDuplicate(productId, account.id, target) || this.store.findDuplicate(productId, account.id, alias)) {
      throw new ApiError('duplicate', `${target} is already connected for this product with ${account.label}.`)
    }
    requireFreeRole(this.accounts, account, product)
    noteSharedUse(this.core, account, product)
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
      url,
      settings: initialSettings,
      capabilities: blankCapabilities(),
      statusDetail: 'Not assessed yet. Assess the channel to see what this account can do here.'
    })
    const channel = refreshReads(this.core, this.store, connected)
    this.core.log.info('channels', `Channel connected: ${channelDisplayName(channel)} with ${account.label}. Nothing was posted.`, channel.id)
    this.core.events.changed('channels', 'attention')
    return channel
  }

  /** Moves a channel to another account of its platform; everything the channel has stays (see `ChannelMoves`). */
  setAccount(args: { channelId: string; accountId: string }): Promise<Channel> {
    return this.moves.setAccount(args)
  }

  /** The account's own address, when the channel should perhaps have it. */
  accountAddress(channelId: unknown): AccountAddressOffer | null {
    return this.moves.accountAddress(channelId)
  }

  /** Gives the channel the address `accountAddress` offers. */
  useAccountAddress(args: { channelId: string }): Promise<Channel> {
    return this.moves.useAccountAddress(args)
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

  /** The owner's star: starred channels come first in the Overview's tiles and in the list of channels. Nothing else about the channel changes. */
  setStarred(args: { channelId: string; starred: boolean }): Channel {
    if (typeof args?.starred !== 'boolean') throw new ApiError('invalid_input', 'starred must be true or false')
    const channel = this.channel(args.channelId)
    if (channel.starred === args.starred) return channel
    const updated = this.store.updateChannel(channel.id, { starredAt: args.starred ? this.core.clock.now().toISOString() : null })
    this.core.events.changed('channels')
    return updated
  }

  /**
   * Hides a channel from the Overview's tiles, or shows it there again. Only the tiles: the channel keeps working and stays in Channels, the Feed
   * and everywhere else. Hiding a starred channel takes its star off too (a favourite is not something to hide); showing it again gives no star back.
   */
  setOverviewHidden(args: { channelId: string; hidden: boolean }): Channel {
    if (typeof args?.hidden !== 'boolean') throw new ApiError('invalid_input', 'hidden must be true or false')
    const channel = this.channel(args.channelId)
    if (channel.overviewHidden === args.hidden) return channel
    const updated = this.store.updateChannel(channel.id, { overviewHidden: args.hidden, ...(args.hidden && channel.starred ? { starredAt: null } : {}) })
    this.core.events.changed('channels')
    return updated
  }

  // ───────────── assess ─────────────

  /** Looks at what the account can do on the channel and records it; nothing is ever published for it (see `ChannelAssessment`). */
  assess(channelId: unknown): Promise<Channel> {
    return this.assessment.assess(channelId)
  }

  private save(channel: Channel, patch: ChannelPatch): Channel {
    return saveChannel(this.core, this.store, channel, patch)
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
    if (this.assessment.isAssessing(channel.id)) throw new ApiError('busy', `${channel.target} is being assessed. Try again in a moment.`)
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
