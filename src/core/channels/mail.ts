// IMAP mailbox configuration, header-only syncing, unified Mail Inbox, verification code lookup,
// dedicated per-mailbox browser sessions, and assisted webmail sign-in (REQ-013, DEC-100).
//
// Security invariants:
// - Mailbox passwords live ONLY in the encrypted SecretStore (`mailbox:<id>` for IMAP app password,
//   `mailbox-login:<id>` for optional webmail login password), never in SQLite, logs, API outputs, or AI prompts.
// - `mail_messages` stores ONLY headers and redacted previews (`redactPreview`): NO bodies, NO verification codes, NO magic links on disk.
// - Full plain-text bodies and verification codes are fetched on demand over IMAP in memory for the owner only, and never passed to AI.
// - Each base mailbox opens in its own isolated persistent browser session (`persist:ppd-mailbox-<id>`), never mixed with other mailboxes or accounts.
//
// This file holds the settings and passwords of a mailbox and is the one door to the rest: ./mailbox-browser (its browser and sign-in),
// ./mail-inbox (messages and codes), ./mailbox-secrets (passwords at the moment of use), ./mail-input (what the owner types).

import { ApiError } from '../../shared/api'
import { normalizeImapPassword, sanitizeMailError } from '../../shared/mail'
import type { Id, MailBodyView, MailMessage, MailSyncResult, Mailbox, MailboxSignInResult, VerificationLookup } from '../../shared/types'
import type { Core } from '../core'
import { mailboxPasswordKey, mailboxWebPasswordKey } from '../vault'
import { MailInbox, type MailFilter } from './mail-inbox'
import { checkPasswordInput, cleanHost, cleanPort, cleanUser, cleanWebmailUrl } from './mail-input'
import { MailboxBrowser } from './mailbox-browser'
import { MailboxSecrets } from './mailbox-secrets'
import type { MailboxService } from './mailboxes'
import type { ChannelsStore } from './store'

const CLIPBOARD_CLEAR_MS = 30_000

/** Where and as whom a mailbox is read; a working connection stays proven only while none of this changes. */
interface ImapServer {
  host: string | null
  port: number
  secure: boolean
  user: string | null
}

const isSameServer = (mailbox: Mailbox, next: ImapServer): boolean =>
  next.host === mailbox.imapHost && next.port === mailbox.imapPort && next.secure === mailbox.imapSecure && next.user === mailbox.imapUser

