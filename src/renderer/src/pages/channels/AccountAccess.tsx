import { useState } from 'react'
import type { Account, AccountAccess, BrowserState, PlatformInfo } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote, Hint, SegmentedControl } from '../../ui'
import { AccountBlock } from './AccountBlock'

type PlatformApi = NonNullable<PlatformInfo['api']>

const ACCESS_LABEL: Record<AccountAccess, string> = {
  browser: 'Web browser',
  api: 'Platform API'
}

/** Platform-specific rules explaining when official Platform API applies vs when Web browser is required. */
export function platformAccessGuidance(platform: string): string | null {
  switch (platform) {
    case 'facebook':
      return 'Facebook API works for Facebook Pages — both product/brand Pages and personal founder/public-figure Pages managed under your personal Facebook login. Personal timelines and Groups stay in Web browser mode.'
    case 'instagram':
      return 'Instagram API works only for Professional (Business or Creator) public accounts (no Facebook Page needed). Personal Instagram accounts must use Web browser mode.'
    case 'threads':
      return 'Threads API works for both personal and business Threads profiles — no Facebook Page or Instagram browser login is required.'
    case 'linkedin':
      return 'LinkedIn API posts directly to a personal LinkedIn profile (post-only, no comment reading). For reading/replying or browsing, use Web browser mode.'
    default:
      return null
  }
}

/** Why the connection cannot be switched now, or null when it can: the switch must not take the browser from whoever is using it. */
function switchReason(account: Account, aiWorking: boolean, browser: BrowserState | undefined): string | null {
  if (aiWorking) return 'The AI is working on this account. Wait until it finishes, then switch.'
  if (account.access !== 'browser') return null
  if (browser?.holder === 'user') return 'You took control of the AI’s page. Give control back (More), then switch to API.'
  if (browser?.windowOpen === true) return 'A window of this account’s browser is open. Close it, then switch to API.'
  return null
}

/**
 * Switches an account between its own browser session and the platform's official API
 * for platforms that support both (Instagram, Threads, Facebook, Pinterest, X, LinkedIn, Telegram).
 * Follows the same two-step select-then-apply pattern as AccountBrowser so keyboard navigation
 * never switches modes accidentally. Saved browser cookies, passwords, and API keys stay intact.
 */
export function AccountAccess({
  account,
  api,
  onSwitched
}: {
  account: Account
  api: PlatformApi
  onSwitched?: (next: AccountAccess) => void
}) {
  const browserState = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])
  const [picked, setPicked] = useState<AccountAccess | null>(null)
  const shown = picked !== null && picked !== account.access ? picked : account.access

  const [apply, applying] = useAction(async () => {
    await call('accounts.setAccess', { accountId: account.id, access: shown })
    setPicked(null)
    onSwitched?.(shown)
  })

  const reason = switchReason(account, agent.data?.status === 'running', browserState.data)

  return (
    <AccountBlock title="Connection mode" summary={<AccessState account={account} api={api} />} testId={`account-access-${account.id}`}>
      <AccessPicker account={account} shown={shown} onPick={setPicked} onApply={() => void apply()} applying={applying.busy} reason={reason} />
      <AccessNotes account={account} />
      <ErrorNote error={applying.error} />
    </AccountBlock>
  )
}

/** How the account is connected now. */
function AccessState({ account, api }: { account: Account; api: PlatformApi }) {
  if (account.access === 'api') {
    return (
      <span data-testid={`account-access-state-${account.id}`}>
        <strong>Platform API</strong> <span className="muted">· Connects via {api.accountKind} ({api.keyLabel}).</span>
      </span>
    )
  }
  return (
    <span data-testid={`account-access-state-${account.id}`}>
      <strong>Web browser</strong> <span className="muted">· Signs in and works in its own browser session.</span>
    </span>
  )
}

/** What a switch keeps, and which accounts of the platform its API is for. */
function AccessNotes({ account }: { account: Account }) {
  const guidance = platformAccessGuidance(account.platform)
  return (
    <>
      <p className="muted small" data-testid={`account-access-note-${account.id}`}>
        Saved browser sessions, passwords, and API keys stay in your vault, so you can switch back any time. Connected channels with compatible addresses are kept and marked for re-assessment.
      </p>
      {guidance && (
        <p className="muted small" data-testid={`account-access-platform-note-${account.id}`}>
          {guidance}
        </p>
      )}
    </>
  )
}

/** Choosing the connection and, in a second step, applying the choice; the reason stands beside it while it is off. */
function AccessPicker({
  account,
  shown,
  onPick,
  onApply,
  applying,
  reason
}: {
  account: Account
  shown: AccountAccess
  onPick: (next: AccountAccess) => void
  onApply: () => void
  applying: boolean
  reason: string | null
}) {
  const locked = reason !== null || applying
  return (
    <div className="pick-row">
      <SegmentedControl<AccountAccess>
        label="Connection mode of this account"
        name={`access-${account.id}`}
        testIdPrefix={`account-access-${account.id}-`}
        value={shown}
        disabled={locked}
        describedBy={reason ? `account-access-reason-${account.id}` : undefined}
        options={[
          { value: 'browser', label: ACCESS_LABEL.browser },
          { value: 'api', label: ACCESS_LABEL.api }
        ]}
        onChange={onPick}
      />
      {shown !== account.access && (
        <Button
          variant="secondary"
          onClick={onApply}
          disabled={locked}
          data-testid={`account-access-apply-${account.id}`}
        >
          {applying ? 'Switching…' : `Switch to ${ACCESS_LABEL[shown]}`}
        </Button>
      )}
      {reason && (
        <Hint id={`account-access-reason-${account.id}`} data-testid={`account-access-reason-${account.id}`}>
          {reason}
        </Hint>
      )}
    </div>
  )
}
