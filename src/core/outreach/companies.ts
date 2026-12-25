// The companies of a campaign (REQ-027): their cards and groups, the people letters go to, and who must not be written to.
import { randomUUID } from 'node:crypto'
import { ApiError } from '../../shared/api'
import { OUTREACH_LIMITS, type CampaignRef, type Company, type CompanyInput, type Contact, type Group } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { parseEmail } from '../channels/mailboxes'
import { publicAddress } from '../research/intake'
import type { FoundCompany, OutreachAi } from './ai'
import { line, pick, type OutreachBase } from './base'
import { plainDomain, sharedHost } from './reading'

type Card = CompanyInput & Pick<Company, 'otherDomains'>

const publicOrEmpty = (url: string | undefined): string => (url?.trim() ? publicAddress(url) ?? '' : '')

/** The card as the owner wrote it, checked by itself. */
function cardOf(input: CompanyInput): Card {
  const domain = input.domain?.trim() ? plainDomain(input.domain) : ''
  const data = {
    name: line(input.name, 160), domain, otherDomains: [...new Set((input.otherDomains ?? []).map(plainDomain))].filter((d) => d && d !== domain), segment: line(input.segment), signal: line(input.signal, 600), signalUrl: publicOrEmpty(input.signalUrl),
    feature: line(input.feature, 600), why: line(input.why, 600), unknown: line(input.unknown, 600), risk: line(input.risk, 600), conditions: line(input.conditions, 600),
    client: line(input.client, 160), project: line(input.project, 300)
  }
  if (!data.name) throw new ApiError('invalid_input', 'Enter the name of the company.')
  if (input.signalUrl?.trim() && !data.signalUrl) throw new ApiError('invalid_input', 'The page of the reason is not a public web address.')
  return data
}

export class OutreachCompanies {
  constructor(private readonly base: OutreachBase, private readonly ai: OutreachAi) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  // ───────────────────────────── the cards ─────────────────────────────

