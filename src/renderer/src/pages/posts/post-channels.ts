// Which channel of the product a post is written for, and what that channel can take. Pure.

import { isPersonalHumanAccount } from '../../../../shared/personal-account'
import { postTypeOfPlatform } from '../../../../shared/quick-post'
import type { Account, Capability, Channel, Id, Profile } from '../../../../shared/types'

/** What a channel says about publishing a post, when it says that it cannot; undefined while it can, or nothing is known. */
export function postRefusalOf(channel: Channel): Capability | undefined {
  const ability = channel.capabilities.find((c) => c.key === 'publish_post')
  return ability?.status === 'unavailable' || ability?.status === 'restricted' ? ability : undefined
}

export const canPost = (channel: Channel): boolean => postRefusalOf(channel) === undefined

/** Writing and suggesting go to a channel: the one the filter is on, else the first one that can take a post. */
export function channelToWriteTo(channels: readonly Channel[], filteredId: Id | null): Channel | undefined {
  return channels.find((c) => c.id === filteredId) ?? channels.find(canPost) ?? channels[0]
}

const takesQuickPosts = (channel: Channel): boolean => postTypeOfPlatform(channel.platform) === 'quick'

/** Where a new post with a finished video starts: on `target` when it shows videos, else on a channel that does, when there is one. */
export function channelForVideo(channels: readonly Channel[], target: Channel): Channel {
  return channels.find((channel) => channel.id === target.id && takesQuickPosts(channel)) ?? channels.filter(canPost).find(takesQuickPosts) ?? target
}

/** True for the channel of a person, not of a business: the AI can also be asked for a post there that promotes nothing. */
export function isPersonalChannel(channel: Channel, accounts: readonly Account[] | undefined, profiles: readonly Profile[] | undefined): boolean {
  const account = accounts?.find((a) => a.id === channel.accountId)
  const profileKind = account?.profileId ? (profiles?.find((p) => p.id === account.profileId)?.kind ?? null) : null
  return isPersonalHumanAccount(account, profileKind) || channel.settings.mix.some((m) => m.kind === 'personal_post' && m.enabled)
}
