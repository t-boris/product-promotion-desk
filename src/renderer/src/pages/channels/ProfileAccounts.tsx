import { defaultProfileAccountOptions } from '../../../../shared/personal-account'
import type { Account, AccountAccess, PlatformInfo, Profile } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote } from '../../ui'
import { contactLine } from './account-link'
import { AccountStatusLine } from './AccountStatus'
import { AgentRunPanel } from './AgentRunPanel'
import { FacebookPageHelper } from './FacebookPageHelper'
import { developerBrowserCandidates } from './setup-browser'
import { profileFillReason } from '../accounts/account-browser-reason'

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

function PlatformRow({
  profile,
  profileAccounts,
  allAccounts,
  platform,
  platformKey,
  account,
  free,
  onOpenAccount,
  filled
}: {
  profile: Profile
  profileAccounts: Account[]
  allAccounts: Account[]
  platform: PlatformInfo | undefined
  platformKey: string
  account: Account | undefined
  free: Account[]
  onOpenAccount: (accountId: string) => void
  /** This row's "Make an account" is the screen's one filled button. */
  filled: boolean
}) {
  const name = platform?.label ?? platformKey
  const defaults = defaultProfileAccountOptions(profile.kind, platform, profileAccounts)
  const offerFacebookPageChoice = profile.kind === 'personal' && platformKey === 'facebook' && Boolean(platform?.api)
  const [create, creating] = useAction(async (override?: { access: AccountAccess; kind?: string }) => {
    const made = await call('accounts.create', {
      platform: platformKey,
      label: `${profile.label} · ${name}`,
      profileId: profile.id,
      ...(profile.productId ? { productId: profile.productId } : {}),
      ...defaults,
      ...(override ?? {})
    })
    onOpenAccount(made.id)
  })
  const [adopt, adopting] = useAction((accountId: string) => call('accounts.setProfile', { accountId, profileId: profile.id }))
  const [unlink, unlinking] = useAction((accountId: string) => call('accounts.setProfile', { accountId, profileId: null }))
  const defaultModeHint = offerFacebookPageChoice
    ? 'Public Page (API) or personal login (Browser)'
    : defaults.access === 'api'
      ? platform?.api?.accountKind === 'Page'
        ? 'via Page API'
        : platform?.api?.accountKind === 'bot'
          ? 'via Bot API'
          : 'via Platform API'
      : 'via Web browser'
  const isFacebookPageAccount = account?.platform === 'facebook' && (account.access === 'api' || account.kind === 'page')
  const personalFbBrowser = isFacebookPageAccount
    ? (developerBrowserCandidates(account, allAccounts).find((c) => c.platform === 'facebook' && c.access === 'browser') ?? null)
    : null
  return (
    <div className="platform-row" data-testid={`profile-platform-row-${platformKey}-${profile.id}`}>
      <div className="platform-row-head">
        <div className="platform-row-main">
          <strong>{name}</strong>{' '}
          {account && platform?.api && <Badge tone="neutral">{account.access === 'api' ? 'API' : 'Browser'}</Badge>}{' '}
          {account ? <AccountStatusLine status={account.status} /> : <span className="muted">no account yet · {defaultModeHint}</span>}
          {account && <div className="muted small">{contactLine(account, platform?.signsInWith !== undefined)}</div>}
        </div>
        <div className="platform-row-actions">
          {account ? (
            <>
              <Button onClick={() => onOpenAccount(account.id)} data-testid={`profile-account-open-${platformKey}-${profile.id}`}>
                Open account
              </Button>
              <Button
                variant="quiet"
                onClick={() => void unlink(account.id)}
                disabled={unlinking.busy}
                title="Unlink this account from the profile without deleting the account or its channels"
                data-testid={`profile-account-unlink-${platformKey}-${profile.id}`}
              >
                {unlinking.busy ? 'Removing…' : 'Remove from profile'}
              </Button>
            </>
          ) : (
            <>
              {free.length > 0 && (
                <select className="input" value="" disabled={adopting.busy} onChange={(e) => e.target.value && void adopt(e.target.value)} aria-label={`Use an account you already have on ${name}`} data-testid={`profile-account-adopt-${platformKey}-${profile.id}`}>
                  <option value="">Use an account I already have…</option>
                  {free.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              )}
              {offerFacebookPageChoice ? (
                <>
                  <Button
                    variant={filled ? 'primary' : 'secondary'}
                    onClick={() => void create({ access: 'api', kind: 'page' })}
                    disabled={creating.busy}
                    data-testid={`profile-account-create-page-${profile.id}`}
                  >
                    {creating.busy ? 'Making…' : 'Make Public Page (API)'}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => void create()}
                    disabled={creating.busy}
                    data-testid={`profile-account-create-${platformKey}-${profile.id}`}
                  >
                    {creating.busy ? 'Making…' : 'Make personal login (Browser)'}
                  </Button>
                </>
              ) : (
                <Button variant={filled ? 'primary' : 'ghost'} onClick={() => void create()} disabled={creating.busy} data-testid={`profile-account-create-${platformKey}-${profile.id}`}>
                  {creating.busy ? 'Making…' : 'Make an account'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {isFacebookPageAccount && (
        <FacebookPageHelper
          account={account}
          browserAccount={personalFbBrowser ?? account}
          personalBrowser={personalFbBrowser}
          onOpenAccount={onOpenAccount}
        />
      )}
      {account && account.access === 'browser' && !isFacebookPageAccount && <FillProfile profile={profile} account={account} />}
      <ErrorNote error={creating.error ?? adopting.error ?? unlinking.error} />
    </div>
  )
}

/** "Fill in the profile on the site (AI)" for a signed-in account, and what the AI is doing there. An AI helper: never the filled button. */
function FillProfile({ profile, account }: { profile: Profile; account: Account }) {
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])
  const canFill = useQuery('agent.canStart', { accountId: account.id, kind: 'profile' }, ['accounts', 'settings'])
  const [fill, filling] = useAction(() => call('agent.start', { accountId: account.id, kind: 'profile' }))
  const [stop, stopping] = useAction(() => call('agent.stop', { accountId: account.id }))
  const run = agent.data ?? null
  const working = run?.status === 'running'
  const signedIn = account.status === 'ready'
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const reason = profileFillReason(signedIn, browser.data, canFill.data)
  return (
    <div className="stack">
      <div className="row">
        <Button variant="secondary" onClick={() => void fill()} disabled={filling.busy || working || reason !== null} data-testid={`profile-fill-${account.id}`}>
          {filling.busy ? 'Starting…' : 'Fill in the profile on the site (AI)'}
        </Button>
        {reason && !working && (
          <span className="muted small row-note" data-testid={`profile-fill-why-${account.id}`}>
            {reason}
          </span>
        )}
      </div>
      <ErrorNote error={filling.error ?? stopping.error} />
      {run?.kind === 'profile' && <AgentRunPanel run={run} onStop={() => void stop()} stopping={stopping.busy} testId={`profile-run-${account.id}`} />}
      {profile.status !== 'approved' && signedIn && <p className="muted small">The profile has to be approved before the AI fills it in.</p>}
    </div>
  )
}
