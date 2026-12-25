import { useMemo, useState } from 'react'
import type { Account } from '../../../../shared/types'
import { defaultDeveloperBrowserId, developerBrowserCandidates, platformBrowserCandidates } from './setup-browser'

/** One choice of a browser for setup pages: the accounts it can be made from, the one in use ('' is the account's own browser), and choosing another. */
export interface BrowserSelection {
  candidates: Account[]
  activeId: string
  browser: Account | null
  pick: (id: string) => void
}

/** A choice counts only for the account it was made for, and falls back to the account's own browser when the chosen account is gone. */
function useBrowserSelection(accountId: string, candidates: Account[], byDefault: string): BrowserSelection {
  const [picked, setPicked] = useState<{ forAccountId: string; id: string } | null>(null)
  const pickedId = picked?.forAccountId === accountId ? picked.id : null
  const browser = candidates.find((c) => c.id === (pickedId ?? byDefault)) ?? null
  return { candidates, activeId: browser?.id ?? '', browser, pick: (id) => setPicked({ forAccountId: accountId, id }) }
}

/** The browsers the setup links of an account's key open in: one for the developer portal, one for the platform's own pages. */
export function useSetupBrowsers(account: Account, accounts: Account[]): { developer: BrowserSelection; platform: BrowserSelection } {
  const devCandidates = useMemo(() => developerBrowserCandidates(account, accounts), [account.id, account.platform, account.profileId, account.productId, accounts])
  const platCandidates = useMemo(() => platformBrowserCandidates(account, accounts), [account.id, account.platform, account.profileId, accounts])
  const developer = useBrowserSelection(account.id, devCandidates, defaultDeveloperBrowserId(account, devCandidates))
  const platform = useBrowserSelection(account.id, platCandidates, platCandidates[0]?.id ?? '')
  return { developer, platform }
}
