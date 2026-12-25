import type { Account, Mailbox, PlatformInfo, VaultStatus } from '../../../../shared/types'
import { AccountAccess } from '../channels/AccountAccess'
import { AccountApiKey } from '../channels/AccountApiKey'
import { AccountBrowserAccess } from '../channels/AccountBrowserAccess'
import { AccountEmail } from '../channels/AccountEmail'
import { AccountPassword } from '../channels/AccountPassword'
import { AccountSignIn } from '../channels/AccountSignIn'
import { AccountViaLine } from '../channels/AccountViaLine'
import { ConnectionGuide } from '../channels/ConnectionGuide'
import type { AccountSignInState } from './account-sign-in'
import { FacebookPageStudio, type FacebookPageBrowser } from './FacebookPageStudio'

/** What the steps of signing in work with. */
interface SignInSteps {
  account: Account
  info: PlatformInfo | undefined
  signIn: AccountSignInState
  accounts: Account[]
  mailboxes: Mailbox[]
  vault: VaultStatus | undefined
  onOpenAccount: (accountId: string) => void
  onOpenMail?: (accountId: string) => void
}

/** The Sign-in tab: the steps that lead to a signed-in login. The switch between the API and the browser stays in its place when it is pressed. */
export function AccountSignInPanel({ pageBrowser, ...steps }: SignInSteps & { pageBrowser: FacebookPageBrowser }) {
  const { account, info, signIn, onOpenAccount } = steps
  return (
    <>
      {info?.api ? <AccountAccess account={account} api={info.api} /> : null}
      <FacebookPageStudio account={account} browser={pageBrowser} onOpenAccount={onOpenAccount} />
      {signIn.viaApi ? <ApiSteps {...steps} /> : <BrowserSteps {...steps} />}
    </>
  )
}

/** Through the platform's API: the key first; the browser, the address and the password are optional beside it. */
function ApiSteps({ account, info, signIn: { hasApiKey, hasPassword }, accounts, mailboxes, vault, onOpenAccount, onOpenMail }: SignInSteps) {
  return (
    <>
      {info?.api && vault ? <AccountApiKey account={account} api={info.api} unavailable={vault.unavailable} hasKey={hasApiKey} endsAt={vault.apiKeyEnds[account.id] ?? null} accounts={accounts} /> : null}
      <AccountBrowserAccess
        account={account}
        info={info}
        hasPassword={hasPassword}
        accounts={accounts}
        vaultAccountIds={vault?.accountIds ?? []}
        onOpenAccount={onOpenAccount}
      />
      <AccountEmail account={account} mailboxes={mailboxes} next={null} step={null} optional onOpenMail={onOpenMail} />
      {vault && !vault.unavailable && <AccountPassword account={account} unavailable={vault.unavailable} hasPassword={hasPassword} next={null} step={null} optional />}
    </>
  )
}

/** In the browser: the address and the password, or the account it signs in through, then the sign-in itself. */
function BrowserSteps({ account, info, signIn: { hasPassword, through, step }, accounts, mailboxes, vault, onOpenAccount, onOpenMail }: SignInSteps) {
  return (
    <>
      <ConnectionGuide account={account} info={info} />
      {through ? (
        <AccountViaLine account={account} via={through.account} wantedPlatform={through.platform} wantedLabel={through.label} accounts={accounts} next={step.block} onOpenAccount={onOpenAccount} />
      ) : (
        <>
          <AccountEmail account={account} mailboxes={mailboxes} next={step.block} onOpenMail={onOpenMail} />
          {vault && <AccountPassword account={account} unavailable={vault.unavailable} hasPassword={hasPassword} next={step.block} />}
        </>
      )}
      <AccountSignIn
        account={account}
        info={info}
        step={through ? 4 : 5}
        through={through ? { label: through.label, account: through.account } : undefined}
        vaultAvailable={vault?.available ?? false}
        hasPassword={hasPassword}
        next={step.block}
      />
    </>
  )
}
