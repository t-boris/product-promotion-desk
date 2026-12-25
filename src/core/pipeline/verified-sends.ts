import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { errorMessage } from './util'

/** A confirmed send is the first real proof that the channel can publish and that results can be verified. */
export function markVerified(core: Core, channelId: Id, standalone: boolean, reference: string): void {
  const channels = core.services.channels
  if (!channels) return
  const date = core.clock.now().toISOString().slice(0, 10)
  try {
    channels.markCapabilityVerified(channelId, standalone ? 'publish_post' : 'publish_reply', `Verified by an approved ${standalone ? 'post' : 'reply'} on ${date}`)
    channels.markCapabilityVerified(channelId, 'verify_send', `The publication was found on the platform on ${date} (${reference})`)
  } catch (error) {
    core.log.warn('send', `Could not record the verified capability: ${errorMessage(error)}`, channelId)
  }
}
