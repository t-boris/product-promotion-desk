// The letters the owner sent themselves (REQ-033): found in the sent mail, linked to the campaign by the owner's choice, or known by their word.
// Reading only: nothing is written to the mailbox.
import { ApiError } from '../../shared/api'
import type { CampaignRef, Company, Contact, ImportChoice, ImportSearch, Send, SentCandidate } from '../../shared/outreach'
import { sameLetter } from '../../shared/outreach-letters'
import type { Id } from '../../shared/types'
import { domainOf, plainDomain, sharedHost } from './addresses'
import { line, type OutreachBase } from './base'
import type { MailItem } from './mail-port'
import type { MailboxConnection } from './mailbox-connection'
import { keyOf } from './reading'
import type { StoredLetter } from './store'

/** How a sent letter compares with the versions prepared here. */
interface Prepared { offerVersion: number | null; letterVersion: number | null; text: Send['text'] }
interface FoundLetter extends Prepared { item: MailItem }
/** What a letter found in the sent mail is compared with. `keys`: the messages that are linked already. */
interface Known { companies: Company[]; letters: StoredLetter[]; keys: Set<string> }

const companyWith = (companies: Company[], address: string): Company | undefined => companies.find((c) => c.contacts.some((p) => p.email === address))
/** By the domain of an address, when the domain is a company's own. */
function companyAt(companies: Company[], address: string): Company | undefined {
  const domain = domainOf(address)
  return sharedHost(domain) ? undefined : companies.find((c) => [c.domain, ...c.otherDomains].includes(domain))
}

function preparedAs(item: MailItem, letters: StoredLetter[]): Prepared {
  const versions = letters.flatMap((l) => l.versions)
  const same = versions.find((v) => sameLetter(v.body, item.text) && v.subject.trim() === item.subject.trim())
  if (same) return { offerVersion: same.offerVersion ?? null, letterVersion: same.n, text: 'same' }
  return { offerVersion: null, letterVersion: null, text: versions.length ? 'changed' : 'none' }
}

function candidateOf(item: MailItem, { companies, letters, keys }: Known): { candidate: SentCandidate; letter: FoundLetter } {
  const people = [...item.to, ...item.cc]
  const address = people[0] ?? ''
  const byAddress = companyWith(companies, address)
  const company = byAddress ?? companyAt(companies, address)
  const prepared = preparedAs(item, letters.filter((l) => l.companyId === company?.id))
  const key = keyOf(item)
  const state = (): SentCandidate['state'] => {
    if (keys.has(key)) return 'linked'
    if (people.length > 1) return 'several'
    if (!company) return 'new'
    return byAddress || company.contacts.length === 0 ? 'match' : 'other_recipient'
  }
  const candidate = {
    key, to: address, toName: item.toNames[0] ?? '', subject: item.subject, sentAt: item.at, hasMessageId: item.messageId !== null, hasThread: item.threadId !== null, companyId: company?.id ?? null, offerVersion: prepared.offerVersion, text: prepared.text,
    state: state()
  }
  return { candidate, letter: { item: { ...item, text: '' }, ...prepared } }
}

/** The addresses and domains to look for, as the owner typed them. */
function recipientsOf(domains: unknown): string[] {
  const typed = (Array.isArray(domains) ? domains : []).map((d) => String(d).trim().toLowerCase())
  return typed.map((d) => (d.includes('@') ? d : plainDomain(d))).filter((d) => d.includes('.')).slice(0, 60)
}

const contactFrom = (item: MailItem, to: string, now: string): Contact => ({
  id: crypto.randomUUID(), name: line(item.toNames[0]), role: '', email: to, kind: /^(?:info|hello|contact|team|office|sales|studio|mail|hi)@/.test(to) ? 'shared' : 'personal', source: 'Sent mail', confirmedAt: now
})

export class SentLetters {
  /** What the last search in the sent mail found, until it is linked: the addresses and ids never leave the core by themselves. */
  private readonly found = new Map<Id, Map<string, FoundLetter>>()

  constructor(private readonly base: OutreachBase, private readonly connection: MailboxConnection) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  forget(): void { this.found.clear() }

