// The application's own drafts of the letters in the mailbox (REQ-031). A draft is written, read again and compared before it counts as saved; what
// the owner changed or sent in Gmail is never written over without their word.
import { randomUUID } from 'node:crypto'
import { ApiError } from '../../shared/api'
import type { CampaignRef, DraftPlanRow, LetterVersion } from '../../shared/outreach'
import { difference, grownFrom, sameLetter } from '../../shared/outreach-letters'
import type { Id } from '../../shared/types'
import { reasonOf, type OutreachBase } from './base'
import { recipientOf, type LetterChecks, type LetterContext } from './letter-checks'
import { addVersion } from './letter-versions'
import { MailError, type MailItem, type MailSession } from './mail-port'
import type { OutreachMailbox } from './mailbox'
import { bareId } from './reading'
import type { DraftData, StoredLetter } from './store'

export interface DraftComparison { found: boolean; lines: ReturnType<typeof difference>; subject: string }
/** What the owner says about a draft that was changed or is gone: take the text of Gmail, write ours over it, or forget the draft. */
export type DraftDecision = 'gmail' | 'mine' | 'gone'

/** One letter on its way into the mailbox, as it stood when the write began. */
interface Writing {
  ref: CampaignRef
  session: MailSession
  letter: StoredLetter
  last: LetterVersion
  from: string
  to: string
}

/** The states of a draft that wait for the owner's word before anything is written. */
const WAITS: Partial<Record<DraftData['state'], string>> = {
  conflict: 'The text was changed in Gmail. Compare the two first.', missing: 'Its draft is gone from Gmail. Say what happened to it first.'
}

const holdsSaved = (item: MailItem, draft: DraftData): boolean => sameLetter(item.text, draft.savedText) && item.subject.trim() === draft.savedSubject.trim()
const asWritten = (item: MailItem, draft: DraftData): boolean => draft.savedText !== '' && holdsSaved(item, draft)
const isMessageOf = (item: MailItem, draft: DraftData): boolean => bareId(item.messageId) === bareId(draft.messageId)

/** Whether nothing of the owner's is lost when this draft is replaced. `over`: the text in Gmail the owner has seen and agreed to replace. */
function replaceable(item: MailItem, draft: DraftData, over: string | undefined): boolean {
  if (asWritten(item, draft)) return true
  if (over !== undefined && sameLetter(item.text, over)) return true
  // The attempt broke off before the new draft was there: this is the one it had to take away.
  return !isMessageOf(item, draft) && Boolean(draft.replaces) && bareId(item.messageId) === bareId(draft.replaces) && draft.state === 'unknown'
}

/** Whether Gmail holds the letter exactly as it was handed over. */
function arrived(item: MailItem, { from, to, last }: Writing): boolean {
  const addressed = item.from === from && item.to.length === 1 && item.to[0] === to && item.cc.length === 0
  return addressed && item.subject.trim() === last.subject.trim() && sameLetter(item.text, last.body)
}

/** Whether the letter of a draft that is no longer among the drafts was sent. */
async function wasSent(session: MailSession, draft: DraftData, to: string): Promise<boolean> {
  const sent = await session.find({ area: 'sent', messageIds: [draft.messageId], ...(draft.threadId ? { threads: [draft.threadId] } : {}) })
  return sent.some((i) => i.to.includes(to) && i.at >= draft.at.slice(0, 10))
}

/** What became of a draft: changed in Gmail, gone, sent, or as it was. */
async function stateNow(session: MailSession, draft: DraftData, item: MailItem | null, to: string): Promise<DraftData['state']> {
  if (item) {
    if (bareId(item.messageId) !== bareId(draft.replaces) && holdsSaved(item, draft)) return 'saved'
    return draft.state === 'unknown' ? 'unknown' : 'conflict'
  }
  if (await wasSent(session, draft, to)) return 'sent'
  return draft.state === 'unknown' || draft.state === 'failed' ? 'failed' : 'missing'
}

async function dropOld(session: MailSession, draft: Pick<DraftData, 'messageId' | 'replaces'>): Promise<void> {
  if (!draft.replaces || bareId(draft.replaces) === bareId(draft.messageId)) return
  for (const item of await session.find({ area: 'drafts', messageIds: [draft.replaces] })) if (bareId(item.messageId) === bareId(draft.replaces)) await session.removeDraft(item.uid)
}

