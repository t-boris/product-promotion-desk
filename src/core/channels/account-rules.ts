// What may be written on an account: each value the owner gives, checked against the platform and against what the application already holds.

import { ApiError } from '../../shared/api'
import type { AccountAccess, PlatformInfo } from '../../shared/types'
import type { Core } from '../core'
import { found, requireText } from './errors'
import { connectorForPlatform, listPlatforms } from './platforms'
import { presetFor } from './presets'
import type { ChannelsStore } from './store'

const MAX_LABEL = 80

/** The name of an account: text, spaces folded, not longer than the limit. */
export function parseLabel(value: unknown): string {
  const label = requireText(value, 'The account name').replace(/\s+/g, ' ')
  if (label.length > MAX_LABEL) throw new ApiError('invalid_input', `The account name is too long (limit ${MAX_LABEL} characters).`)
  return label
}

/** The name of a platform as the owner reads it. */
const platformName = (platform: string): string => presetFor(platform)?.label ?? platform

/** Refuses a platform the application has no connector for. */
export function assertKnownPlatform(core: Core, platform: string): void {
  const known = listPlatforms(core.connectors).map((p) => p.platform)
  if (!known.includes(platform)) {
    throw new ApiError('invalid_input', `Unknown platform "${platform}". Available: ${known.join(', ') || 'none'}.`)
  }
}

/** Refuses a way of working the application does not have for the platform; nothing said is the browser. */
export function assertAccessOffered(core: Core, platform: string, access: AccountAccess | undefined): void {
  if (access !== undefined && access !== 'api' && access !== 'browser') throw new ApiError('invalid_input', 'An account works in its browser or through the platform\'s API.')
  if (access === 'api' && !connectorForPlatform(core.connectors, platform, 'api')) throw new ApiError('invalid_input', `The app has no API connection for "${platform}": this account works in its browser.`)
}

/**
 * The account a login of this platform signs in through (DEC-027), checked: a platform that signs in with another (Threads with Instagram)
 * is made only with an existing account of that platform, and any other platform takes none. Returns its id, or null.
 */
export function signInThrough(core: Core, platform: string, viaId: string | null | undefined, profileId: string | null): string | null {
  const needs = presetFor(platform)?.signsInWith ?? null
  const own = platformName(platform)
  if (!needs) {
    if (viaId) throw new ApiError('invalid_input', `${own} accounts have their own credentials; they do not sign in through another account.`)
    return null
  }
  const wanted = platformName(needs)
  if (!viaId) throw new ApiError('needs_login_account', `${own} signs in with a ${wanted} account. Add the ${wanted} account first, then add this one.`)
  const via = found(() => core.repos.account(requireText(viaId, `The ${wanted} account`)), `The ${wanted} account`)
  if (via.platform !== needs) throw new ApiError('invalid_input', `${own} signs in with a ${wanted} account, but ${via.label} is on ${via.platform}.`)
  if (profileId && via.profileId && via.profileId !== profileId) {
    throw new ApiError('invalid_input', `${via.label} belongs to another profile. A login signs in through an account of its own profile.`)
  }
  return via.id
}

/** The kinds of account the owner can choose from: an account worked through the platform's API has none. */
const kindsToChoose = (info: PlatformInfo | undefined, access: AccountAccess): NonNullable<PlatformInfo['kinds']> => (access === 'api' ? [] : (info?.kinds ?? []))

/** The kind the owner said, checked against the kinds the platform has (DEC-074). Nothing said is null: the application never guesses a kind. */
export function parseKind(core: Core, platform: string, access: AccountAccess, raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null
  const info = listPlatforms(core.connectors).find((p) => p.platform === platform)
  const kinds = kindsToChoose(info, access)
  const kind = kinds.find((k) => k.id === raw)
  if (kind) return kind.id
  throw new ApiError('invalid_input', kinds.length > 0 ? `Choose the kind of the account: ${kinds.map((k) => k.label).join(', or ')}.` : onlyOneKind(info?.label ?? platform))
}

const onlyOneKind = (platform: string): string => `${platform} has one kind of account: there is nothing to choose.`

/** The profile a login may belong to: it exists, and has no other login on this platform (one login per platform for a profile). */
export function profileFor(store: ChannelsStore, profileId: string, platform: string, exceptAccountId: string | null): string {
  const profile = store.profile(requireText(profileId, 'The profile'))?.profile
  if (!profile) throw new ApiError('not_found', 'The profile was not found.')
  const taken = store.accountsOfProfile(profile.id).find((a) => a.platform === platform && a.id !== exceptAccountId)
  if (taken) throw new ApiError('profile_has_account', `The profile "${profile.label}" already has an account on ${platform}: ${taken.label}. A profile has one account per platform; for another account make another profile.`)
  return profile.id
}

export function knownMailbox(store: ChannelsStore, id: string): string {
  if (!store.listMailboxes().some((m) => m.id === id)) throw new ApiError('not_found', 'The mailbox was not found.')
  return id
}
