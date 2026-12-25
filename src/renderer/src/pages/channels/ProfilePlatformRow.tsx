import { defaultProfileAccountOptions } from '../../../../shared/personal-account'
import type { Account, AccountAccess, PlatformInfo, Profile } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ErrorNote } from '../../ui'
import { contactLine } from './account-link'
import { AccountStatusLine } from './AccountStatus'
import { FacebookPageHelper } from './FacebookPageHelper'
import { FillProfile } from './ProfileFill'
import { pageManagerCandidates } from './setup-browser'

interface RowProps {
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
}

/** What a new account is made with when it is not what the profile's kind asks for by itself. */
interface AccountChoice {
  access: AccountAccess
  kind?: string
}

/** One platform of a profile: its account there with what can be done with it, or the ways to get one. */
export function PlatformRow(props: RowProps) {
  const { profile, allAccounts, platform, platformKey, account, free, onOpenAccount, filled } = props
  const { name, newAccountHint, pageChoice, create, creating, adopt, adopting, unlink, unlinking } = usePlatformAccount(props)
  const rowId = `${platformKey}-${profile.id}`
  return (
    <div className="platform-row" data-testid={`profile-platform-row-${rowId}`}>
      <div className="platform-row-head">
        <div className="platform-row-main">
          <strong>{name}</strong>{' '}
          {account ? (
            <AccountState account={account} platform={platform} />
          ) : (
            <>
              {' '}
              <span className="muted">no account yet · {newAccountHint}</span>
            </>
          )}
        </div>
        <div className="platform-row-actions">
          {account ? (
            <LinkedAccountButtons rowId={rowId} onOpen={() => onOpenAccount(account.id)} onUnlink={() => void unlink(account.id)} unlinking={unlinking.busy} />
          ) : (
            <>
              {free.length > 0 && <AdoptAccount rowId={rowId} platformName={name} free={free} onAdopt={(accountId) => void adopt(accountId)} disabled={adopting.busy} />}
              <MakeAccountButtons rowId={rowId} profileId={profile.id} pageChoice={pageChoice} filled={filled} busy={creating.busy} onMake={(choice) => void create(choice)} />
            </>
          )}
        </div>
      </div>
      {account && <AccountHelper profile={profile} account={account} allAccounts={allAccounts} onOpenAccount={onOpenAccount} />}
      <ErrorNote error={creating.error ?? adopting.error ?? unlinking.error} />
    </div>
  )
}

/** Making the account of the row, taking one that exists, and letting it go. A new account is opened at once: its card has the next steps. */
function usePlatformAccount({ profile, profileAccounts, platform, platformKey, onOpenAccount }: RowProps) {
  const name = platform?.label ?? platformKey
  const defaults = defaultProfileAccountOptions(profile.kind, platform, profileAccounts)
  const pageChoice = profile.kind === 'personal' && platformKey === 'facebook' && Boolean(platform?.api)
  const [create, creating] = useAction(async (override?: AccountChoice) => {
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
  const newAccountHint = pageChoice ? 'Public Page (API) or personal login (Browser)' : newAccountWay(defaults.access, platform)
  return { name, newAccountHint, pageChoice, create, creating, adopt, adopting, unlink, unlinking }
}

/** How a new account on this platform will be worked, in words. */
function newAccountWay(access: AccountAccess, platform: PlatformInfo | undefined): string {
  if (access !== 'api') return 'via Web browser'
  if (platform?.api?.accountKind === 'Page') return 'via Page API'
  if (platform?.api?.accountKind === 'bot') return 'via Bot API'
  return 'via Platform API'
}

function AccountState({ account, platform }: { account: Account; platform: PlatformInfo | undefined }) {
  return (
    <>
      {platform?.api && <Badge tone="neutral">{account.access === 'api' ? 'API' : 'Browser'}</Badge>} <AccountStatusLine status={account.status} />
      <div className="muted small">{contactLine(account, platform?.signsInWith !== undefined)}</div>
    </>
  )
}

function LinkedAccountButtons({ rowId, onOpen, onUnlink, unlinking }: { rowId: string; onOpen: () => void; onUnlink: () => void; unlinking: boolean }) {
  return (
    <>
      <Button onClick={onOpen} data-testid={`profile-account-open-${rowId}`}>
        Open account
      </Button>
      <Button
        variant="quiet"
        onClick={onUnlink}
        disabled={unlinking}
        title="Unlink this account from the profile without deleting the account or its channels"
        data-testid={`profile-account-unlink-${rowId}`}
      >
        {unlinking ? 'Removing…' : 'Remove from profile'}
      </Button>
    </>
  )
}

/** Takes an account of the platform that belongs to no profile yet into this one. */
function AdoptAccount({ rowId, platformName, free, onAdopt, disabled }: { rowId: string; platformName: string; free: Account[]; onAdopt: (accountId: string) => void; disabled: boolean }) {
  return (
    <select className="input" value="" disabled={disabled} onChange={(e) => e.target.value && onAdopt(e.target.value)} aria-label={`Use an account you already have on ${platformName}`} data-testid={`profile-account-adopt-${rowId}`}>
      <option value="">Use an account I already have…</option>
      {free.map((a) => (
        <option key={a.id} value={a.id}>
          {a.label}
        </option>
      ))}
    </select>
  )
}

interface MakeAccountProps {
  rowId: string
  profileId: string
  /** A person on Facebook chooses between a public Page and the personal login. */
  pageChoice: boolean
  filled: boolean
  busy: boolean
  onMake: (choice?: AccountChoice) => void
}

function MakeAccountButtons({ rowId, profileId, pageChoice, filled, busy, onMake }: MakeAccountProps) {
  if (!pageChoice) {
    return (
      <Button variant={filled ? 'primary' : 'ghost'} onClick={() => onMake()} disabled={busy} data-testid={`profile-account-create-${rowId}`}>
        {busy ? 'Making…' : 'Make an account'}
      </Button>
    )
  }
  return (
    <>
      <Button variant={filled ? 'primary' : 'secondary'} onClick={() => onMake({ access: 'api', kind: 'page' })} disabled={busy} data-testid={`profile-account-create-page-${profileId}`}>
        {busy ? 'Making…' : 'Make Public Page (API)'}
      </Button>
      <Button variant="ghost" onClick={() => onMake()} disabled={busy} data-testid={`profile-account-create-${rowId}`}>
        {busy ? 'Making…' : 'Make personal login (Browser)'}
      </Button>
    </>
  )
}

/** The help under a linked account: a Facebook Page is run through a personal login, an account in the browser can be filled in by the AI. */
function AccountHelper({ profile, account, allAccounts, onOpenAccount }: { profile: Profile; account: Account; allAccounts: Account[]; onOpenAccount: (accountId: string) => void }) {
  const isFacebookPage = account.platform === 'facebook' && (account.access === 'api' || account.kind === 'page')
  if (isFacebookPage) return <FacebookPageHelper account={account} candidates={pageManagerCandidates(account, allAccounts)} onOpenAccount={onOpenAccount} />
  return account.access === 'browser' ? <FillProfile profile={profile} account={account} /> : null
}