export class OutreachDrafts {
  constructor(private readonly base: OutreachBase, private readonly checks: LetterChecks, private readonly mailbox: OutreachMailbox) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  /** What a press on "Save drafts" would do, letter by letter, with the reason for every one it leaves out. */
  plan(ref: CampaignRef, letterIds: Id[]): DraftPlanRow[] {
    this.base.active(ref)
    const context = this.checks.context(ref)
    return [...new Set(letterIds)].map((id) => this.planOne(context, this.store.letter(ref.campaignId, id)))
  }
  private planOne(context: LetterContext, letter: StoredLetter): DraftPlanRow {
    const { draft } = letter
    const company = context.companies.find((c) => c.id === letter.companyId)!
    const row = { letterId: letter.id, company: company.name, to: recipientOf(company, letter), problems: this.checks.problems(context, letter) }
    const why = this.checks.stands(context.ref, context, letter) ?? (draft && WAITS[draft.state])
    if (why) return { ...row, action: 'skip', reason: why }
    if (draft?.state === 'saved' && draft.version === letter.versions.at(-1)!.n && !draft.replaces) return { ...row, action: 'same', reason: '' }
    return { ...row, action: draft && draft.state !== 'failed' ? 'update' : 'new', reason: '' }
  }
  private drafting(ref: CampaignRef): void {
    this.base.active(ref)
    const mailbox = this.store.mailbox(ref.productId)
    if (mailbox.state !== 'connected') throw new ApiError('not_connected', 'Connect the working mailbox first.')
    if (!mailbox.drafts) throw new ApiError('invalid_state', 'Writing drafts is off. Turn it on in the mailbox card first.')
  }

  save(ref: CampaignRef, letterIds: Id[]): void {
    this.drafting(ref)
    const wanted = this.plan(ref, letterIds).filter((r) => r.action === 'new' || r.action === 'update')
    if (wanted.length === 0) throw new ApiError('invalid_state', 'None of these letters can be saved as a draft now.')
    this.base.start(ref, 'drafts', wanted.length, ({ signal, step }) => this.mailbox.open(ref, async (session) => {
      for (const [index, row] of wanted.entries()) {
        step(index, row.company)
        if (signal.aborted) throw new MailError('stopped', 'Stopped.')
        await this.one(ref, session, row.letterId)
        step(index + 1, row.company)
      }
    }))
  }

  /** The application's own draft of a letter as the mailbox holds it now: by its Message-ID, else by its thread, recipient and words. */
  private async current(productId: Id, session: MailSession, draft: DraftData, to: string): Promise<MailItem | null> {
    const ids = [draft.messageId, ...(draft.replaces ? [draft.replaces] : [])]
    const byId = await session.find({ area: 'drafts', messageIds: ids, text: true })
    const mine = byId.find((i) => isMessageOf(i, draft)) ?? byId[0]
    if (mine) return mine
    if (!draft.threadId) return null
    // Gmail gives an edited draft a new id and keeps its thread. The owner may have begun a letter of their own there: what does not come from our
    // text is not ours, so it is neither compared nor replaced, and the owner is asked what became of our draft.
    const { postal, optOut, signature } = this.store.brand(productId)
    return (await session.find({ area: 'drafts', threads: [draft.threadId], text: true })).find((i) => i.to.length === 1 && i.to[0] === to && grownFrom(draft.savedText, i.text, [postal, optOut, signature])) ?? null
  }

  /** Whether drafts may still be written into the very mailbox that is open. */
  private writable(ref: CampaignRef, session: MailSession): boolean {
    const { drafts, connected } = this.store.mailbox(ref.productId)
    return this.store.campaign(ref).state === 'active' && drafts && connected === session.account
  }
  /** Refuses to write over a draft for a letter that may not be in the mailbox now. */
  private mustStand(ref: CampaignRef, letter: StoredLetter): void {
    const bar = this.checks.stands(ref, this.checks.context(ref), letter)
    if (bar) throw new ApiError('invalid_state', bar)
  }

