import type { Account, PlatformInfo, Profile } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { Card } from '../../ui'
import { PlatformRow } from './ProfilePlatformRow'

/**
 * The accounts of a profile (DEC-019): one row per platform, its login there. A profile has one account per platform, so the rows are
 * the platforms the profile is meant for plus any platform where it already has a login. From a row the owner makes the account (the
 * e-mail, the password and the registration follow in the account card) or has the AI fill in the profile on the site.
 *
 * `main` says the profile's stage is the accounts (its person is approved): then the first platform without an account has the one filled
 * button, "Make an account". Before that the form above owns it, and the AI's "Fill in the profile" is never filled.
 */
export function ProfileAccounts({ profile, accounts, platforms, onOpenAccount, main }: { profile: Profile; accounts: Account[]; platforms: PlatformInfo[]; onOpenAccount: (accountId: string) => void; main: boolean }) {
  const everyAccount = useQuery('accounts.list', undefined, ['accounts'])
  const free = (everyAccount.data ?? []).filter((a) => a.profileId === null)
  const keys = [...new Set([...profile.platforms, ...accounts.map((a) => a.platform)])]
  const firstMissing = keys.find((key) => !accounts.some((a) => a.platform === key))
  const isBusiness = profile.kind === 'business'
  return (
    <Card title="Accounts of this profile">
      <p className="muted small" data-testid={`profile-accounts-mode-${profile.id}`}>
        {isBusiness
          ? 'Business profile · New accounts connect via Platform API (Pages / Professional accounts) where supported, and Web browser otherwise. You can switch any account’s mode inside its page.'
          : 'Personal profile · On Facebook you can create a Public Founder Page (Platform API) under your real Facebook login or connect your personal login (Web browser). Threads connects via Platform API directly.'}
      </p>
      {keys.length === 0 ? (
        <p className="muted" data-testid={`profile-accounts-empty-${profile.id}`}>
          Choose the platforms of this profile above (and save), and an account for each shows here.
        </p>
      ) : (
        <div className="rows" data-testid={`profile-accounts-${profile.id}`}>
          {keys.map((key) => (
            <PlatformRow
              key={key}
              profile={profile}
              profileAccounts={accounts}
              allAccounts={everyAccount.data ?? []}
              platform={platforms.find((p) => p.platform === key)}
              platformKey={key}
              account={accounts.find((a) => a.platform === key)}
              free={free.filter((a) => a.platform === key)}
              onOpenAccount={onOpenAccount}
              filled={main && key === firstMissing}
            />
          ))}
        </div>
      )}
    </Card>
  )
}
