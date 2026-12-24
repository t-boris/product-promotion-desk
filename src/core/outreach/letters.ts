// The letters of a campaign and the application's own drafts of them in the mailbox (REQ-029, REQ-031). A letter has versions; the owner approves
// one; an approved version that passes the checks may become a draft. A draft is written, read again and compared before it counts as saved.
import { randomUUID } from 'node:crypto'
import { ApiError } from '../../shared/api'
import { OUTREACH_LIMITS, type CampaignRef, type DraftPlanRow, type Letter, type LetterProblem, type LetterVersion } from '../../shared/outreach'
import { difference, grownFrom, letterProblems, sameLetter, withRequired } from '../../shared/outreach-letters'
import type { Id } from '../../shared/types'
import { holdsCredential } from '../assist/kit'
import type { OutreachAi } from './ai'
import { long, line, reasonOf, type OutreachBase } from './base'
import type { OutreachMailbox } from './mailbox'
import { MailError, type MailItem, type MailSession } from './mail-port'
import { bareId } from './reading'
import type { DraftData, StoredLetter } from './store'

export class OutreachLetters {
  constructor(private readonly base: OutreachBase, private readonly ai: OutreachAi, private readonly mailbox: OutreachMailbox) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  /** The letters of a campaign with what stands in the way of a draft, worked out anew from what is known now. */
  views(ref: CampaignRef): Letter[] {
    const context = this.context(ref)
    return this.store.letters(ref.campaignId).map(({ replyTo: _replyTo, draft, ...letter }) => ({
      ...letter, problems: this.problems(context, letter), draft: draft && { state: draft.state, version: draft.version, at: draft.at, detail: draft.detail }
    }))
  }
  private context(ref: CampaignRef): { ref: CampaignRef; brand: ReturnType<OutreachBase['store']['brand']>; offers: ReturnType<OutreachBase['store']['records']>; companies: ReturnType<OutreachBase['store']['companies']> } {
    return { ref, brand: this.store.brand(ref.productId), offers: this.store.records(ref.campaignId, 'offer'), companies: this.store.companies(ref.campaignId) }
  }
  private problems(c: ReturnType<OutreachLetters['context']>, letter: Pick<StoredLetter, 'companyId' | 'contactId' | 'kind' | 'versions' | 'facts'>): LetterProblem[] {
    const company = c.companies.find((x) => x.id === letter.companyId), version = letter.versions.at(-1)
    if (!company || !version) return []
    const contact = company.contacts.find((p) => p.id === letter.contactId) ?? null
    const offers = this.store.records(c.ref.campaignId, 'offer')
    const found = letterProblems(version, {
      brand: c.brand, offer: offers.find((o) => o.version === version.offerVersion) ?? offers.at(-1) ?? null, company, contact, others: c.companies.filter((x) => x.id !== company.id), facts: letter.facts,
      noContact: contact !== null && this.store.blocked(c.ref.productId, contact.email), kind: letter.kind
    })
    return holdsCredential(`${version.subject}\n${version.body}`) ? [...found, { code: 'secret', text: '' }] : found
  }
  private add(letter: StoredLetter, version: Omit<LetterVersion, 'n' | 'at' | 'approvedAt'>, facts = letter.facts): void {
    const { versions, reasons, replyTo } = letter
    this.store.setLetter(letter.id, { versions: [...versions, { ...version, n: (versions.at(-1)?.n ?? 0) + 1, at: this.store.now(), approvedAt: null }], facts, reasons, replyTo })
  }

  /** Why no letter may be prepared for this company now, or null. The do-not-contact list is asked first (REQ-027, REQ-034). */
  whyNot(ref: CampaignRef, companyId: Id, kind: 'first' | 'reply'): string | null {
    const company = this.store.company(ref.campaignId, companyId)
    const contact = company.contacts.find((c) => c.id === company.contactId)
    if (!contact?.email) return 'No recipient is chosen.'
    if (this.store.blocked(ref.productId, contact.email)) return 'This person asked not to be written to.'
    const heard = this.store.events(ref.campaignId).filter((e) => e.companyId === companyId && e.source === 'mail' && e.link !== 'dismissed')
    if (heard.some((e) => e.link === 'review' || (e.confirmedAt === null && e.labels.some((l) => l === 'refusal' || l === 'stop' || l === 'unclear')))) return 'A message of this company waits for your check.'
    if (heard.some((e) => e.labels.includes('refusal'))) return 'This company said no.'
    if (kind === 'first' && !company.again) {
      const before = this.base.earlier(ref, company)
      if (before.length) return before.some((e) => e.refused) ? 'This company said no in another campaign of the product. Say why you write again.' : 'Another campaign of the product wrote to this company already. Say why you write again.'
    }
    const sends = this.store.sends(ref.campaignId).filter((s) => s.companyId === companyId)
    if (kind === 'first' && sends.length > 0) return 'A letter to this company was sent already.'
    if (kind === 'reply' && !sends.some((s) => s.confirmedBy === 'provider' && s.to === contact.email)) return 'There is no sent letter to this person to continue from.'
    return null
  }

