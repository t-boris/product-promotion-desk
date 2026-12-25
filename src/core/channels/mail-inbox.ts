// The unified Mail Inbox (REQ-013, DEC-100): header-only syncing, the list, the body of one message on demand, and the look for verification codes.
// Only headers and redacted previews are stored; bodies, codes and links stay in memory, for the owner only, and never go to the AI.

import { ApiError } from '../../shared/api'
import { extractVerification, redactPreview, sanitizeMailError, webmailLinkFor } from '../../shared/mail'
import type { Account, Id, MailBodyView, MailMessage, MailSyncResult, Mailbox, VerificationLookup } from '../../shared/types'
import type { Core } from '../core'
import type { MailPort, RemoteMailHeader } from '../ports'
import { requireText } from './errors'
import type { MailboxService } from './mailboxes'
import type { MailboxSecrets } from './mailbox-secrets'
import type { ChannelsStore, StoredMailRow } from './store'

const SYNC_LIMIT = 50
const DEFAULT_LIST_LIMIT = 100
const MAX_LIST_LIMIT = 300
const DEFAULT_CODE_MINUTES = 30
const MAX_CODE_MESSAGES = 5

export interface MailFilter {
  mailboxId?: Id
  accountId?: Id
  platform?: string
  unreadOnly?: boolean
  limit?: number
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

/** Whether mail can be read from the mailbox: a server is set and a password is saved. */
const isReadable = (mailbox: Mailbox): boolean => Boolean(mailbox.imapHost) && mailbox.hasPassword

export class MailInbox {
  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly mailboxes: MailboxService,
    private readonly secrets: MailboxSecrets
  ) {}

  // ───────────── sync ─────────────

  async sync(id?: Id): Promise<MailSyncResult> {
    const mail = this.secrets.requireMailPort()
    const targets = id ? [this.mailboxes.mailbox(id)] : this.mailboxes.list().filter((m) => m.imapHost !== null && m.hasPassword)
    let synced = 0
    let added = 0
    const errors: MailSyncResult['errors'] = []
    for (const mailbox of targets) {
      const result = await this.syncMailbox(mail, mailbox)
      added += result.added
      if (result.error === null) synced += 1
      else errors.push({ mailboxId: mailbox.id, error: result.error })
    }
    if (targets.length > 0) this.core.events.changed('accounts')
    return { synced, added, errors }
  }

  /** Reads the new headers of one mailbox. A failure is recorded on the mailbox and returned, so the other mailboxes still sync. */
  private async syncMailbox(mail: MailPort, mailbox: Mailbox): Promise<{ added: number; error: string | null }> {
    let secret: string | null = null
    let added = 0 // what was stored before a failure stays stored, and is counted
    try {
      const config = await this.secrets.imapConfigOf(mailbox)
      secret = config.password
      const sinceUid = this.store.latestMailboxUid(mailbox.id)
      const headers = await mail.fetchHeaders(config, { limit: SYNC_LIMIT, ...(sinceUid !== null ? { sinceUid } : {}) })
      const now = this.core.clock.now().toISOString()
      for (const header of headers) {
        if (this.storeHeader(mailbox, header, now)) added += 1
      }
      this.store.setMailboxImapStatus(mailbox.id, 'ready', null, now)
      return { added, error: null }
    } catch (error) {
      const safe = sanitizeMailError(error instanceof Error ? error.message : String(error), secret)
      this.store.setMailboxImapStatus(mailbox.id, 'error', safe)
      this.core.log.warn('accounts', `Mail sync failed for ${mailbox.address}: ${safe}`)
      return { added, error: safe }
    }
  }

  /** Stores the header with a redacted preview; false when the message was already there. */
  private storeHeader(mailbox: Mailbox, header: RemoteMailHeader, fetchedAt: string): boolean {
    return this.store.upsertMailMessage({
      mailboxId: mailbox.id,
      uid: header.uid,
      messageId: header.messageId,
      fromAddress: header.from.toLowerCase(),
      toAddress: header.to.join(', ').toLowerCase() || mailbox.address,
      subject: header.subject,
      preview: redactPreview(header.previewSource),
      receivedAt: header.receivedAt,
      unread: !header.seen,
      fetchedAt
    })
  }

  // ───────────── messages ─────────────

  /** Attributes a message to the account whose e-mail matches one of its `toAddress` recipients (or mailbox owner when unmatched). */
  private matchAccount(toAddress: string, accounts: readonly Account[]): Account | null {
    const recipients = toAddress
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
    for (const recipient of recipients) {
      const exact = accounts.find((a) => a.email?.toLowerCase() === recipient)
      if (exact) return exact
    }
    return null
  }

  private hydrate(row: StoredMailRow, mailboxes: Map<Id, Mailbox>, accounts: readonly Account[]): MailMessage {
    const mailbox = mailboxes.get(row.mailboxId)
    const account = this.matchAccount(row.toAddress, accounts)
    return {
      id: row.id,
      mailboxId: row.mailboxId,
      mailboxAddress: mailbox?.address ?? '',
      uid: row.uid,
      messageId: row.messageId,
      fromAddress: row.fromAddress,
      toAddress: row.toAddress,
      subject: row.subject,
      preview: row.preview,
      receivedAt: row.receivedAt,
      unread: row.unread,
      accountId: account?.id ?? null,
      accountLabel: account?.label ?? null,
      platform: account?.platform ?? null,
      webmailUrl: mailbox ? webmailLinkFor(mailbox, row.messageId) : null
    }
  }

  private hydrateOne(row: StoredMailRow): MailMessage {
    return this.hydrate(row, this.mailboxesById(), this.core.repos.listAccounts())
  }

