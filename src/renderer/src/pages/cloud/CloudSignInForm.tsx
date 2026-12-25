import { useState, type SyntheticEvent } from 'react'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field } from '../../ui'

/**
 * Who the form is for: `start` the Settings card while signed out (create the cloud copy or sign in to it), `signIn` a fresh computer's first
 * start (sign in only), `again` an ended session (the password only; the address is the one this computer signed in with).
 */
export type CloudFormMode = 'start' | 'signIn' | 'again'

/**
 * Signing in to the cloud copy. Enter signs in (it never makes an account by accident). The core checks the address and the password and
 * refuses in words (wrong password, account exists, no connection), shown under the buttons. After a sign-in the core decides what this
 * computer is: the holder of the work, or one where the window shows where the work is.
 */
export function CloudSignInForm({ mode, email: knownEmail = null }: { mode: CloudFormMode; email?: string | null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const address = (): string => (mode === 'again' ? (knownEmail ?? '') : email)
  const [create, creating] = useAction(async () => {
    await call('cloud.createAccount', { email: address(), password })
    setPassword('')
  })
  const [signIn, signingIn] = useAction(async () => {
    await call('cloud.signIn', { email: address(), password })
    setPassword('')
  })
  const busy = creating.busy || signingIn.busy

  /** "Sign in" is the form's default button: Enter in a field presses it, so its press is the one way in (the form itself never submits). */
  function pressSignIn(event: SyntheticEvent): void {
    event.preventDefault()
    if (!busy) void signIn()
  }

  const passwordField = <PasswordField mode={mode} value={password} onChange={setPassword} disabled={busy} />

  return (
    <form className="cloud-form" onSubmit={(event) => event.preventDefault()} data-testid={`cloud-${mode}-form`}>
      {mode === 'again' ? (
        passwordField
      ) : (
        <div className="form-row">
          <EmailField mode={mode} value={email} onChange={setEmail} disabled={busy} />
          {passwordField}
        </div>
      )}
      <div className="row">
        {mode === 'start' && (
          <Button onClick={() => void create()} disabled={busy} data-testid="cloud-create">
            {creating.busy ? 'Creating…' : 'Create the cloud copy'}
          </Button>
        )}
        <Button type="submit" onClick={pressSignIn} disabled={busy} data-testid={`cloud-${mode}-sign-in`}>
          {signingIn.busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </div>
      <ErrorNote error={creating.error ?? signingIn.error} />
    </form>
  )
}

interface CredentialProps {
  mode: CloudFormMode
  value: string
  onChange: (value: string) => void
  disabled: boolean
}

function EmailField({ mode, value, onChange, disabled }: CredentialProps) {
  return (
    <Field label="Email">
      <input
        className="input"
        type="email"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="username"
        spellCheck={false}
        disabled={disabled}
        data-testid={`cloud-${mode}-email`}
      />
    </Field>
  )
}

function PasswordField({ mode, value, onChange, disabled }: CredentialProps) {
  return (
    <Field label="Password">
      <input
        className="input"
        type="password"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="current-password"
        disabled={disabled}
        data-testid={`cloud-${mode}-password`}
      />
    </Field>
  )
}