  /** The same for a letter that exists: it goes to the person it was written to, whoever is chosen now. */
  private barred(ref: CampaignRef, letter: Pick<StoredLetter, 'companyId' | 'contactId' | 'kind'>): string | null {
    const contact = this.store.company(ref.campaignId, letter.companyId).contacts.find((c) => c.id === letter.contactId)
    return contact && this.store.blocked(ref.productId, contact.email) ? 'This person asked not to be written to.' : this.whyNot(ref, letter.companyId, letter.kind)
  }

  write(ref: CampaignRef, companyIds: Id[]): void {
    const campaign = this.base.active(ref)
    const wanted = [...new Set(companyIds)].map((id) => this.store.company(ref.campaignId, id))
    const possible = wanted.filter((c) => this.whyNot(ref, c.id, 'first') === null)
    if (possible.length === 0) throw new ApiError('invalid_state', wanted[0] ? this.whyNot(ref, wanted[0].id, 'first')! : 'Choose the companies to write to.')
    this.base.start(ref, 'letters', possible.length, async ({ signal, step }) => {
      let failed: unknown = null
      for (const [index, company] of possible.entries()) {
        step(index, company.name)
        const brand = this.store.brand(ref.productId), offer = this.store.records(ref.campaignId, 'offer').at(-1) ?? null
        try {
          const written = await this.ai.write(campaign, brand, offer, company, signal)
          if (signal.aborted || this.whyNot(ref, company.id, 'first') !== null) continue
          const version = { subject: written.subject, body: withRequired(written.body, brand), origin: 'ai' as const, offerVersion: offer?.version ?? null }
          const contactId = this.store.company(ref.campaignId, company.id).contactId!
          const old = this.store.letters(ref.campaignId).find((l) => l.kind === 'first' && l.contactId === contactId)
          if (old) this.add({ ...old, reasons: written.reasons }, version, written.facts)
          else this.store.addLetter(ref.campaignId, { companyId: company.id, contactId, kind: 'first' }, { versions: [{ ...version, n: 1, at: this.store.now(), approvedAt: null }], facts: written.facts, reasons: written.reasons })
        } catch (error) {
          if (signal.aborted) throw error
          // One letter that did not come out leaves the others as they are.
          failed = error
        }
        this.base.changed()
      }
      if (failed) throw failed
    })
  }

  /** Another message to a company the owner wrote to, from the owner's own description. It asks for the thread, not for its words. */
  reply(ref: CampaignRef, companyId: Id, task: string): void {
    const campaign = this.base.active(ref)
    const said = long(task, 2000)
    if (!said) throw new ApiError('invalid_input', 'Say what the letter should be about. Leave out names and anything confidential.')
    const why = this.whyNot(ref, companyId, 'reply')
    if (why) throw new ApiError('invalid_state', why)
    const company = this.store.company(ref.campaignId, companyId)
    const send = this.store.sends(ref.campaignId).filter((s) => s.companyId === companyId && s.confirmedBy === 'provider' && s.to === company.contacts.find((c) => c.id === company.contactId)?.email).at(-1)!
    this.base.start(ref, 'letters', 1, async ({ signal, step }) => {
      step(0, company.name)
      const brand = this.store.brand(ref.productId), offer = this.store.records(ref.campaignId, 'offer').at(-1) ?? null
      const written = await this.ai.write(campaign, brand, offer, company, signal, said)
      if (signal.aborted || this.whyNot(ref, companyId, 'reply')) return
      this.store.addLetter(ref.campaignId, { companyId, contactId: company.contactId!, kind: 'reply' }, {
        versions: [{ n: 1, subject: /^re:/i.test(send.subject) ? send.subject : `Re: ${send.subject}`, body: withRequired(written.body, brand), origin: 'ai', offerVersion: offer?.version ?? null, at: this.store.now(), approvedAt: null }], facts: written.facts, reasons: written.reasons, replyTo: send.id
      })
    })
  }

