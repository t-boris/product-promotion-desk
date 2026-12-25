// The working mailbox of the work with companies over IMAP (REQ-030, REQ-031), apart from the read-only mail channel. Folders are opened for reading
// only; the one place that writes is the drafts folder, and only with a message the application made. There is no code here that sends, marks or
// deletes anything else. The library's log is off and an error is told in this file's own words, so no address or text of a message reaches a log.
import { ImapFlow, type FetchMessageObject, type ListResponse, type MessageAddressObject, type MessageEnvelopeObject, type MessageStructureObject, type SearchObject } from 'imapflow'
import { MailError, type MailArea, type MailItem, type MailLogin, type MailQuery, type MailSession, type NewDraft, type OutreachMailPort } from '../core/outreach/mail-port'
import { htmlToPlain } from './mail-client'

const HOST = 'imap.gmail.com'
const TIMEOUT_MS = 30_000
const DAY_MS = 86_400_000
/** The most of one part that is read: a letter is far shorter, and what is cut off is quoted text. */
const MAX_PART = 256 * 1024
const USES: Record<MailArea, string> = { sent: '\\Sent', drafts: '\\Drafts', all: '\\All', spam: '\\Junk' }
const HEADERS = ['references', 'in-reply-to', 'auto-submitted', 'x-autoreply', 'x-autorespond', 'x-auto-response-suppress', 'precedence']

const word = (value: unknown): string => (typeof value === 'string' ? value : '')

/** What the library and the server say about a failure. */
interface Failure {
  authenticationFailed: boolean
  code: string
  text: string
}
/** The failures that are told apart, in the order they are asked about. */
const FAILURES: { fits: (failure: Failure) => boolean; kind: MailError['kind']; words: string }[] = [
  {
    fits: ({ authenticationFailed, text }) => authenticationFailed || /AUTHENTICATIONFAILED|WEBALERT|invalid credentials|application-specific password|log in via your web browser/i.test(text),
    kind: 'access', words: 'Gmail did not accept the sign-in. Check the account and its app password.'
  },
  {
    fits: ({ text }) => /not enabled for imap|imap.*disabled|disabled for your domain/i.test(text),
    kind: 'access', words: 'Gmail does not let programs read this mailbox over IMAP. Turn IMAP on in the settings of Gmail.'
  },
  {
    fits: ({ code, text }) => /ETHROTTLE/.test(code) || /too many simultaneous|bandwidth|throttl|rate limit|OVERQUOTA/i.test(text),
    kind: 'busy', words: 'Gmail asks to slow down. The check goes on later from the same place.'
  },
  {
    fits: ({ code, text }) => /^(?:ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|NoConnection|EConnectionClosed|CONNECT_TIMEOUT|UPGRADE_TIMEOUT|GREETING_TIMEOUT)/i.test(code) || /timeout|timed out|connection|socket|getaddrinfo/i.test(text),
    kind: 'network', words: 'The mailbox could not be reached. What was not read stays not read.'
  }
]

/** What went wrong, in words without an address, a server's own text or a word of a message. */
export function mailError(error: unknown): MailError {
  if (error instanceof MailError) return error
  const e = (error && typeof error === 'object' ? error : {}) as Record<string, unknown>
  const failure: Failure = { authenticationFailed: e.authenticationFailed === true, code: word(e.code), text: `${word(e.serverResponseCode)} ${word(e.responseText)} ${word(e.message)}` }
  const known = FAILURES.find(({ fits }) => fits(failure))
  return known ? new MailError(known.kind, known.words, { cause: error }) : new MailError('refused', 'Gmail refused the request.', { cause: error })
}

