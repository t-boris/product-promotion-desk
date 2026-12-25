// Real read-only IMAP mail client (REQ-013, DEC-100) backed by imapflow + mailparser.
// Lives in src/main so src/core stays pure and testable without network sockets.
// Security: logger is disabled so credentials and message content are NEVER written to stdout/stderr,
// mailbox locks are opened read-only so nothing in the owner's mailbox is ever deleted or altered,
// and only plain-text content is returned (never raw HTML rendered into the app).

import { noteProblem } from '../shared/problems'
import { ImapFlow, type FetchMessageObject, type MessageEnvelopeObject } from 'imapflow'
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser'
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

type Mailbox = Pick<ImapConfig, 'host' | 'port' | 'user'>

/** What a failure of the library says, taken apart: the server's own words, its code, and the library's. */
interface ImapFailure {
  authenticationFailed: boolean
  serverText: string
  serverCode: string
  code: string
  message: string
  /** Everything said, to look for known words in. */
  combined: string
  /** The most telling part, shown to the owner in brackets. */
  detail: string
}

function readFailure(error: unknown): ImapFailure {
  const e = (error && typeof error === 'object' ? error : {}) as ImapFlowErrorLike
  const serverText = asNonEmptyString(e.responseText) || asNonEmptyString(e.response)
  const serverCode = asNonEmptyString(e.serverResponseCode).toUpperCase()
  const message = error instanceof Error ? error.message.trim() : asNonEmptyString(e.message) || String(error ?? '').trim()
  return {
    authenticationFailed: e.authenticationFailed === true,
    serverText,
    serverCode,
    code: asNonEmptyString(e.code).toUpperCase(),
    message,
    combined: `${serverCode} ${serverText} ${message}`,
    detail: serverText || (serverCode ? `[${serverCode}]` : '') || message
  }
}

/** The failures with a known way out, the most particular first: the first that fits is told. */
const KNOWN_FAILURES: { fits: (failure: ImapFailure) => boolean; advice: (detail: string, mailbox: Mailbox) => string }[] = [
  {
    fits: ({ combined }) => /application[- ]specific password|app[- ]?password/i.test(combined),
    advice: (detail, { user }) => `Server rejected login (${detail}). Create a 16-character App Password under 2-Step Verification → App Passwords for ${user} (do not use your regular account password).`
  },
  {
    fits: ({ serverCode, combined }) => serverCode === 'WEBALERT' || /log in via your web browser|web login required|displayunlockcaptcha|unlockcaptcha/i.test(combined),
    advice: (detail, { user }) => `Google blocked IMAP login until you verify in a browser (${detail}). Open this mailbox in Chrome, sign in as ${user}, approve any Google security prompt, then retry.`
  },
  {
    fits: ({ combined }) => /imap.*disabled|not enabled for imap|disabled for your domain|imap access is not enabled/i.test(combined),
    advice: (detail, { user }) => `IMAP access is disabled for ${user} (${detail}). Turn on IMAP in Gmail Settings → Forwarding and POP/IMAP (or Google Workspace admin), then retry.`
  },
  {
    fits: ({ combined }) => /too many simultaneous connections/i.test(combined),
    advice: (detail, { user }) => `Mail server refused the connection (${detail}). Close other mail apps connected to ${user} or wait a minute and retry.`
  },
  {
    fits: ({ authenticationFailed, serverCode, combined }) =>
      authenticationFailed || serverCode === 'AUTHENTICATIONFAILED' || /invalid credentials|authentication failed|login failed|auth(?:entication)?\s+error/i.test(combined),
    advice: (detail, { host, user }) =>
      isGmailHost(host)
        ? `Gmail rejected login for ${user} (${detail}). Verify that: (1) you created a 16-character App Password while signed into ${user} specifically (not another Google account), (2) you did not paste your regular Gmail password, and (3) the e-mail address has no typo.`
        : `Authentication failed for ${user} on ${host} (${detail}). Check the IMAP username and app password.`
  },
  {
    fits: ({ code }) => code === 'ENOTFOUND',
    advice: (_detail, { host }) => `Could not find IMAP server "${host}". Check the IMAP server hostname.`
  },
  {
    fits: ({ code }) => code === 'ECONNREFUSED',
    advice: (_detail, { host, port }) => `Connection refused by ${host}:${port}. Check the IMAP server and port (usually 993 with TLS/SSL).`
  },
  {
    fits: ({ code, message }) => code === 'ETIMEDOUT' || /timeout/i.test(message),
    advice: (_detail, { host, port }) => `Timed out connecting to ${host}:${port}. Check your internet connection, VPN, or firewall.`
  }
]

/** A failure nothing particular is known about, in the server's words where it said any. */
function unknownFailure({ serverText, serverCode, message }: ImapFailure, { host, port }: Mailbox): string {
  if (serverText) {
    const codePrefix = serverCode && !serverText.toUpperCase().includes(serverCode) ? ` [${serverCode}]` : ''
    return `IMAP server rejected request${codePrefix}: ${serverText}`
  }
  if (serverCode) return `IMAP server error [${serverCode}] on ${host}.`
  return message || `Could not connect to ${host}:${port}.`
}

