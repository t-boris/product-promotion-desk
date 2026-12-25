// What stands in the way of a letter (REQ-027, REQ-029, REQ-034): who must not be written to, what its text lacks, and whether it may go into the
// mailbox. Nothing here changes a record; every answer is worked out anew from what is known now.
import type { Brand, CampaignRef, Company, Kept, LetterProblem } from '../../shared/outreach'
import { letterProblems } from '../../shared/outreach-letters'
import type { Id } from '../../shared/types'
import { holdsCredential } from '../assist/kit'
import type { OutreachBase } from './base'
import type { StoredLetter } from './store'

/** What the letters of one campaign are checked against. */
export interface LetterContext { ref: CampaignRef; brand: Brand; offers: Kept<'offer'>[]; companies: Company[] }

/** The address a letter goes to: of the person it was written to, whoever is chosen now. */
export const recipientOf = (company: Company, letter: Pick<StoredLetter, 'contactId'>): string => company.contacts.find((c) => c.id === letter.contactId)?.email ?? ''

export class LetterChecks {
  constructor(private readonly base: OutreachBase) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  context(ref: CampaignRef): LetterContext {
    return { ref, brand: this.store.brand(ref.productId), offers: this.store.records(ref.campaignId, 'offer'), companies: this.store.companies(ref.campaignId) }
  }
  problems(c: LetterContext, letter: Pick<StoredLetter, 'companyId' | 'contactId' | 'kind' | 'versions' | 'facts'>): LetterProblem[] {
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

  /** Why no letter may be prepared for this company now, or null. The do-not-contact list is asked first (REQ-027, REQ-034). */
  whyNot(ref: CampaignRef, companyId: Id, kind: 'first' | 'reply'): string | null {
    const company = this.store.company(ref.campaignId, companyId)
    const contact = company.contacts.find((c) => c.id === company.contactId)
    if (!contact?.email) return 'No recipient is chosen.'
    if (this.store.blocked(ref.productId, contact.email)) return 'This person asked not to be written to.'
    return this.saidNo(ref, companyId) ?? (kind === 'first' ? this.whyNotFirst(ref, company) : this.whyNotReply(ref, companyId, contact.email))
  }
  /** What the company answered in this campaign, as far as it stands in the way. */
  private saidNo(ref: CampaignRef, companyId: Id): string | null {
    const heard = this.store.events(ref.campaignId).filter((e) => e.companyId === companyId && e.source === 'mail' && e.link !== 'dismissed')
    if (heard.some((e) => e.link === 'review' || (e.confirmedAt === null && e.labels.some((l) => l === 'refusal' || l === 'stop' || l === 'unclear')))) return 'A message of this company waits for your check.'
    return heard.some((e) => e.labels.includes('refusal')) ? 'This company said no.' : null
  }
  private whyNotFirst(ref: CampaignRef, company: Company): string | null {
    const before = company.again ? [] : this.base.earlier(ref, company)
    if (before.some((e) => e.refused)) return 'This company said no in another campaign of the product. Say why you write again.'
    if (before.length) return 'Another campaign of the product wrote to this company already. Say why you write again.'
    return this.store.sends(ref.campaignId).some((s) => s.companyId === company.id) ? 'A letter to this company was sent already.' : null
  }
  private whyNotReply(ref: CampaignRef, companyId: Id, to: string): string | null {
    const sent = this.store.sends(ref.campaignId).some((s) => s.companyId === companyId && s.confirmedBy === 'provider' && s.to === to)
    return sent ? null : 'There is no sent letter to this person to continue from.'
  }

  /** The same for a letter that exists: it goes to the person it was written to, whoever is chosen now. */
  barred(ref: CampaignRef, letter: Pick<StoredLetter, 'companyId' | 'contactId' | 'kind'>): string | null {
    const contact = this.store.company(ref.campaignId, letter.companyId).contacts.find((c) => c.id === letter.contactId)
    return contact && this.store.blocked(ref.productId, contact.email) ? 'This person asked not to be written to.' : this.whyNot(ref, letter.companyId, letter.kind)
  }

  /** Why this letter may not be written into the mailbox now, whatever stands there; null when it may. Asked for the plan and right before a write. */
  stands(ref: CampaignRef, context: LetterContext, letter: StoredLetter): string | null {
    const company = context.companies.find((c) => c.id === letter.companyId)!
    if (letter.draft?.state === 'sent') return 'This letter was sent already.'
    const why = this.barred(ref, letter)
    if (why) return why
    if (company.contactId !== letter.contactId) return 'Another recipient is chosen for this company now.'
    if (this.problems(context, letter).length) return 'The letter does not pass the check.'
    return this.versionStands(ref, letter)
  }
  /** Whether the last version is the one the owner approved, for the offer and the mailbox of now. */
  private versionStands(ref: CampaignRef, letter: StoredLetter): string | null {
    const last = letter.versions.at(-1)!
    if (!last.approvedAt) return 'This version is not approved.'
    if (last.offerVersion !== (this.store.records(ref.campaignId, 'offer').at(-1)?.version ?? null)) return 'The offer changed after this version was written.'
    if (letter.draft && letter.draft.mailbox !== this.store.mailbox(ref.productId).connected) return 'Its draft was written in another mailbox.'
    return null
  }
}
