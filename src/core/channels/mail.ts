// IMAP mailbox configuration, header-only syncing, unified Mail Inbox, verification code lookup,
// dedicated per-mailbox browser sessions, and assisted webmail sign-in (REQ-013, DEC-100).
//
// Security invariants:
// - Mailbox passwords live ONLY in the encrypted SecretStore (`mailbox:<id>` for IMAP app password,
//   `mailbox-login:<id>` for optional webmail login password), never in SQLite, logs, API outputs, or AI prompts.
// - `mail_messages` stores ONLY headers and redacted previews (`redactPreview`): NO bodies, NO verification codes, NO magic links on disk.
// - Full plain-text bodies and verification codes are fetched on demand over IMAP in memory for the owner only, and never passed to AI.
// - Each base mailbox opens in its own isolated persistent browser session (`persist:ppd-mailbox-<id>`), never mixed with other mailboxes or accounts.

import { ApiError } from '../../shared/api'
import {
  extractVerification,
  guessImapPreset,
  mailboxBrowserUrl,
  mailboxLoginTarget,
  mailboxPrefersPlainBrowser,
  normalizeImapPassword,
  redactPreview,
  sanitizeMailError,
  webmailLinkFor
} from '../../shared/mail'
import type { Account, Id, MailBodyView, MailMessage, MailSyncResult, Mailbox, MailboxSignInResult, VerificationLookup } from '../../shared/types'
import { vaultUnavailableText } from '../../shared/vault-message'
import type { Core } from '../core'
import { SecretOpenError, TakeoverError, type ImapConfig, type MailPort, type SignInStatus } from '../ports'
import { mailboxPasswordKey, mailboxWebPasswordKey } from '../vault'
import { browserError, requireText } from './errors'
import { mailboxBrowserAccount, type MailboxService } from './mailboxes'
import type { ChannelsStore, StoredMailRow } from './store'
import { parseBrowserUrl } from './urls'

const MAX_HOST = 253
const MAX_USER = 254
const MAX_PASSWORD = 256
const MAX_URL = 500
const SYNC_LIMIT = 50
const DEFAULT_LIST_LIMIT = 100
const MAX_LIST_LIMIT = 300
const DEFAULT_CODE_MINUTES = 30
const MAX_CODE_MESSAGES = 5
const CLIPBOARD_CLEAR_MS = 30_000
const MAX_SIGN_IN_STEPS = 3

const HOST_PATTERN = /^[a-z0-9.-]+$/i

const MAILBOX_SIGN_IN_STOPPED: Record<Exclude<SignInStatus, 'submitted' | 'next_step'>, string> = {
  no_form: 'The sign-in form was not found (you may already be signed in, or the provider wants manual sign-in). Continue in the opened mailbox browser.',
  captcha: 'The mail provider shows a CAPTCHA or security check. Complete it in the opened mailbox browser.',
  wrong_host: 'The page redirected away from the mail provider, so nothing was filled in. Sign in in the opened mailbox browser.'
}

function cleanHost(input: unknown): string | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'string') throw new ApiError('invalid_input', 'The IMAP host must be a server name.')
  const trimmed = input.trim().toLowerCase()
  if (trimmed === '') return null
  if (trimmed.length > MAX_HOST || !HOST_PATTERN.test(trimmed) || !trimmed.includes('.')) {
    if (trimmed !== 'localhost') throw new ApiError('invalid_input', 'The IMAP host must be a valid hostname (for example, imap.gmail.com).')
  }
  return trimmed
}

function cleanPort(input: unknown, fallback = 993): number {
  if (input === undefined || input === null) return fallback
  const n = Number(input)
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new ApiError('invalid_input', 'The IMAP port must be a whole number between 1 and 65535.')
  return n
}

