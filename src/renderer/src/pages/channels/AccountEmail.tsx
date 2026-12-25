import type { Account, Mailbox } from '../../../../shared/types'
import { Button, ErrorNote, Field, useMainVariant } from '../../ui'
import { AccountBlock } from './AccountBlock'
import { CodesFound, MailBar } from './AccountMail'
import { CopyButton } from './CopyButton'
import type { NextStep } from './next-step'
import { useAccountEmail, useAccountMail, type AccountEmailForm } from './useAccountEmail'

/**
 * The e-mail address of one account (DEC-015): what it signs up with and where the platform writes to it. An address can be
 * typed, or proposed from a base mailbox, which gives every account an address of its own.
 */
export function AccountEmail({
  account,
  mailboxes,
  next,
  step = 3,
  optional = false,
  onOpenMail
}: {
  account: Account
  mailboxes: Mailbox[]
  /** The step the account needs next: "Set an address" is the filled button only when it is this one. */
  next: NextStep['block']
  /** Step badge number; pass null when rendered as an optional companion block on an API account. */
  step?: number | null
  /** When true, explains that the e-mail is optional for API accounts. */
  optional?: boolean
  onOpenMail?: (accountId: string) => void
}) {
  const form = useAccountEmail(account, mailboxes)
  const mail = useAccountMail(account)

  return (
    <AccountBlock
      step={step ?? undefined}
      title={optional ? 'E-mail (optional)' : 'E-mail'}
      summary={<EmailState account={account} mailbox={mailboxes.find((m) => m.id === account.mailboxId)} optional={optional} />}
      testId={`email-${account.id}`}
      actions={!form.editing && <EmailActions account={account} isNext={next === 'email'} onEdit={form.edit} />}
    >
      {form.editing ? (
        <EmailForm account={account} mailboxes={mailboxes} form={form} />
      ) : (
        account.email && <MailBar accountId={account.id} mail={mail} canCheckCodes={mailboxes.some((m) => m.imapHost && m.hasPassword)} onOpenMail={onOpenMail} />
      )}
      {mail.lookup && <CodesFound accountId={account.id} lookup={mail.lookup} onOpenLink={(link) => void mail.openLink(link)} opening={mail.openingLink.busy} />}
      <ErrorNote error={form.error ?? mail.error} />
    </AccountBlock>
  )
}

/** The address as it is saved, and the mailbox it is an address of. */
function EmailState({ account, mailbox, optional }: { account: Account; mailbox: Mailbox | undefined; optional: boolean }) {
  if (account.email) {
    return (
      <span data-testid={`email-state-${account.id}`}>
        <strong>{account.email}</strong>
        {mailbox ? <span className="muted"> · an address of {mailbox.address}</span> : null}
      </span>
    )
  }
  return (
    <span className="muted" data-testid={`email-state-${account.id}`}>
      {optional
        ? 'Optional for API accounts. Save the e-mail address of this account so you can copy it or check verification codes here.'
        : 'No address yet. The platform writes to it, and mail for this account can be told apart from the others.'}
    </span>
  )
}

function EmailActions({ account, isNext, onEdit }: { account: Account; isNext: boolean; onEdit: () => void }) {
  const main = useMainVariant()
  return (
    <>
      {account.email && <CopyButton text={account.email} testId={`email-copy-${account.id}`} />}
      <Button variant={isNext ? main : 'ghost'} onClick={onEdit} data-testid={`email-edit-${account.id}`}>
        {account.email ? 'Change' : 'Set an address'}
      </Button>
    </>
  )
}

function EmailForm({ account, mailboxes, form }: { account: Account; mailboxes: Mailbox[]; form: AccountEmailForm }) {
  const { address, saving, clearing } = form
  return (
    <form onSubmit={form.submit} className="stack" data-testid={`email-form-${account.id}`}>
      <Field label="Address of this account" hint="Each account should have an address of its own.">
        <input className="input" value={address} onChange={(e) => form.type(e.target.value)} autoComplete="off" data-testid={`email-input-${account.id}`} />
      </Field>
      {mailboxes.length > 0 ? (
        <ProposeAddress accountId={account.id} mailboxes={mailboxes} form={form} />
      ) : (
        <p className="muted small">To get proposed addresses, add your own mailbox in Settings.</p>
      )}
      <div className="row">
        <Button variant={form.saveVariant} type="submit" disabled={saving.busy || address.trim() === ''} data-testid={`email-save-${account.id}`}>
          {saving.busy ? 'Saving…' : 'Save address'}
        </Button>
        {account.email && (
          <Button onClick={() => void form.clear()} disabled={clearing.busy} data-testid={`email-clear-${account.id}`}>
            Remove address
          </Button>
        )}
        <Button onClick={form.cancel}>Cancel</Button>
      </div>
    </form>
  )
}

/** An address of its own for the account, made from one of the owner's mailboxes. */
function ProposeAddress({ accountId, mailboxes, form }: { accountId: string; mailboxes: Mailbox[]; form: AccountEmailForm }) {
  const { mailboxId, setChosenMailbox, propose, proposing } = form
  return (
    <div className="pick-row">
      <select className="input" value={mailboxId} onChange={(e) => setChosenMailbox(e.target.value)} aria-label="Base mailbox" data-testid={`email-mailbox-${accountId}`}>
        {mailboxes.map((m) => (
          <option key={m.id} value={m.id}>
            {m.address}
          </option>
        ))}
      </select>
      <Button variant="secondary" onClick={() => void propose()} disabled={proposing.busy || mailboxId === ''} data-testid={`email-propose-${accountId}`}>
        Propose an address from this mailbox
      </Button>
    </div>
  )
}
