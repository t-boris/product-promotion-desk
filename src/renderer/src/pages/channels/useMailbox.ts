// What the owner can do with one mailbox: its browser and the web login password in the vault, and the read-only IMAP connection.

import { useState } from 'react'
import { guessImapPreset } from '../../../../shared/mail'
import type { Mailbox } from '../../../../shared/types'
import { call, useAction } from '../../hooks'

/** What is typed in the IMAP form, except the password. */
export interface ImapFields {
  host: string
  port: string
  secure: boolean
  user: string
  webmailUrl: string
}

const UNKNOWN_PROVIDER = { host: '', port: 993, secure: true, webmailUrl: '' }

/** The form starts from what is saved, then from what is known of the provider. */
function imapFieldsOf(mailbox: Mailbox): ImapFields {
  const provider = guessImapPreset(mailbox.address) ?? UNKNOWN_PROVIDER
  return {
    host: mailbox.imapHost ?? provider.host,
    port: String(mailbox.imapPort ?? provider.port),
    secure: mailbox.imapSecure ?? provider.secure,
    user: mailbox.imapUser ?? mailbox.address,
    webmailUrl: mailbox.webmailUrl ?? provider.webmailUrl
  }
}

/** The settings as they are saved: an empty field is no value, and a port that is not a number is the usual one. */
const settingsOf = (fields: ImapFields) => ({
  host: fields.host.trim() || null,
  port: Number(fields.port) || 993,
  secure: fields.secure,
  user: fields.user.trim() || null,
  webmailUrl: fields.webmailUrl.trim() || null
})

const differsFromSaved = (settings: ReturnType<typeof settingsOf>, mailbox: Mailbox): boolean =>
  settings.host !== mailbox.imapHost ||
  settings.port !== mailbox.imapPort ||
  settings.secure !== mailbox.imapSecure ||
  settings.user !== mailbox.imapUser ||
  settings.webmailUrl !== mailbox.webmailUrl

/** The mailbox in its own browser session, and the login password the vault keeps for its web page. */
export function useWebLogin(mailbox: Mailbox) {
  const { id } = mailbox
  const [password, setPassword] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [openBrowser, opening] = useAction((url?: string) => call('mailboxes.openBrowser', { id, ...(url ? { url } : {}) }))
  const [save, saving] = useAction(async () => {
    await call('mailboxes.saveWebPassword', { id, password })
    setPassword('')
    setNote('Webmail login password saved in vault.')
  })
  const [removePassword, removing] = useAction(async () => {
    await call('mailboxes.removeWebPassword', { id })
    setNote('Webmail login password removed from vault.')
  })
  const [copyPassword, copying] = useAction(async () => {
    await call('mailboxes.copyWebPassword', { id })
    setNote('Webmail login password copied (clears in 30 s).')
  })
  const [signIn, signingIn] = useAction(async () => {
    const res = await call('mailboxes.signIn', { id })
    setNote(res.detail)
  })
  return { password, setPassword, note, setNote, openBrowser, save, saving, removePassword, copyPassword, signIn, signingIn, states: [opening, saving, removing, copying, signingIn] }
}
export type WebLogin = ReturnType<typeof useWebLogin>

/** The IMAP form of a mailbox with saving, testing and reading the mail. */
export function useImapSetup(mailbox: Mailbox) {
  const { id } = mailbox
  const [fields, setFields] = useState<ImapFields>(() => imapFieldsOf(mailbox))
  const [password, setPassword] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const settings = settingsOf(fields)

  async function saveTypedPassword(): Promise<void> {
    if (password === '') return
    await call('mailboxes.savePassword', { id, password })
    setPassword('')
  }

  const [save, saving] = useAction(async () => {
    await call('mailboxes.configureImap', { id, ...settings })
    await saveTypedPassword()
    setNote('IMAP settings saved.')
  })
  const [removePassword, removing] = useAction(async () => {
    await call('mailboxes.removePassword', { id })
    setNote('IMAP app password removed from vault.')
  })
  const [test, testing] = useAction(async () => {
    // What is tested is what is typed: it is saved first.
    if (differsFromSaved(settings, mailbox)) await call('mailboxes.configureImap', { id, ...settings })
    await saveTypedPassword()
    const updated = await call('mailboxes.testImap', { id })
    setNote(updated.imapStatus === 'ready' ? 'IMAP connection succeeded.' : null)
  })
  const [sync, syncing] = useAction(async () => {
    const res = await call('mailboxes.sync', { id })
    if (res.errors.length > 0) setNote(null)
    else setNote(`Synced: ${res.added} new message${res.added === 1 ? '' : 's'}.`)
  })
  const change = (typed: Partial<ImapFields>): void => setFields((current) => ({ ...current, ...typed }))
  return { fields, change, password, setPassword, note, setNote, save, saving, removePassword, test, testing, sync, syncing, states: [saving, removing, testing, syncing] }
}
export type ImapSetup = ReturnType<typeof useImapSetup>
