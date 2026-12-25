// What one press on a group says of each version (DEC-032): the version by its channel, and what was done with it or why it was left alone.

import { channelDisplayName } from '../../shared/channel-name'
import { platformLabel } from '../../shared/post-format'
import type { Channel, Opportunity, PostGroupResult } from '../../shared/types'

/** What happened to a version, before it is said which version that was. */
export type VersionResult = Omit<PostGroupResult, 'opportunityId' | 'channelLabel'>

export const done = (reason: string): VersionResult => ({ status: 'done', reason })
export const skipped = (reason: string): VersionResult => ({ status: 'skipped', reason })
export const failed = (reason: string): VersionResult => ({ status: 'failed', reason })

export const resultOf = (opp: Opportunity, channelLabel: string, result: VersionResult): PostGroupResult => ({ opportunityId: opp.id, channelLabel, ...result })

export const labelOf = (channel: Channel): string => `${platformLabel(channel.platform)} ${channelDisplayName(channel)}`