  async find(ref: CampaignRef, input: ImportSearch): Promise<SentCandidate[]> {
    this.base.active(ref)
    const from = Date.parse(input.from), to = Date.parse(input.to)
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) throw new ApiError('invalid_input', 'Choose from which day to which day to look.')
    const recipients = recipientsOf(input.domains)
    if (recipients.length === 0) throw new ApiError('invalid_input', 'Name the addresses or domains the letters went to.')
    const words = line(input.words).toLowerCase()
    const letters = this.store.letters(ref.campaignId)
    return this.connection.open(ref, async (session, own) => {
      const items = (await session.find({ area: 'sent', since: new Date(from - 86_400_000).toISOString(), before: new Date(to + 2 * 86_400_000).toISOString(), to: recipients, text: letters.length > 0 }))
        .filter((i) => Date.parse(i.at) >= from && Date.parse(i.at) < to + 86_400_000 && own.includes(i.from) && (!words || i.subject.toLowerCase().includes(words)))
      const known: Known = { companies: this.store.companies(ref.campaignId), letters, keys: this.store.sendKeys(ref.campaignId) }
      const found = new Map<string, FoundLetter>()
      const candidates = items.map((item) => {
        const { candidate, letter } = candidateOf(item, known)
        found.set(candidate.key, letter)
        return candidate
      })
      this.found.set(ref.campaignId, found)
      return candidates.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    })
  }

  /** Links what the owner chose. The same message again changes nothing; nothing is written to the mailbox. */
  link(ref: CampaignRef, choices: ImportChoice[]): { linked: number } {
    this.base.editable(ref)
    const found = this.found.get(ref.campaignId)
    const added: string[] = []
    for (const choice of Array.isArray(choices) ? choices : []) {
      const hit = found?.get(choice.key)
      if (!hit) throw new ApiError('not_found', 'Search the sent mail again: this letter is no longer at hand.')
      if (this.store.sendKeys(ref.campaignId).has(choice.key)) continue
      if (this.linkOne(ref, choice, hit)) added.push(hit.item.at)
    }
    this.readAgainFrom(ref, added.sort()[0])
    if (added.length > 0) this.base.core.log.info('outreach', `${added.length} sent letter(s) were linked to a campaign.`)
    this.base.changed()
    return { linked: added.length }
  }
  /** False when this message is linked to the campaign already. */
  private linkOne(ref: CampaignRef, choice: ImportChoice, hit: FoundLetter): boolean {
    const { item } = hit
    const to = item.to[0]!
    const group = choice.group === 'reserve' ? 'reserve' : 'first'
    const company = this.store.company(ref.campaignId, this.companyFor(ref, choice, to, group))
    let contact = company.contacts.find((p) => p.email === to)
    if (!contact) {
      contact = contactFrom(item, to, this.store.now())
      company.contacts = [...company.contacts, contact]
    }
    const offers = this.store.records(ref.campaignId, 'offer').map((o) => o.version)
    const offerVersion = hit.offerVersion ?? (choice.offerVersion !== null && offers.includes(choice.offerVersion) ? choice.offerVersion : null)
    const added = this.store.addSend(ref.campaignId, choice.key, {
      companyId: company.id, contactId: contact.id, confirmedBy: 'provider', mailbox: this.store.mailbox(ref.productId).connected, from: item.from, to, sentAt: item.at, subject: item.subject, messageId: item.messageId, threadId: item.threadId, gmailId: item.gmailId,
      offerVersion, text: hit.text, letterVersion: hit.letterVersion, basis: ''
    })
    const { id, createdAt, ...rest } = company
    this.store.saveCompany(ref.campaignId, { ...rest, id, createdAt, contactId: company.contactId ?? contact.id, group: company.group === 'proposed' ? group : company.group })
    return added
  }
  /** The company the owner chose, else the one the address belongs to, else a new card. */
  private companyFor(ref: CampaignRef, choice: ImportChoice, to: string, group: 'first' | 'reserve'): Id {
    if (choice.companyId) return choice.companyId
    const cards = this.store.companies(ref.campaignId)
    const known = companyWith(cards, to) ?? companyAt(cards, to)
    if (known) return known.id
    const domain = domainOf(to)
    return this.store.saveCompany(ref.campaignId, {
      name: line(choice.companyName) || domain, domain: sharedHost(domain) ? '' : domain, otherDomains: [], segment: '', signal: '', signalUrl: '', feature: '', why: '', unknown: '', risk: '', conditions: '', sources: [],
      group, excludeReason: '', contacts: [], contactId: null, history: [{ at: this.store.now(), what: 'Added from a sent letter', detail: '' }]
    })
  }
  /** Answers to a letter linked now were not looked for yet: what was read completely ends where the letter begins. */
  private readAgainFrom(ref: CampaignRef, earliest: string | undefined): void {
    const { watch } = this.store.campaign(ref)
    if (earliest !== undefined && watch.checkedTo !== null && earliest < watch.checkedTo) this.store.setWatch(ref, { checkedTo: earliest, ...(watch.enabled ? { nextAt: this.store.now() } : {}) })
  }

  /** The owner's own word that a letter went out: kept with its grounds and never counted as confirmed by the provider. */
  byOwnersWord(ref: CampaignRef, input: { companyId: Id; at: string; basis: string }): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, input.companyId)
    const basis = line(input.basis)
    if (!basis || !Number.isFinite(Date.parse(input.at))) throw new ApiError('invalid_input', 'Say when it was sent and how you know.')
    const contact = company.contacts.find((p) => p.id === company.contactId) ?? null
    this.store.addSend(ref.campaignId, `owner:${company.id}:${input.at}`, { companyId: company.id, contactId: contact?.id ?? null, confirmedBy: 'owner', mailbox: '', from: '', to: contact?.email ?? '', sentAt: new Date(input.at).toISOString(), subject: '', messageId: null, threadId: null, gmailId: null, offerVersion: null, text: 'none', basis })
    this.base.changed()
  }
}