  edit(ref: CampaignRef, letterId: Id, input: { subject: string; body: string }): void {
    this.base.editable(ref)
    const letter = this.store.letter(ref.campaignId, letterId), last = letter.versions.at(-1)!
    const subject = line(input.subject, 300), body = long(input.body, OUTREACH_LIMITS.letter)
    if (!body) throw new ApiError('invalid_input', 'The letter is empty.')
    if (subject === last.subject && body === last.body) return
    this.add(letter, { subject, body, origin: 'owner', offerVersion: this.store.records(ref.campaignId, 'offer').at(-1)?.version ?? last.offerVersion })
    this.base.changed()
  }
  rewrite(ref: CampaignRef, letterIds: Id[], how: 'formal' | 'another'): void {
    const campaign = this.base.active(ref)
    const wanted = [...new Set(letterIds)].map((id) => this.store.letter(ref.campaignId, id))
    if (wanted.length === 0) throw new ApiError('invalid_input', 'Choose the letters.')
    const letters = wanted.filter((l) => this.barred(ref, l) === null)
    if (letters.length === 0) throw new ApiError('invalid_state', this.barred(ref, wanted[0]!)!)
    this.base.start(ref, 'tone', letters.length, async ({ signal, step }) => {
      let failed: unknown = null
      for (const [index, { id }] of letters.entries()) {
        const letter = this.store.letter(ref.campaignId, id), last = letter.versions.at(-1)!, brand = this.store.brand(ref.productId)
        const company = this.store.company(ref.campaignId, letter.companyId)
        step(index, company.name)
        try {
          let body = last.body
          for (const part of [brand.optOut, brand.postal, brand.signature]) if (part.trim()) body = body.replace(part.trim(), '')
          const next = await this.ai.rewrite(campaign, brand, { subject: last.subject, body: body.trim(), facts: letter.facts }, company, how === 'formal' ? 'formal' : 'another', signal)
          const now = this.store.letter(ref.campaignId, id)
          // The owner edited the letter meanwhile: their text wins.
          if (signal.aborted || now.versions.at(-1)!.n !== last.n || this.barred(ref, now) !== null) continue
          this.add(now, { subject: letter.kind === 'reply' ? last.subject : next.subject, body: withRequired(next.body, brand), origin: how === 'formal' ? 'tone' : 'ai', offerVersion: last.offerVersion }, next.facts)
        } catch (error) {
          if (signal.aborted) throw error
          failed = error
        }
        this.base.changed()
      }
      if (failed) throw failed
    })
  }
  approve(ref: CampaignRef, letterIds: Id[]): void {
    this.base.editable(ref)
    const context = this.context(ref)
    let done = 0
    for (const id of new Set(letterIds)) {
      const { versions, facts, reasons, replyTo, ...letter } = this.store.letter(ref.campaignId, id)
      if (this.problems(context, { ...letter, versions, facts }).length > 0) continue
      this.store.setLetter(id, { versions: versions.map((v, i) => (i === versions.length - 1 ? { ...v, approvedAt: v.approvedAt ?? this.store.now() } : v)), facts, reasons, replyTo })
      done += 1
    }
    if (done === 0) throw new ApiError('invalid_state', 'Correct what is marked in the letter first.')
    this.base.changed()
  }
  restore(ref: CampaignRef, letterId: Id, n: number): void {
    this.base.editable(ref)
    const letter = this.store.letter(ref.campaignId, letterId), old = letter.versions.find((v) => v.n === n)
    if (!old) throw new ApiError('not_found', 'This version is no longer there.')
    this.add(letter, { subject: old.subject, body: old.body, origin: 'restored', offerVersion: old.offerVersion })
    this.base.changed()
  }
  /** Adds the postal address, the signature and the wording of refusal to the letters that lack them. The owner approves them again. */
  addMissing(ref: CampaignRef, letterIds: Id[]): void {
    this.base.editable(ref)
    const brand = this.store.brand(ref.productId)
    for (const id of new Set(letterIds)) {
      const letter = this.store.letter(ref.campaignId, id), last = letter.versions.at(-1)!, body = withRequired(last.body, brand)
      if (body !== last.body) this.add(letter, { subject: last.subject, body, origin: 'owner', offerVersion: last.offerVersion })
    }
    this.base.changed()
  }
  confirmFact(ref: CampaignRef, letterId: Id, index: number, source: string): void {
    this.base.editable(ref)
    const { versions, facts, reasons, replyTo } = this.store.letter(ref.campaignId, letterId)
    const said = line(source, 500)
    if (!facts[index] || !said) throw new ApiError('invalid_input', 'Say what confirms this statement.')
    this.store.setLetter(letterId, { versions, facts: facts.map((f, i) => (i === index ? { ...f, source: said, confirmed: true, by: 'owner' as const } : f)), reasons, replyTo })
    this.base.changed()
  }
  remove(ref: CampaignRef, letterId: Id): void {
    this.base.editable(ref)
    const { draft } = this.store.letter(ref.campaignId, letterId)
    if (draft && (draft.state === 'saved' || draft.state === 'unknown' || draft.state === 'conflict')) throw new ApiError('invalid_state', 'Its draft is in Gmail. Delete the draft there first, then check the drafts here.')
    this.store.removeLetter(ref.campaignId, letterId)
    this.base.changed()
  }

