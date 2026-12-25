import type { Account, PlatformInfo } from '../../../../shared/types'
import { Button, ConfirmAction, ErrorNote } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { PageReportView } from './PageReportView'
import { useCompanionBrowser, useThreadsInstagram, type BrowserStatus, type CompanionBrowser, type ThreadsInstagram } from './useCompanionBrowser'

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
  const instagram = useThreadsInstagram(account, accounts, vaultAccountIds)
  const browser = useCompanionBrowser(account, instagram.linked)
  const { controlNote, pageReport } = browser

  return (
    <AccountBlock title="Browser access (optional)" summary={<AccessPurpose platform={account.platform} platformName={info?.label ?? account.platform} />} testId={`api-browser-access-${account.id}`}>
      {controlNote && (
        <div className="note warn" role="status" data-testid={`api-browser-control-note-${account.id}`}>
          {controlNote}
        </div>
      )}
      {instagram.linked && <ThreadsThroughInstagram accountId={account.id} instagram={instagram} linked={instagram.linked} threads={browser.threads} onOpenAccount={onOpenAccount} />}
      <BrowserButtons accountId={account.id} hasPassword={hasPassword} browser={browser} />
      <p className="muted small">
        Uses this account’s own isolated browser session (and the E-mail / Password below, if saved). If the wrong account is stuck in this browser window, use {hasPassword ? '“Fresh sign-in” or ' : ''}“Reset browser session” to clear only this account’s cookies.
      </p>
      <StatusNote accountId={account.id} status={browser.status} />
      {pageReport && <PageReportView report={pageReport.report} testId={`page-report-view-${account.id}`} />}
      <ErrorNote error={browser.error} />
    </AccountBlock>
  )
}

/** What the browser is good for next to the API, by platform. */
function AccessPurpose({ platform, platformName }: { platform: string; platformName: string }) {
  if (platform === 'facebook') {
    return (
      <span className="muted">
        Open Facebook in a browser window alongside the API — to manage your Page, messages, or settings directly. Facebook Pages are managed through a personal Facebook login.
      </span>
    )
  }
  if (platform === 'threads') {
    return (
      <span className="muted">
        Open Threads in a browser alongside the API. In the web browser, Threads signs in through your Instagram account (no separate password).
      </span>
    )
  }
  return (
    <span className="muted">
      Open this {platformName} account in its own browser window alongside the API — for profile settings, messages, or viewing pages directly.
    </span>
  )
}

/** Threads in the session of the Instagram account it signs in through: which account that is, and opening Threads there. */
function ThreadsThroughInstagram({
  accountId,
  instagram,
  linked,
  threads,
  onOpenAccount
}: {
  accountId: string
  instagram: ThreadsInstagram
  linked: Account
  threads: CompanionBrowser['threads']
  onOpenAccount?: (accountId: string) => void
}) {
  return (
    <div className="stack well" data-testid={`threads-linked-ig-${accountId}`}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <span className="small">
          <strong>Instagram for Threads web login:</strong> {linked.label}
          {linked.identity ? <span className="muted"> ({linked.identity})</span> : null}
        </span>
        {instagram.candidates.length > 1 && <InstagramSelect accountId={accountId} candidates={instagram.candidates} value={linked.id} onPick={instagram.pick} />}
      </div>
      <div className="row">
        {instagram.linkedHasPassword && (
          <Button variant="secondary" onClick={() => void threads.signIn()} disabled={threads.signingIn.busy} data-testid={`threads-ig-signin-open-${accountId}`}>
            {threads.signingIn.busy ? 'Signing in…' : `Sign in to ${linked.label} & open Threads`}
          </Button>
        )}
        <Button onClick={() => void threads.open()} disabled={threads.opening.busy} data-testid={`threads-ig-open-${accountId}`}>
          {threads.opening.busy ? 'Opening…' : `Open Threads in ${linked.label} browser`}
        </Button>
        {onOpenAccount && (
          <Button variant="quiet" onClick={() => onOpenAccount(linked.id)} data-testid={`threads-ig-goto-${accountId}`}>
            Open Instagram account
          </Button>
        )}
      </div>
    </div>
  )
}

