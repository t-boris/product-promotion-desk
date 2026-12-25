// The letters of a campaign (REQ-029): written by the AI or the owner, in versions, of which the owner approves one. Only an approved version that
// passes the checks may become a draft in the mailbox; the drafts themselves are in drafts.ts.
import { ApiError } from '../../shared/api'
import { OUTREACH_LIMITS, type Brand, type Campaign, type CampaignRef, type Company, type DraftPlanRow, type Kept, type Letter } from '../../shared/outreach'
import { withRequired } from '../../shared/outreach-letters'
import type { Id } from '../../shared/types'
import type { OutreachAi } from './ai'
import { long, line, type OutreachBase } from './base'
import { OutreachDrafts, type DraftComparison, type DraftDecision } from './drafts'
import { LetterChecks } from './letter-checks'
import { addVersion } from './letter-versions'
import type { OutreachMailbox } from './mailbox'
import type { StoredLetter } from './store'

export class OutreachLetters {
  private readonly checks: LetterChecks
  private readonly drafts: OutreachDrafts

  constructor(private readonly base: OutreachBase, private readonly ai: OutreachAi, mailbox: OutreachMailbox) {
    this.checks = new LetterChecks(base)
    this.drafts = new OutreachDrafts(base, this.checks, mailbox)
  }
  private get store(): OutreachBase['store'] { return this.base.store }

  /** The letters of a campaign with what stands in the way of a draft, worked out anew from what is known now. */
  views(ref: CampaignRef): Letter[] {
    const context = this.checks.context(ref)
    return this.store.letters(ref.campaignId).map(({ replyTo: _replyTo, draft, ...letter }) => ({
      ...letter, problems: this.checks.problems(context, letter), draft: draft && { state: draft.state, version: draft.version, at: draft.at, detail: draft.detail }
    }))
  }
  /** Why no letter may be prepared for this company now, or null. */
  whyNot(ref: CampaignRef, companyId: Id, kind: 'first' | 'reply'): string | null { return this.checks.whyNot(ref, companyId, kind) }

