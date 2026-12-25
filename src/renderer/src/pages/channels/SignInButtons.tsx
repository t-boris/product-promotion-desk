import type { ReactNode } from 'react'
import type { Account, PlatformInfo } from '../../../../shared/types'
import { Button, ConfirmAction, useMainVariant } from '../../ui'
import type { NextStep } from './next-step'
import type { SignInState } from './useSignIn'

interface SignInButtonsProps {
  account: Account
  info: PlatformInfo | undefined
  /** The name of the platform the login signs in through; undefined for a login with credentials of its own. */
  throughLabel: string | undefined
  hasPassword: boolean
  next: NextStep['block']
  state: SignInState
}

type FilledButton = 'ai' | 'password' | 'browser'

/** The one button that is filled while sign-in is the account's next step. A CAPTCHA, or nothing that signs in by itself, needs the account's own browser. */
function filledButton({ account, throughLabel, hasPassword, next, state }: SignInButtonsProps): FilledButton | null {
  if (next !== 'signin') return null
  if (account.status === 'captcha') return 'browser'
  // A login that signs in through another account: the AI is the step while it can start.
  if (throughLabel !== undefined) return state.agent.ready ? 'ai' : 'browser'
  return hasPassword ? 'password' : 'browser'
}

/** Everything that can be pressed at the sign-in step. */
export function SignInButtons(props: SignInButtonsProps) {
  const { account, info, throughLabel, hasPassword, state } = props
  const { looking } = state
  const filled = filledButton(props)
  const linked = throughLabel !== undefined
  return (
    <div className="row">
      {linked ? <SignInThrough account={account} label={throughLabel} state={state} filled={filled === 'ai'} /> : hasPassword && <PasswordSignIn accountId={account.id} state={state} filled={filled === 'password'} />}
      <BrowserSignIn accountId={account.id} state={state} filled={filled === 'browser'} />
      {!linked && hasPassword && <FreshSignIn accountId={account.id} onConfirm={() => state.signIn(true)} />}
      {!hasPassword && <ResetSession accountId={account.id} onConfirm={() => state.reset()} />}
      {state.windowOpen && (
        <Button onClick={() => void state.look()} disabled={looking.busy} data-testid={`page-report-${account.id}`}>
          {looking.busy ? 'Looking…' : 'What does the page show?'}
        </Button>
      )}
      {!linked && <CreateOnPlatform account={account} info={info} state={state} />}
    </div>
  )
}

/** The AI signs in through the other account; nothing to do once the login is signed in. */
function SignInThrough({ account, label, state, filled }: { account: Account; label: string; state: SignInState; filled: boolean }) {
  const main = useMainVariant()
  if (account.status === 'ready') return null
  return (
    <StartAgent accountId={account.id} state={state} variant={filled ? main : 'secondary'}>
      {`Let the AI sign in with ${label}`}
    </StartAgent>
  )
}

/** Signing in and checking go through the AI's page of the account, and not while the session is being cleared. */
const pageBusy = (state: SignInState): boolean => state.pageHeld || state.resetting.busy

function PasswordSignIn({ accountId, state, filled }: { accountId: string; state: SignInState; filled: boolean }) {
  const main = useMainVariant()
  const { signIn, signingIn } = state
  return (
    <Button variant={filled ? main : 'ghost'} onClick={() => void signIn(false)} disabled={signingIn.busy || pageBusy(state)} data-testid={`password-signin-${accountId}`}>
      {signingIn.busy ? 'Signing in…' : 'Open & sign in'}
    </Button>
  )
}

/** The owner signs in in the account's own browser, and the application checks how it went. */
function BrowserSignIn({ accountId, state, filled }: { accountId: string; state: SignInState; filled: boolean }) {
  const main = useMainVariant()
  const { open, opening, check, checking, resetting } = state
  return (
    <>
      <Button variant={filled ? main : 'ghost'} onClick={() => void open()} disabled={opening.busy || resetting.busy} data-testid={`account-open-${accountId}`}>
        Open browser to sign in
      </Button>
      <Button onClick={() => void check()} disabled={checking.busy || pageBusy(state)} data-testid={`account-check-${accountId}`}>
        {checking.busy ? 'Checking…' : 'Check sign-in'}
      </Button>
    </>
  )
}

/** Hands the step to the AI; off while it cannot start, already works, or its page was taken. */
function StartAgent({ accountId, state, variant, children }: { accountId: string; state: SignInState; variant: 'primary' | 'secondary' | 'ghost'; children: ReactNode }) {
  const { agent, pageHeld } = state
  return (
    <Button variant={variant} onClick={() => void agent.start()} disabled={!agent.ready || agent.starting.busy || pageHeld} data-testid={`agent-start-${accountId}`}>
      {agent.starting.busy ? 'Starting…' : children}
    </Button>
  )
}

function FreshSignIn({ accountId, onConfirm }: { accountId: string; onConfirm: () => Promise<unknown> }) {
  return (
    <ConfirmAction
      label="Fresh sign-in"
      variant="quiet"
      question="Clears cookies in this account’s browser first (your saved password stays) and signs in fresh."
      confirmLabel="Clear & sign in"
      cancelLabel="Cancel"
      onConfirm={onConfirm}
      testId={`signin-fresh-${accountId}`}
      confirmTestId={`signin-fresh-confirm-${accountId}`}
    />
  )
}

function ResetSession({ accountId, onConfirm }: { accountId: string; onConfirm: () => Promise<unknown> }) {
  return (
    <ConfirmAction
      label="Reset browser session"
      variant="quiet"
      question="Clears cookies and storage in this account’s browser only, so you can sign in to the right account from scratch."
      confirmLabel="Reset session"
      cancelLabel="Keep"
      onConfirm={onConfirm}
      testId={`signin-reset-session-${accountId}`}
      confirmTestId={`signin-reset-session-confirm-${accountId}`}
    />
  )
}

/** Making the account on the platform when there is none yet: by the AI, or by the owner on the registration page. */
function CreateOnPlatform({ account, info, state }: { account: Account; info: PlatformInfo | undefined; state: SignInState }) {
  const { signUp, signingUp } = state
  if (!info?.signupUrl || account.status === 'ready') return null
  return (
    <>
      <StartAgent accountId={account.id} state={state} variant="secondary">
        Let the AI create the account
      </StartAgent>
      <Button onClick={() => void signUp()} disabled={signingUp.busy} data-testid={`signup-open-${account.id}`}>
        {signingUp.busy ? 'Opening…' : `Create account on ${info.label} myself`}
      </Button>
    </>
  )
}
