import type { Account, VaultUnavailable } from '../../../../shared/types'
import { vaultUnavailableText } from '../../../../shared/vault-message'
import { Button, ConfirmAction, ErrorNote, Field, useMainVariant } from '../../ui'
import { AccountBlock } from './AccountBlock'
import type { NextStep } from './next-step'
import { useAccountPassword, type AccountPasswordState } from './useAccountPassword'

/**
 * The saved password of one account (REQ-012, DEC-014). The password lives in the system keychain's vault, never in the
 * database; this block only ever holds it while the owner types, generates or asks to see it.
 */
export function AccountPassword({
  account,
  unavailable,
  hasPassword,
  next,
  step = 4,
  optional = false
}: {
  account: Account
  /** Why the vault cannot be used, once a save, a reveal or a sign-in has found out; null while it can. */
  unavailable: VaultUnavailable | null
  hasPassword: boolean
  /** The step the account needs next: "Save a password" is the filled button only when it is this one. */
  next: NextStep['block']
  /** Step badge number; pass null when rendered as an optional companion block on an API account. */
  step?: number | null
  /** When true, explains that the web password is optional for API accounts. */
  optional?: boolean
}) {
  const state = useAccountPassword(account)
  const { editing, revealed, copied } = state
  const title = optional ? 'Password (optional)' : 'Password'
  const number = step ?? undefined

  if (unavailable) {
    return <AccountBlock step={number} title={title} testId={`vault-unavailable-${account.id}`} summary={<span className="muted">{vaultUnavailableText(unavailable)}</span>} />
  }
  return (
    <AccountBlock
      step={number}
      title={title}
      summary={<PasswordSaved account={account} hasPassword={hasPassword} optional={optional} />}
      testId={`password-${account.id}`}
      actions={!editing && <PasswordActions accountId={account.id} hasPassword={hasPassword} state={state} isNext={next === 'password'} />}
    >
      {editing ? <PasswordForm accountId={account.id} hasPassword={hasPassword} state={state} /> : revealed && <RevealedPassword accountId={account.id} password={revealed} />}
      {copied && (
        <div className="note good" role="status" data-testid={`password-copied-${account.id}`}>
          Copied. It leaves the clipboard in 30 seconds.
        </div>
      )}
      <ErrorNote error={state.error} />
    </AccountBlock>
  )
}

/** Whether a password is saved, and for which login name. */
function PasswordSaved({ account, hasPassword, optional }: { account: Account; hasPassword: boolean; optional: boolean }) {
  if (hasPassword) {
    return (
      <span data-testid={`password-state-${account.id}`}>
        Saved in the keychain vault · login name <strong>{account.loginName}</strong>
      </span>
    )
  }
  return (
    <span className="muted" data-testid={`password-state-${account.id}`}>
      {optional
        ? 'Optional for API accounts. Save the web login name and password in the keychain vault to sign in to the browser window or copy them.'
        : 'Not saved yet. With a saved password the app can sign this account in by itself.'}
    </span>
  )
}

/** Showing, copying and changing the saved password; while there is none, saving one. */
function PasswordActions({ accountId, hasPassword, state, isNext }: { accountId: string; hasPassword: boolean; state: AccountPasswordState; isNext: boolean }) {
  const main = useMainVariant()
  const { revealed, reveal, hide, revealing, copy, copying, edit } = state
  if (!hasPassword) {
    return (
      <Button variant={isNext ? main : 'ghost'} onClick={edit} data-testid={`password-edit-${accountId}`}>
        Save a password
      </Button>
    )
  }
  return (
    <>
      <Button onClick={() => (revealed === null ? void reveal() : hide())} disabled={revealing.busy} data-testid={`password-show-${accountId}`}>
        {revealed === null ? 'Show' : 'Hide'}
      </Button>
      <Button onClick={() => void copy()} disabled={copying.busy} data-testid={`password-copy-${accountId}`}>
        Copy
      </Button>
      <Button onClick={edit} data-testid={`password-edit-${accountId}`}>
        Change
      </Button>
    </>
  )
}

function RevealedPassword({ accountId, password }: { accountId: string; password: string }) {
  return (
    <div className="secret-value" data-testid={`password-revealed-${accountId}`}>
      {password}
    </div>
  )
}

function PasswordForm({ accountId, hasPassword, state }: { accountId: string; hasPassword: boolean; state: AccountPasswordState }) {
  const { loginName, password, saving } = state
  return (
    <form onSubmit={state.submit} className="stack" data-testid={`password-form-${accountId}`}>
      <PasswordFields accountId={accountId} state={state} />
      <div className="row">
        <Button variant="secondary" onClick={state.generate} data-testid={`password-generate-${accountId}`}>
          Generate a strong password
        </Button>
        <span className="muted small row-note">It is shown here until you save it. Use the same one when you create the account on the site.</span>
      </div>
      <div className="row">
        <Button variant={state.saveVariant} type="submit" disabled={saving.busy || loginName.trim() === '' || password === ''} data-testid={`password-save-${accountId}`}>
          {saving.busy ? 'Saving…' : 'Save password'}
        </Button>
        {hasPassword && (
          <ConfirmAction
            label="Remove password"
            variant="ghost"
            question="Forgets the password; the account stays."
            confirmLabel="Remove password"
            cancelLabel="Keep password"
            onConfirm={() => state.remove()}
            testId={`password-remove-${accountId}`}
            confirmTestId={`password-remove-confirm-${accountId}`}
          />
        )}
        <Button onClick={state.cancel}>Cancel</Button>
      </div>
    </form>
  )
}

function PasswordFields({ accountId, state }: { accountId: string; state: AccountPasswordState }) {
  const { loginName, setLoginName, password, setPassword, revealed } = state
  return (
    <div className="form-row">
      <Field label="Login name or e-mail" hint="What you type in the sign-in form.">
        <input className="input" value={loginName} onChange={(e) => setLoginName(e.target.value)} autoComplete="off" data-testid={`password-login-${accountId}`} />
      </Field>
      <Field label="Password" hint="Stored encrypted by the macOS keychain, only on this Mac.">
        <input
          className="input"
          type={password !== '' && revealed === '' ? 'text' : 'password'}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          data-testid={`password-value-${accountId}`}
        />
      </Field>
    </div>
  )
}