  findCompanies(ref: CampaignRef): void {
    const campaign = this.base.active(ref)
    this.base.start(ref, 'companies', 1, async ({ signal }) => {
      const known = this.store.companies(ref.campaignId)
      const found = await this.ai.companies(campaign, this.store.records(ref.campaignId, 'offer').at(-1) ?? null, known.flatMap((c) => [c.domain, ...c.otherDomains]).filter(Boolean), signal)
      if (signal.aborted) return
      const now = this.store.companies(ref.campaignId)
      for (const { company, contacts } of found) {
        if (now.length >= OUTREACH_LIMITS.companies || now.some((c) => [c.domain, ...c.otherDomains].includes(company.domain))) continue
        this.addFound(ref, company, contacts)
      }
      if (found.length === 0) throw new ApiError('not_found', 'No new company was found. Change the type of company or the place and try again.')
    })
  }
  /** A company with one person who may be written to has its recipient; with several the owner chooses. */
  private addFound(ref: CampaignRef, company: FoundCompany['company'], contacts: FoundCompany['contacts']): void {
    const people = contacts.map((c) => ({ ...c, id: randomUUID(), confirmedAt: null }))
    const free = people.filter((c) => !this.store.blocked(ref.productId, c.email))
    this.store.saveCompany(ref.campaignId, { ...company, group: 'proposed', excludeReason: '', contacts: people, contactId: free.length === 1 ? free[0]!.id : null, history: [{ at: this.store.now(), what: 'Found by the search', detail: '' }] })
  }
  private change(ref: CampaignRef, id: Id, patch: Partial<Company>, what?: string, detail = ''): void {
    const company = this.store.company(ref.campaignId, id)
    this.store.saveCompany(ref.campaignId, { ...company, ...patch, id, createdAt: company.createdAt, history: what ? [...company.history, { at: this.store.now(), what, detail }] : company.history })
    this.base.changed()
  }
  /** One company is counted once: a domain of its own stands on one card. */
  private requireOwnDomains(ref: CampaignRef, id: Id | null, card: Card): void {
    const mine = [card.domain, ...card.otherDomains].filter((d) => d && !sharedHost(d))
    const twin = this.store.companies(ref.campaignId).find((c) => c.id !== id && [c.domain, ...c.otherDomains].some((d) => mine.includes(d)))
    if (twin) throw new ApiError('conflict', `${twin.name} has this domain already. One company is counted once.`)
  }
  saveCompany(ref: CampaignRef, id: Id | null, input: CompanyInput): Id {
    this.base.editable(ref)
    const data = cardOf(input)
    this.requireOwnDomains(ref, id, data)
    if (id) {
      const old = this.store.company(ref.campaignId, id)
      this.change(ref, id, { ...data, sources: [...new Set([...old.sources, data.signalUrl].filter(Boolean))] }, 'Card corrected')
      return id
    }
    const made = this.store.saveCompany(ref.campaignId, { ...data, sources: data.signalUrl ? [data.signalUrl] : [], group: 'proposed', excludeReason: '', contacts: [], contactId: null, history: [{ at: this.store.now(), what: 'Added by you', detail: '' }] })
    this.base.changed()
    return made
  }
  private requireNotBlocked(ref: CampaignRef, email: string): void {
    if (this.store.blocked(ref.productId, email)) throw new ApiError('invalid_state', 'This person asked not to be written to. Choose another recipient of the company.')
  }
  /** Checks that letters may go to the company. When another campaign wrote to it already, the reason says why the owner writes again. */
  private whyAgain(ref: CampaignRef, company: Company, why: string): Pick<Company, 'again'> {
    const contact = company.contacts.find((c) => c.id === company.contactId)
    if (contact) this.requireNotBlocked(ref, contact.email)
    const before = company.again ? undefined : this.base.earlier(ref, company)[0]
    if (!before) return {}
    if (!why) throw new ApiError('invalid_state', before.refused ? 'This company said no in another campaign of the product. Say why you write again.' : 'Another campaign of the product wrote to this company already. Say why you write again.')
    return { again: why }
  }
  decide(ref: CampaignRef, id: Id, group: Group, reason: string): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, id), why = line(reason, 500)
    if (!['proposed', 'first', 'reserve', 'later', 'excluded'].includes(group)) throw new ApiError('invalid_input', 'Choose the group.')
    if (group === 'excluded' && !why) throw new ApiError('invalid_input', 'Say why it is left out.')
    const again = group === 'first' || group === 'reserve' ? this.whyAgain(ref, company, why) : {}
    this.change(ref, id, { group, excludeReason: group === 'excluded' ? why : '', ...again }, `Group: ${group}`, why)
  }
  removeCompany(ref: CampaignRef, id: Id): void {
    this.base.editable(ref)
    this.store.company(ref.campaignId, id)
    if (this.store.sends(ref.campaignId).some((s) => s.companyId === id && s.confirmedBy === 'provider')) throw new ApiError('invalid_state', 'A letter was sent to this company, so it stays in the counts. Exclude it instead.')
    if (this.store.letters(ref.campaignId).some((l) => l.companyId === id && l.draft && l.draft.state !== 'failed' && l.draft.state !== 'missing')) throw new ApiError('invalid_state', 'A draft for this company is in Gmail. Delete it there and check the drafts first.')
    this.store.removeCompany(ref.campaignId, id)
    this.base.changed()
  }

  // ───────────────────────────── the people ─────────────────────────────

  private requireFreeAddress(ref: CampaignRef, companyId: Id, contactId: Id | undefined, email: string): void {
    const taken = this.store.companies(ref.campaignId).find((c) => c.contacts.some((p) => p.email === email && (c.id !== companyId || p.id !== contactId)))
    if (taken) throw new ApiError('conflict', `This address is on the card of ${taken.name} already.`)
  }
  saveContact(ref: CampaignRef, companyId: Id, input: Pick<Contact, 'name' | 'role' | 'email' | 'kind' | 'source'> & { id?: Id }): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, companyId), email = parseEmail(input.email, 'The address'), source = line(input.source, 500)
    this.requireFreeAddress(ref, companyId, input.id, email)
    const old = company.contacts.find((c) => c.id === input.id)
    // The check of an address holds for this address and this source only.
    const confirmedAt = old && old.email === email && old.source === source ? old.confirmedAt : null
    const contact: Contact = { id: old?.id ?? randomUUID(), name: line(input.name, 160), role: line(input.role, 160), email, kind: pick(input.kind, ['personal', 'shared'] as const, 'personal'), source, confirmedAt }
    this.change(ref, companyId, { contacts: old ? company.contacts.map((c) => (c.id === old.id ? contact : c)) : [...company.contacts, contact], contactId: company.contactId ?? (this.store.blocked(ref.productId, email) ? null : contact.id) }, old ? 'Contact corrected' : 'Contact added')
  }
  /** `confirm`: the owner compared the address with its source; `choose`: letters go to this person. */
  contact(ref: CampaignRef, companyId: Id, contactId: Id, action: 'confirm' | 'choose' | 'remove'): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, companyId), contact = company.contacts.find((c) => c.id === contactId)
    if (!contact) throw new ApiError('not_found', 'This contact is no longer on the card.')
    if (action === 'confirm') {
      if (!contact.source) throw new ApiError('invalid_input', 'Say where the address is published first.')
      return this.change(ref, companyId, { contacts: company.contacts.map((c) => (c.id === contactId ? { ...c, confirmedAt: this.store.now() } : c)) }, 'Address checked by you')
    }
    if (action === 'choose') {
      this.requireNotBlocked(ref, contact.email)
      return this.change(ref, companyId, { contactId }, 'Recipient chosen')
    }
    if (this.store.sends(ref.campaignId).some((s) => s.contactId === contactId) || this.store.letters(ref.campaignId).some((l) => l.contactId === contactId)) throw new ApiError('invalid_state', 'There is a letter to this person. Choose another recipient instead.')
    this.change(ref, companyId, { contacts: company.contacts.filter((c) => c.id !== contactId), contactId: company.contactId === contactId ? null : company.contactId }, 'Contact removed')
  }
  block(rawProduct: Id, address: string): void {
    const productId = this.base.product(rawProduct), raw = address.trim().toLowerCase()
    if (raw.startsWith('@')) {
      const domain = plainDomain(raw.slice(1))
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || sharedHost(domain)) throw new ApiError('invalid_input', 'A whole company is written as @its-domain. A shared mail provider cannot be blocked as a whole.')
      this.store.addNoContact(productId, `@${domain}`, null)
    } else this.store.addNoContact(productId, parseEmail(raw, 'The address'), null)
    this.base.changed()
  }
  unblock(rawProduct: Id, id: Id): void {
    this.store.removeNoContact(this.base.product(rawProduct), { id })
    this.base.changed()
  }
  unlinkSend(ref: CampaignRef, id: Id): void {
    this.base.editable(ref)
    this.store.removeSend(ref.campaignId, id)
    this.base.changed()
  }
}