  write(ref: CampaignRef, companyIds: Id[]): void {
    const campaign = this.base.active(ref)
    const wanted = [...new Set(companyIds)].map((id) => this.store.company(ref.campaignId, id))
    const possible = wanted.filter((c) => this.checks.whyNot(ref, c.id, 'first') === null)
    if (possible.length === 0) throw new ApiError('invalid_state', wanted[0] ? this.checks.whyNot(ref, wanted[0].id, 'first')! : 'Choose the companies to write to.')
    this.base.start(ref, 'letters', possible.length, async ({ signal, step }) => {
      let failed: unknown = null
      for (const [index, company] of possible.entries()) {
        step(index, company.name)
        const about = { campaign, company, brand: this.store.brand(ref.productId), offer: this.store.records(ref.campaignId, 'offer').at(-1) ?? null }
        try {
          if (!(await this.writeFirst(ref, about, signal))) continue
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

  /** Writes the first letter to a company, or a new version of it. False when it was stopped or may no longer be written to. */
  private async writeFirst(ref: CampaignRef, about: { campaign: Campaign; company: Company; brand: Brand; offer: Kept<'offer'> | null }, signal: AbortSignal): Promise<boolean> {
    const { campaign, company, brand, offer } = about
    const written = await this.ai.write({ campaign, brand, offer, company }, signal)
    if (signal.aborted || this.checks.whyNot(ref, company.id, 'first') !== null) return false
    const version = { subject: written.subject, body: withRequired(written.body, brand), origin: 'ai' as const, offerVersion: offer?.version ?? null }
    const contactId = this.store.company(ref.campaignId, company.id).contactId!
    const old = this.store.letters(ref.campaignId).find((l) => l.kind === 'first' && l.contactId === contactId)
    if (old) addVersion(this.store, { ...old, reasons: written.reasons }, version, written.facts)
    else this.store.addLetter(ref.campaignId, { companyId: company.id, contactId, kind: 'first' }, { versions: [{ ...version, n: 1, at: this.store.now(), approvedAt: null }], facts: written.facts, reasons: written.reasons })
    return true
  }

  /** Another message to a company the owner wrote to, from the owner's own description. It asks for the thread, not for its words. */
  reply(ref: CampaignRef, companyId: Id, task: string): void {
    const campaign = this.base.active(ref)
    const said = long(task, 2000)
    if (!said) throw new ApiError('invalid_input', 'Say what the letter should be about. Leave out names and anything confidential.')
    const why = this.checks.whyNot(ref, companyId, 'reply')
    if (why) throw new ApiError('invalid_state', why)
    const company = this.store.company(ref.campaignId, companyId)
    const send = this.store.sends(ref.campaignId).filter((s) => s.companyId === companyId && s.confirmedBy === 'provider' && s.to === company.contacts.find((c) => c.id === company.contactId)?.email).at(-1)!
    this.base.start(ref, 'letters', 1, async ({ signal, step }) => {
      step(0, company.name)
      const brand = this.store.brand(ref.productId), offer = this.store.records(ref.campaignId, 'offer').at(-1) ?? null
      const written = await this.ai.write({ campaign, brand, offer, company }, signal, said)
      if (signal.aborted || this.checks.whyNot(ref, companyId, 'reply')) return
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
    addVersion(this.store, letter, { subject, body, origin: 'owner', offerVersion: this.store.records(ref.campaignId, 'offer').at(-1)?.version ?? last.offerVersion })
    this.base.changed()
  }
  rewrite(ref: CampaignRef, letterIds: Id[], how: 'formal' | 'another'): void {
    const campaign = this.base.active(ref)
    const wanted = [...new Set(letterIds)].map((id) => this.store.letter(ref.campaignId, id))
    if (wanted.length === 0) throw new ApiError('invalid_input', 'Choose the letters.')
    const letters = wanted.filter((l) => this.checks.barred(ref, l) === null)
    if (letters.length === 0) throw new ApiError('invalid_state', this.checks.barred(ref, wanted[0]!)!)
    this.base.start(ref, 'tone', letters.length, async ({ signal, step }) => {
      let failed: unknown = null
      for (const [index, { id }] of letters.entries()) {
        const letter = this.store.letter(ref.campaignId, id), brand = this.store.brand(ref.productId)
        const company = this.store.company(ref.campaignId, letter.companyId)
        step(index, company.name)
        const about = { campaign, company, brand, letter }
        try {
          if (!(await this.rewriteOne(ref, about, how, signal))) continue
        } catch (error) {
          if (signal.aborted) throw error
          failed = error
        }
        this.base.changed()
      }
      if (failed) throw failed
    })
  }
  /** Adds the letter in another tone or wording. False when it was stopped, changed meanwhile or may no longer be written. */
  private async rewriteOne(ref: CampaignRef, about: { campaign: Campaign; company: Company; brand: Brand; letter: StoredLetter }, how: 'formal' | 'another', signal: AbortSignal): Promise<boolean> {
    const { campaign, company, brand, letter } = about
    const last = letter.versions.at(-1)!
    let body = last.body
    for (const part of [brand.optOut, brand.postal, brand.signature]) if (part.trim()) body = body.replace(part.trim(), '')
    const next = await this.ai.rewrite({ campaign, company }, { subject: last.subject, body: body.trim(), facts: letter.facts }, how === 'formal' ? 'formal' : 'another', signal)
    const now = this.store.letter(ref.campaignId, letter.id)
    // The owner edited the letter meanwhile: their text wins.
    if (signal.aborted || now.versions.at(-1)!.n !== last.n || this.checks.barred(ref, now) !== null) return false
    addVersion(this.store, now, { subject: letter.kind === 'reply' ? last.subject : next.subject, body: withRequired(next.body, brand), origin: how === 'formal' ? 'tone' : 'ai', offerVersion: last.offerVersion }, next.facts)
    return true
  }
  approve(ref: CampaignRef, letterIds: Id[]): void {
    this.base.editable(ref)
    const context = this.checks.context(ref)
    let done = 0
    for (const id of new Set(letterIds)) {
      const { versions, facts, reasons, replyTo, ...letter } = this.store.letter(ref.campaignId, id)
      if (this.checks.problems(context, { ...letter, versions, facts }).length > 0) continue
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
    addVersion(this.store, letter, { subject: old.subject, body: old.body, origin: 'restored', offerVersion: old.offerVersion })
    this.base.changed()
  }
  /** Adds the postal address, the signature and the wording of refusal to the letters that lack them. The owner approves them again. */
  addMissing(ref: CampaignRef, letterIds: Id[]): void {
    this.base.editable(ref)
    const brand = this.store.brand(ref.productId)
    for (const id of new Set(letterIds)) {
      const letter = this.store.letter(ref.campaignId, id), last = letter.versions.at(-1)!, body = withRequired(last.body, brand)
      if (body !== last.body) addVersion(this.store, letter, { subject: last.subject, body, origin: 'owner', offerVersion: last.offerVersion })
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

  plan(ref: CampaignRef, letterIds: Id[]): DraftPlanRow[] { return this.drafts.plan(ref, letterIds) }
  save(ref: CampaignRef, letterIds: Id[]): void { this.drafts.save(ref, letterIds) }
  compare(ref: CampaignRef, letterId: Id): Promise<DraftComparison> { return this.drafts.compare(ref, letterId) }
  resolve(ref: CampaignRef, letterId: Id, decision: DraftDecision): Promise<void> { return this.drafts.resolve(ref, letterId, decision) }
  checkDrafts(ref: CampaignRef): void { this.drafts.checkDrafts(ref) }
}
