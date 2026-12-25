import { useState } from 'react'
import type { Account } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ErrorNote, Hint, useMainVariant } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { eligibleVia, viaOption } from './account-link'
import { AccountStatusLine } from './AccountStatus'
import type { NextStep } from './next-step'

/**
 * The account a login signs in through (DEC-027): Threads signs in through its Instagram account, so it has no e-mail and no password of
 * its own. The owner sees which account that is, may open it, and may choose another. The account has to exist first.
 */
export function AccountViaLine({
  account,
  via,
  wantedPlatform,
  wantedLabel,
  accounts,
  next,
  onOpenAccount
}: {
  account: Account
  /** The account it signs in through now; null while none is chosen (an account made before Threads needed one). */
  via: Account | null
  /** The platform it signs in with ("instagram") and its name for people ("Instagram"). */
  wantedPlatform: string
  wantedLabel: string
  accounts: Account[]
  next: NextStep['block']
  onOpenAccount: (accountId: string) => void
}) {
  const main = useMainVariant()
  // One filled button while this is the next step: opening the account when it is known, choosing it when it is not.
  const stepVariant = next === 'via' ? main : 'ghost'

  return (
    <AccountBlock
      step={3}
      title={`Signs in with ${wantedLabel}`}
      summary={<ViaState account={account} via={via} wantedLabel={wantedLabel} />}
      testId={`account-via-${account.id}`}
      actions={
        via && (
          <Button variant={stepVariant} onClick={() => onOpenAccount(via.id)} data-testid={`account-via-open-${account.id}`}>
            Open account
          </Button>
        )
      }
    >
      <ViaPicker account={account} via={via} wantedPlatform={wantedPlatform} wantedLabel={wantedLabel} accounts={accounts} variant={via === null ? stepVariant : 'ghost'} />
    </AccountBlock>
  )
}

/** Which account the login signs in through now, and how that account is doing; or that none is chosen. */
function ViaState({ account, via, wantedLabel }: { account: Account; via: Account | null; wantedLabel: string }) {
  if (via) {
    return (
      <span data-testid={`account-via-state-${account.id}`}>
        <Badge tone="neutral">{wantedLabel}</Badge> <strong>{via.label}</strong> <span className="muted">·</span> <AccountStatusLine status={via.status} />
      </span>
    )
  }
  return (
    <span className="muted" data-testid={`account-via-state-${account.id}`}>
      Not chosen yet. This login has no password of its own: it signs in through {wantedLabel === 'Instagram' ? 'an' : 'a'} {wantedLabel} account, which has to exist first.
    </span>
  )
}

/** Choosing the account the login signs in through, among those that exist; without one, what to do first. */
function ViaPicker({
  account,
  via,
  wantedPlatform,
  wantedLabel,
  accounts,
  variant
}: {
  account: Account
  via: Account | null
  wantedPlatform: string
  wantedLabel: string
  accounts: Account[]
  variant: 'primary' | 'ghost'
}) {
  const candidates = eligibleVia(accounts, wantedPlatform, account.profileId)
  const [chosen, setChosen] = useState('')
  const picked = candidates.some((a) => a.id === chosen) ? chosen : (via?.id ?? '')
  const [save, saving] = useAction(() => call('accounts.setSignInVia', { accountId: account.id, viaAccountId: picked }))

  if (candidates.length === 0) {
    return (
      <>
        <Hint data-testid={`account-via-none-${account.id}`}>
          There is no {wantedLabel} account to choose. Add the {wantedLabel} account first (Add account), then choose it here.
        </Hint>
        <ErrorNote error={saving.error} />
      </>
    )
  }
  return (
    <>
      <div className="pick-row">
        <select className="input" value={picked} disabled={saving.busy} onChange={(e) => setChosen(e.target.value)} aria-label={`${wantedLabel} account of this login`} data-testid={`account-via-select-${account.id}`}>
          {via === null && <option value="">Choose an account…</option>}
          {candidates.map((a) => (
            <option key={a.id} value={a.id}>
              {viaOption(a)}
            </option>
          ))}
        </select>
        <Button variant={variant} onClick={() => void save()} disabled={picked === '' || picked === via?.id || saving.busy} data-testid={`account-via-save-${account.id}`}>
          {saving.busy ? 'Saving…' : 'Use this account'}
        </Button>
      </div>
      <ErrorNote error={saving.error} />
    </>
  )
}
