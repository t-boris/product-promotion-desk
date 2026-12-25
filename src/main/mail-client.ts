// Real read-only IMAP mail client (REQ-013, DEC-100) backed by imapflow + mailparser.
// Lives in src/main so src/core stays pure and testable without network sockets.
// Security: logger is disabled so credentials and message content are NEVER written to stdout/stderr,
// mailbox locks are opened read-only so nothing in the owner's mailbox is ever deleted or altered,
// and only plain-text content is returned (never raw HTML rendered into the app).

import { noteProblem } from '../shared/problems'
import { ImapFlow } from 'imapflow'
import { simpleParser, type AddressObject } from 'mailparser'
import type { ImapConfig, MailPort, RemoteMailBody, RemoteMailHeader } from '../core/ports'

const CONNECT_TIMEOUT_MS = 15_000
const SOCKET_TIMEOUT_MS = 20_000

function addressList(field: AddressObject | AddressObject[] | undefined): string[] {
  if (!field) return []
  const objects = Array.isArray(field) ? field : [field]
  const out: string[] = []
  for (const obj of objects) {
    for (const entry of obj.value ?? []) {
      const addr = entry.address?.trim().toLowerCase()
      if (addr) out.push(addr)
    }
  }
  return out
}

function envelopeAddresses(entries: { address?: string }[] | undefined): string[] {
  if (!entries) return []
  return entries.map((e) => e.address?.trim().toLowerCase() ?? '').filter((a) => a !== '')
}

export function htmlToPlain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').trim()
      return text && text !== href ? `${text} (${href})` : href
    })
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

interface ImapFlowErrorLike {
  message?: unknown
  code?: unknown
  responseText?: unknown
  response?: unknown
  responseStatus?: unknown
  serverResponseCode?: unknown
  authenticationFailed?: unknown
}

function asNonEmptyString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isGmailHost(host: string): boolean {
  const lower = host.trim().toLowerCase()
  return lower === 'imap.gmail.com' || lower === 'imap.googlemail.com'
}

/**
 * Turns imapflow's generic `Error("Command failed")` into the actual IMAP server reason
 * (`responseText` / `response` / `serverResponseCode`) plus plain next-step guidance.
 * Never includes credentials or raw commands.
 */
export function describeImapError(error: unknown, config: Pick<ImapConfig, 'host' | 'port' | 'user'>): string {
  const e = (error && typeof error === 'object' ? error : {}) as ImapFlowErrorLike
  const responseText = asNonEmptyString(e.responseText)
  const responseStr = asNonEmptyString(e.response)
  const serverText = responseText || responseStr
  const serverCode = asNonEmptyString(e.serverResponseCode).toUpperCase()
  const code = asNonEmptyString(e.code).toUpperCase()
  const msg = error instanceof Error ? error.message.trim() : asNonEmptyString(e.message) || String(error ?? '').trim()
  const combined = `${serverCode} ${serverText} ${msg}`
  const detail = serverText || (serverCode ? `[${serverCode}]` : '') || msg

  if (/application[- ]specific password|app[- ]?password/i.test(combined)) {
    return `Server rejected login (${detail}). Create a 16-character App Password under 2-Step Verification → App Passwords for ${config.user} (do not use your regular account password).`
  }
  if (serverCode === 'WEBALERT' || /log in via your web browser|web login required|displayunlockcaptcha|unlockcaptcha/i.test(combined)) {
    return `Google blocked IMAP login until you verify in a browser (${detail}). Open this mailbox in Chrome, sign in as ${config.user}, approve any Google security prompt, then retry.`
  }
  if (/imap.*disabled|not enabled for imap|disabled for your domain|imap access is not enabled/i.test(combined)) {
    return `IMAP access is disabled for ${config.user} (${detail}). Turn on IMAP in Gmail Settings → Forwarding and POP/IMAP (or Google Workspace admin), then retry.`
  }
  if (/too many simultaneous connections/i.test(combined)) {
    return `Mail server refused the connection (${detail}). Close other mail apps connected to ${config.user} or wait a minute and retry.`
  }
  if (
    e.authenticationFailed === true ||
    serverCode === 'AUTHENTICATIONFAILED' ||
    /invalid credentials|authentication failed|login failed|auth(?:entication)?\s+error/i.test(combined)
  ) {
    if (isGmailHost(config.host)) {
      return `Gmail rejected login for ${config.user} (${detail}). Verify that: (1) you created a 16-character App Password while signed into ${config.user} specifically (not another Google account), (2) you did not paste your regular Gmail password, and (3) the e-mail address has no typo.`
    }
    return `Authentication failed for ${config.user} on ${config.host} (${detail}). Check the IMAP username and app password.`
  }
  if (code === 'ENOTFOUND') {
    return `Could not find IMAP server "${config.host}". Check the IMAP server hostname.`
  }
  if (code === 'ECONNREFUSED') {
    return `Connection refused by ${config.host}:${config.port}. Check the IMAP server and port (usually 993 with TLS/SSL).`
  }
  if (code === 'ETIMEDOUT' || /timeout/i.test(msg)) {
    return `Timed out connecting to ${config.host}:${config.port}. Check your internet connection, VPN, or firewall.`
  }
  if (serverText) {
    const codePrefix = serverCode && !serverText.toUpperCase().includes(serverCode) ? ` [${serverCode}]` : ''
    return `IMAP server rejected request${codePrefix}: ${serverText}`
  }
  if (serverCode) {
    return `IMAP server error [${serverCode}] on ${config.host}.`
  }
  return msg || `Could not connect to ${config.host}:${config.port}.`
}

