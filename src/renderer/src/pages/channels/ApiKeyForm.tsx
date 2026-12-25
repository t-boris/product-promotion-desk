import { keyNameOf, type Account } from '../../../../shared/types'
import { Button, Field } from '../../ui'
import { GuideSteps } from './ConnectionGuide'
import { ACCOUNT_STATUS_LABEL } from './model'
import { setupBrowserForUrl } from './setup-browser'
import type { ApiKeyFormState, PlatformApi } from './useApiKeyForm'
import type { BrowserSelection, useSetupBrowsers } from './useSetupBrowsers'

interface FormProps {
  account: Account
  api: PlatformApi
  hasKey: boolean
  form: ApiKeyFormState
}

/** Getting the key and giving it to the application: which browser the setup pages open in, the steps on the platform's side, the fields, the button. */
export function ApiKeyForm({ account, api, hasKey, form, browsers }: FormProps & { browsers: ReturnType<typeof useSetupBrowsers> }) {
  const { developer, platform } = browsers
  return (
    <form onSubmit={form.submit} className="stack" data-testid={`api-key-form-${account.id}`}>
      <SetupBrowserField
        label={account.platform === 'facebook' ? 'Open setup pages in' : 'Open Meta Developer pages in'}
        hint={developerPagesHint(account.platform)}
        selection={developer}
        testId={`api-setup-browser-${account.id}`}
      />
      <SetupBrowserField
        label={account.platform === 'threads' ? 'Open Threads pages in' : 'Open setup pages in'}
        hint={
          account.platform === 'threads'
            ? 'Threads signs in through Instagram in the browser — defaults to the Instagram account of this profile so you land in the right account.'
            : 'Reuse an existing browser session when opening setup pages below.'
        }
        selection={platform}
        testId={`api-platform-browser-${account.id}`}
      />
      <GuideSteps account={account} browserForUrl={(url) => setupBrowserForUrl(account, url, developer.browser, platform.browser)} steps={api.steps} testId={`api-key-steps-${account.id}`} />
      <KeyFields account={account} api={api} form={form} />
      {api.signIn ? <SignInRow account={account} label={api.signIn.label} hasKey={hasKey} form={form} /> : <SaveRow account={account} api={api} hasKey={hasKey} form={form} />}
    </form>
  )
}

function developerPagesHint(platform: string): string {
  if (platform === 'facebook') return 'A Facebook Page has no separate login — setup links open in your personal Facebook browser so you stay signed in.'
  if (platform === 'instagram') return 'Meta Developer Portal links open in your Facebook developer browser; Instagram links always open in this account’s own browser so accounts never mix.'
  return 'Meta Developer Portal links open in your Facebook developer browser so sessions stay separate.'
}

function browserOptionLabel(candidate: Account): string {
  const mode = candidate.access === 'api' ? 'API' : 'Browser'
  return `${candidate.label} (${mode} · ${ACCOUNT_STATUS_LABEL[candidate.status]})`
}

/** Which account's browser the setup pages open in; nothing to choose while no other account can open them. */
function SetupBrowserField({ label, hint, selection, testId }: { label: string; hint: string; selection: BrowserSelection; testId: string }) {
  if (selection.candidates.length === 0) return null
  return (
    <Field label={label} hint={hint}>
      <select className="input" value={selection.activeId} onChange={(e) => selection.pick(e.target.value)} data-testid={testId}>
        {selection.candidates.map((c) => (
          <option key={c.id} value={c.id}>
            {browserOptionLabel(c)}
          </option>
        ))}
        <option value="">This account’s own browser (separate session)</option>
      </select>
    </Field>
  )
}

/** The fields the platform's key consists of; a platform that is signed in to has no key to paste. */
function KeyFields({ account, api, form }: Omit<FormProps, 'hasKey'>) {
  return (
    <>
      {api.keyId && (
        <Field label={api.keyId.label} hint={api.keyId.hint}>
          <input className="input" value={form.keyId} onChange={(e) => form.setKeyId(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-id-${account.id}`} />
        </Field>
      )}
      {!api.signIn && (
        <Field label={api.keyLabel} hint="Stored encrypted by the macOS keychain, only on this Mac. It is checked with the platform when you save it.">
          <input className="input" type="password" value={form.key} onChange={(e) => form.setKey(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-input-${account.id}`} />
        </Field>
      )}
      {api.onceSecret && (
        <Field label={`${api.onceSecret.label} (optional)`} hint={api.onceSecret.hint}>
          <input className="input" type="password" value={form.secret} onChange={(e) => form.setSecret(e.target.value)} autoComplete="off" spellCheck={false} data-testid={`api-key-secret-${account.id}`} />
        </Field>
      )}
    </>
  )
}

/** Signing in on the platform's own page instead of pasting a key: the application opens it and waits. */
function SignInRow({ account, label, hasKey, form }: Omit<FormProps, 'api'> & { label: string }) {
  const waiting = form.signingIn.busy
  return (
    <>
      <div className="row">
        <Button variant={form.saveVariant} type="submit" disabled={!form.keyIdGiven || waiting} data-testid={`api-sign-in-${account.id}`}>
          {waiting ? 'Waiting for you in the browser window…' : label}
        </Button>
        {waiting && (
          <Button onClick={() => void form.stopWaiting()} data-testid={`api-sign-in-stop-${account.id}`}>
            Stop waiting
          </Button>
        )}
        {hasKey && !waiting && <Button onClick={form.close}>Cancel</Button>}
      </div>
      {waiting && (
        <p className="muted small" data-testid={`api-sign-in-waiting-${account.id}`}>
          The platform’s page is open in this account’s browser. Allow the application there; this waits ten minutes.
        </p>
      )}
    </>
  )
}

function SaveRow({ account, api, hasKey, form }: FormProps) {
  return (
    <div className="row">
      <Button variant={form.saveVariant} type="submit" disabled={!form.complete || form.saving.busy} data-testid={`api-key-save-${account.id}`}>
        {form.saving.busy ? 'Saving…' : `Save the ${keyNameOf(api)}`}
      </Button>
      {hasKey && <Button onClick={form.close}>Cancel</Button>}
    </div>
  )
}
