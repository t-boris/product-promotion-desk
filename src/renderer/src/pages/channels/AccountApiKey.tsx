import { keyNameOf, type Account, type PlatformInfo, type VaultUnavailable } from '../../../../shared/types'
import { vaultUnavailableText } from '../../../../shared/vault-message'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, formatTime, useMainVariant } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { ApiKeyForm } from './ApiKeyForm'
import { useApiKeyForm, type PlatformApi } from './useApiKeyForm'
import { useSetupBrowsers } from './useSetupBrowsers'

/**
 * The key of an account that works through its platform's API (a Telegram bot's token, DEC-055): what the owner does on the platform's side,
 * and the one field the key is pasted into. The key goes to the keychain's vault and is never shown again; saving it checks it at once.
 */
export function AccountApiKey({
  account,
  api,
  unavailable,
  hasKey,
  endsAt,
  accounts = []
}: {
  account: Account
  api: NonNullable<PlatformInfo['api']>
  unavailable: VaultUnavailable | null
  hasKey: boolean
  endsAt?: string | null
  accounts?: Account[]
}) {
  const form = useApiKeyForm(account, api, hasKey)
  const browsers = useSetupBrowsers(account, accounts)
  const main = useMainVariant()
  const [check, checking] = useAction(() => call('accounts.checkLogin', { accountId: account.id }))

  if (unavailable) {
    return <AccountBlock step={1} title={api.keyLabel} testId={`vault-unavailable-${account.id}`} summary={<span className="muted">{vaultUnavailableText(unavailable)}</span>} />
  }
  return (
    <AccountBlock
      step={1}
      title={api.keyLabel}
      summary={hasKey ? <SavedKey account={account} api={api} endsAt={endsAt} /> : <NoKey account={account} api={api} />}
      testId={`api-key-${account.id}`}
      actions={
        !form.editing && (
          <>
            <Button onClick={() => void check()} disabled={checking.busy} data-testid={`api-key-check-${account.id}`}>
              {checking.busy ? 'Checking…' : 'Check again'}
            </Button>
            <Button variant={account.status === 'ready' ? 'ghost' : main} onClick={form.open} data-testid={`api-key-edit-${account.id}`}>
              Change
            </Button>
          </>
        )
      }
    >
      <LastKeyCheck account={account} />
      {form.editing && <ApiKeyForm account={account} api={api} hasKey={hasKey} form={form} browsers={browsers} />}
      <ErrorNote error={form.saving.error ?? form.signingIn.error ?? checking.error} />
    </AccountBlock>
  )
}

function NoKey({ account, api }: { account: Account; api: PlatformApi }) {
  return (
    <span className="muted" data-testid={`api-key-state-${account.id}`}>
      Not saved yet. {api.work ?? `The app posts, reads comments and answers through this ${api.accountKind}, with no browser.`}
    </span>
  )
}

/** The saved key as the platform took it: whom it connects and how long it lasts, or what to do when it is not accepted. */
function SavedKey({ account, api, endsAt }: { account: Account; api: PlatformApi; endsAt?: string | null }) {
  const again = api.signIn ? `press “${api.signIn.label}” again` : `save a new ${keyNameOf(api)}`
  return (
    <span data-testid={`api-key-state-${account.id}`}>
      Saved in the keychain vault{account.status === 'ready' && account.identity ? (
        <>
          {' '}
          · connected as <strong>{account.identity}</strong>
          <KeyLifetime accountId={account.id} api={api} endsAt={endsAt} />
        </>
      ) : (
        ` · the platform does not accept it now: ${again}, or check again`
      )}
    </span>
  )
}

/** Said only for a key that ends: the application renews it, or the owner makes a new one before the day. */
function KeyLifetime({ accountId, api, endsAt }: { accountId: string; api: PlatformApi; endsAt?: string | null }) {
  if (api.renews) return <span data-testid={`api-key-renews-${accountId}`}> · the application renews it by itself before it ends</span>
  if (api.keyDays === undefined || !endsAt) return null
  return (
    <span data-testid={`api-key-ends-${accountId}`}>
      {' '}
      · it lasts until about {endsAt.slice(0, 10)} ({api.keyDays} days from the day it was saved) and is not renewed: make a new one before then
    </span>
  )
}

function LastKeyCheck({ account }: { account: Account }) {
  if (!account.lastCheckedAt) return null
  return (
    <p className="muted small" data-testid={`api-key-last-check-${account.id}`}>
      Last checked {formatTime(account.lastCheckedAt)}
      {account.lastCheckSignal ? ` · ${account.lastCheckSignal}` : ''}.
    </p>
  )
}