function cleanWebmailUrl(input: unknown): string | null {
  if (input === null || input === undefined) return null
  if (typeof input !== 'string') throw new ApiError('invalid_input', 'The webmail address must be an http(s) URL.')
  const trimmed = input.trim()
  if (trimmed === '') return null
  if (trimmed.length > MAX_URL || !/^https?:\/\//i.test(trimmed)) throw new ApiError('invalid_input', 'The webmail address must start with http:// or https://.')
  try {
    const parsed = new URL(trimmed)
    if (parsed.username || parsed.password) throw new ApiError('invalid_input', 'The webmail address must not contain credentials.')
    return parsed.toString()
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError('invalid_input', 'The webmail address is not a valid URL.')
  }
}

function checkPasswordInput(raw: unknown, label: string): string {
  const password = typeof raw === 'string' ? raw : ''
  if (password === '') throw new ApiError('invalid_input', `${label} is required.`)
  if (password.length > MAX_PASSWORD) throw new ApiError('invalid_input', `${label} is too long (limit ${MAX_PASSWORD} characters).`)
  if ([...password].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127)) {
    throw new ApiError('invalid_input', `${label} contains a control character or line break. Check what was pasted.`)
  }
  return password
}

export class MailService {
  private readonly signingIn = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly mailboxes: MailboxService
  ) {}

  private requireMailPort(): MailPort {
    if (!this.core.mail) throw new ApiError('unavailable', 'IMAP mail reading is not available in this environment.')
    return this.core.mail
  }

  private async requireVaultAvailable(): Promise<void> {
    if (await this.core.secrets.available()) return
    this.core.events.changed('accounts')
    throw new ApiError('vault_unavailable', vaultUnavailableText(this.core.secrets.blocked() ?? 'no_keychain'))
  }

  private async secretOf(key: string, label: string, address: string): Promise<string | null> {
    try {
      return await this.core.secrets.get(key)
    } catch (error) {
      if (!(error instanceof SecretOpenError)) throw error
      this.core.events.changed('accounts')
      const why = error.blocked ? vaultUnavailableText(error.blocked) : `The saved ${label} of ${address} cannot be opened with this keychain. Save it again.`
      throw new ApiError('vault_unavailable', why)
    }
  }

  private async imapConfigOf(mailbox: Mailbox): Promise<ImapConfig> {
    if (!mailbox.imapHost) throw new ApiError('invalid_state', `IMAP host is not configured for ${mailbox.address}.`)
    const password = await this.secretOf(mailboxPasswordKey(mailbox.id), 'IMAP password', mailbox.address)
    if (!password) throw new ApiError('invalid_state', `No IMAP app password is saved for ${mailbox.address}. Save one in Settings first.`)
    return {
      host: mailbox.imapHost,
      port: mailbox.imapPort,
      secure: mailbox.imapSecure,
      user: mailbox.imapUser || mailbox.address,
      password
    }
  }

  configureImap(args: { id: Id; host: string | null; port?: number; secure?: boolean; user?: string | null; webmailUrl?: string | null }): Mailbox {
    const mailbox = this.mailboxes.mailbox(args.id)
    const host = cleanHost(args.host)
    const port = cleanPort(args.port, mailbox.imapPort)
    const secure = args.secure === undefined ? mailbox.imapSecure : Boolean(args.secure)
    const rawUser = args.user === undefined ? mailbox.imapUser : args.user === null ? null : String(args.user).trim() || null
    if (rawUser && rawUser.length > MAX_USER) throw new ApiError('invalid_input', `The IMAP username is too long (limit ${MAX_USER} characters).`)
    const webmailUrl = args.webmailUrl === undefined ? mailbox.webmailUrl : cleanWebmailUrl(args.webmailUrl)
    const nextStatus = host ? (mailbox.imapStatus === 'ready' && host === mailbox.imapHost && port === mailbox.imapPort && secure === mailbox.imapSecure && rawUser === mailbox.imapUser ? 'ready' : 'unconfigured') : 'unconfigured'
    this.store.updateMailboxImap(mailbox.id, { host, port, secure, user: rawUser, webmailUrl, status: nextStatus, error: null })
    this.core.log.info('accounts', host ? `IMAP settings updated for ${mailbox.address} (${host}:${port}).` : `IMAP settings cleared for ${mailbox.address}.`)
    this.core.events.changed('accounts')
    return this.mailboxes.mailbox(mailbox.id)
  }

  async savePassword(args: { id: Id; password: string }): Promise<Mailbox> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const checked = checkPasswordInput(args.password, 'The IMAP app password')
    const password = normalizeImapPassword(mailbox.address, checked)
    if (password === '') throw new ApiError('invalid_input', 'The IMAP app password is required.')
    await this.requireVaultAvailable()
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
    await this.requireVaultAvailable()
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
    const password = await this.secretOf(mailboxWebPasswordKey(mailbox.id), 'webmail login password', mailbox.address)
    if (password === null) throw new ApiError('no_password', `No webmail login password is saved for ${mailbox.address}.`)
    if (!this.core.clipboard) throw new ApiError('clipboard_unavailable', 'The clipboard is not available here.')
    this.core.clipboard.copy(password, CLIPBOARD_CLEAR_MS)
  }

  /**
   * Opens a URL inside this mailbox's own isolated persistent browser session (`persist:ppd-mailbox-<id>`),
   * never in the system browser and never sharing cookies with other mailboxes or social accounts.
   * For providers that refuse embedded Electron WebViews or automated browsers (Google, Apple), launches a
   * dedicated, non-automated Google Chrome window with its own isolated profile folder when Chrome is installed.
   */
  async openBrowser(args: { id: Id; url?: string }): Promise<{ tabId: string }> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const rawUrl = args.url !== undefined && args.url.trim() !== '' ? args.url : mailboxBrowserUrl(mailbox)
    if (!rawUrl) {
      throw new ApiError('invalid_input', `Enter a Webmail URL for ${mailbox.address} first so the app knows which page to open.`)
    }
    const url = parseBrowserUrl(rawUrl)
    const browserAccount = mailboxBrowserAccount(mailbox)
    const usePlainChrome =
      mailboxPrefersPlainBrowser(mailbox) &&
      typeof this.core.browser.openPlainBrowser === 'function' &&
      this.core.browser.chromeFound?.() !== false
    try {
      const result = usePlainChrome
        ? await this.core.browser.openPlainBrowser!(browserAccount, url)
        : await this.core.browser.openForUser(browserAccount, url)
      this.core.log.info(
        'accounts',
        `${usePlainChrome ? 'A dedicated Chrome window' : 'A browser window'} of mailbox ${mailbox.address} was opened on ${new URL(url).host}.`
      )
      return result
    } catch (error) {
      throw browserError(error, { code: 'open_failed', message: (reason) => `Could not open the mailbox browser: ${reason}` })
    }
  }

  /**
   * Signs into the mailbox provider in this mailbox's isolated browser session.
   * Providers that block automated/embedded sign-in (Google, Apple) open directly in a dedicated, non-automated
   * Chrome profile window so the owner signs in natively without triggering "This browser or app may not be secure".
   * Other HTTPS providers use the saved webmail login password to fill the login form and then hand the window to the owner.
   */
  async signIn(args: { id: Id; url?: string }): Promise<MailboxSignInResult> {
    const mailbox = this.mailboxes.mailbox(args.id)
    const target = mailboxLoginTarget(mailbox)
    if (!target) {
      throw new ApiError('invalid_input', `Enter an https:// Webmail URL for ${mailbox.address} first so the app knows where to sign in.`)
    }
    if (mailboxPrefersPlainBrowser(mailbox)) {
      const openUrl = args.url && args.url.trim() !== '' ? parseBrowserUrl(args.url) : target.url
      await this.openBrowser({ id: mailbox.id, url: openUrl })
      const presetLabel = guessImapPreset(mailbox.address)?.label ?? 'This provider'
      const detail = `${presetLabel} blocks sign-in in embedded or automated browsers, so a dedicated isolated Chrome window was opened for ${mailbox.address}. Sign in there (you can use Copy login password if saved) and complete 2-Step Verification.`
      this.core.log.info('accounts', `Dedicated Chrome sign-in window opened for mailbox ${mailbox.address}.`)
      return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'needs_you', detail }
    }
    const password = await this.secretOf(mailboxWebPasswordKey(mailbox.id), 'webmail login password', mailbox.address)
    if (password === null) {
      throw new ApiError('no_password', `No webmail login password is saved for ${mailbox.address}. Save one first, or press Open browser to sign in manually.`)
    }
    if (this.signingIn.has(mailbox.id)) {
      throw new ApiError('sign_in_running', `${mailbox.address} is already signing in.`)
    }

    const browserAccount = mailboxBrowserAccount(mailbox)
    const username = mailbox.imapUser || mailbox.address
    const preset = guessImapPreset(mailbox.address)
    const postLoginUrl = args.url && args.url.trim() !== '' ? parseBrowserUrl(args.url) : (preset?.steps.find((s) => s.url?.includes('apppasswords'))?.url ?? mailboxBrowserUrl(mailbox) ?? target.url)

    this.signingIn.add(mailbox.id)
    let stopped: string | null
    try {
      stopped = await this.core.browser.session(browserAccount).withAgentControl('mailbox-sign-in', async (page) => {
        await page.goto(target.url)
        for (let step = 0; step < MAX_SIGN_IN_STEPS; step += 1) {
          const { status } = await page.signIn({ username, password, hosts: target.hosts })
          if (status === 'submitted') return null
          if (status === 'next_step') {
            await this.core.sleep(2500)
            continue
          }
          return MAILBOX_SIGN_IN_STOPPED[status]
        }
        return MAILBOX_SIGN_IN_STOPPED.no_form
      })
      if (stopped === null) await this.core.sleep(2500)
    } catch (error) {
      if (error instanceof TakeoverError) {
        throw new ApiError('user_window_open', `You hold control of the browser for ${mailbox.address}. Finish signing in there.`)
      }
      const failure = browserError(error, { code: 'sign_in_failed', message: (reason) => `Could not sign in: ${sanitizeMailError(reason, password)}` })
      this.core.log.warn('accounts', `Mailbox sign-in of ${mailbox.address} failed: ${failure.message}`)
      throw failure
    } finally {
      this.signingIn.delete(mailbox.id)
    }

    const openUrl = stopped === null ? postLoginUrl : target.url
    try {
      await this.core.browser.openForUser(browserAccount, openUrl)
    } catch (error) {
      throw browserError(error, { code: 'open_failed', message: (reason) => `Could not open the mailbox browser: ${reason}` })
    }

    if (stopped === null) {
      const detail = `Credentials were submitted for ${mailbox.address} and its browser window is open. Complete any 2-Step Verification or security prompt there.`
      this.core.log.info('accounts', `Mailbox browser sign-in submitted for ${mailbox.address}.`)
      return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'opened', detail }
    }
    this.core.log.info('accounts', `Mailbox browser sign-in for ${mailbox.address} needs manual completion: ${stopped}`)
    return { mailbox: this.mailboxes.mailbox(mailbox.id), outcome: 'needs_you', detail: stopped }
  }

  async testImap(id: Id): Promise<Mailbox> {
    const mail = this.requireMailPort()
    const mailbox = this.mailboxes.mailbox(id)
    const config = await this.imapConfigOf(mailbox)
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

  async sync(id?: Id): Promise<MailSyncResult> {
    const mail = this.requireMailPort()
    const targets = id ? [this.mailboxes.mailbox(id)] : this.mailboxes.list().filter((m) => m.imapHost !== null && m.hasPassword)
    let synced = 0
    let added = 0
    const errors: { mailboxId: Id; error: string }[] = []

    for (const mailbox of targets) {
      let secret: string | null = null
      try {
        const config = await this.imapConfigOf(mailbox)
        secret = config.password
        const sinceUid = this.store.latestMailboxUid(mailbox.id)
        const headers = await mail.fetchHeaders(config, { limit: SYNC_LIMIT, ...(sinceUid !== null ? { sinceUid } : {}) })
        const now = this.core.clock.now().toISOString()
        for (const h of headers) {
          const toAddress = h.to.join(', ').toLowerCase() || mailbox.address
          const preview = redactPreview(h.previewSource)
          const inserted = this.store.upsertMailMessage({
            mailboxId: mailbox.id,
            uid: h.uid,
            messageId: h.messageId,
            fromAddress: h.from.toLowerCase(),
            toAddress,
            subject: h.subject,
            preview,
            receivedAt: h.receivedAt,
            unread: !h.seen,
            fetchedAt: now
          })
          if (inserted) added += 1
        }
        this.store.setMailboxImapStatus(mailbox.id, 'ready', null, now)
        synced += 1
      } catch (error) {
        const safe = sanitizeMailError(error instanceof Error ? error.message : String(error), secret)
        this.store.setMailboxImapStatus(mailbox.id, 'error', safe)
        errors.push({ mailboxId: mailbox.id, error: safe })
        this.core.log.warn('accounts', `Mail sync failed for ${mailbox.address}: ${safe}`)
      }
    }

    if (targets.length > 0) this.core.events.changed('accounts')
    return { synced, added, errors }
  }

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

  list(filter: { mailboxId?: Id; accountId?: Id; platform?: string; unreadOnly?: boolean; limit?: number } = {}): MailMessage[] {
    const limit = Math.min(MAX_LIST_LIMIT, Math.max(1, typeof filter.limit === 'number' && Number.isFinite(filter.limit) ? Math.floor(filter.limit) : DEFAULT_LIST_LIMIT))
    const accounts = this.core.repos.listAccounts()
    const mailboxes = new Map(this.mailboxes.list().map((m) => [m.id, m]))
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
    const mailboxes = new Map(this.mailboxes.list().map((m) => [m.id, m]))
    return this.hydrate(updated, mailboxes, this.core.repos.listAccounts())
  }

  async readBody(messageId: Id): Promise<MailBodyView> {
    const mail = this.requireMailPort()
    const id = requireText(messageId, 'The message')
    const row = this.store.getMailMessage(id)
    if (!row) throw new ApiError('not_found', 'The mail message was not found.')
    const mailbox = this.mailboxes.mailbox(row.mailboxId)
    const config = await this.imapConfigOf(mailbox)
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
    const mailboxes = new Map(this.mailboxes.list().map((m) => [m.id, m]))
    const message = this.hydrate(updated, mailboxes, this.core.repos.listAccounts())
    const { codes, links } = extractVerification(bodyText)
    return { message, text: bodyText, codes, links }
  }

  /**
   * Checks recent mail addressed to an account's e-mail for verification codes and confirmation links (REQ-013, DEC-100).
   * Fetches message bodies on demand over IMAP and extracts codes/links in memory only — never stored on disk and never passed to AI.
   */
  async lookupCodes(args: { accountId: Id; sinceMinutes?: number }): Promise<VerificationLookup> {
    const mail = this.requireMailPort()
    const accountId = requireText(args.accountId, 'The account')
    const account = this.core.repos.account(accountId)
    if (!account.email) throw new ApiError('invalid_state', `${account.label} has no e-mail address set.`)
    const email = account.email.toLowerCase()
    const sinceMin = Math.max(1, Math.min(24 * 60, typeof args.sinceMinutes === 'number' && Number.isFinite(args.sinceMinutes) ? args.sinceMinutes : DEFAULT_CODE_MINUTES))
    const cutoffMs = this.core.clock.now().getTime() - sinceMin * 60_000

    // Sync the linked mailbox (or any configured mailbox matching the domain) first so newly arrived codes are found.
    const mailboxes = this.mailboxes.list()
    const linked = account.mailboxId ? mailboxes.find((m) => m.id === account.mailboxId) : undefined
    const targetMailboxes = linked && linked.imapHost && linked.hasPassword ? [linked] : mailboxes.filter((m) => m.imapHost && m.hasPassword)
    if (targetMailboxes.length === 0) {
      throw new ApiError('invalid_state', 'No mailbox has IMAP configured and a password saved. Set up IMAP under Settings → Base mailbox first.')
    }
    for (const m of targetMailboxes) await this.sync(m.id)

    const recent = this.list({ accountId: account.id, limit: 20 }).filter((msg) => Date.parse(msg.receivedAt) >= cutoffMs).slice(0, MAX_CODE_MESSAGES)
    const matches: VerificationLookup['matches'] = []
    for (const msg of recent) {
      const mailbox = mailboxes.find((m) => m.id === msg.mailboxId)
      if (!mailbox || !mailbox.imapHost || !mailbox.hasPassword) continue
      const config = await this.imapConfigOf(mailbox)
      const body = await mail.fetchBody(config, msg.uid).catch(() => null)
      if (!body) continue
      const { codes, links } = extractVerification(`${body.subject}\n${body.text}`)
      if (codes.length > 0 || links.length > 0) {
        matches.push({
          messageId: msg.id,
          subject: msg.subject,
          fromAddress: msg.fromAddress,
          receivedAt: msg.receivedAt,
          codes,
          links
        })
      }
    }
    return { accountId: account.id, email, checkedAt: this.core.clock.now().toISOString(), matches }
  }
}