  private mailboxesById(): Map<Id, Mailbox> {
    return new Map(this.mailboxes.list().map((m) => [m.id, m]))
  }

  list(filter: MailFilter = {}): MailMessage[] {
    const limit = Math.min(MAX_LIST_LIMIT, Math.max(1, isFiniteNumber(filter.limit) ? Math.floor(filter.limit) : DEFAULT_LIST_LIMIT))
    const accounts = this.core.repos.listAccounts()
    const mailboxes = this.mailboxesById()
    const rows = this.store.listMailMessages({ mailboxId: filter.mailboxId, unreadOnly: filter.unreadOnly === true, limit: MAX_LIST_LIMIT })
    let messages = rows.map((row) => this.hydrate(row, mailboxes, accounts))
    if (filter.accountId) messages = messages.filter((m) => m.accountId === filter.accountId)
    if (filter.platform) messages = messages.filter((m) => m.platform === filter.platform)
    return messages.slice(0, limit)
  }

  markRead(args: { messageId: Id; unread: boolean }): MailMessage {
    const id = requireText(args.messageId, 'The message')
    const updated = this.store.setMailUnread(id, Boolean(args.unread))
    if (!updated) throw new ApiError('not_found', 'The mail message was not found.')
    this.core.events.changed('accounts')
    return this.hydrateOne(updated)
  }

  async readBody(messageId: Id): Promise<MailBodyView> {
    const mail = this.secrets.requireMailPort()
    const id = requireText(messageId, 'The message')
    const row = this.store.getMailMessage(id)
    if (!row) throw new ApiError('not_found', 'The mail message was not found.')
    const mailbox = this.mailboxes.mailbox(row.mailboxId)
    const config = await this.secrets.imapConfigOf(mailbox)
    let bodyText: string
    try {
      const body = await mail.fetchBody(config, row.uid)
      if (!body) throw new ApiError('not_found', 'The message is no longer present on the mail server.')
      bodyText = body.text
    } catch (error) {
      if (error instanceof ApiError) throw error
      const safe = sanitizeMailError(error instanceof Error ? error.message : String(error), config.password)
      throw new ApiError('unavailable', `Could not fetch the message body: ${safe}`)
    }
    const updated = this.store.setMailUnread(row.id, false) ?? row
    this.core.events.changed('accounts')
    const message = this.hydrateOne(updated)
    const { codes, links } = extractVerification(bodyText)
    return { message, text: bodyText, codes, links }
  }

  // ───────────── verification codes ─────────────

  /**
   * Checks recent mail addressed to an account's e-mail for verification codes and confirmation links (REQ-013, DEC-100).
   * Fetches message bodies on demand over IMAP and extracts codes/links in memory only — never stored on disk and never passed to AI.
   */
  async lookupCodes(args: { accountId: Id; sinceMinutes?: number }): Promise<VerificationLookup> {
    const mail = this.secrets.requireMailPort()
    const accountId = requireText(args.accountId, 'The account')
    const account = this.core.repos.account(accountId)
    if (!account.email) throw new ApiError('invalid_state', `${account.label} has no e-mail address set.`)
    const email = account.email.toLowerCase()
    const sinceMin = Math.max(1, Math.min(24 * 60, isFiniteNumber(args.sinceMinutes) ? args.sinceMinutes : DEFAULT_CODE_MINUTES))
    const cutoffMs = this.core.clock.now().getTime() - sinceMin * 60_000

    // Sync the linked mailbox (or any configured mailbox matching the domain) first so newly arrived codes are found.
    const mailboxes = this.mailboxes.list()
    for (const m of this.mailboxesFor(account, mailboxes)) await this.sync(m.id)

    const recent = this.list({ accountId: account.id, limit: 20 }).filter((msg) => Date.parse(msg.receivedAt) >= cutoffMs).slice(0, MAX_CODE_MESSAGES)
    const matches: VerificationLookup['matches'] = []
    for (const msg of recent) {
      const mailbox = mailboxes.find((m) => m.id === msg.mailboxId)
      const match = mailbox && isReadable(mailbox) ? await this.codesIn(mail, mailbox, msg) : null
      if (match) matches.push(match)
    }
    return { accountId: account.id, email, checkedAt: this.core.clock.now().toISOString(), matches }
  }

  /** Where mail for the account may arrive: its own mailbox when that one can be read, otherwise every mailbox that can. */
  private mailboxesFor(account: Account, mailboxes: Mailbox[]): Mailbox[] {
    const linked = account.mailboxId ? mailboxes.find((m) => m.id === account.mailboxId) : undefined
    const readable = linked && isReadable(linked) ? [linked] : mailboxes.filter(isReadable)
    if (readable.length === 0) {
      throw new ApiError('invalid_state', 'No mailbox has IMAP configured and a password saved. Set up IMAP under Settings → Base mailbox first.')
    }
    return readable
  }

  /** The codes and links of one message, read from the server now; null when it has none or cannot be fetched. */
  private async codesIn(mail: MailPort, mailbox: Mailbox, msg: MailMessage): Promise<VerificationLookup['matches'][number] | null> {
    const config = await this.secrets.imapConfigOf(mailbox)
    const body = await mail.fetchBody(config, msg.uid).catch(() => null)
    if (!body) return null
    const { codes, links } = extractVerification(`${body.subject}\n${body.text}`)
    if (codes.length === 0 && links.length === 0) return null
    return { messageId: msg.id, subject: msg.subject, fromAddress: msg.fromAddress, receivedAt: msg.receivedAt, codes, links }
  }
}
