import { useState, type FormEvent } from 'react'
import type { Account, Mailbox, VerificationLookup } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { useOpenForm } from '../../ui'

/** The address of an account while it is changed: what is typed or proposed from a base mailbox, and saving or removing it. */
export function useAccountEmail(account: Account, mailboxes: Mailbox[]) {
  const [editing, setEditing] = useState(false)
  // The open form owns the filled button while it is the form opened last; the resting "Set an address" is filled only while it is the account's next step.
  const saveVariant = useOpenForm(editing)
  const [address, setAddress] = useState(account.email ?? '')
  const [chosenMailbox, setChosenMailbox] = useState<string>(account.mailboxId ?? '')
  // Derived, not copied at mount: the mailbox list can arrive after this block was first drawn.
  const mailboxId = mailboxes.some((m) => m.id === chosenMailbox) ? chosenMailbox : (mailboxes[0]?.id ?? '')
  const [fromMailbox, setFromMailbox] = useState<string | null>(null)
  const [save, saving] = useAction(async () => {
    await call('accounts.setEmail', { accountId: account.id, email: address.trim() || null, mailboxId: fromMailbox })
    setEditing(false)
  })
  const [clear, clearing] = useAction(async () => {
    await call('accounts.setEmail', { accountId: account.id, email: null })
    setEditing(false)
  })
  const [propose, proposing] = useAction(async () => {
    const result = await call('accounts.proposeEmail', { mailboxId, platform: account.platform })
    setAddress(result.address)
    setFromMailbox(mailboxId)
  })

  function edit(): void {
    setAddress(account.email ?? '')
    setFromMailbox(account.mailboxId)
    setEditing(true)
  }
  function cancel(): void {
    setEditing(false)
    setAddress(account.email ?? '')
  }
  /** An address typed by hand no longer belongs to the mailbox it was proposed from. */
  function type(text: string): void {
    setAddress(text)
    setFromMailbox(null)
  }
  function submit(event: FormEvent): void {
    event.preventDefault()
    if (address.trim() !== '') void save()
  }

  const error = saving.error ?? clearing.error ?? proposing.error
  return { editing, saveVariant, address, mailboxId, setChosenMailbox, saving, clear, clearing, propose, proposing, edit, cancel, type, submit, error }
}

export type AccountEmailForm = ReturnType<typeof useAccountEmail>

/** The mail of an account: how much of it is unread, and the verification codes and links that came lately. */
export function useAccountMail(account: Account) {
  const [lookup, setLookup] = useState<VerificationLookup | null>(null)
  const [checkCodes, checkingCodes] = useAction(async () => {
    const res = await call('mail.codes', { accountId: account.id })
    setLookup(res)
  })
  const [openLink, openingLink] = useAction((url: string) => call('accounts.openAddress', { url, accountId: account.id }))
  const unreadQuery = useQuery('mail.list', { accountId: account.id, unreadOnly: true, limit: 20 }, ['accounts'])
  const unread = account.email ? (unreadQuery.data?.length ?? 0) : 0
  return { lookup, checkCodes, checkingCodes, openLink, openingLink, unread, error: checkingCodes.error ?? openingLink.error }
}

export type AccountMail = ReturnType<typeof useAccountMail>
