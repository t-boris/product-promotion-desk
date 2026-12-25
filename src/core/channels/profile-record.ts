// The stored record of a profile, as the services that work on profiles share it: finding it, and what stays when only a part of it changes.

import type { Profile } from '../../shared/types'
import { found, requireText } from './errors'
import type { ChannelsStore } from './store'

export type ProfileRecord = NonNullable<ReturnType<ChannelsStore['profile']>>

export function existingProfile(store: ChannelsStore, id: unknown): ProfileRecord {
  return found(() => {
    const row = store.profile(requireText(id, 'The profile'))
    if (!row) throw new Error('not found')
    return row
  }, 'The profile')
}

type CarriedParts = Pick<Profile, 'kind' | 'label' | 'productId' | 'role' | 'platforms' | 'purpose' | 'strategy' | 'reasons'>

/** The parts of a profile that stay as they are when only its status or picture changes. */
export function carriedParts(profile: Profile): CarriedParts {
  return { kind: profile.kind, label: profile.label, productId: profile.productId, role: profile.role, platforms: profile.platforms, purpose: profile.purpose, strategy: profile.strategy, reasons: profile.reasons }
}
