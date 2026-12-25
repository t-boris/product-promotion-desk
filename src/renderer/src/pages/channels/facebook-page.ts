// What a Facebook Page is filled with, and whose browser it is made in: rules that need no screen.

import type { Account, Product, Profile } from '../../../../shared/types'

/** The texts of the Page, ready to copy. */
export interface PageTexts {
  name: string
  /** The category as it is suggested to the owner, and the word Facebook's own field finds it by. */
  category: string
  categorySearch: string
  bio: string
  website: string
}

/** The Page of a real person: their name, and what they say about themselves. */
function founderTexts(profile: Profile): Omit<PageTexts, 'website'> {
  return {
    name: profile.displayName.trim() || `${profile.firstName} ${profile.lastName}`.trim() || profile.label.trim(),
    category: 'Entrepreneur / Public Figure',
    categorySearch: 'Entrepreneur',
    bio: profile.about.trim() || profile.purpose.trim()
  }
}

/** The Page of a product: what its brand profile says, else what the product itself does. */
function productTexts(profile: Profile | null, product: Product | null): Omit<PageTexts, 'website'> {
  return {
    name: profile?.displayName.trim() || product?.name.trim() || '',
    category: 'Software / App / Product',
    categorySearch: 'Software',
    bio: profile?.about.trim() || product?.description?.trim() || ''
  }
}

export function pageTexts(profile: Profile | null, product: Product | null): PageTexts {
  const texts = profile?.kind === 'personal' ? founderTexts(profile) : productTexts(profile, product)
  return { ...texts, website: profile?.website.trim() || product?.websiteUrl?.trim() || '' }
}

/** The accounts whose browser can make the Page, and what is known about the products they belong to. */
export interface BrowserChoice {
  /** The account the Page belongs to. */
  account: Account
  productId: string | null
  candidates: Account[]
  selected: Account
  productNames: ReadonlyMap<string, string>
}

/** The name of the other product the chosen browser belongs to, or null when it is this product's (or nobody's). */
export function otherProductName({ productId, selected, productNames }: BrowserChoice): string | null {
  if (!selected.productId || !productId || selected.productId === productId) return null
  return productNames.get(selected.productId) ?? 'another product'
}

/** Whether a login of this product (or of none) that works in a browser is already on the list. */
export const hasOwnBrowserLogin = ({ productId, candidates }: BrowserChoice): boolean => candidates.some((c) => c.access === 'browser' && (!productId || c.productId === productId || c.productId === null))

/** Whose login a candidate is, for its line in the list: this account, another product by its name, or nothing to say. */
function ownerOf(candidate: Account, { account, productId, productNames }: BrowserChoice): string | undefined {
  if (candidate.id === account.id) return 'This account'
  return candidate.productId && candidate.productId !== productId ? productNames.get(candidate.productId) : undefined
}

/** One browser of the list: "Brand (This account · Chrome · me@example.com)". */
export function browserOption(candidate: Account, choice: BrowserChoice): string {
  const parts = [ownerOf(candidate, choice), candidate.browser === 'chrome' ? 'Chrome' : 'Internal', candidate.email || candidate.identity]
  return `${candidate.label} (${parts.filter(Boolean).join(' · ')})`
}
