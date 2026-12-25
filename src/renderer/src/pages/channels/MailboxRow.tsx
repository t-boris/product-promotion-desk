import { useState } from 'react'
import { mailboxBrowserUrl } from '../../../../shared/mail'
import type { Mailbox } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ConfirmAction, ErrorNote, formatTime, type Tone } from '../../ui'
import { MailboxSetup } from './MailboxSetup'
import { useImapSetup, useWebLogin } from './useMailbox'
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

/** One base mailbox: its state, what can be done with it, and its setup when it is opened. One action at a time: while one runs, the others wait. */
export function MailboxRow({ mailbox }: { mailbox: Mailbox }) {
  const [open, setOpen] = useState(false)
  const web = useWebLogin(mailbox)
  const imap = useImapSetup(mailbox)
  const [remove, removing] = useAction(() => call('mailboxes.remove', { id: mailbox.id }))
  const actions = [removing, ...web.states, ...imap.states]
  const busy = actions.some((action) => action.busy)
  const error = actions.find((action) => action.error !== null)?.error
  // The address of the webmail as it is typed counts before it is saved.
  const webmail = { address: mailbox.address, webmailUrl: imap.fields.webmailUrl.trim() || mailbox.webmailUrl }

  function toggleSetup(): void {
    setOpen((v) => !v)
    imap.setNote(null)
    web.setNote(null)
  }

  return (
    <div className="stack" data-testid={`mailbox-${mailbox.id}`} style={{ padding: 'var(--space-2) 0', borderBottom: '1px solid var(--line)' }}>
      <div className="group-row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <MailboxState mailbox={mailbox} />
        <div className="row" style={{ gap: 'var(--space-1)', flexWrap: 'wrap' }}>
          {mailboxBrowserUrl(webmail) && (
            <Button variant="secondary" onClick={() => void web.openBrowser()} disabled={busy} data-testid={`mailbox-open-browser-${mailbox.id}`}>
              Open browser
            </Button>
          )}
          {mailbox.imapHost && mailbox.hasPassword && (
            <Button variant="secondary" onClick={() => void imap.sync()} disabled={busy} data-testid={`mailbox-sync-${mailbox.id}`}>
              {imap.syncing.busy ? 'Syncing…' : 'Sync'}
            </Button>
          )}
          <Button variant="quiet" onClick={toggleSetup} data-testid={`mailbox-imap-toggle-${mailbox.id}`}>
            {open ? 'Hide setup' : 'IMAP setup'}
          </Button>
          <RemoveMailbox id={mailbox.id} onRemove={() => void remove()} />
        </div>
      </div>
      <MailboxNotes mailbox={mailbox} syncNote={imap.note} />
      {open && <MailboxSetup mailbox={mailbox} webmail={webmail} web={web} imap={imap} busy={busy} />}
      <ErrorNote error={error} />
    </div>
  )
}

function MailboxState({ mailbox }: { mailbox: Mailbox }) {
  return (
    <div className="row-main" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-2)' }}>
      <strong>{mailbox.address}</strong>
      <Badge tone={IMAP_STATUS_TONE[mailbox.imapStatus]} data-testid={`mailbox-imap-status-${mailbox.id}`}>
        {IMAP_STATUS_LABEL[mailbox.imapStatus]}
      </Badge>
      {mailbox.hasPassword && <Badge>IMAP password saved</Badge>}
      {mailbox.hasWebPassword && <Badge>Web login saved</Badge>}
      {mailbox.lastSyncedAt && <span className="muted small">Synced {formatTime(mailbox.lastSyncedAt)}</span>}
    </div>
  )
}

function RemoveMailbox({ id, onRemove }: { id: string; onRemove: () => void }) {
  return (
    <ConfirmAction
      label="Remove"
      question="Removes this mailbox, its synced message index, and its browser session. Addresses already given to accounts stay."
      confirmLabel="Remove mailbox"
      onConfirm={onRemove}
      testId={`mailbox-remove-${id}`}
      confirmTestId={`mailbox-remove-confirm-${id}`}
    />
  )
}

/** The last error of the IMAP connection, and what the last action on it did. */
function MailboxNotes({ mailbox, syncNote }: { mailbox: Mailbox; syncNote: string | null }) {
  return (
    <>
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
    </>
  )
}