/**
 * Turns imapflow's generic `Error("Command failed")` into the actual IMAP server reason
 * (`responseText` / `response` / `serverResponseCode`) plus plain next-step guidance.
 * Never includes credentials or raw commands.
 */
export function describeImapError(error: unknown, config: Mailbox): string {
  const failure = readFailure(error)
  const known = KNOWN_FAILURES.find(({ fits }) => fits(failure))
  return known ? known.advice(failure.detail, config) : unknownFailure(failure, config)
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

/** Runs `fn` with the inbox open for reading only. */
async function withInbox<T>(config: ImapConfig, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  return withClient(config, async (client) => {
    const lock = await client.getMailboxLock('INBOX', { readOnly: true })
    try {
      return await fn(client)
    } finally {
      lock.release()
    }
  })
}

function messagesIn(mailbox: ImapFlow['mailbox']): number {
  return mailbox && typeof mailbox !== 'boolean' ? mailbox.exists : 0
}

function plainTextOf(letter: ParsedMail): string {
  return letter.text?.trim() || (typeof letter.html === 'string' ? htmlToPlain(letter.html) : '')
}

/** The first of the dates that is one, else now. */
function firstDate(...dates: (Date | string | undefined)[]): Date {
  return dates.find((date) => date instanceof Date) ?? new Date()
}

type HeaderFacts = Pick<RemoteMailHeader, 'messageId' | 'from' | 'to' | 'subject' | 'previewSource'>

/** Takes the preview, and what the envelope did not say, from the beginning of the letter. */
async function completeFromLetter(facts: HeaderFacts, source: Buffer): Promise<void> {
  try {
    const letter = await simpleParser(source)
    facts.previewSource = plainTextOf(letter)
    if (facts.to.length === 0) facts.to = addressList(letter.to)
    if (!facts.from) facts.from = addressList(letter.from)[0] ?? ''
    if (!facts.subject && letter.subject) facts.subject = letter.subject
    if (!facts.messageId && letter.messageId) facts.messageId = letter.messageId
  } catch (error) {
    // What the envelope says is still valid: only the first 8 KB of the letter are read here, and they may end anywhere.
    noteProblem('mail', 'The beginning of a letter could not be read', error)
  }
}

async function headerOf(msg: FetchMessageObject): Promise<RemoteMailHeader> {
  const envelope: MessageEnvelopeObject = msg.envelope ?? {}
  const facts: HeaderFacts = {
    messageId: envelope.messageId ?? null,
    from: envelopeAddresses(envelope.from)[0] ?? '',
    to: envelopeAddresses(envelope.to),
    subject: envelope.subject ?? '',
    previewSource: ''
  }
  if (msg.source) await completeFromLetter(facts, msg.source)
  return {
    ...facts,
    uid: msg.uid,
    messageId: facts.messageId ? facts.messageId.trim() : null,
    subject: facts.subject.trim() || '(no subject)',
    receivedAt: firstDate(msg.internalDate, envelope.date).toISOString(),
    seen: msg.flags?.has('\\Seen') === true
  }
}

function bodyOf(msg: FetchMessageObject, letter: ParsedMail): RemoteMailBody {
  const envelope: MessageEnvelopeObject = msg.envelope ?? {}
  const recipients = addressList(letter.to)
  return {
    uid: msg.uid,
    subject: letter.subject?.trim() || envelope.subject?.trim() || '(no subject)',
    from: addressList(letter.from)[0] ?? envelopeAddresses(envelope.from)[0] ?? '',
    to: recipients.length > 0 ? recipients : envelopeAddresses(envelope.to),
    receivedAt: firstDate(msg.internalDate, letter.date).toISOString(),
    text: plainTextOf(letter)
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
    return withInbox(config, async (client) => {
      const total = messagesIn(client.mailbox)
      if (total === 0) return []

      const sinceUid = typeof options.sinceUid === 'number' && options.sinceUid > 0 ? options.sinceUid : null
      const useUid = sinceUid !== null
      const range = sinceUid !== null ? `${sinceUid + 1}:*` : `${Math.max(1, total - limit + 1)}:*`
      const headers: RemoteMailHeader[] = []

      for await (const msg of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, source: { start: 0, maxLength: 8192 } }, { uid: useUid })) {
        if (sinceUid !== null && msg.uid <= sinceUid) continue
        headers.push(await headerOf(msg))
        if (headers.length >= limit) break
      }
      return headers
    })
  }

  async fetchBody(config: ImapConfig, uid: number): Promise<RemoteMailBody | null> {
    return withInbox(config, async (client) => {
      const msg = await client.fetchOne(String(uid), { uid: true, envelope: true, internalDate: true, source: true }, { uid: true })
      if (!msg || !msg.source) return null
      return bodyOf(msg, await simpleParser(msg.source))
    })
  }
}
