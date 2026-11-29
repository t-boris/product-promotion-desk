import { useMemo, useState, type FormEvent } from 'react'
import { keyNameOf, type Account, type PlatformInfo, type VaultUnavailable } from '../../../../shared/types'
import { vaultUnavailableText } from '../../../../shared/vault-message'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field, formatTime, useMainVariant, useOpenForm } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { GuideSteps } from './ConnectionGuide'
import { FacebookPageHelper } from './FacebookPageHelper'
import { ACCOUNT_STATUS_LABEL } from './model'
import { developerBrowserCandidates, platformBrowserCandidates, setupBrowserForUrl } from './setup-browser'

function browserOptionLabel(candidate: Account): string {
  const mode = candidate.access === 'api' ? 'API' : 'Browser'
  return `${candidate.label} (${mode} · ${ACCOUNT_STATUS_LABEL[candidate.status]})`
}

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
  const [editing, setEditing] = useState(!hasKey)
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')
  const [keyId, setKeyId] = useState('')

  const devCandidates = useMemo(() => developerBrowserCandidates(account, accounts), [account.id, account.platform, accounts])
  const platCandidates = useMemo(() => platformBrowserCandidates(account, accounts), [account.id, account.platform, account.profileId, accounts])

  const [pickedDevId, setPickedDevId] = useState<string | null>(null)
  const [pickedPlatId, setPickedPlatId] = useState<string | null>(null)

  const activeDevId =
    pickedDevId !== null
      ? devCandidates.some((c) => c.id === pickedDevId)
        ? pickedDevId
        : ''
      : (devCandidates[0]?.id ?? '')
  const activePlatId =
    pickedPlatId !== null
      ? platCandidates.some((c) => c.id === pickedPlatId)
        ? pickedPlatId
        : ''
      : (platCandidates[0]?.id ?? '')

  const devBrowser = devCandidates.find((c) => c.id === activeDevId) ?? null
  const platBrowser = platCandidates.find((c) => c.id === activePlatId) ?? null
  const personalFacebookBrowser = account.platform === 'facebook' && devBrowser?.platform === 'facebook' && devBrowser.access === 'browser' ? devBrowser : null

  const saveVariant = useOpenForm(editing)
  const main = useMainVariant()
  const [save, saving] = useAction(async () => {
    await call('vault.saveApiKey', { accountId: account.id, key, ...(api.onceSecret && secret.trim() !== '' ? { secret } : {}), ...(api.keyId ? { keyId } : {}) })
    setKeyId('')
    setKey('')
    setSecret('')
    setEditing(false)
  })
  // An account whose platform is signed in to through its own window (X): the application opens the page and waits for the owner there.
  const [signIn, signingIn] = useAction(async () => {
    await call('vault.signIn', { accountId: account.id, keyId })
    setKeyId('')
    setEditing(false)
  })
  const [stopWaiting] = useAction(() => call('vault.stopSignIn', { accountId: account.id }))
  const [check, checking] = useAction(() => call('accounts.checkLogin', { accountId: account.id }))
  const name = keyNameOf(api)

  if (unavailable) {
    return <AccountBlock step={1} title={api.keyLabel} testId={`vault-unavailable-${account.id}`} summary={<span className="muted">{vaultUnavailableText(unavailable)}</span>} />
  }

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (api.signIn) {
      if (keyId.trim() !== '' && !signingIn.busy) void signIn()
      return
    }
    if (key.trim() !== '' && (!api.keyId || keyId.trim() !== '')) void save()
  }

  const summary = hasKey ? (
    <span data-testid={`api-key-state-${account.id}`}>
      Saved in the keychain vault{account.status === 'ready' && account.identity ? (
        <>
          {' '}
          · connected as <strong>{account.identity}</strong>
          {api.renews && <span data-testid={`api-key-renews-${account.id}`}> · the application renews it by itself before it ends</span>}
          {!api.renews && api.keyDays !== undefined && endsAt && (
            <span data-testid={`api-key-ends-${account.id}`}>
              {' '}
              · it lasts until about {endsAt.slice(0, 10)} ({api.keyDays} days from the day it was saved) and is not renewed: make a new one before then
            </span>
          )}
        </>
      ) : (
        ` · the platform does not accept it now: ${api.signIn ? `press “${api.signIn.label}” again` : `save a new ${name}`}, or check again`
      )}
    </span>
  ) : (
    <span className="muted" data-testid={`api-key-state-${account.id}`}>
      Not saved yet. {api.work ?? `The app posts, reads comments and answers through this ${api.accountKind}, with no browser.`}
    </span>
  )

  return (
    <AccountBlock
      step={1}
      title={api.keyLabel}
      summary={summary}
      testId={`api-key-${account.id}`}
      actions={
        !editing && (
          <>
            <Button onClick={() => void check()} disabled={checking.busy} data-testid={`api-key-check-${account.id}`}>
              {checking.busy ? 'Checking…' : 'Check again'}
            </Button>
            <Button variant={account.status === 'ready' ? 'ghost' : main} onClick={() => setEditing(true)} data-testid={`api-key-edit-${account.id}`}>
              Change
            </Button>
          </>
        )
      }
    >
      {account.lastCheckedAt && (
        <p className="muted small" data-testid={`api-key-last-check-${account.id}`}>
          Last checked {formatTime(account.lastCheckedAt)}
          {account.lastCheckSignal ? ` · ${account.lastCheckSignal}` : ''}.
        </p>
      )}
      {editing && (
        <form onSubmit={submit} className="stack" data-testid={`api-key-form-${account.id}`}>
          {devCandidates.length > 0 && (
            <Field
              label={account.platform === 'facebook' ? 'Open setup pages in' : 'Open Meta Developer pages in'}
              hint={
                account.platform === 'facebook'
                  ? 'A Facebook Page has no separate login — setup links open in your personal Facebook browser so you stay signed in.'
                  : account.platform === 'instagram'
                    ? 'Meta Developer Portal links open in your Facebook developer browser; Instagram links always open in this account’s own browser so accounts never mix.'
                    : 'Meta Developer Portal links open in your Facebook developer browser so sessions stay separate.'
              }
            >
              <select
                className="input"
                value={activeDevId}
                onChange={(e) => setPickedDevId(e.target.value)}
                data-testid={`api-setup-browser-${account.id}`}
              >
                {devCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {browserOptionLabel(c)}
                  </option>
                ))}
                <option value="">This account’s own browser (separate session)</option>
              </select>
            </Field>
          )}
          {platCandidates.length > 0 && (
            <Field
              label={account.platform === 'threads' ? 'Open Threads pages in' : 'Open setup pages in'}
              hint={
                account.platform === 'threads'
                  ? 'Threads signs in through Instagram in the browser — defaults to the Instagram account of this profile so you land in the right account.'
                  : 'Reuse an existing browser session when opening setup pages below.'
              }
            >
              <select
                className="input"
                value={activePlatId}
                onChange={(e) => setPickedPlatId(e.target.value)}
                data-testid={`api-platform-browser-${account.id}`}
              >
                {platCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {browserOptionLabel(c)}
                  </option>
                ))}
                <option value="">This account’s own browser (separate session)</option>
              </select>
            </Field>
          )}
          {account.platform === 'facebook' && (
            <FacebookPageHelper account={account} browserAccount={devBrowser ?? account} personalBrowser={personalFacebookBrowser} />
          )}
          <GuideSteps
            account={account}
            browserForUrl={(url) => setupBrowserForUrl(account, url, devBrowser, platBrowser)}
            steps={api.steps}
            testId={`api-key-steps-${account.id}`}
          />
          {api.keyId && (
            <Field label={api.keyId.label} hint={api.keyId.hint}>
              <input className="input" value={keyId} onChange={(e) => setKeyId(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-id-${account.id}`} />
            </Field>
          )}
          {!api.signIn && (
            <Field label={api.keyLabel} hint="Stored encrypted by the macOS keychain, only on this Mac. It is checked with the platform when you save it.">
              <input className="input" type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-input-${account.id}`} />
            </Field>
          )}
          {api.onceSecret && (
            <Field label={`${api.onceSecret.label} (optional)`} hint={api.onceSecret.hint}>
              <input className="input" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-secret-${account.id}`} />
            </Field>
          )}
          {api.signIn ? (
            <>
              <div className="row">
                <Button variant={saveVariant} type="submit" disabled={keyId.trim() === '' || signingIn.busy} data-testid={`api-sign-in-${account.id}`}>
                  {signingIn.busy ? 'Waiting for you in the browser window…' : api.signIn.label}
                </Button>
                {signingIn.busy && (
                  <Button onClick={() => void stopWaiting()} data-testid={`api-sign-in-stop-${account.id}`}>
                    Stop waiting
                  </Button>
                )}
                {hasKey && !signingIn.busy && <Button onClick={() => setEditing(false)}>Cancel</Button>}
              </div>
              {signingIn.busy && (
                <p className="muted small" data-testid={`api-sign-in-waiting-${account.id}`}>
                  The platform’s page is open in this account’s browser. Allow the application there; this waits ten minutes.
                </p>
              )}
            </>
          ) : (
            <div className="row">
              <Button variant={saveVariant} type="submit" disabled={key.trim() === '' || (api.keyId !== undefined && keyId.trim() === '') || saving.busy} data-testid={`api-key-save-${account.id}`}>
                {saving.busy ? 'Saving…' : `Save the ${name}`}
              </Button>
              {hasKey && <Button onClick={() => setEditing(false)}>Cancel</Button>}
            </div>
          )}
        </form>
      )}
      <ErrorNote error={saving.error ?? signingIn.error ?? checking.error} />
    </AccountBlock>
  )
}