function makeClient(config: ImapConfig): ImapFlow {
  return new ImapFlow({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.password },
    logger: false,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS
  })
}

async function withClient<T>(config: ImapConfig, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = makeClient(config)
  try {
    await client.connect()
  } catch (error) {
    try {
      client.close()
    } catch (closeError) {
      // Usually already closed.
      noteProblem('mail', 'The connection to the mailbox was not closed cleanly', closeError)
    }
    throw new Error(describeImapError(error, config), { cause: error })
  }
  try {
    return await fn(client)
  } catch (error) {
    throw new Error(describeImapError(error, config), { cause: error })
  } finally {
    await client.logout().catch(() => {
      try {
        client.close()
      } catch (closeError) {
        // Usually already closed.
        noteProblem('mail', 'The connection to the mailbox was not closed cleanly', closeError)
      }
    })
  }
}

export class ImapMailClient implements MailPort {
  async testConnection(config: ImapConfig): Promise<void> {
    await withClient(config, async (client) => {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true })
      lock.release()
    })
  }

  async fetchHeaders(config: ImapConfig, options: { limit: number; sinceUid?: number }): Promise<RemoteMailHeader[]> {
    const limit = Math.max(1, Math.min(options.limit, 100))
    return withClient(config, async (client) => {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true })
      try {
        const mailbox = client.mailbox
        const total = mailbox && typeof mailbox !== 'boolean' ? mailbox.exists : 0
        if (total === 0) return []

        const sinceUid = typeof options.sinceUid === 'number' && options.sinceUid > 0 ? options.sinceUid : null
        const useUid = sinceUid !== null
        const range = sinceUid !== null ? `${sinceUid + 1}:*` : `${Math.max(1, total - limit + 1)}:*`
        const headers: RemoteMailHeader[] = []

        for await (const msg of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, source: { start: 0, maxLength: 8192 } }, { uid: useUid })) {
          if (sinceUid !== null && msg.uid <= sinceUid) continue
          let previewSource = ''
          let to = envelopeAddresses(msg.envelope?.to)
          let from = envelopeAddresses(msg.envelope?.from)[0] ?? ''
          let subject = msg.envelope?.subject ?? ''
          let messageId = msg.envelope?.messageId ?? null
          if (msg.source) {
            try {
              const parsed = await simpleParser(msg.source)
              previewSource = parsed.text?.trim() || (typeof parsed.html === 'string' ? htmlToPlain(parsed.html) : '')
              if (to.length === 0) to = addressList(parsed.to)
              if (!from) from = addressList(parsed.from)[0] ?? ''
              if (!subject && parsed.subject) subject = parsed.subject
              if (!messageId && parsed.messageId) messageId = parsed.messageId
            } catch (error) {
              // What the envelope says is still valid: only the first 8 KB of the letter are read here, and they may end anywhere.
              noteProblem('mail', 'The beginning of a letter could not be read', error)
            }
          }
          const received = msg.internalDate instanceof Date ? msg.internalDate : msg.envelope?.date instanceof Date ? msg.envelope.date : new Date()
          headers.push({
            uid: msg.uid,
            messageId: messageId ? messageId.trim() : null,
            from,
            to,
            subject: subject.trim() || '(no subject)',
            previewSource,
            receivedAt: received.toISOString(),
            seen: msg.flags?.has('\\Seen') === true
          })
          if (headers.length >= limit) break
        }
        return headers
      } finally {
        lock.release()
      }
    })
  }

  async fetchBody(config: ImapConfig, uid: number): Promise<RemoteMailBody | null> {
    return withClient(config, async (client) => {
      const lock = await client.getMailboxLock('INBOX', { readOnly: true })
      try {
        const msg = await client.fetchOne(String(uid), { uid: true, envelope: true, internalDate: true, source: true }, { uid: true })
        if (!msg || !msg.source) return null
        const parsed = await simpleParser(msg.source)
        const text = parsed.text?.trim() || (typeof parsed.html === 'string' ? htmlToPlain(parsed.html) : '')
        const received = msg.internalDate instanceof Date ? msg.internalDate : parsed.date instanceof Date ? parsed.date : new Date()
        return {
          uid: msg.uid,
          subject: parsed.subject?.trim() || msg.envelope?.subject?.trim() || '(no subject)',
          from: addressList(parsed.from)[0] ?? envelopeAddresses(msg.envelope?.from)[0] ?? '',
          to: addressList(parsed.to).length > 0 ? addressList(parsed.to) : envelopeAddresses(msg.envelope?.to),
          receivedAt: received.toISOString(),
          text
        }
      } finally {
        lock.release()
      }
    })
  }
}