  /** Writes one letter as a draft. `over`: the text in Gmail the owner has seen and agreed to replace. */
  private async one(ref: CampaignRef, session: MailSession, letterId: Id, over?: string): Promise<void> {
    // Everything is asked again right before the write: the mailbox, the permission, the ban, the check of the text and the version.
    const mailbox = this.store.mailbox(ref.productId)
    if (!this.writable(ref, session) || mailbox.state !== 'connected') throw new MailError('stopped', 'The mailbox or the campaign was changed. Nothing more was written.')
    const letter = this.store.letter(ref.campaignId, letterId)
    const row = this.plan(ref, [letterId])[0]!
    if (over !== undefined) this.mustStand(ref, letter)
    else if (row.action !== 'new' && row.action !== 'update') return
    const writing: Writing = { ref, session, letter, last: letter.versions.at(-1)!, from: mailbox.alias || mailbox.connected, to: row.to }
    const { settled, replaces } = await this.former(writing, over)
    // Reading the mailbox takes time: a ban, a pause or a correction made meanwhile holds for this write as well.
    if (settled || !this.stillWanted(writing)) return
    await this.put(writing, replaces)
  }
  private stillWanted({ ref, session, letter, last }: Writing): boolean {
    if (!this.writable(ref, session)) return false
    const now = this.store.letter(ref.campaignId, letter.id)
    return !this.checks.stands(ref, this.checks.context(ref), now) && now.versions.at(-1)!.n === last.n
  }
  private mark({ ref, session, letter, last }: Writing, patch: Partial<DraftData>): void {
    this.store.setDraft(letter.id, { state: 'unknown', version: last.n, detail: '', messageId: '', threadId: null, savedText: '', savedSubject: '', replaces: null, ...(this.store.letter(ref.campaignId, letter.id).draft ?? {}), mailbox: session.account, at: this.store.now(), ...patch })
    this.base.changed()
  }

  /**
   * The draft written before, looked at before a new one takes its place. Settled: what was found is written down and nothing is to be written.
   * `replaces`: the Message-ID of the draft that stands there.
   */
  private async former(writing: Writing, over: string | undefined): Promise<{ settled: boolean; replaces: string | null }> {
    const { ref, session, letter: { draft: before }, last, to } = writing
    if (!before) return { settled: false, replaces: null }
    const old = await this.current(ref.productId, session, before, to)
    if (!old) {
      if (over !== undefined) throw new ApiError('not_found', 'The draft is no longer in Gmail.')
      return { settled: await this.settleGone(writing, before), replaces: null }
    }
    if (isMessageOf(old, before) && asWritten(old, before) && before.version === last.n && sameLetter(old.text, last.body)) {
      // The attempt that broke off had worked: nothing is written twice.
      await dropOld(session, before)
      this.mark(writing, { state: 'saved', threadId: old.threadId, replaces: null, detail: '' })
      return { settled: true, replaces: null }
    }
    const settled = !replaceable(old, before, over)
    if (settled) this.mark(writing, { state: 'conflict', detail: '' })
    return { settled, replaces: old.messageId }
  }
  /** It was there once and is gone: sent, or only the owner knows why. One that was never confirmed was never written, so it is written now. */
  private async settleGone(writing: Writing, before: DraftData): Promise<boolean> {
    const sent = await wasSent(writing.session, before, writing.to)
    if (!sent && before.state !== 'saved') return false
    this.mark(writing, { state: sent ? 'sent' : 'missing', detail: '' })
    return true
  }

  /** Puts the letter into the mailbox, reads it back and only then takes away the draft it replaces. */
  private async put(writing: Writing, replaces: string | null): Promise<void> {
    const { ref, session, letter, last, from, to } = writing
    const inReplyTo = this.answeredMessage(ref, letter)
    const messageId = `<${randomUUID()}@${session.account.split('@')[1]}>`
    // Written down before the mailbox is touched: after a break the next attempt looks for this very message first.
    this.mark(writing, { state: 'unknown', version: last.n, messageId, threadId: null, savedText: last.body, savedSubject: last.subject, replaces, detail: '' })
    const brand = this.store.brand(ref.productId)
    try {
      await session.addDraft({ from, fromName: brand.founder || brand.publicName, to, subject: last.subject, text: last.body, messageId, inReplyTo, references: inReplyTo ? [inReplyTo] : [] })
    } catch (error) {
      if (error instanceof MailError && error.kind === 'refused') return this.mark(writing, { state: 'failed', detail: reasonOf(error) })
      throw error
    }
    const [now] = await session.find({ area: 'drafts', messageIds: [messageId], text: true })
    if (!now) return
    if (!arrived(now, writing)) return this.mark(writing, { state: 'conflict', threadId: now.threadId, detail: 'What Gmail holds differs from the letter.' })
    await dropOld(session, { messageId, replaces })
    this.mark(writing, { state: 'saved', threadId: now.threadId, replaces: null, detail: '' })
  }

  /** The Message-ID of the sent letter this one continues; null when it continues none. */
  private answeredMessage(ref: CampaignRef, letter: StoredLetter): string | null {
    if (!letter.replyTo) return null
    return this.store.sends(ref.campaignId).find((s) => s.id === letter.replyTo)?.messageId ?? null
  }

