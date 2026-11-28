import { useState, type FormEvent } from 'react'
import {
  guessImapPreset,
  isOutlookPersonal,
  mailboxBrowserUrl,
  mailboxImapSteps,
  mailboxLoginTarget,
  OUTLOOK_OAUTH_NOTE
} from '../../../../shared/mail'
import type { Mailbox } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, Hint, More, formatTime, type Tone } from '../../ui'
import { CopyButton } from './CopyButton'
import './channels.css'

const IMAP_STATUS_LABEL: Record<Mailbox['imapStatus'], string> = {
  unconfigured: 'Not configured',
  ready: 'Connected',
  error: 'Error'
}

const IMAP_STATUS_TONE: Record<Mailbox['imapStatus'], Tone> = {
  unconfigured: 'neutral',
  ready: 'good',
  error: 'bad'
}

function MailboxImapRow({ mailbox }: { mailbox: Mailbox }) {
  const preset = guessImapPreset(mailbox.address)
  const outlook = isOutlookPersonal(mailbox.address)
  const [open, setOpen] = useState(false)
  const [host, setHost] = useState(mailbox.imapHost ?? preset?.host ?? '')
  const [port, setPort] = useState(String(mailbox.imapPort ?? preset?.port ?? 993))
  const [secure, setSecure] = useState(mailbox.imapSecure ?? preset?.secure ?? true)
  const [user, setUser] = useState(mailbox.imapUser ?? mailbox.address)
  const [webmailUrl, setWebmailUrl] = useState(mailbox.webmailUrl ?? preset?.webmailUrl ?? '')
  const [password, setPassword] = useState('')
  const [webPassword, setWebPassword] = useState('')
  const [syncNote, setSyncNote] = useState<string | null>(null)
  const [signInNote, setSignInNote] = useState<string | null>(null)

  const effectiveWebmail = webmailUrl.trim() || mailbox.webmailUrl
  const steps = mailboxImapSteps({ address: mailbox.address, webmailUrl: effectiveWebmail })
  const defaultBrowserUrl = mailboxBrowserUrl({ address: mailbox.address, webmailUrl: effectiveWebmail })
  const canSignIn = mailboxLoginTarget({ address: mailbox.address, webmailUrl: effectiveWebmail }) !== null

  const [remove, removing] = useAction(() => call('mailboxes.remove', { id: mailbox.id }))
  const [openMailboxBrowser, openingBrowser] = useAction((url?: string) => call('mailboxes.openBrowser', { id: mailbox.id, ...(url ? { url } : {}) }))
  const [saveWebPass, savingWebPass] = useAction(async () => {
    await call('mailboxes.saveWebPassword', { id: mailbox.id, password: webPassword })
    setWebPassword('')
    setSignInNote('Webmail login password saved in vault.')
  })
  const [removeWebPass, removingWebPass] = useAction(async () => {
    await call('mailboxes.removeWebPassword', { id: mailbox.id })
    setSignInNote('Webmail login password removed from vault.')
  })
  const [copyWebPass, copyingWebPass] = useAction(async () => {
    await call('mailboxes.copyWebPassword', { id: mailbox.id })
    setSignInNote('Webmail login password copied (clears in 30 s).')
  })
  const [signInBrowser, signingIn] = useAction(async () => {
    const res = await call('mailboxes.signIn', { id: mailbox.id })
    setSignInNote(res.detail)
  })
  async function persistPendingImap(): Promise<boolean> {
    const nextHost = host.trim() || null
    const nextPort = Number(port) || 993
    const nextUser = user.trim() || null
    const nextWebmail = webmailUrl.trim() || null
    const configDirty =
      nextHost !== mailbox.imapHost ||
      nextPort !== mailbox.imapPort ||
      secure !== mailbox.imapSecure ||
      nextUser !== mailbox.imapUser ||
      nextWebmail !== mailbox.webmailUrl
    if (configDirty) {
      await call('mailboxes.configureImap', {
        id: mailbox.id,
        host: nextHost,
        port: nextPort,
        secure,
        user: nextUser,
        webmailUrl: nextWebmail
      })
    }
    if (password !== '') {
      await call('mailboxes.savePassword', { id: mailbox.id, password })
      setPassword('')
    }
    return configDirty || password !== ''
  }

  const [saveImap, savingImap] = useAction(async () => {
    await call('mailboxes.configureImap', {
      id: mailbox.id,
      host: host.trim() || null,
      port: Number(port) || 993,
      secure,
      user: user.trim() || null,
      webmailUrl: webmailUrl.trim() || null
    })
    if (password !== '') {
      await call('mailboxes.savePassword', { id: mailbox.id, password })
      setPassword('')
    }
    setSyncNote('IMAP settings saved.')
  })
  const [removePass, removingPass] = useAction(async () => {
    await call('mailboxes.removePassword', { id: mailbox.id })
    setSyncNote('IMAP app password removed from vault.')
  })
  const [testImap, testing] = useAction(async () => {
    await persistPendingImap()
    const updated = await call('mailboxes.testImap', { id: mailbox.id })
    setSyncNote(updated.imapStatus === 'ready' ? 'IMAP connection succeeded.' : null)
  })
  const [syncNow, syncing] = useAction(async () => {
    const res = await call('mailboxes.sync', { id: mailbox.id })
    if (res.errors.length > 0) setSyncNote(null)
    else setSyncNote(`Synced: ${res.added} new message${res.added === 1 ? '' : 's'}.`)
  })

  const error =
    removing.error ??
    openingBrowser.error ??
    savingWebPass.error ??
    removingWebPass.error ??
    copyingWebPass.error ??
    signingIn.error ??
    savingImap.error ??
    removingPass.error ??
    testing.error ??
    syncing.error
  const busy =
    removing.busy ||
    openingBrowser.busy ||
    savingWebPass.busy ||
    removingWebPass.busy ||
    copyingWebPass.busy ||
    signingIn.busy ||
    savingImap.busy ||
    removingPass.busy ||
    testing.busy ||
    syncing.busy

  return (
    <div className="stack" data-testid={`mailbox-${mailbox.id}`} style={{ padding: 'var(--space-2) 0', borderBottom: '1px solid var(--line)' }}>
      <div className="group-row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <div className="row-main" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}>
          <strong>{mailbox.address}</strong>
          <Badge tone={IMAP_STATUS_TONE[mailbox.imapStatus]} data-testid={`mailbox-imap-status-${mailbox.id}`}>
            {IMAP_STATUS_LABEL[mailbox.imapStatus]}
          </Badge>
          {mailbox.hasPassword && <Badge>IMAP password saved</Badge>}
          {mailbox.hasWebPassword && <Badge>Web login saved</Badge>}
          {mailbox.lastSyncedAt && <span className="muted small">Synced {formatTime(mailbox.lastSyncedAt)}</span>}
        </div>
        <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
          {defaultBrowserUrl && (
            <Button
              variant="secondary"
              onClick={() => void openMailboxBrowser()}
              disabled={busy}
              data-testid={`mailbox-open-browser-${mailbox.id}`}
            >
              Open browser
            </Button>
          )}
          {mailbox.imapHost && mailbox.hasPassword && (
            <Button variant="secondary" onClick={() => void syncNow()} disabled={busy} data-testid={`mailbox-sync-${mailbox.id}`}>
              {syncing.busy ? 'Syncing…' : 'Sync'}
            </Button>
          )}
          <Button
            variant="quiet"
            onClick={() => {
              setOpen((v) => !v)
              setSyncNote(null)
              setSignInNote(null)
            }}
            data-testid={`mailbox-imap-toggle-${mailbox.id}`}
          >
            {open ? 'Hide setup' : 'IMAP setup'}
          </Button>
          <ConfirmAction
            label="Remove"
            question="Removes this mailbox, its synced message index, and its browser session. Addresses already given to accounts stay."
            confirmLabel="Remove mailbox"
            onConfirm={() => void remove()}
            testId={`mailbox-remove-${mailbox.id}`}
            confirmTestId={`mailbox-remove-confirm-${mailbox.id}`}
          />
        </div>
      </div>

      {mailbox.imapError && (
        <div className="error-note" role="alert" data-testid={`mailbox-imap-error-${mailbox.id}`}>
          {mailbox.imapError}
        </div>
      )}
      {syncNote && (
        <p className="muted small" data-testid={`mailbox-sync-note-${mailbox.id}`}>
          {syncNote}
        </p>
      )}

      {open && (
        <div className="stack" style={{ paddingLeft: 'var(--space-3)', gap: 'var(--space-3)' }} data-testid={`mailbox-imap-panel-${mailbox.id}`}>
          {outlook && (
            <div className="note warn" data-testid={`mailbox-outlook-note-${mailbox.id}`}>
              {OUTLOOK_OAUTH_NOTE}
            </div>
          )}

          {!outlook && (
            <div
              className="stack"
              style={{
                gap: 'var(--space-2)',
                padding: 'var(--space-3)',
                background: 'var(--surface-2)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--line)'
              }}
              data-testid={`mailbox-guide-${mailbox.id}`}
            >
              <strong>{preset ? `How to connect ${preset.label} (IMAP)` : 'How to connect IMAP'}</strong>
              <Hint>
                {preset?.requiresPlainBrowser ? (
                  <>
                    {preset.label} blocks sign-in in embedded or automated browsers. Each button below opens a <strong>dedicated, non-automated Google Chrome window</strong> with an isolated profile for <strong>{mailbox.address}</strong> (separate from your personal Chrome, other mailboxes, and social accounts).
                  </>
                ) : (
                  <>
                    Each link below opens inside a dedicated browser session for <strong>{mailbox.address}</strong>, separate from your other mailboxes and social accounts.
                  </>
                )}
              </Hint>
              <ol className="guide-steps" data-testid={`mailbox-guide-steps-${mailbox.id}`}>
                {steps.map((step, index) => (
                  <li key={step.text}>
                    <span>{step.text}</span>
                    {step.url && (
                      <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                        <Button
                          variant="secondary"
                          onClick={() => void openMailboxBrowser(step.url)}
                          disabled={busy}
                          data-testid={`mailbox-guide-step-${mailbox.id}-${index}`}
                        >
                          {step.link ?? 'Open page'}
                        </Button>
                        <CopyButton text={step.url} label="Copy link" testId={`mailbox-guide-copy-${mailbox.id}-${index}`} />
                      </div>
                    )}
                  </li>
                ))}
              </ol>

              <More
                label={
                  preset?.requiresPlainBrowser
                    ? mailbox.hasWebPassword
                      ? 'Saved webmail login password (for copying into Chrome)'
                      : 'Optional: store webmail login password in vault for quick copy'
                    : mailbox.hasWebPassword
                      ? 'Mailbox browser & saved web login password'
                      : 'Optional: save webmail login password to sign in automatically'
                }
              >
                <div className="stack" style={{ gap: 'var(--space-2)' }} data-testid={`mailbox-web-login-${mailbox.id}`}>
                  <Hint>
                    {preset?.requiresPlainBrowser
                      ? 'Separate from the IMAP app password below. Stored only in your encrypted system keychain vault — copy it with one click when signing into Google/Apple in the dedicated Chrome window.'
                      : 'Separate from the IMAP app password below. Stored only in your encrypted system keychain vault — lets the app fill in your login on the provider’s HTTPS page inside this mailbox’s browser, then hands the window to you for any 2-Step Verification.'}
                  </Hint>
                  <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
                    <div style={{ flex: '1 1 280px', maxWidth: 420 }}>
                      <Field label={mailbox.hasWebPassword ? 'Replace webmail login password' : 'Webmail login password'}>
                        <input
                          className="input"
                          type="password"
                          value={webPassword}
                          onChange={(e) => setWebPassword(e.target.value)}
                          placeholder={mailbox.hasWebPassword ? 'Leave blank to keep saved password' : 'Password for signing in on the web'}
                          autoComplete="off"
                          disabled={busy}
                          data-testid={`mailbox-web-password-${mailbox.id}`}
                        />
                      </Field>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => void saveWebPass()}
                      disabled={busy || webPassword === ''}
                      data-testid={`mailbox-web-password-save-${mailbox.id}`}
                    >
                      {savingWebPass.busy ? 'Saving…' : 'Save login password'}
                    </Button>
                  </div>
                  <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                    {canSignIn && (preset?.requiresPlainBrowser || mailbox.hasWebPassword) && (
                      <Button
                        variant="secondary"
                        onClick={() => void signInBrowser()}
                        disabled={busy}
                        data-testid={`mailbox-web-signin-${mailbox.id}`}
                      >
                        {signingIn.busy ? 'Opening…' : preset?.requiresPlainBrowser ? `Open ${preset.label} sign-in in Chrome` : 'Sign in in browser'}
                      </Button>
                    )}
                    <CopyButton text={mailbox.address} label="Copy e-mail" testId={`mailbox-copy-email-${mailbox.id}`} />
                    {mailbox.hasWebPassword && (
                      <>
                        <Button
                          variant="quiet"
                          onClick={() => void copyWebPass()}
                          disabled={busy}
                          data-testid={`mailbox-web-password-copy-${mailbox.id}`}
                        >
                          Copy login password
                        </Button>
                        <Button
                          variant="quiet"
                          className="danger"
                          onClick={() => void removeWebPass()}
                          disabled={busy}
                          data-testid={`mailbox-web-password-remove-${mailbox.id}`}
                        >
                          Remove login password
                        </Button>
                      </>
                    )}
                  </div>
                  {mailbox.hasWebPassword && !canSignIn && (
                    <Hint>Enter an https:// Webmail URL below so the app knows where to sign in.</Hint>
                  )}
                  {signInNote && (
                    <p className="muted small" data-testid={`mailbox-web-signin-note-${mailbox.id}`}>
                      {signInNote}
                    </p>
                  )}
                </div>
              </More>
            </div>
          )}

          <div className="form-row">
            <Field label="IMAP server">
              <input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="imap.gmail.com" disabled={busy} data-testid={`mailbox-host-${mailbox.id}`} />
            </Field>
            <Field label="Port">
              <input className="input" type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} disabled={busy} data-testid={`mailbox-port-${mailbox.id}`} />
            </Field>
          </div>
          <div className="form-row">
            <Field label="IMAP username" hint="Usually your full e-mail address.">
              <input className="input" value={user} onChange={(e) => setUser(e.target.value)} placeholder={mailbox.address} disabled={busy} data-testid={`mailbox-user-${mailbox.id}`} />
            </Field>
            <Field label="Webmail URL (optional)" hint="Opened in this mailbox’s own browser when you press Open browser or Open in webmail.">
              <input className="input" value={webmailUrl} onChange={(e) => setWebmailUrl(e.target.value)} placeholder="https://mail.google.com/" disabled={busy} data-testid={`mailbox-webmail-${mailbox.id}`} />
            </Field>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--fs-body)' }}>
            <input type="checkbox" checked={secure} onChange={(e) => setSecure(e.target.checked)} disabled={busy} data-testid={`mailbox-secure-${mailbox.id}`} />
            <span>Use TLS / SSL (recommended, port 993)</span>
          </label>
          <Field
            label={mailbox.hasPassword ? 'Replace IMAP app password (optional)' : 'IMAP app password'}
            hint={
              preset?.stripAppPasswordSpaces
                ? 'Spaces in 16-character App Passwords are stripped automatically. Stored only in your encrypted system keychain vault — never in the database, logs, or AI prompts.'
                : 'Stored only in your encrypted system keychain vault — never in the database, logs, or AI prompts.'
            }
          >
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mailbox.hasPassword ? 'Leave blank to keep saved password' : 'Paste app password'}
              autoComplete="off"
              disabled={busy}
              data-testid={`mailbox-password-${mailbox.id}`}
            />
          </Field>
          <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => void saveImap()} disabled={busy} data-testid={`mailbox-imap-save-${mailbox.id}`}>
              {savingImap.busy ? 'Saving…' : 'Save IMAP settings'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void testImap()}
              disabled={busy || (!host.trim() && !mailbox.imapHost) || (password === '' && !mailbox.hasPassword)}
              data-testid={`mailbox-imap-test-${mailbox.id}`}
            >
              {testing.busy ? 'Testing…' : 'Test connection'}
            </Button>
            {mailbox.hasPassword && (
              <Button variant="quiet" className="danger" onClick={() => void removePass()} disabled={busy} data-testid={`mailbox-password-remove-${mailbox.id}`}>
                Remove IMAP password
              </Button>
            )}
          </div>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  )
}

