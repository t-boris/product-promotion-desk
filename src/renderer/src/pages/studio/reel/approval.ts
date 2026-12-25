// How a video stands before its approval and its making: what is approved, what still waits, and what is missing. Read once for the whole stage,
// so that its note, its cards and its button say the same.

import type { Reel, ReelScene, ReelServicesView, ReelServiceView, ReelVisual } from '../../../../../shared/reel'
import { chosenService, isApproved, lackOf, scenesOf, siteOnly, type Lack } from './reel-view'

export interface ApprovalStanding {
  scenes: readonly ReelScene[]
  /** Every scene shows the site's own material: the video service is not needed. */
  local: boolean
  /** The visuals that are not approved yet. */
  waiting: readonly ReelVisual[]
  /** The owner approved the whole video as it is now. */
  approved: boolean
  /** The service or the key that is missing; null when none is, or while the services are not known. */
  lack: Lack | null
  /** A voice service is chosen, but none of its voices. */
  noVoice: boolean
  video: ReelServiceView | null
  voice: ReelServiceView | null
}

export function approvalStanding(reel: Reel, services: ReelServicesView | undefined): ApprovalStanding {
  const voice = chosenService(services, 'voice')
  return {
    scenes: scenesOf(reel),
    local: siteOnly(reel),
    waiting: reel.visuals.filter((visual) => !isApproved(visual)),
    approved: reel.approval.state === 'approved',
    lack: lackOf(reel, services),
    noVoice: voice !== null && reel.voice === null,
    video: chosenService(services, 'video'),
    voice
  }
}
