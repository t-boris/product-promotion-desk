import { guessImapPreset, isOutlookPersonal, OUTLOOK_OAUTH_NOTE } from '../../../../shared/mail'
import type { Mailbox } from '../../../../shared/types'
import { Button, Field } from '../../ui'
import { MailboxGuide } from './MailboxGuide'
import type { ImapSetup, WebLogin } from './useMailbox'

export interface MailboxSetupProps {
  mailbox: Mailbox
  /** The mailbox with the webmail address as it is typed now. */
  webmail: Pick<Mailbox, 'address' | 'webmailUrl'>
  web: WebLogin
  imap: ImapSetup
  /** An action on this mailbox is running: nothing else can be pressed or typed. */
  busy: boolean
}

/** The opened setup of a mailbox: how to connect it (Outlook cannot be), the server, the app password, and the test. */
export function MailboxSetup({ mailbox, webmail, web, imap, busy }: MailboxSetupProps) {
  const outlook = isOutlookPersonal(mailbox.address)
  return (
    <div className="stack" style={{ paddingLeft: 'var(--space-3)', gap: 'var(--space-3)' }} data-testid={`mailbox-imap-panel-${mailbox.id}`}>
      {outlook ? (
        <div className="note warn" data-testid={`mailbox-outlook-note-${mailbox.id}`}>
          {OUTLOOK_OAUTH_NOTE}
        </div>
      ) : (
        <MailboxGuide mailbox={mailbox} webmail={webmail} web={web} busy={busy} />
      )}
      <ServerFields mailbox={mailbox} imap={imap} busy={busy} />
      <AppPasswordField mailbox={mailbox} imap={imap} busy={busy} />
      <ImapButtons mailbox={mailbox} imap={imap} busy={busy} />
    </div>
  )
}

type ImapPartProps = Pick<MailboxSetupProps, 'mailbox' | 'imap' | 'busy'>

function ServerFields({ mailbox, imap: { fields, change }, busy }: ImapPartProps) {
  return (
    <>
      <div className="form-row">
        <Field label="IMAP server">
          <input className="input" value={fields.host} onChange={(e) => change({ host: e.target.value })} placeholder="imap.gmail.com" disabled={busy} data-testid={`mailbox-host-${mailbox.id}`} />
        </Field>
        <Field label="Port">
          <input className="input" type="number" min={1} max={65535} value={fields.port} onChange={(e) => change({ port: e.target.value })} disabled={busy} data-testid={`mailbox-port-${mailbox.id}`} />
        </Field>
      </div>
      <div className="form-row">
        <Field label="IMAP username" hint="Usually your full e-mail address.">
          <input className="input" value={fields.user} onChange={(e) => change({ user: e.target.value })} placeholder={mailbox.address} disabled={busy} data-testid={`mailbox-user-${mailbox.id}`} />
        </Field>
        <Field label="Webmail URL (optional)" hint="Opened in this mailbox’s own browser when you press Open browser or Open in webmail.">
          <input className="input" value={fields.webmailUrl} onChange={(e) => change({ webmailUrl: e.target.value })} placeholder="https://mail.google.com/" disabled={busy} data-testid={`mailbox-webmail-${mailbox.id}`} />
        </Field>
      </div>
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--fs-body)' }}>
        <input type="checkbox" checked={fields.secure} onChange={(e) => change({ secure: e.target.checked })} disabled={busy} data-testid={`mailbox-secure-${mailbox.id}`} />
        <span>Use TLS / SSL (recommended, port 993)</span>
      </label>
    </>
  )
}

function AppPasswordField({ mailbox, imap, busy }: ImapPartProps) {
  return (
    <Field
      label={mailbox.hasPassword ? 'Replace IMAP app password (optional)' : 'IMAP app password'}
      hint={
        guessImapPreset(mailbox.address)?.stripAppPasswordSpaces
          ? 'Spaces in 16-character App Passwords are stripped automatically. Stored only in your encrypted system keychain vault — never in the database, logs, or AI prompts.'
          : 'Stored only in your encrypted system keychain vault — never in the database, logs, or AI prompts.'
      }
    >
      <input
        className="input"
        type="password"
        value={imap.password}
        onChange={(e) => imap.setPassword(e.target.value)}
        placeholder={mailbox.hasPassword ? 'Leave blank to keep saved password' : 'Paste app password'}
        autoComplete="off"
        disabled={busy}
        data-testid={`mailbox-password-${mailbox.id}`}
      />
    </Field>
  )
}

function ImapButtons({ mailbox, imap, busy }: ImapPartProps) {
  const noServer = !imap.fields.host.trim() && !mailbox.imapHost
  const noPassword = imap.password === '' && !mailbox.hasPassword
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      <Button variant="secondary" onClick={() => void imap.save()} disabled={busy} data-testid={`mailbox-imap-save-${mailbox.id}`}>
        {imap.saving.busy ? 'Saving…' : 'Save IMAP settings'}
      </Button>
      <Button variant="secondary" onClick={() => void imap.test()} disabled={busy || noServer || noPassword} data-testid={`mailbox-imap-test-${mailbox.id}`}>
        {imap.testing.busy ? 'Testing…' : 'Test connection'}
      </Button>
      {mailbox.hasPassword && (
        <Button variant="quiet" className="danger" onClick={() => void imap.removePassword()} disabled={busy} data-testid={`mailbox-password-remove-${mailbox.id}`}>
          Remove IMAP password
        </Button>
      )}
    </div>
  )
}
