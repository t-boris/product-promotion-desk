// Reading and saving one channel, as every part of the channels' work does it.

import type { Channel } from '../../shared/types'
import type { Core } from '../core'
import { found, requireText } from './errors'
import type { ChannelPatch, ChannelsStore } from './store'

/** The channel of an id that came from outside; refused in words when it is missing or unknown. */
export function requireChannel(core: Core, id: unknown): Channel {
  return found(() => core.repos.channel(requireText(id, 'The channel')), 'The channel')
}

/** Saves what changed on a channel and tells the screens that show it. */
export function saveChannel(core: Core, store: ChannelsStore, channel: Channel, patch: ChannelPatch): Channel {
  const updated = store.updateChannel(channel.id, patch)
  core.events.changed('channels', 'attention')
  return updated
}
