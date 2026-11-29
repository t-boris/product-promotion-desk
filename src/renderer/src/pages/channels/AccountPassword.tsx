import { useState, type FormEvent } from 'react'
import type { Account, VaultUnavailable } from '../../../../shared/types'
import { generatePassword } from '../../../../shared/password'
import { vaultUnavailableText } from '../../../../shared/vault-message'
import { call, useAction } from '../../hooks'
import { Button, ConfirmAction, ErrorNote, Field, useMainVariant, useOpenForm } from '../../ui'
import { AccountBlock } from './AccountBlock'
import type { NextStep } from './next-step'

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
  const [editing, setEditing] = useState(false)
  // The open form owns the filled button while it is the form opened last; the resting "Save a password" is filled only while it is the account's next step.
  const saveVariant = useOpenForm(editing)
  const main = useMainVariant()
  const [loginName, setLoginName] = useState(account.loginName ?? account.email ?? '')
  const [password, setPassword] = useState('')
  const [revealed, setRevealed] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const [save, saving] = useAction(async () => {
    await call('vault.savePassword', { accountId: account.id, loginName: loginName.trim(), password })
    setPassword('')
    setEditing(false)
    setRevealed(null)
  })
  const [remove, removing] = useAction(async () => {
    await call('vault.removePassword', { accountId: account.id })
    setEditing(false)
    setRevealed(null)
  })
  const [reveal, revealing] = useAction(async () => setRevealed((await call('vault.revealPassword', { accountId: account.id })).password))
  const [copy, copying] = useAction(async () => {
    await call('vault.copyPassword', { accountId: account.id })
    setCopied(true)
    setTimeout(() => setCopied(false), 30_000)
  })
  const error = saving.error ?? removing.error ?? revealing.error ?? copying.error

  if (unavailable) {
    return <AccountBlock step={step ?? undefined} title={optional ? 'Password (optional)' : 'Password'} testId={`vault-unavailable-${account.id}`} summary={<span className="muted">{vaultUnavailableText(unavailable)}</span>} />
  }

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (loginName.trim() !== '' && password !== '') void save()
  }

  const summary = hasPassword ? (
    <span data-testid={`password-state-${account.id}`}>
      Saved in the keychain vault · login name <strong>{account.loginName}</strong>
    </span>
  ) : (
    <span className="muted" data-testid={`password-state-${account.id}`}>
      {optional
        ? 'Optional for API accounts. Save the web login name and password in the keychain vault to sign in to the browser window or copy them.'
        : 'Not saved yet. With a saved password the app can sign this account in by itself.'}
    </span>
  )

  return (
    <AccountBlock
      step={step ?? undefined}
      title={optional ? 'Password (optional)' : 'Password'}
      summary={summary}
      testId={`password-${account.id}`}
      actions={
        !editing &&
        (hasPassword ? (
          <>
            <Button onClick={() => (revealed === null ? void reveal() : setRevealed(null))} disabled={revealing.busy} data-testid={`password-show-${account.id}`}>
              {revealed === null ? 'Show' : 'Hide'}
            </Button>
            <Button onClick={() => void copy()} disabled={copying.busy} data-testid={`password-copy-${account.id}`}>
              Copy
            </Button>
            <Button
              onClick={() => {
                setLoginName(account.loginName ?? account.email ?? '')
                setEditing(true)
              }}
              data-testid={`password-edit-${account.id}`}
            >
              Change
            </Button>
          </>
        ) : (
          <Button
            variant={next === 'password' ? main : 'ghost'}
            onClick={() => {
              setLoginName(account.loginName ?? account.email ?? '')
              setEditing(true)
            }}
            data-testid={`password-edit-${account.id}`}
          >
            Save a password
          </Button>
        ))
      }
    >
      {editing && (
        <form onSubmit={submit} className="stack" data-testid={`password-form-${account.id}`}>
          <div className="form-row">
            <Field label="Login name or e-mail" hint="What you type in the sign-in form.">
              <input className="input" value={loginName} onChange={(e) => setLoginName(e.target.value)} autoComplete="off" data-testid={`password-login-${account.id}`} />
            </Field>
            <Field label="Password" hint="Stored encrypted by the macOS keychain, only on this Mac.">
              <input
                className="input"
                type={password !== '' && revealed === '' ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                data-testid={`password-value-${account.id}`}
              />
            </Field>
          </div>
          <div className="row">
            <Button
              variant="secondary"
              onClick={() => {
                setPassword(generatePassword())
                setRevealed('')
              }}
              data-testid={`password-generate-${account.id}`}
            >
              Generate a strong password
            </Button>
            <span className="muted small row-note">It is shown here until you save it. Use the same one when you create the account on the site.</span>
          </div>
          <div className="row">
            <Button variant={saveVariant} type="submit" disabled={saving.busy || loginName.trim() === '' || password === ''} data-testid={`password-save-${account.id}`}>
              {saving.busy ? 'Saving…' : 'Save password'}
            </Button>
            {hasPassword && (
              <ConfirmAction
                label="Remove password"
                variant="ghost"
                question="Forgets the password; the account stays."
                confirmLabel="Remove password"
                cancelLabel="Keep password"
                onConfirm={() => remove()}
                testId={`password-remove-${account.id}`}
                confirmTestId={`password-remove-confirm-${account.id}`}
              />
            )}
            <Button
              onClick={() => {
                setEditing(false)
                setPassword('')
                setRevealed(null)
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      )}
      {!editing && revealed !== null && revealed !== '' && (
        <div className="secret-value" data-testid={`password-revealed-${account.id}`}>
          {revealed}
        </div>
      )}
      {copied && (
        <div className="note good" role="status" data-testid={`password-copied-${account.id}`}>
          Copied. It leaves the clipboard in 30 seconds.
        </div>
      )}
      <ErrorNote error={error} />
    </AccountBlock>
  )
}