/**
 * The owner's base mailboxes (DEC-015, REQ-013, DEC-100): an ordinary mailbox from which every account gets an address of its own,
 * with a dedicated browser session per mailbox, step-by-step IMAP setup guides, optional assisted webmail sign-in, and read-only IMAP sync.
 */
export function MailboxesCard({ mailboxes }: { mailboxes: Mailbox[] }) {
  const [address, setAddress] = useState('')
  const [add, adding] = useAction(async () => {
    await call('mailboxes.add', { address: address.trim() })
    setAddress('')
  })

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (address.trim() !== '') void add()
  }

  return (
    <Card title="Base mailboxes & IMAP">
      <p className="muted">
        Your own mailbox (Gmail, iCloud, Fastmail…). From it the app proposes a separate address for each account, for example <strong>you+reddit@gmail.com</strong>. Optionally connect read-only IMAP with an app password to read account mail and verification codes in <strong>Accounts → Mail</strong>.
      </p>
      {mailboxes.length > 0 && (
        <div className="rows" data-testid="mailbox-list">
          {mailboxes.map((m) => (
            <MailboxImapRow key={m.id} mailbox={m} />
          ))}
        </div>
      )}
      <form onSubmit={submit} className="add-form" data-testid="mailbox-form">
        <Field label="Add a mailbox" hint="Register an address first; IMAP setup is optional.">
          <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="you@gmail.com" autoComplete="off" data-testid="mailbox-address" />
        </Field>
        <div className="row">
          <Button type="submit" disabled={adding.busy || address.trim() === ''} data-testid="mailbox-add">
            {adding.busy ? 'Adding…' : 'Add mailbox'}
          </Button>
          {address.trim() === '' && <Hint data-testid="mailbox-add-reason">Type the address of your mailbox.</Hint>}
        </div>
      </form>
      <ErrorNote error={adding.error} />
    </Card>
  )
}
