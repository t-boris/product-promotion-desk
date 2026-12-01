// Pure rules for routing API setup links to the right browser session so personal Facebook Developer cookies
// never mix with brand Instagram/Threads sessions, and Threads setup links find the profile's Instagram account.

import type { Account } from '../../../../shared/types'

/** True for Meta Developer Portal / Facebook URLs that use the owner's Facebook developer login rather than a brand Instagram/Threads login. */
export function isMetaDeveloperUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return host === 'developers.facebook.com' || host === 'facebook.com' || host.endsWith('.facebook.com')
  } catch {
    return false
  }
}

/** Product scope tier for picking a related browser account: same product first, unassigned second, other products last. */
function productTier(account: Account, candidate: Account): number {
  if (candidate.id === account.id) return 0
  if (account.productId !== null && candidate.productId === account.productId) return 0
  if (candidate.productId === null) return 1
  return 2
}

/** Facebook accounts that can open Meta Developer Portal or Facebook Page setup links so personal Facebook sessions stay isolated from brand Instagram/Threads sessions. */
export function developerBrowserCandidates(account: Account, accounts: readonly Account[]): Account[] {
  if (account.platform !== 'facebook' && account.platform !== 'instagram' && account.platform !== 'threads') return []
  return accounts
    .filter((a) => a.id !== account.id && a.platform === 'facebook')
    .sort((a, b) => {
      const aProd = productTier(account, a)
      const bProd = productTier(account, b)
      if (aProd !== bProd) return aProd - bProd
      // Personal browser Facebook comes first for Meta Developer Portal and Page creation.
      const aBrowser = a.access === 'browser' ? 0 : 1
      const bBrowser = b.access === 'browser' ? 0 : 1
      if (aBrowser !== bBrowser) return aBrowser - bBrowser
      const aSameProfile = account.profileId !== null && a.profileId === account.profileId ? 0 : 1
      const bSameProfile = account.profileId !== null && b.profileId === account.profileId ? 0 : 1
      if (aSameProfile !== bSameProfile) return aSameProfile - bSameProfile
      const aPersonal = a.kind === 'profile' ? 0 : 1
      const bPersonal = b.kind === 'profile' ? 0 : 1
      if (aPersonal !== bPersonal) return aPersonal - bPersonal
      const aReady = a.status === 'ready' ? 0 : 1
      const bReady = b.status === 'ready' ? 0 : 1
      if (aReady !== bReady) return aReady - bReady
      return a.label.localeCompare(b.label)
    })
}

/**
 * Default developer browser selection for API setup guides:
 * - For Facebook accounts, never silently jump to another product's Facebook login; fall back to this account's own browser (`''`).
 * - For Instagram/Threads, default to the top Facebook developer candidate (already prioritized by same profile/product).
 */
export function defaultDeveloperBrowserId(account: Account, candidates: readonly Account[]): string {
  const first = candidates[0]
  if (!first) return ''
  if (account.platform === 'facebook' && productTier(account, first) > 0) return ''
  return first.id
}

/**
 * Facebook accounts whose browser session can create or fill a Facebook Page for `account` in Facebook Page Studio:
 * - Always includes `account` itself (both `browser` accounts and `api` accounts, which have their own isolated companion browser).
 * - Never prefers another product's Facebook account over `account` itself or a same-product Facebook account.
 * - For a `browser` Facebook account, always puts `account` itself first.
 * - For an `api` Facebook account, prefers a ready same-product personal `browser` Facebook login when one exists; otherwise puts `account` itself first.
 */
export function pageManagerCandidates(account: Account, accounts: readonly Account[]): Account[] {
  if (account.platform !== 'facebook') return []
  const list = accounts.some((a) => a.id === account.id) ? [...accounts] : [account, ...accounts]
  return list
    .filter((a) => a.platform === 'facebook')
    .sort((a, b) => {
      const aProd = productTier(account, a)
      const bProd = productTier(account, b)
      if (aProd !== bProd) return aProd - bProd

      if (aProd === 0) {
        if (account.access === 'browser') {
          const aSelf = a.id === account.id ? 0 : 1
          const bSelf = b.id === account.id ? 0 : 1
          if (aSelf !== bSelf) return aSelf - bSelf
        } else {
          // For a Facebook API account, rank within the same product:
          // 0: ready same-product browser login (personal `profile` kind before others)
          // 1: this account's own companion browser
          // 2: unsigned-in same-product browser login
          // 3: other same-product API accounts
          const rankSameProduct = (c: Account): number => {
            if (c.id !== account.id && c.access === 'browser' && c.status === 'ready') return 0
            if (c.id === account.id) return 1
            if (c.access === 'browser') return 2
            return 3
          }
          const aRank = rankSameProduct(a)
          const bRank = rankSameProduct(b)
          if (aRank !== bRank) return aRank - bRank
        }
      }

      const aBrowser = a.access === 'browser' ? 0 : 1
      const bBrowser = b.access === 'browser' ? 0 : 1
      if (aBrowser !== bBrowser) return aBrowser - bBrowser
      const aPersonal = a.kind === 'profile' ? 0 : 1
      const bPersonal = b.kind === 'profile' ? 0 : 1
      if (aPersonal !== bPersonal) return aPersonal - bPersonal
      const aReady = a.status === 'ready' ? 0 : 1
      const bReady = b.status === 'ready' ? 0 : 1
      if (aReady !== bReady) return aReady - bReady
      return a.label.localeCompare(b.label)
    })
}

/**
 * Companion browser accounts for opening platform-side setup pages:
 * - Threads: Instagram & Threads accounts (including API accounts with companion browsers), prioritizing the Instagram account of the SAME profile.
 * - Instagram: never defaults to another Instagram account (brand Instagram links must stay in this account's own browser so personal & brand Instagram never mix).
 * - Other non-Meta API platforms: same-platform accounts if any.
 */
export function platformBrowserCandidates(account: Account, accounts: readonly Account[]): Account[] {
  if (account.platform === 'facebook' || account.platform === 'instagram') return []
  const allowed = account.platform === 'threads' ? new Set(['instagram', 'threads']) : new Set([account.platform])
  return accounts
    .filter((a) => a.id !== account.id && allowed.has(a.platform))
    .sort((a, b) => {
      const aSameProfile = account.profileId !== null && a.profileId === account.profileId ? 0 : 1
      const bSameProfile = account.profileId !== null && b.profileId === account.profileId ? 0 : 1
      if (aSameProfile !== bSameProfile) return aSameProfile - bSameProfile
      // For Threads, prefer Instagram over another Threads account since Threads signs in via Instagram.
      if (account.platform === 'threads') {
        const aIg = a.platform === 'instagram' ? 0 : 1
        const bIg = b.platform === 'instagram' ? 0 : 1
        if (aIg !== bIg) return aIg - bIg
      }
      const aReady = a.status === 'ready' ? 0 : 1
      const bReady = b.status === 'ready' ? 0 : 1
      if (aReady !== bReady) return aReady - bReady
      return a.label.localeCompare(b.label)
    })
}

/** Chooses which browser session opens a specific setup URL so personal Facebook Developer cookies never mix with brand Instagram/Threads cookies. */
export function setupBrowserForUrl(
  account: Account,
  url: string,
  devBrowser: Account | null,
  platformBrowser: Account | null
): Account {
  if (account.platform === 'facebook') return devBrowser ?? account
  if (account.platform === 'instagram') return isMetaDeveloperUrl(url) ? (devBrowser ?? account) : account
  if (account.platform === 'threads') return isMetaDeveloperUrl(url) ? (devBrowser ?? account) : (platformBrowser ?? account)
  return platformBrowser ?? account
}
