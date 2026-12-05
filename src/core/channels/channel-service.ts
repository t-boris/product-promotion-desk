// Channels: connecting an address, assessing what the account can do there, settings and modes (REQ-002, REQ-003).

import { ApiError, type PublishingQuotaInfo } from '../../shared/api'
import { ADDRESS_CORRECTED_REASON, type AccountAddressOffer } from '../../shared/channel-address'
import { CHANNEL_NAME_LIMIT, channelDisplayName, normalizeChannelName } from '../../shared/channel-name'
import { keyPlaceRefusal } from '../../shared/key-place'
import { handleFromProfileUrl, handleKey, profileUrlOf } from '../../shared/people'
import { withDefaultPersonalMix } from '../../shared/personal-account'
import type { Account, CapabilityKey, Channel, ChannelMode, ChannelSettings, Product } from '../../shared/types'
import { DEFAULT_CHANNEL_SETTINGS } from '../../shared/types'
import { connectorForPlatform } from './platforms'
import { isCommunity, ownPlace } from '../pipeline/own-place'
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
  /** Told when a channel took the address of another profile: what the account checks kept of the old address is forgotten (set where the services are wired). */
  onAddressCorrected: ((channelId: string) => void) | null = null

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
    const { connector, target, url, alias } = this.placeFor(account, args.target)
    if (this.store.findDuplicate(productId, account.id, target) || this.store.findDuplicate(productId, account.id, alias)) {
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

  /**
   * Where an address is for an account: the connector that serves it, the channel's target and url, and the connector's own form of the target
   * (`alias`, which an older channel may still carry). Throws, in words, when the account cannot work there.
   */
  private placeFor(account: Account, typedTarget: unknown): { connector: Connector; target: string; url: string; alias: string } {
    // A named platform (DEC-013) accepts a short handle: "@brand" is the address of that handle on the platform.
    const preset = presetFor(account.platform)
    const typed = requireText(typedTarget, 'The channel address')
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

    // A key reads and posts only on its own place: an address that is certainly another one (somebody else's public Page) is said so here, with
    // what does watch it, and not after the first check of a channel that could never work.
    const held = api ? this.store.identityPlace(account.id) : null
    if (api && held?.url && api.isAnotherPlace?.(normalized.url, { id: held.id, url: held.url })) {
      throw new ApiError(
        'another_place',
        keyPlaceRefusal({
          accountLabel: account.label,
          platformLabel: preset?.label ?? account.platform,
          noun: api.keyPlaceNoun ?? 'place',
          name: account.identity ? `“${account.identity}”` : held.url,
          own: held.url,
          address: normalized.url
        })
      )
    }

    // A page of one handle on a named platform is called by its handle ("@brand"), the way its owner says it, not by the address's host and path.
    const target = (preset && handleOf(preset, normalized.url)) || normalized.target
    return { connector, target, url: normalized.url, alias: normalized.target }
  }

  /**
   * Moves a channel to another account of its platform (a channel connected with the wrong login). Everything the channel has stays: it is the
   * same channel. It goes back to setup, as when an account changes how it works (`AccountsService.setAccess`): its abilities start over, it is
   * assessed again, and nothing goes out until the owner activates it; activating takes a first look through the new account, so nothing the
   * old account had noted (a first look, a problem the scheduler would resume after) makes it run before. An approval given for the old account
   * no longer covers a send (the gate binds the account), so nothing the owner approved for one login goes out through another.
   */
  async setAccount(args: { channelId: string; accountId: string }): Promise<Channel> {
    const channel = this.channel(args.channelId)
    const account = this.accounts.account(args.accountId)
    if (account.id === channel.accountId) return channel
    if (account.platform !== channel.platform) {
      throw new ApiError('platform_mismatch', `${account.label} is an account of “${account.platform}”, and this channel is on “${channel.platform}”.`)
    }
    const product = found(() => this.core.repos.product(channel.productId), 'The product')
    const before = this.core.repos.listAccounts().find((a) => a.id === channel.accountId)
    const place = this.placeFor(account, channel.url)
    this.requireMovable(channel, account, place)
    if (before && this.core.services.agent?.working(before.id)) {
      throw new ApiError('agent_running', `The AI is working with ${before.label}. Move the channel when it is done.`)
    }
    // A post the platform holds for its time goes out from the account that handed it over, and only that account can take it back (DEC-077).
    const held = this.store.postsHeldByPlatform(channel.id)
    if (held > 0) {
      throw new ApiError(
        'posts_held',
        `${channelDisplayName(channel)} has ${held} post${held === 1 ? '' : 's'} that ${presetFor(channel.platform)?.label ?? 'the platform'} holds to publish at ${held === 1 ? 'its' : 'their'} time through ${before?.label ?? 'the current account'}. Take ${held === 1 ? 'it' : 'them'} back first (change the time or the text), then move the channel.`
      )
    }
    this.requireFreeRole(account, product, channel.id)
    this.noteSharedUse(account, product)
    const moved = this.store.relocateChannel(channel.id, {
      accountId: account.id,
      connectorId: place.connector.id,
      target: place.target,
      url: place.url,
      capabilities: blankCapabilities(),
      status: channel.status === 'paused' ? 'paused' : 'setup',
      statusDetail: `Moved to ${account.label}. Review what it can do here, then activate the channel.`,
      // Activating takes a first look through the new account (its inbox is its own; another connector names posts its own way), so what is
      // there now is not taken for new, and a channel that had been read does not come back running without the owner's press.
      baselineDoneAt: null,
      inboxBaselineDoneAt: null,
      forgetSchedule: true
    })
    return this.afterMove(moved, `${channelDisplayName(channel)} now works through ${account.label}${before ? ` (it was ${before.label})` : ''}.`)
  }

  /**
   * The account's own address, offered to the channel in two cases and never otherwise, so a channel is never pointed at another place by chance:
   *  - `same_place`: the platform cannot tell whether the channel is the place of the account's key (a newer Facebook Page has two numbers and its
   *    API knows only one);
   *  - `other_profile`: the channel is the owner's own place of this account, and its address names another profile than the account is
   *    (`namesAnotherProfile`): the address is most likely mistyped.
   */
  accountAddress(channelId: unknown): AccountAddressOffer | null {
    const channel = this.channel(channelId)
    const account = this.accounts.account(channel.accountId)
    const held = account.access === 'api' ? this.store.identityPlace(account.id) : null
    const place = held?.url ? { id: held.id, url: held.url } : null
    const connector = this.core.connectors.get(channel.connectorId)
    const name = account.identity ?? account.label
    if (place && connector?.mayBeKeyPlace?.(channel.url, place)) return { kind: 'same_place', name, url: place.url }
    // Who the account is: the place its key names, or the profile of the handle its sign-in showed.
    const own = place?.url ?? account.identityUrl ?? (account.identity ? profileUrlOf(channel.platform, account.identity) : '')
    if (!own || !this.namesAnotherProfile(channel, account, connector, place, own)) return null
    return { kind: 'other_profile', name, url: own }
  }

  /**
   * Whether the channel's address names another profile than its account is, on a channel that is the owner's own place of that account. A
   * community and a page that is only watched are somebody else's, and their address is right as it is. Where the account could still be working
   * at the channel's address, nothing is said either: a key of Meta's shared sign-in may hold several profiles (the channel's address chooses
   * among them), and one browser may act as several, so only a channel whose check did not find the account there counts.
   */
  private namesAnotherProfile(channel: Channel, account: Account, connector: Connector | undefined, place: { id: string; url: string } | null, own: string): boolean {
    if (isCommunity(channel) || !ownPlace(this.core, channel)) return false
    const platform = channel.platform
    const differ = (one: string, other: string): boolean => {
      const [a, b] = [handleFromProfileUrl(platform, one), handleFromProfileUrl(platform, other)]
      return a !== null && b !== null && handleKey(a) !== handleKey(b)
    }
    // A connector whose key names one place knows best when an address is certainly another one (a Page's number proves nothing).
    const another = place && connector?.isAnotherPlace ? connector.isAnotherPlace(channel.url, place) : differ(channel.url, own)
    if (!another) return false
    if (account.access === 'api') {
      // The channel's check found that the key cannot post here and left it to the owner. (A channel that works is 'needs_check' until its first
      // send is confirmed, so 'verified' is not what tells the two apart.)
      return channel.capabilities.find((c) => c.key === 'publish_post')?.status === 'needs_user'
    }
    const check = this.store.lastAccountCheck(channel.id)
    return !(check?.passed && check.seenUrl && !differ(check.seenUrl, channel.url))
  }

  /**
   * Gives a channel the address `accountAddress` offers, keeping its history; it is assessed again with the same account. An approval covers one
   * address, so the posts approved for the old one return to review at once. The address of another profile also forgets what the account checks
   * kept of the old address, and a name that was only the old handle.
   */
  async useAccountAddress(args: { channelId: string }): Promise<Channel> {
    const channel = this.channel(args.channelId)
    const offered = this.accountAddress(channel.id)
    if (!offered) {
      throw new ApiError('invalid_input', `The account of ${channelDisplayName(channel)} names no other address that could be this channel. Check its key again on the account's page if it was changed.`)
    }
    const account = this.accounts.account(channel.accountId)
    const place = this.placeFor(account, offered.url)
    if (place.url === channel.url && place.target === channel.target) return channel
    this.requireMovable(channel, account, place)
    const twin = this.store.findByAddress(channel.productId, place.url, channel.id)
    if (twin) throw new ApiError('duplicate', `${place.url} is already the address of ${channelDisplayName(twin)}, another channel of this product, so this channel cannot take it.`)
    let moved = this.store.relocateChannel(channel.id, {
      accountId: account.id,
      connectorId: place.connector.id,
      target: place.target,
      url: place.url,
      capabilities: blankCapabilities(),
      status: channel.status,
      statusDetail: channel.statusDetail
    })
    if (offered.kind === 'other_profile') {
      // A name the owner gave stays; one that only repeated the old handle would go on showing the mistyped one.
      if (channel.name && handleKey(channel.name) === handleKey(channel.target)) moved = this.store.updateChannel(channel.id, { name: null })
      this.onAddressCorrected?.(channel.id)
    }
    this.core.services.pipeline?.reviewAgainForAddress(channel.id, channel.url, ADDRESS_CORRECTED_REASON)
    return this.afterMove(moved, `${channelDisplayName(channel)} now has the address of ${offered.name}, ${place.url} (it was ${channel.url}).`)
  }

  /** A channel moves only when nothing is in flight and the new place is not another channel of the product already. */
  private requireMovable(channel: Channel, account: Account, place: { target: string; alias: string }): void {
    if (this.assessing.has(channel.id)) throw new ApiError('busy', `${channel.target} is being assessed. Try again in a moment.`)
    if (this.store.hasRunningRun(channel.id)) throw new ApiError('busy', `${channel.target} is being worked on (a read, a check or a send). Try again in a moment.`)
    const open = this.store.unresolvedSends(channel.id)
    if (open > 0) {
      throw new ApiError(
        'unresolved_sends',
        `${channel.target} has ${open} send${open === 1 ? '' : 's'} whose result is not known yet. Check them with the platform first: the result is looked for through the channel's account and address.`
      )
    }
    const taken = this.store.findDuplicate(channel.productId, account.id, place.target) ?? this.store.findDuplicate(channel.productId, account.id, place.alias)
    if (taken && taken.id !== channel.id) throw new ApiError('duplicate', `${place.target} is already connected for this product with ${account.label}.`)
  }

  /** Logs and announces a move, then assesses the channel at once; when that fails the channel keeps the status the move gave it and says why. */
  private async afterMove(moved: Channel, note: string): Promise<Channel> {
    refreshReads(this.core, this.store, moved)
    this.core.log.info('channels', `${note} Its discussions, drafts and history stay. Nothing was posted.`, moved.id)
    this.core.events.changed('channels', 'attention', 'opportunities')
    try {
      return await this.assess(moved.id)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.core.log.warn('channels', reason, moved.id)
      // As any failed assessment: the status stays (a moved channel waits in setup for the owner's press), the detail says what happened.
      const now = this.core.repos.channel(moved.id)
      return now.status === 'paused' ? now : this.save(now, { statusDetail: `${reason} Assess the channel again.` })
    }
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

  /** Two logins of one product on one platform may not play the same role (DEC-010, checked here since DEC-015). */
  private requireFreeRole(account: Account, product: Product, movingChannelId?: string): void {
    if (!account.role) return
    const clash = this.accounts.roleClash(product.id, account.platform, account.id, account.role.name, movingChannelId)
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
