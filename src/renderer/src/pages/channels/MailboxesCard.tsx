import { useState, type FormEvent } from 'react'
import type { Mailbox } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, Card, ErrorNote, Field, Hint } from '../../ui'
import { MailboxRow } from './MailboxRow'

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
            <MailboxRow key={m.id} mailbox={m} />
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
