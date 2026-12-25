import type { Account, PlatformInfo, SignInResult } from '../../../../shared/types'
import { ErrorNote, formatTime } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { AccountStatusLine } from './AccountStatus'
import { AgentRunPanel } from './AgentRunPanel'
import type { NextStep } from './next-step'
import { PageReportView } from './PageReportView'
import { SignInButtons } from './SignInButtons'
import { SignUpHelp } from './SignUpHelp'
import { useSignIn, type SignInState } from './useSignIn'

/** The platform and the account a login signs in through (DEC-027); the account is null while none is chosen. */
interface Through {
  label: string
  account: Account | null
}

/** The platform an account may still have to be created on, when it says how; null for an account that is signed in. */
function registrationOf(account: Account, info: PlatformInfo | undefined): PlatformInfo | null {
  if (account.status === 'ready' || !info) return null
  return info.signupUrl || info.signupNote ? info : null
}

/**
 * Signing in (REQ-012, DEC-014, DEC-015, REQ-016): create the account on the platform if it does not exist yet (the AI does it in the
 * account's own browser, or the owner does), sign in in the account's own browser or with the saved password, and check the result.
 * Every check on a site (a CAPTCHA, a code, a phone number) is the owner's: the AI stops and says so.
 *
 * Only one button of this step is ever filled, and only while sign-in is the account's next step (`next`): the saved password when there is
 * one, else the account's browser (also to solve a CAPTCHA). "Let the AI create the account" is a helper and is never filled.
 */
export function AccountSignIn({
  account,
  info,
  step,
  through,
  vaultAvailable,
  hasPassword,
  next
}: {
  account: Account
  info: PlatformInfo | undefined
  /** The number of this step: 5, or 4 for a login that has no e-mail and no password block. */
  step: number
  /** Set for a login that signs in through another account (DEC-027): the name of that platform and the account (null while none is chosen). */
  through?: Through
  vaultAvailable: boolean
  hasPassword: boolean
  next: NextStep['block']
}) {
  // A login with no credentials of its own signs in through another account: the AI does it (kind 'signin'); there is no password to sign in with and no registration.
  const state = useSignIn(account, info, through ? 'signin' : 'signup')
  const { controlNote } = state
  const newOn = through ? null : registrationOf(account, info)

  return (
    <AccountBlock step={step} title="Sign-in" summary={<SignInSummary account={account} />} testId={`signin-${account.id}`}>
      {controlNote && (
        <div className="note warn" role="status" data-testid={`signin-control-note-${account.id}`}>
          {controlNote}
        </div>
      )}
      <SignInButtons account={account} info={info} throughLabel={through?.label} hasPassword={hasPassword} next={next} state={state} />
      <SignInProgress account={account} state={state} aiCanHelp={through !== undefined || Boolean(info?.signupUrl)} />
      <LastCheck account={account} />
      <p className="muted small">A CAPTCHA, a code or any other check on the site is always yours: the app stops and tells you.</p>
      {through && <ThroughNote accountId={account.id} info={info} through={through} />}
      {newOn && <SignUpHelp account={account} info={newOn} password={{ hasPassword, vaultAvailable, onCopy: () => void state.copyPassword(), copying: state.copying.busy }} />}
      {state.signedIn && <SignInOutcome accountId={account.id} result={state.signedIn} />}
      <ErrorNote error={state.error} />
    </AccountBlock>
  )
}

function SignInSummary({ account }: { account: Account }) {
  const unnamed = account.status === 'ready' ? 'The site does not show the account name, so the app cannot read it.' : 'The account name on the platform is not confirmed yet.'
  return (
    <>
      <AccountStatusLine status={account.status} />
      <span data-testid={`account-identity-${account.id}`} className="muted">
        {' · '}
        {account.identity ? `Signed in as ${account.identity}` : unnamed}
      </span>
    </>
  )
}

/** What the page showed when it was looked at, and the AI at this step: why it cannot start, what it is doing, how it ended. */
function SignInProgress({ account, state, aiCanHelp }: { account: Account; state: SignInState; aiCanHelp: boolean }) {
  const { agent, pageReport } = state
  return (
    <>
      {pageReport && <PageReportView report={pageReport.report} testId={`page-report-view-${account.id}`} />}
      {aiCanHelp && account.status !== 'ready' && agent.why && (
        <div className="note warn" role="status" data-testid={`agent-missing-${account.id}`}>
          <strong>The AI cannot start yet.</strong> {agent.why}
        </div>
      )}
      <ErrorNote error={agent.error} />
      {agent.run && <AgentRunPanel run={agent.run} onStop={() => void agent.stop()} stopping={agent.stopping.busy} testId={`agent-run-${account.id}`} />}
    </>
  )
}

function SignInOutcome({ accountId, result }: { accountId: string; result: SignInResult }) {
  return (
    <div className={`note ${result.outcome === 'signed_in' ? 'good' : 'warn'}`} role="status" data-testid={`password-signin-result-${accountId}`}>
      {result.detail}
    </div>
  )
}

function LastCheck({ account }: { account: Account }) {
  return (
    <p className="muted small" data-testid={`signin-last-check-${account.id}`}>
      {account.lastCheckedAt
        ? `Last checked ${formatTime(account.lastCheckedAt)}${account.lastCheckSignal ? ` · ${account.lastCheckSignal}` : ''}.`
        : 'Sign-in has not been checked yet.'}
    </p>
  )
}

function ThroughNote({ accountId, info, through }: { accountId: string; info: PlatformInfo | undefined; through: Through }) {
  return (
    <p className="muted small" data-testid={`signin-through-note-${accountId}`}>
      {info?.label ?? 'This platform'} has no password of its own. The AI signs in through {through.account ? <strong>{through.account.label}</strong> : `the ${through.label} account`} with its saved login; you are never asked for a {info?.label ?? 'platform'} password.
    </p>
  )
}