  // ───────────────────────────── drafts ─────────────────────────────

  /** Why this letter may not be written into the mailbox now, whatever stands there; null when it may. Asked for the plan and right before a write. */
  private stands(ref: CampaignRef, context: ReturnType<OutreachLetters['context']>, letter: StoredLetter): string | null {
    const last = letter.versions.at(-1)!, company = context.companies.find((c) => c.id === letter.companyId)!
    if (letter.draft?.state === 'sent') return 'This letter was sent already.'
    const why = this.barred(ref, letter)
    if (why) return why
    if (company.contactId !== letter.contactId) return 'Another recipient is chosen for this company now.'
    if (this.problems(context, letter).length) return 'The letter does not pass the check.'
    if (!last.approvedAt) return 'This version is not approved.'
    if (last.offerVersion !== (this.store.records(ref.campaignId, 'offer').at(-1)?.version ?? null)) return 'The offer changed after this version was written.'
    if (letter.draft && letter.draft.mailbox !== this.store.mailbox(ref.productId).connected) return 'Its draft was written in another mailbox.'
    return null
  }
  /** What a press on "Save drafts" would do, letter by letter, with the reason for every one it leaves out. */
  plan(ref: CampaignRef, letterIds: Id[]): DraftPlanRow[] {
    this.base.active(ref)
    const context = this.context(ref)
    return [...new Set(letterIds)].map((id): DraftPlanRow => {
      const letter = this.store.letter(ref.campaignId, id), { draft } = letter
      const company = context.companies.find((c) => c.id === letter.companyId)!
      const row = { letterId: id, company: company.name, to: company.contacts.find((c) => c.id === letter.contactId)?.email ?? '', problems: this.problems(context, letter) }
      const why = this.stands(ref, context, letter) ?? (draft?.state === 'conflict' ? 'The text was changed in Gmail. Compare the two first.' : draft?.state === 'missing' ? 'Its draft is gone from Gmail. Say what happened to it first.' : null)
      if (why) return { ...row, action: 'skip', reason: why }
      if (draft?.state === 'saved' && draft.version === letter.versions.at(-1)!.n && !draft.replaces) return { ...row, action: 'same', reason: '' }
      return { ...row, action: draft && draft.state !== 'failed' ? 'update' : 'new', reason: '' }
    })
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
    const mine = byId.find((i) => bareId(i.messageId) === bareId(draft.messageId)) ?? byId[0]
    if (mine) return mine
    if (!draft.threadId) return null
    // Gmail gives an edited draft a new id and keeps its thread. The owner may have begun a letter of their own there: what does not come from our
    // text is not ours, so it is neither compared nor replaced, and the owner is asked what became of our draft.
    const { postal, optOut, signature } = this.store.brand(productId)
    return (await session.find({ area: 'drafts', threads: [draft.threadId], text: true })).find((i) => i.to.length === 1 && i.to[0] === to && grownFrom(draft.savedText, i.text, [postal, optOut, signature])) ?? null
  }

