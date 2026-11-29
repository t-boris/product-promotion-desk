import { profileLine } from '../../../../shared/profile'
import type { Account } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, ErrorNote } from '../../ui'
import { AccountBlock } from './AccountBlock'

/**
 * The profile this login belongs to (DEC-019), in one line. The person (name, age, place, picture) lives in the profile and is edited
 * there; here the owner only sees whose login this is and may choose another profile. A profile has one account per platform.
 */
export function AccountProfileLine({ account, onOpenProfile }: { account: Account; onOpenProfile: (profileId: string) => void }) {
  const profiles = useQuery('profiles.list', undefined, ['accounts'])
  const accounts = useQuery('accounts.list', undefined, ['accounts'])
  const [choose, choosing] = useAction((profileId: string | null) => call('accounts.setProfile', { accountId: account.id, profileId }))
  const [makeFrom, making] = useAction(async () => {
    const isBusinessAccount =
      account.kind === 'page' ||
      account.kind === 'professional' ||
      (account.access === 'api' && ['facebook', 'instagram'].includes(account.platform))
    const made = await call('profiles.create', {
      kind: isBusinessAccount ? 'business' : 'personal',
      label: account.label,
      platforms: [account.platform],
      accountIds: [account.id]
    })
    onOpenProfile(made.id)
  })
  const list = profiles.data ?? []
  const current = list.find((p) => p.id === account.profileId) ?? null
  // A profile that already has a login on this platform cannot take another (one account per platform).
  const free = list.filter((p) => p.id === account.profileId || !(accounts.data ?? []).some((a) => a.profileId === p.id && a.platform === account.platform && a.id !== account.id))

  const summary = current ? (
    <span data-testid={`account-profile-state-${account.id}`}>
      <Badge tone={current.kind === 'business' ? 'info' : 'neutral'}>{current.kind === 'business' ? 'Business' : 'Personal'}</Badge>{' '}
      <Badge tone={current.status === 'approved' ? 'neutral' : 'warn'}>{current.status === 'approved' ? 'Approved' : 'Proposed'}</Badge> <strong>{current.label}</strong>
      {current.displayName && <span className="muted"> · {profileLine(current, new Date())}</span>}
    </span>
  ) : account.profileId ? (
    // The profile is read from the list: until it arrives the login is not said to have none.
    <span className="muted" data-testid={`account-profile-state-${account.id}`}>
      Loading the profile…
    </span>
  ) : (
    <span className="muted" data-testid={`account-profile-state-${account.id}`}>
      This login has no profile. A profile is the brand or person behind it; the AI uses its approved identity across platforms.
    </span>
  )

  return (
    <AccountBlock
      step={2}
      title="Profile"
      summary={summary}
      testId={`account-profile-${account.id}`}
      actions={
        current && (
          <Button onClick={() => onOpenProfile(current.id)} data-testid={`account-profile-open-${account.id}`}>
            Open profile
          </Button>
        )
      }
    >
      <div className="pick-row">
        <select
          className="input"
          value={account.profileId ?? ''}
          disabled={choosing.busy}
          onChange={(e) => void choose(e.target.value || null)}
          aria-label="Profile of this account"
          data-testid={`account-profile-select-${account.id}`}
        >
          <option value="">{current ? 'No profile' : 'Choose a profile…'}</option>
          {free.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label} ({p.kind === 'business' ? 'Business' : 'Personal'})
            </option>
          ))}
        </select>
        {!account.profileId && (
          <Button onClick={() => void makeFrom()} disabled={making.busy} data-testid={`account-profile-make-${account.id}`}>
            {making.busy ? 'Making…' : 'Make a profile from this account'}
          </Button>
        )}
      </div>
      <ErrorNote error={choosing.error ?? making.error} />
    </AccountBlock>
  )
}