  /** A letter with its draft; refuses a letter that has none. */
  private drafted(ref: CampaignRef, letterId: Id): { letter: StoredLetter; draft: DraftData } {
    const letter = this.store.letter(ref.campaignId, letterId)
    if (!letter.draft) throw new ApiError('invalid_state', 'This letter has no draft in Gmail yet.')
    return { letter, draft: letter.draft }
  }
  private recipient(ref: CampaignRef, letter: StoredLetter): string {
    return recipientOf(this.store.company(ref.campaignId, letter.companyId), letter)
  }

  /** What stands in Gmail against what stands here, read when the owner asks and kept nowhere. */
  async compare(ref: CampaignRef, letterId: Id): Promise<DraftComparison> {
    this.base.active(ref)
    const { letter, draft } = this.drafted(ref, letterId)
    const to = this.recipient(ref, letter)
    const item = await this.mailbox.open(ref, (session) => this.current(ref.productId, session, draft, to))
    const last = letter.versions.at(-1)!
    return item ? { found: true, subject: item.subject, lines: difference(last.body, item.text) } : { found: false, subject: '', lines: [] }
  }

  /** The owner's decision about a draft that was changed or is gone. */
  async resolve(ref: CampaignRef, letterId: Id, decision: DraftDecision): Promise<void> {
    this.base.active(ref)
    const { letter, draft } = this.drafted(ref, letterId)
    if (decision === 'gone') return this.forget(ref, letter, draft)
    if (decision === 'mine') {
      this.drafting(ref)
      // Asked before the mailbox is opened, and once more right before the write: the draft keeps its state until every check has passed.
      this.mustStand(ref, letter)
    }
    if (this.base.jobs.has(ref.campaignId)) throw new ApiError('busy', 'Something is still running in this campaign. Wait or press Stop.')
    const to = this.recipient(ref, letter)
    await this.mailbox.open(ref, async (session) => {
      const item = await this.current(ref.productId, session, draft, to)
      if (!item) throw new ApiError('not_found', 'The draft is no longer in Gmail.')
      if (decision === 'mine') return this.one(ref, session, letterId, item.text)
      this.takeFromGmail(letter, draft, item)
    })
    this.base.changed()
  }
  private async forget(ref: CampaignRef, letter: StoredLetter, draft: DraftData): Promise<void> {
    if (draft.state !== 'missing' && draft.state !== 'failed' && draft.state !== 'unknown') throw new ApiError('invalid_state', 'The draft is still in Gmail.')
    // Looked for once more: what is still there is not forgotten.
    const to = this.recipient(ref, letter)
    if (await this.mailbox.open(ref, (session) => this.current(ref.productId, session, draft, to))) throw new ApiError('invalid_state', 'The draft is in Gmail. Compare it with the letter.')
    this.store.setDraft(letter.id, null)
    this.base.changed()
  }
  /** The text of Gmail becomes the newest version of the letter, and the draft is known as it stands there. */
  private takeFromGmail(letter: StoredLetter, draft: DraftData, item: MailItem): void {
    const last = letter.versions.at(-1)!
    addVersion(this.store, letter, { subject: item.subject, body: item.text.trim(), origin: 'gmail', offerVersion: last.offerVersion })
    this.store.setDraft(letter.id, { ...draft, state: 'saved', version: last.n + 1, at: this.store.now(), messageId: item.messageId ?? draft.messageId, threadId: item.threadId, savedText: item.text, savedSubject: item.subject, replaces: null, detail: '' })
  }

  /** Looks at every draft again, writes nothing: changed in Gmail, gone, sent, or as it was. */
  checkDrafts(ref: CampaignRef): void {
    this.base.active(ref)
    const letters = this.store.letters(ref.campaignId).filter((l) => l.draft && l.draft.state !== 'sent')
    if (letters.length === 0) throw new ApiError('invalid_state', 'There are no drafts in Gmail yet.')
    this.base.start(ref, 'drafts', letters.length, ({ signal, step }) => this.mailbox.open(ref, async (session) => {
      for (const [index, { id }] of letters.entries()) {
        if (signal.aborted) throw new MailError('stopped', 'Stopped.')
        const letter = this.store.letter(ref.campaignId, id), draft = letter.draft!
        const company = this.store.company(ref.campaignId, letter.companyId), to = recipientOf(company, letter)
        step(index, company.name)
        const item = await this.current(ref.productId, session, draft, to)
        const state = await stateNow(session, draft, item, to)
        this.store.setDraft(id, { ...draft, state, threadId: item?.threadId ?? draft.threadId, detail: state === 'failed' ? 'It was not written.' : '' })
        step(index + 1, company.name)
      }
    }))
  }
}