  private async one(ref: CampaignRef, session: MailSession, letterId: Id, over?: string): Promise<void> {
    // `over`: the text in Gmail the owner has seen and agreed to replace.
    // Everything is asked again right before the write: the mailbox, the permission, the ban, the check of the text and the version.
    const mailbox = this.store.mailbox(ref.productId)
    if (this.store.campaign(ref).state !== 'active' || mailbox.state !== 'connected' || !mailbox.drafts || mailbox.connected !== session.account) throw new MailError('stopped', 'The mailbox or the campaign was changed. Nothing more was written.')
    const letter = this.store.letter(ref.campaignId, letterId), last = letter.versions.at(-1)!
    const row = this.plan(ref, [letterId])[0]!
    if (over !== undefined) {
      const bar = this.stands(ref, this.context(ref), letter)
      if (bar) throw new ApiError('invalid_state', bar)
    } else if (row.action !== 'new' && row.action !== 'update') return
    const to = row.to, before = letter.draft
    const set = (patch: Partial<DraftData>): DraftData => {
      const next: DraftData = { state: 'unknown', version: last.n, detail: '', messageId: '', threadId: null, savedText: '', savedSubject: '', replaces: null, ...(this.store.letter(ref.campaignId, letterId).draft ?? {}), mailbox: session.account, at: this.store.now(), ...patch }
      this.store.setDraft(letterId, next)
      this.base.changed()
      return next
    }
    let old: MailItem | null = null
    if (before) {
      old = await this.current(ref.productId, session, before, to)
      if (!old && over !== undefined) throw new ApiError('not_found', 'The draft is no longer in Gmail.')
      if (!old) {
        const sent = await session.find({ area: 'sent', messageIds: [before.messageId], ...(before.threadId ? { threads: [before.threadId] } : {}) })
        if (sent.some((i) => i.to.includes(to) && i.at >= before.at.slice(0, 10))) return void set({ state: 'sent', detail: '' })
        // It was there once and is gone without having been sent: only the owner knows why. One that was never confirmed was never written.
        if (before.state === 'saved') return void set({ state: 'missing', detail: '' })
      } else {
        const mine = bareId(old.messageId) === bareId(before.messageId)
        const asWritten = before.savedText !== '' && sameLetter(old.text, before.savedText) && old.subject.trim() === before.savedSubject.trim()
        if (mine && asWritten && before.version === last.n && sameLetter(old.text, last.body)) {
          // The attempt that broke off had worked: nothing is written twice.
          await this.dropOld(session, before)
          return void set({ state: 'saved', threadId: old.threadId, replaces: null, detail: '' })
        }
        if (!asWritten && !(over !== undefined && sameLetter(old.text, over)) && !(!mine && before.replaces && bareId(old.messageId) === bareId(before.replaces) && before.state === 'unknown')) return void set({ state: 'conflict', detail: '' })
      }
    }
    // Reading the mailbox takes time: a ban, a pause or a correction made meanwhile holds for this write as well.
    const still = this.store.mailbox(ref.productId)
    if (this.store.campaign(ref).state !== 'active' || !still.drafts || still.connected !== session.account || this.stands(ref, this.context(ref), this.store.letter(ref.campaignId, letterId)) || this.store.letter(ref.campaignId, letterId).versions.at(-1)!.n !== last.n) return
    const send = letter.replyTo ? this.store.sends(ref.campaignId).find((s) => s.id === letter.replyTo) : undefined
    const messageId = `<${randomUUID()}@${session.account.split('@')[1]}>`
    // Written down before the mailbox is touched: after a break the next attempt looks for this very message first.
    set({ state: 'unknown', version: last.n, messageId, threadId: null, savedText: last.body, savedSubject: last.subject, replaces: old?.messageId ?? null, detail: '' })
    const brand = this.store.brand(ref.productId)
    const from = mailbox.alias || mailbox.connected
    try {
      await session.addDraft({ from, fromName: brand.founder || brand.publicName, to, subject: last.subject, text: last.body, messageId, inReplyTo: send?.messageId ?? null, references: send?.messageId ? [send.messageId] : [] })
    } catch (error) {
      if (error instanceof MailError && error.kind === 'refused') return void set({ state: 'failed', detail: reasonOf(error) })
      throw error
    }
    const [now] = await session.find({ area: 'drafts', messageIds: [messageId], text: true })
    if (!now) return
    if (now.from !== from || now.to.length !== 1 || now.to[0] !== to || now.cc.length > 0 || now.subject.trim() !== last.subject.trim() || !sameLetter(now.text, last.body)) return void set({ state: 'conflict', threadId: now.threadId, detail: 'What Gmail holds differs from the letter.' })
    await this.dropOld(session, { messageId, replaces: old?.messageId ?? null })
    set({ state: 'saved', threadId: now.threadId, replaces: null, detail: '' })
  }
  private async dropOld(session: MailSession, draft: Pick<DraftData, 'messageId' | 'replaces'>): Promise<void> {
    if (!draft.replaces || bareId(draft.replaces) === bareId(draft.messageId)) return
    for (const item of await session.find({ area: 'drafts', messageIds: [draft.replaces] })) if (bareId(item.messageId) === bareId(draft.replaces)) await session.removeDraft(item.uid)
  }

