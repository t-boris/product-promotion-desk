// Where a channel is for the account it works through: the connector that serves an address, and whether the account's own place is another one.

import { ApiError } from '../../shared/api'
import type { AccountAddressOffer } from '../../shared/channel-address'
import { keyPlaceRefusal } from '../../shared/key-place'
import { handleFromProfileUrl, handleKey, profileUrlOf } from '../../shared/people'
import type { Account, Channel } from '../../shared/types'
import { UNIVERSAL_CONNECTOR_ID } from '../connector-registry'
import type { Core } from '../core'
import { isCommunity, ownPlace } from '../pipeline/own-place'
import type { Connector, NormalizedTarget } from '../ports'
import { requireText } from './errors'
import { connectorForPlatform } from './platforms'
import { addressOnPlatform, expandHandle, handleOf, presetFor } from './presets'
import type { ChannelsStore } from './store'

/** Where an address is: the connector that serves it, the channel's target and url, and the connector's own form of the target. */
export interface ChannelPlace {
  connector: Connector
  target: string
  url: string
  alias: string
}

/** The place a key names on its platform. */
interface KeyPlace {
  id: string
  url: string
}

type Preset = NonNullable<ReturnType<typeof presetFor>>

function normalizedAddress(connector: Connector, raw: string): NormalizedTarget {
  let normalized: NormalizedTarget
  try {
    normalized = connector.normalizeTarget(raw)
  } catch (error) {
    throw new ApiError('invalid_target', error instanceof Error ? error.message : 'This address cannot be used.')
  }
  if (!normalized.target || !normalized.url) throw new ApiError('invalid_target', 'This address cannot be used.')
  return normalized
}

/** Whether two addresses are certainly profiles of two different handles; an address that names no handle proves nothing. */
function differentProfiles(platform: string, one: string, other: string): boolean {
  const [a, b] = [handleFromProfileUrl(platform, one), handleFromProfileUrl(platform, other)]
  return a !== null && b !== null && handleKey(a) !== handleKey(b)
}

/** The profile of the handle the account's sign-in showed; empty when it is not known. */
function profileOf(account: Account, platform: string): string {
  return account.identityUrl ?? (account.identity ? profileUrlOf(platform, account.identity) : '')
}