const flat = (text: string): string => text.replace(/[\r\n]+/g, ' ').trim()
/** Words outside of plain letters are written the way a header allows (RFC 2047), in pieces a mail server accepts. */
export function headerWords(raw: string): string {
  const text = flat(raw)
  if (/^[\x20-\x7e]*$/.test(text)) return text
  const pieces: string[] = []
  let piece = ''
  for (const char of text) {
    if (Buffer.byteLength(piece + char) > 42) { pieces.push(piece); piece = '' }
    piece += char
  }
  return [...pieces, piece].map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ')
}
const ID = /^<[^<>\s@]+@[^<>\s@]+>$/
/** One plain-text letter to one person: no copies, no attachments, nothing hidden. */
export function draftSource(draft: NewDraft, date: Date): string {
  const address = (raw: string): string => { if (!/^[^\s<>,;"]+@[^\s<>,;"]+$/.test(raw)) throw new MailError('refused', 'The address of the letter cannot be used.'); return raw }
  const name = flat(draft.fromName)
  const shown = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/(["\\])/g, '\\$1')}"` : headerWords(name)
  const references = (draft.references ?? []).filter((id) => ID.test(id))
  return [
    `From: ${name ? `${shown} ` : ''}<${address(draft.from)}>`, `To: <${address(draft.to)}>`, `Subject: ${headerWords(draft.subject)}`, `Date: ${date.toUTCString().replace('GMT', '+0000')}`, `Message-ID: ${draft.messageId}`,
    ...(draft.inReplyTo && ID.test(draft.inReplyTo) ? [`In-Reply-To: ${draft.inReplyTo}`] : []), ...(references.length ? [`References: ${references.join('\r\n ')}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
    (Buffer.from(draft.text.replace(/\r?\n/g, '\r\n')).toString('base64').match(/.{1,76}/g) ?? []).join('\r\n'), ''
  ].join('\r\n')
}

export function headersOf(raw: Buffer | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const line of (raw?.toString('utf8') ?? '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const at = line.indexOf(':')
    if (at > 0) headers[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim()
  }
  return headers
}
const idsIn = (text: string | undefined): string[] => text?.match(/<[^<>\s]+>/g) ?? []

/** What a mail server says about a letter it could not deliver. */
const REPORT_TYPES = ['message/delivery-status', 'text/rfc822-headers', 'message/global-delivery-status']

/** The parts that hold words: the plain text, else the page made plain, and the report of a mail server. An attachment is never fetched. */
export function wordParts(root: MessageStructureObject | undefined): { part: string; type: string }[] {
  const plain: { part: string; type: string }[] = [], html: { part: string; type: string }[] = [], report: { part: string; type: string }[] = []
  const walk = (node: MessageStructureObject): void => {
    const type = (node.type ?? '').toLowerCase()
    const part = { part: node.part ?? '1', type }
    if (node.disposition?.toLowerCase() !== 'attachment') {
      if (type === 'text/plain') plain.push(part)
      else if (type === 'text/html') html.push(part)
    }
    if (REPORT_TYPES.includes(type)) report.push(part)
    // The letter inside a report is somebody's message of its own: only the report about it is read.
    if (type !== 'message/rfc822') node.childNodes?.forEach(walk)
  }
  if (root) walk(root)
  return [...(plain.length ? plain : html).slice(0, 3), ...report.slice(0, 3)]
}

/** What is looked for, each by itself: any of them is enough. */
function alternativesOf(query: MailQuery): SearchObject[] {
  return [
    ...(query.threads ?? []).map((threadId): SearchObject => ({ threadId })), ...(query.from ?? []).map((from): SearchObject => ({ from: from.replace(/^@/, '') })),
    ...(query.to ?? []).map((to): SearchObject => ({ to: to.replace(/^@/, '') })), ...(query.messageIds ?? []).map((id): SearchObject => ({ header: { 'message-id': id.replace(/^<|>$/g, '') } }))
  ]
}
/** The days asked about, one more on each side. */
function daysOf(query: MailQuery): SearchObject {
  return {
    ...(query.since ? { since: new Date(Date.parse(query.since) - DAY_MS) } : {}),
    ...(query.before ? { before: new Date(Date.parse(query.before) + DAY_MS) } : {})
  }
}
function stopIfAsked(query: MailQuery): void {
  if (query.signal?.aborted) throw new MailError('stopped', 'Stopped.')
}

function peopleOf(list: MessageAddressObject[] | undefined): { address: string; name: string }[] {
  return (list ?? []).map((p) => ({ address: (p.address ?? '').trim().toLowerCase(), name: flat(p.name ?? '') })).filter((p) => p.address)
}
/** How the letter names itself and the letters it answers. */
function threadingOf(envelope: MessageEnvelopeObject, headers: Record<string, string>): Pick<MailItem, 'messageId' | 'inReplyTo' | 'references'> {
  return { messageId: envelope.messageId?.trim() || null, inReplyTo: idsIn(headers['in-reply-to'] ?? envelope.inReplyTo)[0] ?? null, references: idsIn(headers.references) }
}
/** The message without its words, which are fetched apart. */
function itemOf(m: FetchMessageObject): MailItem {
  const envelope: MessageEnvelopeObject = m.envelope ?? {}
  const headers = headersOf(m.headers), from = peopleOf(envelope.from)[0] ?? { address: '', name: '' }, to = peopleOf(envelope.to)
  return {
    uid: m.uid, gmailId: m.emailId ?? null, threadId: m.threadId ?? null, ...threadingOf(envelope, headers),
    from: from.address, fromName: from.name, to: to.map((p) => p.address), toNames: to.map((p) => p.name), cc: [...peopleOf(envelope.cc), ...peopleOf(envelope.bcc)].map((p) => p.address),
    subject: flat(envelope.subject ?? ''), at: new Date(m.internalDate || envelope.date || 0).toISOString(), headers, contentType: m.bodyStructure?.type ?? '', text: ''
  }
}

class Session implements MailSession {
  readonly missing: MailArea[]
  constructor(private readonly client: ImapFlow, private readonly folders: ListResponse[], readonly account: string) {
    this.missing = (Object.keys(USES) as MailArea[]).filter((area) => !this.folder(USES[area]))
  }
  private folder(use: string): string | null {
    return this.folders.find((f) => f.specialUse === use)?.path ?? null
  }

  async find(query: MailQuery): Promise<MailItem[]> {
    const alternatives = alternativesOf(query)
    // Nothing to look for is no message, never the whole mailbox.
    if (alternatives.length === 0) return []
    // Where Gmail does not show "All mail", the inbox is read and the session says what is missing.
    const path = this.folder(USES[query.area]) ?? (query.area === 'all' ? 'INBOX' : null)
    if (!path) return []
    const lock = await this.client.getMailboxLock(path, { readOnly: true })
    try {
      return await this.read(await this.search(alternatives, daysOf(query)), query)
    } finally {
      lock.release()
    }
  }
  /** The messages of the open folder that fit any of the alternatives, the oldest first. */
  private async search(alternatives: SearchObject[], days: SearchObject): Promise<number[]> {
    const uids = new Set<number>()
    for (let i = 0; i < alternatives.length; i += 10) {
      const some = alternatives.slice(i, i + 10)
      const found = await this.client.search({ ...days, ...(some.length > 1 ? { or: some } : some[0]) }, { uid: true })
      if (!Array.isArray(found)) throw new MailError('refused', 'Gmail refused the search.')
      for (const uid of found) uids.add(uid)
    }
    return [...uids].sort((a, b) => a - b)
  }
  private async read(uids: number[], query: MailQuery): Promise<MailItem[]> {
    const items: MailItem[] = []
    for (let i = 0; i < uids.length; i += 50) {
      stopIfAsked(query)
      const messages = await this.client.fetchAll(uids.slice(i, i + 50).join(','), { uid: true, envelope: true, internalDate: true, bodyStructure: true, threadId: true, headers: HEADERS }, { uid: true })
      for (const message of messages) {
        stopIfAsked(query)
        const item = itemOf(message)
        if (!this.wanted(item, query)) continue
        if (query.text) item.text = await this.words(message)
        items.push(item)
        query.onProgress?.(items.length)
      }
    }
    return items
  }
  /** The server matches parts of words; only what really fits the question is taken. */
  private wanted(item: MailItem, q: MailQuery): boolean {
    const fits = (address: string, want: string): boolean => { const w = want.toLowerCase(), host = address.slice(address.lastIndexOf('@') + 1), d = w.replace(/^@/, ''); return w.startsWith('@') || (!w.includes('@') && w.includes('.')) ? host === d || host.endsWith(`.${d}`) : w.includes('@') ? address === w : address.startsWith(w) }
    const bare = (id: string | null): string => (id ?? '').replace(/^<|>$/g, '').toLowerCase()
    return Boolean((item.threadId && q.threads?.includes(item.threadId)) || q.from?.some((w) => fits(item.from, w)) || q.to?.some((w) => [...item.to, ...item.cc].some((a) => fits(a, w))) || q.messageIds?.some((id) => bare(id) === bare(item.messageId)))
  }
  private async words(m: FetchMessageObject): Promise<string> {
    const texts: string[] = []
    for (const { part, type } of wordParts(m.bodyStructure)) {
      const { content } = await this.client.download(String(m.uid), part, { uid: true, maxBytes: MAX_PART })
      if (!content) continue
      const chunks: Buffer[] = []
      for await (const chunk of content) chunks.push(Buffer.from(chunk as Uint8Array))
      const text = Buffer.concat(chunks).toString('utf8')
      texts.push(type === 'text/html' ? htmlToPlain(text) : text)
    }
    return texts.join('\n\n').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ').trim()
  }

  async addDraft(draft: NewDraft): Promise<void> {
    const path = this.folder('\\Drafts')
    if (!path) throw new MailError('refused', 'Gmail does not show the drafts over IMAP. Turn on the Drafts folder for IMAP in the settings of Gmail.')
    if (!(await this.client.append(path, draftSource(draft, new Date()), ['\\Draft', '\\Seen']))) throw new MailError('refused', 'Gmail did not take the draft.')
  }
  async removeDraft(uid: number): Promise<void> {
    const drafts = this.folder('\\Drafts'), trash = this.folder('\\Trash')
    if (!drafts || !trash) throw new MailError('refused', 'Gmail does not show its trash over IMAP, so the former draft stays.')
    const lock = await this.client.getMailboxLock(drafts)
    try {
      if (!(await this.client.messageMove(String(uid), trash, { uid: true }))) throw new MailError('refused', 'The former draft could not be moved to the trash.')
    } finally {
      lock.release()
    }
  }
}

export class GmailOutreachMail implements OutreachMailPort {
  /** A test points it at a server of its own. */
  constructor(private readonly server: { host: string; port: number; secure: boolean } = { host: HOST, port: 993, secure: true }) {}

  async open<T>(login: MailLogin, work: (session: MailSession) => Promise<T>): Promise<T> {
    const client = new ImapFlow({ ...this.server, auth: { user: login.user, pass: login.password }, logger: false, connectionTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, socketTimeout: 120_000, ...(this.server.secure ? {} : { doSTARTTLS: false }) })
    // An error of the connection outside of a call also ends the call; without a listener it would end the application.
    client.on('error', () => undefined)
    try {
      await client.connect()
      // The library answers with the name or only with "yes"; an app password opens one account, so the one the server accepted is the one asked for.
      const account = (typeof client.authenticated === 'string' ? client.authenticated : client.authenticated ? login.user : '').trim().toLowerCase()
      return await work(new Session(client, await client.list(), account))
    } catch (error) {
      // What the core refuses itself (a wrong state, a changed mailbox) keeps its own words.
      if (error instanceof Error && error.name === 'ApiError') throw error
      throw mailError(error)
    } finally {
      await client.logout().catch(() => client.close())
    }
  }
}
