import { useState } from 'react'
import type { Account, Product, Profile } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { ErrorNote } from '../../ui'
import { pageTexts, type BrowserChoice } from './facebook-page'
import { FacebookPageBrowser, usePersonalLogin } from './FacebookPageBrowser'
import { FacebookPageFields, usePagePictures } from './FacebookPageFields'

interface FacebookPageHelperProps {
  account: Account
  /** Ordered Facebook browser accounts eligible to manage/create/fill this Page (from `pageManagerCandidates`). */
  candidates: Account[]
  /** Optional controlled browser selection (kept in sync with the enclosing AccountBlock summary). */
  selectedBrowserId?: string
  onSelectBrowserId?: (accountId: string) => void
  /** Opens another account (e.g. after creating the owner's personal Facebook login). */
  onOpenAccount?: (accountId: string) => void
}

/** The profile the account belongs to and the product it is for, as far as they are known. */
function usePageOwner(account: Account): { profile: Profile | null; productId: string | null; product: Product | null; productNames: Map<string, string> } {
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const products = useQuery('products.list', undefined, ['products'])
  const profile = account.profileId ? ((profiles.data ?? []).find((p) => p.id === account.profileId) ?? null) : null
  const productId = profile?.productId ?? account.productId
  const product = productId ? ((products.data ?? []).find((p) => p.id === productId) ?? null) : null
  return { profile, productId, product, productNames: new Map((products.data ?? []).map((p) => [p.id, p.name])) }
}

/** The browser that was picked: by the enclosing screen when it controls the choice, else here. */
function usePickedBrowser({ account, candidates, selectedBrowserId, onSelectBrowserId }: FacebookPageHelperProps): { candidates: Account[]; selected: Account; pick: (accountId: string) => void } {
  const [localPicked, setLocalPicked] = useState<{ forAccountId: string; browserId: string } | null>(null)
  const localId = localPicked?.forAccountId === account.id ? localPicked.browserId : undefined
  const pickedId = selectedBrowserId !== undefined ? selectedBrowserId : localId
  const offered = candidates.length > 0 ? candidates : [account]
  return {
    candidates: offered,
    selected: offered.find((c) => c.id === pickedId) ?? offered[0] ?? account,
    pick: (browserId) => (onSelectBrowserId ? onSelectBrowserId(browserId) : setLocalPicked({ forAccountId: account.id, browserId }))
  }
}

function HelperHead({ founder }: { founder: boolean }) {
  return (
    <div className="fb-page-helper-head">
      <strong>{founder ? 'Public Facebook Page for this founder' : 'Facebook Page for this product'}</strong>
      <p className="muted small">
        {founder
          ? 'Facebook requires one real personal account, and lets you create a separate Public Page (Entrepreneur / Public Figure) under it. The AI can create this Page, fill in your bio, website, avatar and cover banner, and then publish through the official Page API.'
          : 'A Facebook Page has no separate email or password — you create and manage it from your existing personal Facebook account. One personal account can manage Pages for all your products and founder profiles.'}
      </p>
    </div>
  )
}

/**
 * Guided Facebook Page Studio for creating and filling a Facebook Page (either an official Business/Product Page
 * or a Personal Founder / Public Figure Page) using the owner's chosen Facebook browser session:
 * - Displays copy-ready Page name, suggested Category, Bio/About, Website, Avatar, and wide Cover banner.
 * - Lets the owner generate Avatar and Cover banner images with AI directly when missing.
 * - Always shows (and lets the owner choose) WHICH Facebook browser session the AI will open, defaulting to this
 *   account's own browser or a ready same-product personal login — never silently jumping to another product's login.
 * - Lets the owner verify live browser sign-in (`accounts.checkBrowserLogin` / `accounts.checkLogin`) right here.
 * - Runs AI browser assistants to create the Page (`create_page`) or fill/update an existing Page (`fill_page`).
 */
export function FacebookPageHelper(props: FacebookPageHelperProps) {
  const { account } = props
  const { profile, productId, product, productNames } = usePageOwner(account)
  const { candidates, selected, pick } = usePickedBrowser(props)
  const pictures = usePagePictures(profile)
  const login = usePersonalLogin(selected, product, productId, props.onOpenAccount)
  const choice: BrowserChoice = { account, productId, candidates, selected, productNames }

  function chooseBrowser(accountId: string): void {
    login.forgetResult()
    pick(accountId)
  }

  return (
    <div className="fb-page-helper" data-testid={`fb-page-helper-${account.id}`}>
      <HelperHead founder={profile?.kind === 'personal'} />
      <FacebookPageFields accountId={account.id} texts={pageTexts(profile, product)} profile={profile} pictures={pictures} />
      <FacebookPageBrowser choice={choice} login={login} onChoose={chooseBrowser} />
      <ErrorNote error={pictures.error ?? login.error} />
    </div>
  )
}
