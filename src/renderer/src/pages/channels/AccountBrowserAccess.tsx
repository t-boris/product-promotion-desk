import { useState } from 'react'
import type { Account, BrowserLoginCheck, PageReport, PlatformInfo, SignInResult } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ErrorNote } from '../../ui'
import { signInControlNote } from '../accounts/account-browser-reason'
import { AccountBlock } from './AccountBlock'
import { PageReportView } from './PageReportView'

/**
 * Companion web browser access for an account connected via Platform API.
 * Lets the owner open the platform directly in this account's own browser session,
 * sign in with the saved password, and check the browser session without altering API status.
 */
export function AccountBrowserAccess({
  account,
  info,
  hasPassword
}: {
  account: Account
  info: PlatformInfo | undefined
  hasPassword: boolean
}) {
  const [signedIn, setSignedIn] = useState<SignInResult | null>(null)
  const [browserCheck, setBrowserCheck] = useState<BrowserLoginCheck | null>(null)
  const [pageReport, setPageReport] = useState<{ report: PageReport | null } | null>(null)
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])

  const [open, opening] = useAction(async () => {
    await call('accounts.openBrowser', { accountId: account.id })
    browser.reload()
  })
  const [show, showing] = useAction(() => call('accounts.showBrowser', { accountId: account.id }))
  const [signIn, signingIn] = useAction(async () => {
    setSignedIn(null)
    setBrowserCheck(null)
    setSignedIn(await call('accounts.signIn', { accountId: account.id }))
  })
  const [check, checking] = useAction(async () => {
    setSignedIn(null)
    setBrowserCheck(await call('accounts.checkBrowserLogin', { accountId: account.id }))
  })
  const [look, looking] = useAction(async () => setPageReport({ report: await call('accounts.pageReport', { accountId: account.id }) }))

  const error = opening.error ?? showing.error ?? signingIn.error ?? checking.error ?? looking.error
  const controlNote = signInControlNote(browser.data)
  const taken = controlNote !== null
  const windowOpen = browser.data?.windowOpen === true
  const agentWorking = agent.data?.status === 'running'
  const platformName = info?.label ?? account.platform

  const summary =
    account.platform === 'facebook' ? (
      <span className="muted">
        Open Facebook in a browser window alongside the API — to manage your Page, messages, or settings directly. Facebook Pages are managed through a personal Facebook login.
      </span>
    ) : (
      <span className="muted">
        Open this {platformName} account in its own browser window alongside the API — for profile settings, messages, or viewing pages directly.
      </span>
    )

  const statusTone = signedIn
    ? signedIn.outcome === 'signed_in'
      ? 'good'
      : 'warn'
    : browserCheck
      ? browserCheck.loggedIn
        ? 'good'
        : 'warn'
      : null
  const statusText = signedIn?.detail ?? browserCheck?.detail ?? null

  return (
    <AccountBlock title="Browser access (optional)" summary={summary} testId={`api-browser-access-${account.id}`}>
      {controlNote && (
        <div className="note warn" role="status" data-testid={`api-browser-control-note-${account.id}`}>
          {controlNote}
        </div>
      )}
      <div className="row">
        <Button onClick={() => void open()} disabled={opening.busy} data-testid={`api-browser-open-${account.id}`}>
          {opening.busy ? 'Opening…' : 'Open browser'}
        </Button>
        {windowOpen && (
          <Button onClick={() => void show()} disabled={showing.busy} data-testid={`api-browser-show-${account.id}`}>
            Bring window to front
          </Button>
        )}
        {hasPassword && (
          <Button onClick={() => void signIn()} disabled={signingIn.busy || agentWorking || taken} data-testid={`password-signin-${account.id}`}>
            {signingIn.busy ? 'Signing in…' : 'Sign in with saved password'}
          </Button>
        )}
        <Button onClick={() => void check()} disabled={checking.busy || agentWorking || taken} data-testid={`api-browser-check-${account.id}`}>
          {checking.busy ? 'Checking…' : 'Check browser sign-in'}
        </Button>
        {windowOpen && (
          <Button onClick={() => void look()} disabled={looking.busy} data-testid={`page-report-${account.id}`}>
            {looking.busy ? 'Looking…' : 'What does the page show?'}
          </Button>
        )}
      </div>
      <p className="muted small">
        Uses this account’s own isolated browser session (and the E-mail / Password below, if saved). Signing in or browsing here never changes your API connection.
      </p>
      {statusText && statusTone && (
        <div className={`note ${statusTone}`} role="status" data-testid={`api-browser-status-${account.id}`}>
          {statusText}
        </div>
      )}
      {pageReport && <PageReportView report={pageReport.report} testId={`page-report-view-${account.id}`} />}
      <ErrorNote error={error} />
    </AccountBlock>
  )
}
