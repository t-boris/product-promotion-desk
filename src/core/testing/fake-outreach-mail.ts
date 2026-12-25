// A mailbox in memory that behaves as Gmail does for the work with companies: folders, threads, drafts edited or sent by a person, and the ways a
// connection fails. It counts every write, so a test can say that nothing was written.
import { MailError, type MailArea, type MailItem, type MailLogin, type MailQuery, type MailSession, type NewDraft, type OutreachMailPort } from '../outreach/mail-port'

export interface FakeMessage extends MailItem { area: MailArea | 'trash' }

/** "All mail" of Gmail holds the sent letters and the drafts too, but not the trash. */
const inArea = (m: FakeMessage, area: MailArea): boolean => (area === 'all' ? m.area === 'all' || m.area === 'sent' || m.area === 'drafts' : m.area === area)

const inTime = (m: FakeMessage, q: MailQuery): boolean => (!q.since || m.at >= q.since) && (!q.before || m.at <= q.before)

/** Whether an address is the one searched for: `want` is a domain (with or without its @), a whole address, or the beginning of one. */
function fits(address: string, want: string): boolean {
  if (want.startsWith('@') || (!want.includes('@') && want.includes('.'))) return address.endsWith(`@${want.replace('@', '')}`)
  return want.includes('@') ? address === want : address.startsWith(want)
}

/** A search names threads, senders, recipients or letters; one of them is enough. */
const isAskedFor = (m: FakeMessage, q: MailQuery): boolean =>
  Boolean(q.threads?.includes(m.threadId ?? '') || q.from?.some((w) => fits(m.from, w)) || q.to?.some((w) => [...m.to, ...m.cc].some((a) => fits(a, w))) || q.messageIds?.includes(m.messageId ?? ''))

export class FakeOutreachMail implements OutreachMailPort {
  messages: FakeMessage[] = []
  /** The account the provider lets in, whatever was asked for. */
  letsIn: string | null = null
  refusesPassword = false
  offline = false
  missing: MailArea[] = []
  /** Fails the n-th call of the kind named, once. `after` lets the write happen first: the answer is lost, not the draft. */
  breakAt: { call: 'find' | 'addDraft'; n: number; after?: boolean; kind?: 'network' | 'busy' | 'refused' } | null = null
  readonly calls = { open: 0, find: 0, addDraft: 0, removeDraft: 0 }
  /** What every search asked for, so a test can see that nothing else was looked at. */
  readonly asked: MailQuery[] = []
  onFind: ((query: MailQuery) => void | Promise<void>) | null = null
  private next = 1

  constructor(private readonly now: () => string) {}

  put(area: FakeMessage['area'], message: Partial<MailItem>): FakeMessage {
    const n = this.next++
    const full: FakeMessage = {
      uid: n, gmailId: `g${n}`, threadId: `t${n}`, messageId: `<m${n}@example.net>`, inReplyTo: null, references: [], from: '', fromName: '', to: [], toNames: [], cc: [], subject: '', at: this.now(), headers: {}, contentType: 'text/plain', text: '', ...message, area
    }
    this.messages.push(full)
    return full
  }
  /** Somebody writes back in the thread of `to`. */
  reply(to: FakeMessage, text: string, more: Partial<MailItem> = {}): FakeMessage {
    return this.put('all', { threadId: to.threadId, inReplyTo: to.messageId, references: to.messageId ? [to.messageId] : [], from: to.to[0]!, to: [to.from], subject: `Re: ${to.subject}`, text, ...more })
  }
  bounce(of: FakeMessage, action: 'failed' | 'delayed', more: Partial<MailItem> = {}): FakeMessage {
    return this.put('all', { threadId: of.threadId, from: 'mailer-daemon@googlemail.com', to: [of.from], contentType: 'multipart/report', subject: action === 'failed' ? 'Delivery Status Notification (Failure)' : 'Delivery Status Notification (Delay)', text: `Final-Recipient: rfc822; ${of.to[0]}\nAction: ${action}\nStatus: ${action === 'failed' ? '5.1.1' : '4.4.1'}\nMessage-ID: ${of.messageId}`, ...more })
  }
  /** The owner presses Send in Gmail: the draft leaves the drafts and stands in the sent mail. */
  sendDraft(draft: FakeMessage): void { draft.area = 'sent'; draft.at = this.now() }
  drafts(): FakeMessage[] { return this.messages.filter((m) => m.area === 'drafts') }

  private broken(call: 'find' | 'addDraft', after: boolean): void {
    const b = this.breakAt
    if (!b || b.call !== call || Boolean(b.after) !== after || this.calls[call] !== b.n) return
    this.breakAt = null
    throw new MailError(b.kind ?? 'network', 'The mailbox could not be reached. What was not read stays not read.')
  }

  async open<T>(login: MailLogin, work: (session: MailSession) => Promise<T>): Promise<T> {
    this.calls.open += 1
    if (this.offline) throw new MailError('network', 'The mailbox could not be reached. What was not read stays not read.')
    if (this.refusesPassword) throw new MailError('access', 'Gmail did not accept the sign-in. Check the account and its app password.')
    return work({
      account: this.letsIn ?? login.user, missing: this.missing,
      find: (query) => this.search(query),
      addDraft: (draft) => this.keepDraft(draft),
      removeDraft: (uid) => this.trashDraft(uid)
    })
  }

  private async search(q: MailQuery): Promise<MailItem[]> {
    this.calls.find += 1
    this.asked.push(q)
    await this.onFind?.(q)
    this.broken('find', false)
    return this.messages.filter((m) => inArea(m, q.area) && inTime(m, q) && isAskedFor(m, q)).map(({ area: _area, ...m }) => ({ ...m, text: q.text ? m.text : '' }))
  }

  private async keepDraft(d: NewDraft): Promise<void> {
    this.calls.addDraft += 1
    this.broken('addDraft', false)
    const thread = this.messages.find((m) => m.messageId === d.inReplyTo)?.threadId
    // Gmail breaks long lines of a letter; the application must not take that for an edit.
    this.put('drafts', { messageId: d.messageId, inReplyTo: d.inReplyTo ?? null, references: d.references ?? [], from: d.from, fromName: d.fromName, to: [d.to], subject: d.subject, text: d.text.replace(/(.{60,72}) /g, '$1\r\n'), ...(thread ? { threadId: thread } : {}) })
    this.broken('addDraft', true)
  }

  private async trashDraft(uid: number): Promise<void> {
    this.calls.removeDraft += 1
    const draft = this.messages.find((m) => m.uid === uid && m.area === 'drafts')
    if (!draft) throw new Error('A message that is no draft was to be removed')
    draft.area = 'trash'
  }
}
