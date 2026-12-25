import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { kindLabel } from '../../../../shared/connection-guide'
import type { Account, Mailbox, PlatformInfo, VaultStatus } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { tabAfterKey } from '../../tab-keys'
import { AccountBrowser } from '../channels/AccountBrowser'
import { AccountHeader } from '../channels/AccountHeader'
import { AccountMore } from '../channels/AccountMore'
import { AccountProfileLine } from '../channels/AccountProfileLine'
import { AccountStatusLine } from '../channels/AccountStatus'
import { platformLabel } from '../channels/model'
import { platformMismatch } from '../channels/platform-hint'
import { RoleEditor } from '../channels/RoleEditor'
import { signInStateOf } from './account-sign-in'
import { AccountHealth } from './AccountHealth'
import { ACCOUNT_TABS, ACCOUNT_TAB_LABEL, DEFAULT_ACCOUNT_TAB, type AccountTab } from './accounts-groups'
import { AccountSignInPanel } from './AccountSignInPanel'
import { useFacebookPageBrowser } from './FacebookPageStudio'

interface AccountDetailProps {
  account: Account
  platforms: PlatformInfo[]
  mailboxes: Mailbox[]
  vault: VaultStatus | undefined
  onOpenProfile: (profileId: string) => void
  onOpenAccount: (accountId: string) => void
  onOpenMail?: (accountId: string) => void
}

/**
 * One account (DEC-015, DEC-037 phase C5): its header, what comes next, then four tabs. Sign-in holds the steps that lead to a signed-in
 * login (the address and the password, or the account it signs in through, then the sign-in itself); Role holds who the login speaks as (its
 * role and its profile); Browser is the setting of the browser it works in (DEC-026); More holds the rare controls (another page, taking the
 * AI's page, removing the account). The numbers of the steps are the same as before the tabs: the note above says "step 3" and the step
 * has that number wherever it is. It says nothing about channels or products: an account is only about the account. The one filled button
 * is the button of the step `nextStep` names (visual-system.md §10.3); the other steps keep a bezel.
 */
export function AccountDetail({ account, platforms, mailboxes, vault, onOpenProfile, onOpenAccount, onOpenMail }: AccountDetailProps) {
  const [tab, setTab] = useState<AccountTab>(DEFAULT_ACCOUNT_TAB)
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const known = accounts.data ?? []
  const pageBrowser = useFacebookPageBrowser(account, known)
  const info = platforms.find((p) => p.platform === account.platform)
  const signIn = signInStateOf(account, info, { platforms, vault, accounts: accounts.data })
  const mismatch = platformMismatch(account.label, account.platform, platforms)

  const panels: Record<AccountTab, ReactNode> = {
    signin: <AccountSignInPanel account={account} info={info} signIn={signIn} accounts={known} mailboxes={mailboxes} vault={vault} onOpenAccount={onOpenAccount} onOpenMail={onOpenMail} pageBrowser={pageBrowser} />,
    role: (
      <>
        <RoleEditor account={account} />
        <AccountProfileLine account={account} onOpenProfile={onOpenProfile} />
      </>
    ),
    browser: <AccountBrowser account={account} />,
    more: <AccountMore account={account} />
  }

  return (
    <div className="pane" data-testid={`account-${account.id}`}>
      <AccountHeader account={account} meta={<AccountMeta account={account} info={info} platforms={platforms} />} />
      {mismatch && (
        <div className="note warn" role="status" data-testid={`account-platform-mismatch-${account.id}`}>
          {mismatch}
        </div>
      )}
      <div className={`note ${signIn.step.block === null ? 'good' : ''}`} data-testid={`account-next-step-${account.id}`}>
        {signIn.step.text}
      </div>
      <AccountTabs accountId={account.id} tab={tab} onTab={setTab} />
      <div className="stack" role="tabpanel" id={`account-panel-${account.id}`} aria-labelledby={`account-tab-${tab}-${account.id}`} data-testid={`account-panel-${tab}`}>
        {panels[tab]}
      </div>
      <AccountHealth accountId={account.id} />
    </div>
  )
}

/** The line under the name: the platform, the way in and the kind of account, then where the sign-in stands. */
function AccountMeta({ account, info, platforms }: { account: Account; info: PlatformInfo | undefined; platforms: PlatformInfo[] }) {
  const kind = kindLabel(info, account.kind)
  return (
    <>
      <span>
        {platformLabel(account.platform, platforms)}
        {info?.api ? (account.access === 'api' ? ' · Platform API' : ' · Web browser') : ''}
        {kind ? ` · ${kind}` : ''}
      </span>
      <AccountStatusLine status={account.status} />
    </>
  )
}

function AccountTabs({ accountId, tab, onTab }: { accountId: string; tab: AccountTab; onTab: (tab: AccountTab) => void }) {
  /** An arrow key opens the tab beside, and the focus goes with it. */
  const moveFrom = (id: AccountTab, event: KeyboardEvent<HTMLButtonElement>): void => {
    const next = tabAfterKey(ACCOUNT_TABS, id, event.key)
    if (next === null) return
    event.preventDefault()
    onTab(next)
    document.getElementById(`account-tab-${next}-${accountId}`)?.focus()
  }
  return (
    <div className="tabs" role="tablist" aria-label="Account sections">
      {ACCOUNT_TABS.map((id) => (
        <button
          key={id}
          role="tab"
          id={`account-tab-${id}-${accountId}`}
          aria-selected={tab === id}
          aria-controls={`account-panel-${accountId}`}
          tabIndex={tab === id ? 0 : -1}
          className={`tab ${tab === id ? 'active' : ''}`}
          onClick={() => onTab(id)}
          onKeyDown={(event) => moveFrom(id, event)}
          data-testid={`account-tab-${id}`}
        >
          {ACCOUNT_TAB_LABEL[id]}
        </button>
      ))}
    </div>
  )
}
