import { useMemo, useState } from 'react'
import type { Account, BrowserLoginCheck, PageReport, PlatformInfo, SignInResult } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, ConfirmAction, ErrorNote } from '../../ui'
import { signInControlNote } from '../accounts/account-browser-reason'
import { AccountBlock } from './AccountBlock'
import { eligibleVia } from './account-link'
import { PageReportView } from './PageReportView'

const THREADS_WEB_URL = 'https://www.threads.com/'

/**
 * Companion web browser access for an account connected via Platform API.
 * Lets the owner open the platform directly in this account's own browser session,
 * sign in with the saved password (auto-opening the window), reset stale/mixed cookies,
 * and — for Threads — open Threads directly inside the linked business Instagram session.
 */
export function AccountBrowserAccess({
  account,
  info,
  hasPassword,
  accounts = [],
  vaultAccountIds = [],
  onOpenAccount
}: {
  account: Account
  info: PlatformInfo | undefined
  hasPassword: boolean
  accounts?: Account[]
  vaultAccountIds?: string[]
  onOpenAccount?: (accountId: string) => void
}) {
  const [signedIn, setSignedIn] = useState<SignInResult | null>(null)
  const [browserCheck, setBrowserCheck] = useState<BrowserLoginCheck | null>(null)
  const [resetNote, setResetNote] = useState<string | null>(null)
  const [pageReport, setPageReport] = useState<{ report: PageReport | null } | null>(null)
  const browser = useQuery('accounts.browser', { accountId: account.id }, ['accounts'])
  const agent = useQuery('agent.state', { accountId: account.id }, ['accounts'])

  // For Threads API accounts, find Instagram accounts that can back Threads web login (same profile first, including Instagram API accounts).
  const igCandidates = useMemo(() => {
    if (account.platform !== 'threads') return []
    const list = eligibleVia(accounts, 'instagram', account.profileId)
    return [...list].sort((a, b) => {
      const aSame = account.profileId !== null && a.profileId === account.profileId ? 0 : 1
      const bSame = account.profileId !== null && b.profileId === account.profileId ? 0 : 1
      if (aSame !== bSame) return aSame - bSame
      const aPwd = vaultAccountIds.includes(a.id) ? 0 : 1
      const bPwd = vaultAccountIds.includes(b.id) ? 0 : 1
      if (aPwd !== bPwd) return aPwd - bPwd
      return a.label.localeCompare(b.label)
    })
  }, [account.platform, account.profileId, accounts, vaultAccountIds])

  const [pickedIgId, setPickedIgId] = useState<string | null>(null)
  const linkedIg =
    (pickedIgId ? igCandidates.find((a) => a.id === pickedIgId) : undefined) ??
    igCandidates[0] ??
    null
  const linkedIgHasPassword = linkedIg ? vaultAccountIds.includes(linkedIg.id) : false

  const [open, opening] = useAction(async () => {
    setResetNote(null)
    await call('accounts.openBrowser', { accountId: account.id })
    browser.reload()
  })
  const [show, showing] = useAction(() => call('accounts.showBrowser', { accountId: account.id }))
  const [signIn, signingIn] = useAction(async (fresh: boolean) => {
    setSignedIn(null)
    setBrowserCheck(null)
    setResetNote(null)
    setSignedIn(await call('accounts.signIn', { accountId: account.id, openBrowser: true, fresh }))
    browser.reload()
  })
  const [check, checking] = useAction(async () => {
    setSignedIn(null)
    setResetNote(null)
    setBrowserCheck(await call('accounts.checkBrowserLogin', { accountId: account.id }))
  })
  const [resetSession, resetting] = useAction(async () => {
    setSignedIn(null)
    setBrowserCheck(null)
    await call('accounts.resetBrowserSession', { accountId: account.id })
    setResetNote('Browser session cleared (cookies and storage removed). Your API token and saved password stayed intact.')
    browser.reload()
  })
  const [openThreadsViaIg, openingThreadsViaIg] = useAction(async () => {
    if (!linkedIg) return
    setResetNote(null)
    await call('accounts.openBrowser', { accountId: linkedIg.id, url: THREADS_WEB_URL })
  })
  const [signInThreadsViaIg, signingInThreadsViaIg] = useAction(async () => {
    if (!linkedIg) return
    setSignedIn(null)
    setBrowserCheck(null)
    setResetNote(null)
    setSignedIn(await call('accounts.signIn', { accountId: linkedIg.id, openBrowser: true, url: THREADS_WEB_URL }))
  })
  const [look, looking] = useAction(async () => setPageReport({ report: await call('accounts.pageReport', { accountId: account.id }) }))

  const error =
    opening.error ??
    showing.error ??
    signingIn.error ??
    checking.error ??
    resetting.error ??
    openingThreadsViaIg.error ??
    signingInThreadsViaIg.error ??
    looking.error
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
    ) : account.platform === 'threads' ? (
      <span className="muted">
        Open Threads in a browser alongside the API. In the web browser, Threads signs in through your Instagram account (no separate password).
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
      : resetNote
        ? 'good'
        : null
  const statusText = signedIn?.detail ?? browserCheck?.detail ?? resetNote ?? null

  return (
    <AccountBlock title="Browser access (optional)" summary={summary} testId={`api-browser-access-${account.id}`}>
      {controlNote && (
        <div className="note warn" role="status" data-testid={`api-browser-control-note-${account.id}`}>
          {controlNote}
        </div>
      )}
      {account.platform === 'threads' && linkedIg && (
        <div className="stack well" data-testid={`threads-linked-ig-${account.id}`}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <span className="small">
              <strong>Instagram for Threads web login:</strong> {linkedIg.label}
              {linkedIg.identity ? <span className="muted"> ({linkedIg.identity})</span> : null}
            </span>
            {igCandidates.length > 1 && (
              <select
                className="input"
                style={{ width: 'auto', minWidth: 180 }}
                value={linkedIg.id}
                onChange={(e) => setPickedIgId(e.target.value)}
                aria-label="Instagram account for Threads browser login"
                data-testid={`threads-linked-ig-select-${account.id}`}
              >
                {igCandidates.map((ig) => (
                  <option key={ig.id} value={ig.id}>
                    {ig.label}
                    {ig.identity ? ` (${ig.identity})` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="row">
            {linkedIgHasPassword && (
              <Button
                variant="secondary"
                onClick={() => void signInThreadsViaIg()}
                disabled={signingInThreadsViaIg.busy}
                data-testid={`threads-ig-signin-open-${account.id}`}
              >
                {signingInThreadsViaIg.busy ? 'Signing in…' : `Sign in to ${linkedIg.label} & open Threads`}
              </Button>
            )}
            <Button
              onClick={() => void openThreadsViaIg()}
              disabled={openingThreadsViaIg.busy}
              data-testid={`threads-ig-open-${account.id}`}
            >
              {openingThreadsViaIg.busy ? 'Opening…' : `Open Threads in ${linkedIg.label} browser`}
            </Button>
            {onOpenAccount && (
              <Button variant="quiet" onClick={() => onOpenAccount(linkedIg.id)} data-testid={`threads-ig-goto-${account.id}`}>
                Open Instagram account
              </Button>
            )}
          </div>
        </div>
      )}
      <div className="row">
        {hasPassword && (
          <Button
            variant="secondary"
            onClick={() => void signIn(false)}
            disabled={signingIn.busy || agentWorking || taken || resetting.busy}
            data-testid={`password-signin-${account.id}`}
          >
            {signingIn.busy ? 'Signing in…' : 'Open & sign in'}
          </Button>
        )}
        <Button onClick={() => void open()} disabled={opening.busy || resetting.busy} data-testid={`api-browser-open-${account.id}`}>
          {opening.busy ? 'Opening…' : 'Open browser'}
        </Button>
        {windowOpen && (
          <Button onClick={() => void show()} disabled={showing.busy} data-testid={`api-browser-show-${account.id}`}>
            Bring window to front
          </Button>
        )}
        <Button onClick={() => void check()} disabled={checking.busy || agentWorking || taken || resetting.busy} data-testid={`api-browser-check-${account.id}`}>
          {checking.busy ? 'Checking…' : 'Check browser sign-in'}
        </Button>
        {hasPassword && (
          <ConfirmAction
            label="Fresh sign-in"
            variant="ghost"
            question="Clears cookies in this account’s browser first (API token and saved password stay) and signs in fresh."
            confirmLabel="Clear & sign in"
            cancelLabel="Cancel"
            onConfirm={() => signIn(true)}
            testId={`api-browser-fresh-signin-${account.id}`}
            confirmTestId={`api-browser-fresh-signin-confirm-${account.id}`}
          />
        )}
        <ConfirmAction
          label="Reset browser session"
          variant="quiet"
          question="Clears cookies and storage in this account’s browser only. Your API token and saved password stay."
          confirmLabel="Reset session"
          cancelLabel="Keep"
          onConfirm={() => resetSession()}
          testId={`api-browser-reset-${account.id}`}
          confirmTestId={`api-browser-reset-confirm-${account.id}`}
        />
        {windowOpen && (
          <Button onClick={() => void look()} disabled={looking.busy} data-testid={`page-report-${account.id}`}>
            {looking.busy ? 'Looking…' : 'What does the page show?'}
          </Button>
        )}
      </div>
      <p className="muted small">
        Uses this account’s own isolated browser session (and the E-mail / Password below, if saved). If the wrong account is stuck in this browser window, use {hasPassword ? '“Fresh sign-in” or ' : ''}“Reset browser session” to clear only this account’s cookies.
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