export class ChannelPlaces {
  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore
  ) {}

  /**
   * Where an address is for an account: the connector that serves it, the channel's target and url, and the connector's own form of the target
   * (`alias`, which an older channel may still carry). Throws, in words, when the account cannot work there.
   */
  placeFor(account: Account, typedTarget: unknown): ChannelPlace {
    // A named platform (DEC-013) accepts a short handle: "@brand" is the address of that handle on the platform.
    const preset = presetFor(account.platform)
    const typed = requireText(typedTarget, 'The channel address')
    const raw = preset ? expandHandle(preset, typed) : typed

    // An account connected with a key works through its platform's API connector, whatever else could serve the address (DEC-055).
    const connector = account.access === 'api' ? this.keyConnector(account, raw) : this.browserConnector(account, preset, raw)
    const normalized = normalizedAddress(connector, raw)
    if (preset && !addressOnPlatform(preset, normalized.url)) {
      throw new ApiError('platform_mismatch', `This address is not on ${preset.label} (${preset.hosts[0]}), but ${account.label} is a ${preset.label} account. Create or choose an account for the platform the address belongs to.`)
    }
    if (account.access === 'api') this.requireKeyPlace(account, connector, normalized.url)

    // A page of one handle on a named platform is called by its handle ("@brand"), the way its owner says it, not by the address's host and path.
    const target = (preset && handleOf(preset, normalized.url)) || normalized.target
    return { connector, target, url: normalized.url, alias: normalized.target }
  }

  private keyConnector(account: Account, raw: string): Connector {
    const api = connectorForPlatform(this.core.connectors, account.platform, 'api')
    if (api?.matches(raw)) return api
    const guide = api?.channelGuide?.()
    const takes = guide ? ` It takes ${guide.hint.charAt(0).toLowerCase()}${guide.hint.slice(1)} For example: ${guide.example}` : ''
    throw new ApiError('platform_mismatch', `${account.label} works through the ${account.platform} API, and this is not an address it can work with.${takes}`)
  }

  private browserConnector(account: Account, preset: Preset | undefined, raw: string): Connector {
    const connector = this.core.connectors.resolve(raw)
    if (!connector) throw new ApiError('no_connector', 'No connector can handle this address.')
    if (preset ? connector.id !== UNIVERSAL_CONNECTOR_ID : connector.platform !== account.platform) {
      throw new ApiError(
        'platform_mismatch',
        `This address belongs to "${connector.platform}", but ${account.label} is a "${account.platform}" account. Create or choose an account for "${connector.platform}".`
      )
    }
    return connector
  }

  /**
   * A key reads and posts only on its own place: an address that is certainly another one (somebody else's public Page) is said so here, with
   * what does watch it, and not after the first check of a channel that could never work.
   */
  private requireKeyPlace(account: Account, api: Connector, address: string): void {
    const held = this.store.identityPlace(account.id)
    if (!held?.url || !api.isAnotherPlace?.(address, { id: held.id, url: held.url })) return
    throw new ApiError(
      'another_place',
      keyPlaceRefusal({
        accountLabel: account.label,
        platformLabel: presetFor(account.platform)?.label ?? account.platform,
        noun: api.keyPlaceNoun ?? 'place',
        name: account.identity ? `“${account.identity}”` : held.url,
        own: held.url,
        address
      })
    )
  }

  /**
   * The account's own address, offered to the channel in two cases and never otherwise, so a channel is never pointed at another place by chance:
   *  - `same_place`: the platform cannot tell whether the channel is the place of the account's key (a newer Facebook Page has two numbers and its
   *    API knows only one);
   *  - `other_profile`: the channel is the owner's own place of this account, and its address names another profile than the account is
   *    (`namesAnotherProfile`): the address is most likely mistyped.
   */
  offeredAddress(channel: Channel, account: Account): AccountAddressOffer | null {
    const place = this.keyPlaceOf(account)
    const connector = this.core.connectors.get(channel.connectorId)
    const name = account.identity ?? account.label
    if (place && connector?.mayBeKeyPlace?.(channel.url, place)) return { kind: 'same_place', name, url: place.url }
    // Who the account is: the place its key names, else the profile it is signed in as.
    const own = place?.url ?? profileOf(account, channel.platform)
    if (!own || !this.namesAnotherProfile(channel, account, place, own)) return null
    return { kind: 'other_profile', name, url: own }
  }

  private keyPlaceOf(account: Account): KeyPlace | null {
    const held = account.access === 'api' ? this.store.identityPlace(account.id) : null
    return held?.url ? { id: held.id, url: held.url } : null
  }

  /**
   * Whether the channel's address names another profile than its account is, on a channel that is the owner's own place of that account. A
   * community and a page that is only watched are somebody else's, and their address is right as it is. Where the account could still be working
   * at the channel's address, nothing is said either: a key of Meta's shared sign-in may hold several profiles (the channel's address chooses
   * among them), and one browser may act as several, so only a channel whose check did not find the account there counts.
   */
  private namesAnotherProfile(channel: Channel, account: Account, place: KeyPlace | null, own: string): boolean {
    if (isCommunity(channel) || !ownPlace(this.core, channel)) return false
    // A connector whose key names one place knows best when an address is certainly another one (a Page's number proves nothing).
    const connector = this.core.connectors.get(channel.connectorId)
    const another = place && connector?.isAnotherPlace ? connector.isAnotherPlace(channel.url, place) : differentProfiles(channel.platform, channel.url, own)
    if (!another) return false
    if (account.access === 'api') {
      // The channel's check found that the key cannot post here and left it to the owner. (A channel that works is 'needs_check' until its first
      // send is confirmed, so 'verified' is not what tells the two apart.)
      return channel.capabilities.find((c) => c.key === 'publish_post')?.status === 'needs_user'
    }
    return !this.checkFoundAccountAt(channel)
  }

  /** Whether the channel's last account check found the account at the channel's own address. */
  private checkFoundAccountAt(channel: Channel): boolean {
    const check = this.store.lastAccountCheck(channel.id)
    return Boolean(check?.passed && check.seenUrl && !differentProfiles(channel.platform, check.seenUrl, channel.url))
  }
}