export class MailService {
  private readonly secrets: MailboxSecrets
  private readonly browser: MailboxBrowser
  private readonly inbox: MailInbox

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly mailboxes: MailboxService
  ) {
    this.secrets = new MailboxSecrets(core)
    this.browser = new MailboxBrowser(core, mailboxes, this.secrets)
    this.inbox = new MailInbox(core, store, mailboxes, this.secrets)
  }

  // ───────────── settings and passwords ─────────────

  configureImap(args: { id: Id; host: string | null; port?: number; secure?: boolean; user?: string | null; webmailUrl?: string | null }): Mailbox {
    const mailbox = this.mailboxes.mailbox(args.id)
    const host = cleanHost(args.host)
    const port = cleanPort(args.port, mailbox.imapPort)
    const secure = args.secure === undefined ? mailbox.imapSecure : Boolean(args.secure)
    const user = args.user === undefined ? mailbox.imapUser : cleanUser(args.user)
    const webmailUrl = args.webmailUrl === undefined ? mailbox.webmailUrl : cleanWebmailUrl(args.webmailUrl)
    const server: ImapServer = { host, port, secure, user }
    const status = host && mailbox.imapStatus === 'ready' && isSameServer(mailbox, server) ? 'ready' : 'unconfigured'
    this.store.updateMailboxImap(mailbox.id, { ...server, webmailUrl, status, error: null })
    this.core.log.info('accounts', host ? `IMAP settings updated for ${mailbox.address} (${host}:${port}).` : `IMAP settings cleared for ${mailbox.address}.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  async savePassword(args: { id: Id; password: string }): Promise<Mailbox> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const checked = checkPasswordInput(args.password, 'The IMAP app password')
    const password = normalizeImapPassword(mailbox.address, checked)
    if (password === '') throw new ApiError('invalid_input', 'The IMAP app password is required.')
    await this.secrets.requireVaultAvailable()
    try {
      await this.core.secrets.set(mailboxPasswordKey(mailbox.id), password)
    } catch {
      throw new ApiError('vault_failed', 'The IMAP password could not be saved to the vault.')
    }
    this.core.log.info('accounts', `An IMAP password was saved for ${mailbox.address}.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  removePassword(id: Id): Mailbox {
    const mailbox = this.mailboxes.mailbox(id)
    this.core.secrets.delete(mailboxPasswordKey(mailbox.id))
    this.store.setMailboxImapStatus(mailbox.id, 'unconfigured', null)
    this.core.log.info('accounts', `The IMAP password for ${mailbox.address} was removed.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  async saveWebPassword(args: { id: Id; password: string }): Promise<Mailbox> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const password = checkPasswordInput(args.password, 'The webmail login password')
    await this.secrets.requireVaultAvailable()
    try {
      await this.core.secrets.set(mailboxWebPasswordKey(mailbox.id), password)
    } catch {
      throw new ApiError('vault_failed', 'The webmail login password could not be saved to the vault.')
    }
    this.core.log.info('accounts', `A webmail login password was saved for ${mailbox.address}.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  removeWebPassword(id: Id): Mailbox {
    const mailbox = this.mailboxes.mailbox(id)
    this.core.secrets.delete(mailboxWebPasswordKey(mailbox.id))
    this.core.log.info('accounts', `The webmail login password for ${mailbox.address} was removed.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  async copyWebPassword(id: Id): Promise<void> {
    const mailbox = this.mailboxes.mailbox(id)
    const password = await this.secrets.webPassword(mailbox)
    if (password === null) throw new ApiError('no_password', `No webmail login password is saved for ${mailbox.address}.`)
    if (!this.core.clipboard) throw new ApiError('clipboard_unavailable', 'The clipboard is not available here.')
    this.core.clipboard.copy(password, CLIPBOARD_CLEAR_MS)
  }

  async testImap(id: Id): Promise<Mailbox> {
    const mail = this.secrets.requireMailPort()
    const mailbox = this.mailboxes.mailbox(id)
    const config = await this.secrets.imapConfigOf(mailbox)
    try {
      await mail.testConnection(config)
      this.store.setMailboxImapStatus(mailbox.id, 'ready', null)
      this.core.log.info('accounts', `IMAP connection succeeded for ${mailbox.address} (${config.host}:${config.port}).`)
    } catch (error) {
      const safe = sanitizeMailError(error instanceof Error ? error.message : String(error), config.password)
      this.store.setMailboxImapStatus(mailbox.id, 'error', safe)
      this.core.log.warn('accounts', `IMAP connection failed for ${mailbox.address}: ${safe}`)
    }
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  // ───────────── browser ─────────────

  openBrowser(args: { id: Id; url?: string }): Promise<{ tabId: string }> {
    return this.browser.open(args)
  }

  signIn(args: { id: Id; url?: string }): Promise<MailboxSignInResult> {
    return this.browser.signIn(args)
  }

  // ───────────── messages ─────────────

  sync(id?: Id): Promise<MailSyncResult> {
    return this.inbox.sync(id)
  }

  list(filter: MailFilter = {}): MailMessage[] {
    return this.inbox.list(filter)
  }

  markRead(args: { messageId: Id; unread: boolean }): MailMessage {
    return this.inbox.markRead(args)
  }

  readBody(messageId: Id): Promise<MailBodyView> {
    return this.inbox.readBody(messageId)
  }

  lookupCodes(args: { accountId: Id; sinceMinutes?: number }): Promise<VerificationLookup> {
    return this.inbox.lookupCodes(args)
  }
}
