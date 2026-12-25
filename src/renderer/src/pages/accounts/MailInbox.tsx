import { useEffect, useState } from 'react'
import type { Account, Id, MailBodyView, Mailbox, MailMessage, PlatformInfo } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { EmptyState, ErrorNote, Loading } from '../../ui'
import { MailFilters, useMailFilters, type MailFilterState } from './MailFilters'
import { MailList } from './MailList'
import { MailMessageView } from './MailMessageView'
import { useMailActions } from './useMailActions'

/**
 * Unified Mail Inbox across all IMAP-connected base mailboxes (REQ-013, DEC-100).
 * Filters by account, platform, mailbox, and unread status; fetches plain-text bodies on demand over IMAP
 * (never stored on disk); extracts verification codes/links with one-click copy; opens webmail in the
 * application's own browser (never the system browser).
 */
export function MailInbox({
  accounts,
  mailboxes,
  platforms,
  initialAccountId = null,
  onClearInitialAccount
}: {
  accounts: Account[]
  mailboxes: Mailbox[]
  platforms: PlatformInfo[]
  initialAccountId?: Id | null
  onClearInitialAccount?: () => void
}) {
  const filters = useMailFilters(initialAccountId, onClearInitialAccount)
  const { messages, selected, select, first, error: listError } = useMessages(filters.query)
  const { body, reading } = useMailBody(selected)
  const sync = useMailSync(filters.mailboxId)
  const actions = useMailActions()

  const connected = mailboxes.some((m) => m.imapHost && m.hasPassword)

  return (
    <div className="stack" style={{ flex: 1, minHeight: 0 }} data-testid="mail-inbox">
      <MailFilters filters={filters} accounts={accounts} mailboxes={mailboxes} platforms={platforms} sync={{ busy: sync.busy, possible: connected, run: sync.run }} />

      {sync.note && (
        <p className="muted small" data-testid="mail-sync-note">
          {sync.note}
        </p>
      )}
      <ErrorNote error={listError ?? sync.error ?? actions.error} />

      {first ? (
        <Loading what="Loading mail" />
      ) : messages.length === 0 ? (
        <NoMail connected={connected} narrowed={filters.narrowed} />
      ) : (
        <div className="accounts-split" style={{ flex: 1, minHeight: 0 }}>
          <MailList messages={messages} selectedId={selected?.id ?? null} platforms={platforms} onSelect={select} />
          <div className="accounts-detail-pane" data-testid="mail-detail">
            {selected && <MailMessageView message={selected} platforms={platforms} body={body} reading={reading} actions={actions} />}
          </div>
        </div>
      )}
    </div>
  )
}

/** The messages the filters leave, and the one shown: the chosen one, or the first while none is chosen or the chosen one is not among them. */
function useMessages(query: MailFilterState['query']) {
  const [selectedId, select] = useState<Id | null>(null)
  const { data, loading, error } = useQuery('mail.list', query, ['accounts'])
  const messages: MailMessage[] = data ?? []
  const selected = messages.find((m) => m.id === selectedId) ?? messages[0] ?? null
  /** No answer came yet. */
  const first = loading && !data
  return { messages, selected, select, first, error }
}

/** The text of the chosen message, asked for when another message is chosen and forgotten when none is. */
function useMailBody(selected: MailMessage | null) {
  const [body, setBody] = useState<MailBodyView | null>(null)
  const [readBody, reading] = useAction(async (messageId: Id) => {
    const view = await call('mail.readBody', { messageId })
    setBody(view)
  })
  useEffect(() => {
    if (!selected) {
      setBody(null)
      return
    }
    if (body?.message.id === selected.id) return
    setBody(null)
    void readBody(selected.id)
  }, [selected?.id])
  return { body, reading }
}

/** Fetching new mail: of the chosen mailbox, or of every one. */
function useMailSync(mailboxId: Id | null) {
  const [note, setNote] = useState<string | null>(null)
  const [syncAll, syncing] = useAction(async () => {
    const res = await call('mailboxes.sync', mailboxId ? { id: mailboxId } : undefined)
    if (res.errors.length > 0) setNote(res.errors.map((e) => e.error).join(' · '))
    else setNote(`Synced ${res.synced} mailbox${res.synced === 1 ? '' : 'es'} (${res.added} new).`)
  })
  return { note, busy: syncing.busy, error: syncing.error, run: () => void syncAll() }
}

/** Why there is no mail to show, and what to do about it. */
function NoMail({ connected, narrowed }: { connected: boolean; narrowed: boolean }) {
  if (!connected) {
    return (
      <EmptyState
        fill
        title="No IMAP mailbox connected"
        action={
          <a className="btn btn-primary" href="#/settings" data-testid="mail-open-settings">
            Set up IMAP in Settings
          </a>
        }
      >
        Add your base mailbox and enter its IMAP server and app password in Settings to read account mail and verification codes here.
      </EmptyState>
    )
  }
  return (
    <EmptyState fill title="No messages match">
      {narrowed ? 'Clear one of the filters or press Sync mail to fetch new headers.' : 'Press Sync mail to check your connected mailboxes.'}
    </EmptyState>
  )
}
