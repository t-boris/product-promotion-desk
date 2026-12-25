// Moving a channel without losing what it has: to another account of its platform, or to the address its account really has.

import { ApiError } from '../../shared/api'
import { ADDRESS_CORRECTED_REASON, type AccountAddressOffer } from '../../shared/channel-address'
import { channelDisplayName } from '../../shared/channel-name'
import { handleKey } from '../../shared/people'
import type { Account, Channel } from '../../shared/types'
import type { Core } from '../core'
import { noteSharedUse, requireFreeRole } from './account-sharing'
import type { AccountsService } from './accounts'
import { blankCapabilities } from './capabilities'
import type { ChannelAssessment } from './channel-assessment'
import type { ChannelPlace, ChannelPlaces } from './channel-places'
import { requireChannel, saveChannel } from './channel-records'
import { found } from './errors'
import { presetFor } from './presets'
import { refreshReads } from './reads'
import type { ChannelsStore } from './store'

export class ChannelMoves {
  private readonly accounts: AccountsService
  private readonly places: ChannelPlaces
  private readonly assessment: ChannelAssessment

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    parts: { accounts: AccountsService; places: ChannelPlaces; assessment: ChannelAssessment },
    /** Told when a channel took the address of another profile. */
    private readonly addressCorrected: (channelId: string) => void
  ) {
    this.accounts = parts.accounts
    this.places = parts.places
    this.assessment = parts.assessment
  }

  /**
   * Moves a channel to another account of its platform (a channel connected with the wrong login). Everything the channel has stays: it is the
   * same channel. It goes back to setup, as when an account changes how it works (`AccountsService.setAccess`): its abilities start over, it is
   * assessed again, and nothing goes out until the owner activates it; activating takes a first look through the new account, so nothing the
   * old account had noted (a first look, a problem the scheduler would resume after) makes it run before. An approval given for the old account
   * no longer covers a send (the gate binds the account), so nothing the owner approved for one login goes out through another.
   */
  async setAccount(args: { channelId: string; accountId: string }): Promise<Channel> {
    const channel = requireChannel(this.core, args.channelId)
    const account = this.accounts.account(args.accountId)
    if (account.id === channel.accountId) return channel
    if (account.platform !== channel.platform) {
      throw new ApiError('platform_mismatch', `${account.label} is an account of “${account.platform}”, and this channel is on “${channel.platform}”.`)
    }
    const product = found(() => this.core.repos.product(channel.productId), 'The product')
    const before = this.core.repos.listAccounts().find((a) => a.id === channel.accountId)
    const place = this.places.placeFor(account, channel.url)
    this.requireMovable(channel, account, place)
    if (before && this.core.services.agent?.working(before.id)) {
      throw new ApiError('agent_running', `The AI is working with ${before.label}. Move the channel when it is done.`)
    }
    this.requireNothingHeld(channel, before)
    requireFreeRole(this.accounts, account, product, channel.id)
    noteSharedUse(this.core, account, product)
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

  /** A post the platform holds for its time goes out from the account that handed it over, and only that account can take it back (DEC-077). */
  private requireNothingHeld(channel: Channel, before: Account | undefined): void {
    const held = this.store.postsHeldByPlatform(channel.id)
    if (held === 0) return
    const [posts, its, it] = held === 1 ? ['post', 'its', 'it'] : ['posts', 'their', 'them']
    const platform = presetFor(channel.platform)?.label ?? 'the platform'
    throw new ApiError(
      'posts_held',
      `${channelDisplayName(channel)} has ${held} ${posts} that ${platform} holds to publish at ${its} time through ${before?.label ?? 'the current account'}. Take ${it} back first (change the time or the text), then move the channel.`
    )
  }

  /** The address `useAccountAddress` would give the channel, or null: see `ChannelPlaces.offeredAddress`. */
  accountAddress(channelId: unknown): AccountAddressOffer | null {
    const channel = requireChannel(this.core, channelId)
    return this.places.offeredAddress(channel, this.accounts.account(channel.accountId))
  }

  /**
   * Gives a channel the address `accountAddress` offers, keeping its history; it is assessed again with the same account. An approval covers one
   * address, so the posts approved for the old one return to review at once. The address of another profile also forgets what the account checks
   * kept of the old address, and a name that was only the old handle.
   */
  async useAccountAddress(args: { channelId: string }): Promise<Channel> {
    const channel = requireChannel(this.core, args.channelId)
    const offered = this.accountAddress(channel.id)
    if (!offered) {
      throw new ApiError('invalid_input', `The account of ${channelDisplayName(channel)} names no other address that could be this channel. Check its key again on the account's page if it was changed.`)
    }
    const account = this.accounts.account(channel.accountId)
    const place = this.places.placeFor(account, offered.url)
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
      this.addressCorrected(channel.id)
    }
    this.core.services.pipeline?.reviewAgainForAddress(channel.id, channel.url, ADDRESS_CORRECTED_REASON)
    return this.afterMove(moved, `${channelDisplayName(channel)} now has the address of ${offered.name}, ${place.url} (it was ${channel.url}).`)
  }

  /** A channel moves only when nothing is in flight and the new place is not another channel of the product already. */
  private requireMovable(channel: Channel, account: Account, place: ChannelPlace): void {
    if (this.assessment.isAssessing(channel.id)) throw new ApiError('busy', `${channel.target} is being assessed. Try again in a moment.`)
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
      return await this.assessment.assess(moved.id)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.core.log.warn('channels', reason, moved.id)
      // As any failed assessment: the status stays (a moved channel waits in setup for the owner's press), the detail says what happened.
      const now = this.core.repos.channel(moved.id)
      return now.status === 'paused' ? now : saveChannel(this.core, this.store, now, { statusDetail: `${reason} Assess the channel again.` })
    }
  }
}
