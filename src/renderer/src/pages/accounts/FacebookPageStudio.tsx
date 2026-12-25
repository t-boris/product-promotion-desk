import { useState } from 'react'
import type { Account } from '../../../../shared/types'
import { AccountBlock } from '../channels/AccountBlock'
import { FacebookPageHelper } from '../channels/FacebookPageHelper'
import { pageManagerCandidates } from '../channels/setup-browser'

/** Whose browser the Facebook Page is made in: the one the owner picked, else the first that suits, else the account's own. */
export interface FacebookPageBrowser {
  candidates: Account[]
  active: Account
  pick: (browserId: string) => void
}

export function useFacebookPageBrowser(account: Account, accounts: Account[]): FacebookPageBrowser {
  const [picked, setPicked] = useState<{ forAccountId: string; browserId: string } | null>(null)
  const candidates = account.platform === 'facebook' ? pageManagerCandidates(account, accounts) : []
  const pickedId = picked?.forAccountId === account.id ? picked.browserId : undefined
  const active = (pickedId ? candidates.find((c) => c.id === pickedId) : undefined) ?? candidates[0] ?? account
  return { candidates, active, pick: (browserId) => setPicked({ forAccountId: account.id, browserId }) }
}

/** Creating or filling in a Facebook Page with the AI; only for an account that is, or works for, a Page. */
export function FacebookPageStudio({ account, browser, onOpenAccount }: { account: Account; browser: FacebookPageBrowser; onOpenAccount: (accountId: string) => void }) {
  const { candidates, active, pick } = browser
  const forPage = account.platform === 'facebook' && (account.access === 'api' || account.kind === 'page')
  if (!forPage) return null
  return (
    <AccountBlock
      title="Facebook Page studio (AI)"
      summary={
        active.id === account.id ? (
          <span>
            <span>Uses this account’s browser:</span> <strong data-no-i18n>{active.label}</strong>{' '}
            <span>· create or fill in the Page with AI</span>
          </span>
        ) : (
          <span>
            <span>Managed via</span> <strong data-no-i18n>{active.label}</strong>{' '}
            <span>· create or fill in the Page with AI</span>
          </span>
        )
      }
      testId={`fb-page-studio-${account.id}`}
    >
      <FacebookPageHelper
        account={account}
        candidates={candidates}
        selectedBrowserId={active.id}
        onSelectBrowserId={pick}
        onOpenAccount={onOpenAccount}
      />
    </AccountBlock>
  )
}