function InstagramSelect({ accountId, candidates, value, onPick }: { accountId: string; candidates: Account[]; value: string; onPick: (id: string) => void }) {
  return (
    <select
      className="input"
      style={{ width: 'auto', minWidth: 180 }}
      value={value}
      onChange={(e) => onPick(e.target.value)}
      aria-label="Instagram account for Threads browser login"
      data-testid={`threads-linked-ig-select-${accountId}`}
    >
      {candidates.map((ig) => (
        <option key={ig.id} value={ig.id}>
          {ig.label}
          {ig.identity ? ` (${ig.identity})` : ''}
        </option>
      ))}
    </select>
  )
}

function BrowserButtons({ accountId, hasPassword, browser }: { accountId: string; hasPassword: boolean; browser: CompanionBrowser }) {
  const { signingIn, checking, resetting, looking, pageHeld, windowOpen } = browser
  // Signing in and checking go through the AI's page of the account, and not while the session is being cleared.
  const pageBusy = pageHeld || resetting.busy
  return (
    <div className="row">
      {hasPassword && (
        <Button variant="secondary" onClick={() => void browser.signIn(false)} disabled={signingIn.busy || pageBusy} data-testid={`password-signin-${accountId}`}>
          {signingIn.busy ? 'Signing in…' : 'Open & sign in'}
        </Button>
      )}
      <WindowButtons accountId={accountId} browser={browser} />
      <Button onClick={() => void browser.check()} disabled={checking.busy || pageBusy} data-testid={`api-browser-check-${accountId}`}>
        {checking.busy ? 'Checking…' : 'Check browser sign-in'}
      </Button>
      <ClearingButtons accountId={accountId} hasPassword={hasPassword} browser={browser} />
      {windowOpen && (
        <Button onClick={() => void browser.look()} disabled={looking.busy} data-testid={`page-report-${accountId}`}>
          {looking.busy ? 'Looking…' : 'What does the page show?'}
        </Button>
      )}
    </div>
  )
}

/** The owner's own window of this browser: opening one, and finding the one that is open. */
function WindowButtons({ accountId, browser }: { accountId: string; browser: CompanionBrowser }) {
  const { opening, showing, resetting, windowOpen } = browser
  return (
    <>
      <Button onClick={() => void browser.open()} disabled={opening.busy || resetting.busy} data-testid={`api-browser-open-${accountId}`}>
        {opening.busy ? 'Opening…' : 'Open browser'}
      </Button>
      {windowOpen && (
        <Button onClick={() => void browser.show()} disabled={showing.busy} data-testid={`api-browser-show-${accountId}`}>
          Bring window to front
        </Button>
      )}
    </>
  )
}

/** What clears the cookies of this account's browser, each asked about first. */
function ClearingButtons({ accountId, hasPassword, browser }: { accountId: string; hasPassword: boolean; browser: CompanionBrowser }) {
  return (
    <>
      {hasPassword && (
        <ConfirmAction
          label="Fresh sign-in"
          variant="ghost"
          question="Clears cookies in this account’s browser first (API token and saved password stay) and signs in fresh."
          confirmLabel="Clear & sign in"
          cancelLabel="Cancel"
          onConfirm={() => browser.signIn(true)}
          testId={`api-browser-fresh-signin-${accountId}`}
          confirmTestId={`api-browser-fresh-signin-confirm-${accountId}`}
        />
      )}
      <ConfirmAction
        label="Reset browser session"
        variant="quiet"
        question="Clears cookies and storage in this account’s browser only. Your API token and saved password stay."
        confirmLabel="Reset session"
        cancelLabel="Keep"
        onConfirm={() => browser.reset()}
        testId={`api-browser-reset-${accountId}`}
        confirmTestId={`api-browser-reset-confirm-${accountId}`}
      />
    </>
  )
}

/** How the last thing done in the browser ended. */
function StatusNote({ accountId, status }: { accountId: string; status: BrowserStatus | null }) {
  if (!status?.text) return null
  return (
    <div className={`note ${status.tone}`} role="status" data-testid={`api-browser-status-${accountId}`}>
      {status.text}
    </div>
  )
}
