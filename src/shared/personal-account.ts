// Pure rules identifying personal (human individual) accounts vs business/brand Pages,
// so personal accounts automatically maintain a regular non-promotional posting rhythm
// on the calendar (every 7-14 days, default 10 days) and look like real people rather than pure promo bots.

import type { Account, MixSetting } from './types'

/** Default cadence (days) for non-promotional personal posts on a human profile account (between 1 and 2 weeks). */
export const DEFAULT_PERSONAL_POST_DAYS = 10

const BRAND_ONLY_API_PLATFORMS = new Set(['facebook', 'instagram', 'linkedin'])

/**
 * True when an account represents an individual human person rather than a business/brand Page:
 * - Explicitly marked as a personal account (`kind === 'personal'` on Instagram, `kind === 'profile'` on Facebook), OR
 * - Linked to a human Profile (`profileId !== null`) and NOT marked as a business/Page (`kind !== 'page' && kind !== 'professional'`)
 *   and NOT a Page/business-only API connection (Facebook Page API, Instagram Professional API, LinkedIn Page API).
 */
export function isPersonalHumanAccount(account: Pick<Account, 'platform' | 'kind' | 'profileId' | 'access'> | null | undefined): boolean {
  if (!account) return false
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
  account: Pick<Account, 'platform' | 'kind' | 'profileId' | 'access'> | null | undefined
): MixSetting[] {
  if (!isPersonalHumanAccount(account)) return [...mix]
  if (mix.some((entry) => entry.kind === 'personal_post')) return [...mix]
  return [...mix, { kind: 'personal_post', enabled: true, everyDays: DEFAULT_PERSONAL_POST_DAYS }]
}
