// Pure rules identifying personal (human individual) accounts vs business/brand Pages,
// so personal accounts automatically maintain a regular non-promotional posting rhythm
// on the calendar (every 7-14 days, default 10 days) and look like real people rather than pure promo bots.

import type { Account, AccountAccess, MixSetting, PlatformInfo, ProfileKind } from './types'

/** Default cadence (days) for non-promotional personal posts on a human profile account (between 1 and 2 weeks). */
export const DEFAULT_PERSONAL_POST_DAYS = 10

/** Platforms whose official API ONLY supports business/Page/Professional accounts (never personal profiles). */
const BRAND_ONLY_API_PLATFORMS = new Set(['facebook', 'instagram'])

/** Platforms whose official API works cleanly for personal profiles directly (no Page or browser login needed). */
export const PERSONAL_API_PLATFORMS = new Set(['threads'])

/**
 * Default connection options when creating an account inside a Business vs Personal profile:
 * - Business profile: prefers official Platform API wherever the platform supports one; otherwise browser (with page/professional kind if any).
 * - Personal profile: uses Platform API for platforms whose API works cleanly on personal profiles (Threads),
 *   and Web browser (with personal kind: Facebook 'profile' / Instagram 'personal') for personal profiles elsewhere.
 */
export function defaultProfileAccountOptions(
  profileKind: ProfileKind,
  platform: Pick<PlatformInfo, 'platform' | 'api' | 'kinds' | 'signsInWith'> | undefined,
  profileAccounts: readonly Pick<Account, 'id' | 'platform' | 'access'>[] = []
): { access: AccountAccess; kind?: string; signsInVia?: string } {
  if (profileKind === 'business') {
    if (platform?.api) return { access: 'api' }
    const businessKind = platform?.kinds?.find((k) => k.id === 'page' || k.id === 'professional')?.id
    return businessKind ? { access: 'browser', kind: businessKind } : { access: 'browser' }
  }
  if (platform?.api && PERSONAL_API_PLATFORMS.has(platform.platform)) {
    return { access: 'api' }
  }
  const personalKind = platform?.kinds?.find((k) => k.id === 'profile' || k.id === 'personal')?.id
  // Any Instagram account in this profile (browser or API with companion browser) can back Threads sign-in.
  const via = platform?.signsInWith
    ? (profileAccounts.find((a) => a.platform === platform.signsInWith && a.access === 'browser')?.id ??
        profileAccounts.find((a) => a.platform === platform.signsInWith)?.id)
    : undefined
  return {
    access: 'browser',
    ...(personalKind ? { kind: personalKind } : {}),
    ...(via ? { signsInVia: via } : {})
  }
}

/**
 * True when an account represents an individual human person rather than a business/brand Page:
 * - Never true when the account belongs to a Business profile (`profileKind === 'business'`),
 * - Explicitly marked as a personal account (`kind === 'personal'` on Instagram, `kind === 'profile'` on Facebook), OR
 * - Linked to a personal human Profile (`profileId !== null`) and NOT marked as a business/Page (`kind !== 'page' && kind !== 'professional'`)
 *   and NOT a Page/business-only API connection (Facebook Page API, Instagram Professional API, LinkedIn Page API).
 */
export function isPersonalHumanAccount(
  account: Pick<Account, 'platform' | 'kind' | 'profileId' | 'access'> | null | undefined,
  profileKind?: ProfileKind | null
): boolean {
  if (!account) return false
  if (profileKind === 'business') return false
  if (account.kind === 'personal' || account.kind === 'profile') return true
  if (account.kind === 'page' || account.kind === 'professional') return false
  if (account.access === 'api' && BRAND_ONLY_API_PLATFORMS.has(account.platform)) return false
  return account.profileId !== null
}

/**
 * Ensures a channel belonging to a personal human account has a `personal_post` entry in its mix
 * (enabled every `DEFAULT_PERSONAL_POST_DAYS` days) if the owner has not already configured `personal_post`
 * (including explicitly turning it off). Never overrides an existing `personal_post` setting.
 */
export function withDefaultPersonalMix(
  mix: readonly MixSetting[],
  account: Pick<Account, 'platform' | 'kind' | 'profileId' | 'access'> | null | undefined,
  profileKind?: ProfileKind | null
): MixSetting[] {
  if (!isPersonalHumanAccount(account, profileKind)) return [...mix]
  if (mix.some((entry) => entry.kind === 'personal_post')) return [...mix]
  return [...mix, { kind: 'personal_post', enabled: true, everyDays: DEFAULT_PERSONAL_POST_DAYS }]
}