  /** What stands in Gmail against what stands here, read when the owner asks and kept nowhere. */
  async compare(ref: CampaignRef, letterId: Id): Promise<{ found: boolean; lines: ReturnType<typeof difference>; subject: string }> {
    this.base.active(ref)
    const letter = this.store.letter(ref.campaignId, letterId), { draft } = letter
    if (!draft) throw new ApiError('invalid_state', 'This letter has no draft in Gmail yet.')
    const to = this.store.company(ref.campaignId, letter.companyId).contacts.find((c) => c.id === letter.contactId)?.email ?? ''
    const item = await this.mailbox.open(ref, (session) => this.current(ref.productId, session, draft, to))
    const last = letter.versions.at(-1)!
    return item ? { found: true, subject: item.subject, lines: difference(last.body, item.text) } : { found: false, subject: '', lines: [] }
  }

  /** The owner's decision about a draft that was changed or is gone. */
  async resolve(ref: CampaignRef, letterId: Id, decision: 'gmail' | 'mine' | 'gone'): Promise<void> {
    this.base.active(ref)
    const letter = this.store.letter(ref.campaignId, letterId), { draft } = letter
    if (!draft) throw new ApiError('invalid_state', 'This letter has no draft in Gmail yet.')
    const last = letter.versions.at(-1)!
    if (decision === 'gone') {
      if (draft.state !== 'missing' && draft.state !== 'failed' && draft.state !== 'unknown') throw new ApiError('invalid_state', 'The draft is still in Gmail.')
      // Looked for once more: what is still there is not forgotten.
      const to = this.store.company(ref.campaignId, letter.companyId).contacts.find((c) => c.id === letter.contactId)?.email ?? ''
      if (await this.mailbox.open(ref, (session) => this.current(ref.productId, session, draft, to))) throw new ApiError('invalid_state', 'The draft is in Gmail. Compare it with the letter.')
      this.store.setDraft(letterId, null)
      return this.base.changed()
    }
    if (decision === 'mine') {
      this.drafting(ref)
      // Asked before the mailbox is opened, and once more right before the write: the draft keeps its state until every check has passed.
      const bar = this.stands(ref, this.context(ref), letter)
      if (bar) throw new ApiError('invalid_state', bar)
    }
    if (this.base.jobs.has(ref.campaignId)) throw new ApiError('busy', 'Something is still running in this campaign. Wait or press Stop.')
    const to = this.store.company(ref.campaignId, letter.companyId).contacts.find((c) => c.id === letter.contactId)?.email ?? ''
    await this.mailbox.open(ref, async (session) => {
      const item = await this.current(ref.productId, session, draft, to)
      if (!item) throw new ApiError('not_found', 'The draft is no longer in Gmail.')
      if (decision === 'mine') return this.one(ref, session, letterId, item.text)
      this.add(letter, { subject: item.subject, body: item.text.trim(), origin: 'gmail', offerVersion: last.offerVersion })
      this.store.setDraft(letterId, { ...draft, state: 'saved', version: last.n + 1, at: this.store.now(), messageId: item.messageId ?? draft.messageId, threadId: item.threadId, savedText: item.text, savedSubject: item.subject, replaces: null, detail: '' })
    })
    this.base.changed()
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
        const company = this.store.company(ref.campaignId, letter.companyId), to = company.contacts.find((c) => c.id === letter.contactId)?.email ?? ''
        step(index, company.name)
        const item = await this.current(ref.productId, session, draft, to)
        let state: DraftData['state']
        if (item) state = bareId(item.messageId) !== bareId(draft.replaces) && sameLetter(item.text, draft.savedText) && item.subject.trim() === draft.savedSubject.trim() ? 'saved' : draft.state === 'unknown' ? 'unknown' : 'conflict'
        else if ((await session.find({ area: 'sent', messageIds: [draft.messageId], ...(draft.threadId ? { threads: [draft.threadId] } : {}) })).some((i) => i.to.includes(to) && i.at >= draft.at.slice(0, 10))) state = 'sent'
        else state = draft.state === 'unknown' || draft.state === 'failed' ? 'failed' : 'missing'
        this.store.setDraft(id, { ...draft, state, threadId: item?.threadId ?? draft.threadId, detail: state === 'failed' ? 'It was not written.' : '' })
        step(index + 1, company.name)
      }
    }))
  }
}
