// The working mailbox of a campaign (REQ-030, REQ-032, REQ-033, REQ-034, REQ-035). Reading only: signing in, finding the letters the owner sent
// themselves, and looking for answers from the last moment everything was read. The words of a message live in memory while it is read.
import { ApiError } from '../../shared/api'
import {
  HUMAN_LABELS, type CampaignRef, type HumanLabel, type ImportChoice, type ImportSearch, type MailEvent, type MailKind, type MailboxView, type Send, type SentCandidate, type Watch
} from '../../shared/outreach'
import { sameLetter } from '../../shared/outreach-letters'
import { humanReplies, workingDays } from '../../shared/outreach-metrics'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { parseEmail } from '../channels/mailboxes'
import { backoffDelayMs } from '../pipeline/scheduler-timing'
import { outreachMailboxKey } from '../vault'
import { line, reasonOf, type OutreachBase } from './base'
import { MailError, type MailArea, type MailItem, type MailLogin, type MailSession } from './mail-port'
import { domainOf, keyOf, kindOf, labelsOf, matchOf, ownWords, plainDomain, sharedHost, stopsCompany } from './reading'
import type { MailboxData } from './store'

/** A check starts this much before the last boundary, so a message that arrived late in the mailbox is not missed. */
const OVERLAP_MS = 60 * 60_000
const RETRY_BASE_MS = 5 * 60_000
const MISSING: Record<MailArea, string> = { sent: 'Sent mail', drafts: 'Drafts', all: 'The archive and read messages', spam: 'Spam' }

interface FoundLetter { item: MailItem; offerVersion: number | null; letterVersion: number | null; text: Send['text'] }

export class OutreachMailbox {
  /** What the last search in the sent mail found, until it is linked: the addresses and ids never leave the core by themselves. */
  private readonly foundSent = new Map<Id, Map<string, FoundLetter>>()

  constructor(private readonly base: OutreachBase) {}
  private get store(): OutreachBase['store'] { return this.base.store }
  private get core(): OutreachBase['core'] { return this.base.core }

  view(productId: Id): MailboxView {
    const { told: _told, ...mailbox } = this.store.mailbox(productId)
    return { ...mailbox, cloudOn: (this.core.services.desk?.copies?.role() ?? 'off') !== 'off' }
  }

  // ───────────────────────────── the connection ─────────────────────────────

  /**
   * Signs in with an app password and turns on reading only. The account the provider lets in must be the expected sender, or the owner named the
   * expected address as its alias; otherwise it stops before a single letter is read and the password is not kept.
   */
  async connect(rawProduct: Id, input: { expected: string; account: string; password: string; alias: boolean }): Promise<void> {
    const productId = this.base.product(rawProduct)
    const expected = parseEmail(input.expected, 'The expected sender address')
    const account = parseEmail(input.account, 'The Gmail account')
    const password = typeof input.password === 'string' ? input.password.replace(/\s+/g, '') : ''
    if (!password) throw new ApiError('invalid_input', 'Paste the app password of this Gmail account.')
    if (!this.base.mail) throw new ApiError('unavailable', 'The mailbox cannot be reached from here.')
    const before = this.store.mailbox(productId)
    if (account !== expected && !input.alias) {
      this.wrong(productId, before, expected, account)
      throw new ApiError('wrong_account', `Another mailbox is open: ${account}. Expected ${expected}. No correspondence was read.`)
    }
    const seen = await this.guard(productId, () => this.base.mail!.open({ user: account, password }, async (session) => ({ account: session.account, missing: session.missing })), false)
    if (seen.account !== account) {
      this.wrong(productId, before, expected, seen.account)
      throw new ApiError('wrong_account', `Another mailbox is open: ${seen.account}. Expected ${expected}. No correspondence was read.`)
    }
    // Another mailbox than before starts with reading alone: the choice about drafts was made for the other one.
    const same = before.connected === seen.account && before.state !== 'none' && before.state !== 'wrong'
    if (!same) {
      // What was read in the other mailbox says nothing about this one: work in it stops, and reading starts again from the first letter.
      this.stopMail(productId)
      for (const c of this.store.campaigns(productId)) this.store.setWatch({ productId, campaignId: c.id }, { checkedTo: null, checkedFrom: null, lastSuccessAt: null })
      this.foundSent.clear()
    }
    await this.core.secrets.set(outreachMailboxKey(productId), password)
    this.store.setMailbox(productId, { state: 'connected', expected, connected: seen.account, alias: account === expected ? '' : expected, drafts: same && before.drafts, missing: seen.missing.map((m) => MISSING[m]), error: null, since: this.store.now(), told: null })
    for (const c of this.store.campaigns(productId)) if (c.watch.enabled) this.store.setWatch({ productId, campaignId: c.id }, { error: null, failures: 0, nextAt: this.store.now() })
    this.core.log.info('outreach', 'The working mailbox was connected for reading.')
    this.base.changed()
  }
  private stopMail(productId: Id): void {
    for (const c of this.store.campaigns(productId)) { const kind = this.base.jobs.get(c.id)?.job.kind; if (kind === 'check' || kind === 'drafts') this.base.stop(c.id) }
  }
  private wrong(productId: Id, before: MailboxData, expected: string, connected: string): void {
    // A mailbox that works stays connected: only an attempt was wrong.
    if (before.state !== 'connected') this.store.setMailbox(productId, { state: 'wrong', expected, connected, alias: '', drafts: false, error: null })
    this.base.changed()
  }

  setDrafts(rawProduct: Id, enabled: boolean): void {
    const productId = this.base.product(rawProduct)
    if (enabled && this.store.mailbox(productId).state !== 'connected') throw new ApiError('invalid_state', 'Connect the mailbox for reading first.')
    this.store.setMailbox(productId, { drafts: enabled })
    this.core.log.info('outreach', enabled ? 'Writing the application\'s own drafts was turned on.' : 'Writing drafts was turned off.')
    this.base.changed()
  }

  disconnect(rawProduct: Id): void {
    const productId = this.base.product(rawProduct)
    this.stopMail(productId)
    this.core.secrets.delete(outreachMailboxKey(productId))
    this.store.setMailbox(productId, { state: 'off', drafts: false, error: null, told: null })
    this.core.log.info('outreach', 'The working mailbox was disconnected and its password deleted here. Nothing changed in the mailbox.')
    this.base.changed()
  }

  /** Signs in and checks again, at every read and write, that this is the product's mailbox (REQ-030). */
  async open<T>(ref: { productId: Id }, work: (session: MailSession, own: string[], mailbox: MailboxData) => Promise<T>): Promise<T> {
    const mailbox = this.store.mailbox(ref.productId)
    if (mailbox.state === 'lost') throw new ApiError('access_lost', 'Gmail no longer lets the application in. Connect the mailbox again.')
    if (mailbox.state !== 'connected' || !this.base.mail) throw new ApiError('not_connected', 'Connect the working mailbox first.')
    const password = await this.core.secrets.get(outreachMailboxKey(ref.productId))
    if (!password) throw new ApiError('not_connected', 'The password of the mailbox is not on this computer. Connect the mailbox again.')
    const login: MailLogin = { user: mailbox.connected, password }
    return this.guard(ref.productId, () => this.base.mail!.open(login, async (session) => {
      const now = this.store.mailbox(ref.productId)
      if (session.account !== mailbox.connected || now.state !== 'connected' || now.connected !== mailbox.connected) throw new MailError('stopped', 'The mailbox was changed while it was in use. Nothing more was read or written.')
      return work(session, [...new Set([mailbox.connected, mailbox.expected])], mailbox)
    }), true)
  }

  private async guard<T>(productId: Id, work: () => Promise<T>, keep: boolean): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (keep && error instanceof MailError && error.kind === 'access') this.lost(productId, error.message)
      throw error instanceof MailError ? new ApiError(error.kind === 'access' ? 'access_lost' : error.kind === 'busy' ? 'busy' : 'mail_failed', error.message) : error
    }
  }
  /** One warning for one unresolved loss of access, however many checks run into it (REQ-035). */
  private lost(productId: Id, reason: string): void {
    const before = this.store.mailbox(productId)
    this.store.setMailbox(productId, { state: 'lost', error: reason, told: 'lost' })
    if (before.told === 'lost') return
    const { language } = this.core.settings.app()
    this.base.notify({
      id: `outreach-access:${productId}:${this.store.now()}`, kind: 'attention', title: `${this.core.repos.product(productId).name}: ${translateText('The working mailbox needs you', language)}`,
      body: translateText('Gmail no longer lets the application in, so answers are not checked.', language), hash: `#/outreach?product=${encodeURIComponent(productId)}`
    })
    this.base.changed()
  }

  // ───────────────────────────── letters sent before ─────────────────────────────

  async findSent(ref: CampaignRef, input: ImportSearch): Promise<SentCandidate[]> {
    this.base.active(ref)
    const from = Date.parse(input.from), to = Date.parse(input.to)
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) throw new ApiError('invalid_input', 'Choose from which day to which day to look.')
    const recipients = (Array.isArray(input.domains) ? input.domains : []).map((d) => String(d).trim().toLowerCase()).map((d) => (d.includes('@') ? d : plainDomain(d))).filter((d) => d.includes('.')).slice(0, 60)
    if (recipients.length === 0) throw new ApiError('invalid_input', 'Name the addresses or domains the letters went to.')
    const words = line(input.words).toLowerCase()
    const letters = this.store.letters(ref.campaignId)
    return this.open(ref, async (session, own) => {
      const items = (await session.find({ area: 'sent', since: new Date(from - 86_400_000).toISOString(), before: new Date(to + 2 * 86_400_000).toISOString(), to: recipients, text: letters.length > 0 }))
        .filter((i) => Date.parse(i.at) >= from && Date.parse(i.at) < to + 86_400_000 && own.includes(i.from) && (!words || i.subject.toLowerCase().includes(words)))
      const companies = this.store.companies(ref.campaignId)
      const keys = this.store.sendKeys(ref.campaignId)
      const found = new Map<string, FoundLetter>()
      const candidates = items.map((item): SentCandidate => {
        const people = [...item.to, ...item.cc]
        const address = people[0] ?? ''
        const byAddress = companies.find((c) => c.contacts.some((p) => p.email === address))
        const byDomain = sharedHost(domainOf(address)) ? undefined : companies.find((c) => [c.domain, ...c.otherDomains].includes(domainOf(address)))
        const company = byAddress ?? byDomain
        const versions = letters.filter((l) => l.companyId === company?.id).flatMap((l) => l.versions)
        const same = versions.find((v) => sameLetter(v.body, item.text) && v.subject.trim() === item.subject.trim())
        const key = keyOf(item)
        const text = same ? 'same' : versions.length ? 'changed' : 'none'
        found.set(key, { item: { ...item, text: '' }, offerVersion: same?.offerVersion ?? null, letterVersion: same?.n ?? null, text })
        return {
          key, to: address, toName: item.toNames[0] ?? '', subject: item.subject, sentAt: item.at, hasMessageId: item.messageId !== null, hasThread: item.threadId !== null, companyId: company?.id ?? null, offerVersion: same?.offerVersion ?? null, text,
          state: keys.has(key) ? 'linked' : people.length > 1 ? 'several' : byAddress ? 'match' : company ? (company.contacts.length ? 'other_recipient' : 'match') : 'new'
        }
      })
      this.foundSent.set(ref.campaignId, found)
      return candidates.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    })
  }

  /** Links what the owner chose. The same message again changes nothing; nothing is written to the mailbox. */
  linkSent(ref: CampaignRef, choices: ImportChoice[]): { linked: number } {
    this.base.editable(ref)
    const found = this.foundSent.get(ref.campaignId)
    let linked = 0, earliest: string | null = null
    for (const choice of Array.isArray(choices) ? choices : []) {
      const hit = found?.get(choice.key)
      if (!hit) throw new ApiError('not_found', 'Search the sent mail again: this letter is no longer at hand.')
      if (this.store.sendKeys(ref.campaignId).has(choice.key)) continue
      const { item } = hit
      const to = item.to[0]!
      let companyId = choice.companyId
      if (companyId) this.store.company(ref.campaignId, companyId)
      else {
        const domain = domainOf(to)
        const cards = this.store.companies(ref.campaignId)
        const known = cards.find((c) => c.contacts.some((p) => p.email === to)) ?? cards.find((c) => !sharedHost(domain) && [c.domain, ...c.otherDomains].includes(domain))
        companyId = known?.id ?? this.store.saveCompany(ref.campaignId, {
          name: line(choice.companyName) || domain, domain: sharedHost(domain) ? '' : domain, otherDomains: [], segment: '', signal: '', signalUrl: '', feature: '', why: '', unknown: '', risk: '', conditions: '', sources: [],
          group: choice.group === 'reserve' ? 'reserve' : 'first', excludeReason: '', contacts: [], contactId: null, history: [{ at: this.store.now(), what: 'Added from a sent letter', detail: '' }]
        })
      }
      const company = this.store.company(ref.campaignId, companyId)
      let contact = company.contacts.find((p) => p.email === to)
      if (!contact) {
        contact = { id: crypto.randomUUID(), name: line(item.toNames[0]), role: '', email: to, kind: /^(?:info|hello|contact|team|office|sales|studio|mail|hi)@/.test(to) ? 'shared' : 'personal', source: 'Sent mail', confirmedAt: this.store.now() }
        company.contacts = [...company.contacts, contact]
      }
      const offers = this.store.records(ref.campaignId, 'offer').map((o) => o.version)
      const offerVersion = hit.offerVersion ?? (choice.offerVersion !== null && offers.includes(choice.offerVersion) ? choice.offerVersion : null)
      const added = this.store.addSend(ref.campaignId, choice.key, {
        companyId, contactId: contact.id, confirmedBy: 'provider', mailbox: this.store.mailbox(ref.productId).connected, from: item.from, to, sentAt: item.at, subject: item.subject, messageId: item.messageId, threadId: item.threadId, gmailId: item.gmailId,
        offerVersion, text: hit.text, letterVersion: hit.letterVersion, basis: ''
      })
      const { id, createdAt, ...rest } = company
      this.store.saveCompany(ref.campaignId, { ...rest, id, createdAt, contactId: company.contactId ?? contact.id, group: company.group === 'proposed' ? (choice.group === 'reserve' ? 'reserve' : 'first') : company.group })
      if (added) {
        linked += 1
        if (earliest === null || item.at < earliest) earliest = item.at
      }
    }
    // Answers to a letter linked now were not looked for yet: what was read completely ends where the letter begins.
    const { watch } = this.store.campaign(ref)
    if (earliest !== null && watch.checkedTo !== null && earliest < watch.checkedTo) this.store.setWatch(ref, { checkedTo: earliest, ...(watch.enabled ? { nextAt: this.store.now() } : {}) })
    if (linked > 0) this.core.log.info('outreach', `${linked} sent letter(s) were linked to a campaign.`)
    this.base.changed()
    return { linked }
  }

  /** The owner's own word that a letter went out: kept with its grounds and never counted as confirmed by the provider. */
  ownerSent(ref: CampaignRef, input: { companyId: Id; at: string; basis: string }): void {
    this.base.editable(ref)
    const company = this.store.company(ref.campaignId, input.companyId)
    const basis = line(input.basis)
    if (!basis || !Number.isFinite(Date.parse(input.at))) throw new ApiError('invalid_input', 'Say when it was sent and how you know.')
    const contact = company.contacts.find((p) => p.id === company.contactId) ?? null
    this.store.addSend(ref.campaignId, `owner:${company.id}:${input.at}`, { companyId: company.id, contactId: contact?.id ?? null, confirmedBy: 'owner', mailbox: '', from: '', to: contact?.email ?? '', sentAt: new Date(input.at).toISOString(), subject: '', messageId: null, threadId: null, gmailId: null, offerVersion: null, text: 'none', basis })
    this.base.changed()
  }

  // ───────────────────────────── the check of answers ─────────────────────────────

  setWatch(ref: CampaignRef, input: Partial<Pick<Watch, 'enabled' | 'external' | 'intervalHours' | 'timezone' | 'remind' | 'remindDays' | 'daysOff'>>): void {
    const { watch } = this.base.editable(ref)
    const next: Partial<Watch> = {}
    if (typeof input.external === 'boolean') next.external = input.external
    if (typeof input.remind === 'boolean') next.remind = input.remind
    if (Number.isInteger(input.remindDays) && input.remindDays! >= 1 && input.remindDays! <= 30) next.remindDays = input.remindDays!
    if (Number.isInteger(input.intervalHours) && input.intervalHours! >= 1 && input.intervalHours! <= 48) next.intervalHours = input.intervalHours!
    if (Array.isArray(input.daysOff)) next.daysOff = input.daysOff.filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).slice(0, 60)
    if (typeof input.timezone === 'string') {
      try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }); next.timezone = input.timezone } catch { throw new ApiError('invalid_input', 'This time zone is not known.') }
    }
    if (typeof input.enabled === 'boolean') {
      if (input.enabled && this.store.mailbox(ref.productId).state !== 'connected') throw new ApiError('not_connected', 'Connect the working mailbox first.')
      next.enabled = input.enabled
      next.nextAt = input.enabled ? this.store.now() : null
    } else if (next.intervalHours && watch.enabled) next.nextAt = new Date((watch.lastSuccessAt ? Date.parse(watch.lastSuccessAt) : this.core.clock.now().getTime()) + next.intervalHours * 3_600_000).toISOString()
    this.store.setWatch(ref, next)
    this.base.changed()
  }

  /** A press or the schedule: one check of a campaign at a time, whoever asked. */
  check(ref: CampaignRef): void {
    this.base.active(ref)
    if (!this.store.sends(ref.campaignId).some((s) => s.confirmedBy === 'provider')) throw new ApiError('invalid_state', 'There are no sent letters to look for answers to. Link them first.')
    this.base.start(ref, 'check', 4, (job) => this.read(ref, job))
  }

  private async read(ref: CampaignRef, job: { signal: AbortSignal; step: (done: number, now: string) => void }): Promise<void> {
    const startedMs = this.core.clock.now().getTime()
    const started = new Date(startedMs).toISOString()
    const { watch } = this.store.campaign(ref)
    const sends = this.store.sends(ref.campaignId).filter((s) => s.confirmedBy === 'provider')
    const first = sends.map((s) => s.sentAt).sort()[0]!
    // A letter linked later may be older than what was read so far: the reading then starts from it.
    const known = watch.checkedTo !== null && watch.checkedFrom !== null && watch.checkedFrom <= first ? watch.checkedTo : null
    const since = known ? new Date(Math.max(Date.parse(first), Date.parse(known) - OVERLAP_MS)).toISOString() : first
    this.store.setWatch(ref, { lastAttemptAt: started })
    try {
      const fresh: Id[] = []
      await this.open(ref, async (session, own, mailbox) => {
        const companies = this.store.companies(ref.campaignId)
        const addresses = [...new Set(sends.map((s) => s.to))]
        const domains = [...new Set([...addresses.map(domainOf), ...companies.filter((c) => sends.some((s) => s.companyId === c.id)).flatMap((c) => [c.domain, ...c.otherDomains])])].filter((d) => d && !sharedHost(d))
        const servers = ['mailer-daemon', 'postmaster']
        const threads = [...new Set(sends.map((s) => s.threadId).filter((t): t is string => t !== null))]
        const areas: { now: string; run: () => Promise<MailItem[]> }[] = [
          { now: 'Known threads', run: () => session.find({ area: 'all', since, threads, text: true, signal: job.signal }) },
          { now: 'Letters from the recipients', run: () => session.find({ area: 'all', since, from: [...addresses, ...domains.map((d) => `@${d}`)], text: true, signal: job.signal }) },
          { now: 'Notices of mail servers', run: () => session.find({ area: 'all', since, from: servers, text: true, signal: job.signal }) },
          { now: 'Spam', run: () => (session.missing.includes('spam') ? Promise.resolve([]) : session.find({ area: 'spam', since, from: [...addresses, ...domains.map((d) => `@${d}`), ...servers], text: true, signal: job.signal })) }
        ]
        const missing = session.missing.map((m) => MISSING[m])
        if (missing.join() !== mailbox.missing.join()) this.store.setMailbox(ref.productId, { missing })
        for (const [index, area] of areas.entries()) {
          job.step(index, area.now)
          for (const item of await area.run()) {
            if (job.signal.aborted) throw new MailError('stopped', 'Stopped.')
            if (item.at < since) continue
            const id = this.keep(ref, item, sends, companies, own)
            if (id) fresh.push(id)
          }
        }
        job.step(4, '')
      })
      if (job.signal.aborted) throw new MailError('stopped', 'Stopped.')
      // Only now, with every place read to the end, does the boundary move.
      // A letter linked while this check ran was not among those it looked for.
      const late = this.store.sends(ref.campaignId).filter((s) => s.confirmedBy === 'provider' && !sends.some((x) => x.id === s.id)).map((s) => s.sentAt).sort()[0]
      this.store.setWatch(ref, { checkedTo: late !== undefined && late < started ? late : started, checkedFrom: known ? watch.checkedFrom : first, lastSuccessAt: started, error: null, failures: 0, nextAt: this.nextAt(ref, startedMs) })
      this.core.log.info('outreach', `Answers were checked: ${fresh.length} new message(s).`)
      this.tell(ref)
      this.remind(ref)
    } catch (error) {
      const now = this.store.campaign(ref).watch
      if (job.signal.aborted) {
        this.store.setWatch(ref, { nextAt: now.enabled ? this.nextAt(ref, startedMs) : null })
        throw error
      }
      const failures = now.failures + 1
      this.store.setWatch(ref, { error: reasonOf(error), failures, nextAt: now.enabled ? new Date(startedMs + backoffDelayMs(failures, RETRY_BASE_MS, now.intervalHours * 3_600_000)).toISOString() : null })
      // What was read before the break is kept and told; the boundary stays where it was.
      this.tell(ref)
      throw error
    }
  }
  private nextAt(ref: CampaignRef, fromMs: number): string | null {
    const { watch } = this.store.campaign(ref)
    return watch.enabled ? new Date(fromMs + watch.intervalHours * 3_600_000).toISOString() : null
  }

  private keep(ref: CampaignRef, item: MailItem, sends: ReturnType<OutreachBase['store']['sends']>, companies: ReturnType<OutreachBase['store']['companies']>, own: string[]): Id | null {
    const match = matchOf(item, sends, companies, own)
    if (!match) return null
    const { kind, returnAt } = kindOf(item)
    const read = kind === 'human' ? labelsOf(item.text) : { labels: [], rules: [] }
    const wholeCompany = read.labels.includes('stop') && !sharedHost(domainOf(item.from)) && stopsCompany(item.text)
    const id = this.store.addEvent(ref.campaignId, keyOf(item), {
      source: 'mail', companyId: match.companyId, sendId: match.sendId, link: match.link, basis: match.basis, kind, labels: read.labels, rules: read.rules, confirmedAt: null, from: item.from, subject: line(item.subject), receivedAt: item.at,
      threadId: item.threadId, gmailId: item.gmailId, returnAt, seenAt: null, wholeCompany, corrections: []
    })
    // A request to stop blocks the address at once, before the owner has read it, or the company when it names the company; a colleague's own
    // request blocks the colleague's address.
    if (id && read.labels.includes('stop')) this.ban(ref.productId, { id, from: item.from, wholeCompany })
    return id
  }

  private ban(productId: Id, event: Pick<MailEvent, 'id' | 'from' | 'wholeCompany'>): void {
    this.store.addNoContact(productId, event.from, event.id)
    if (event.wholeCompany && !sharedHost(domainOf(event.from))) this.store.addNoContact(productId, `@${domainOf(event.from)}`, event.id)
  }
  /** Takes back what one message asked for. Another message that asked the same, in any campaign of the product, keeps the address blocked. */
  private unban(productId: Id, eventId: Id): void {
    const freed = this.store.noContact(productId).filter((n) => n.eventId === eventId).map((n) => n.address)
    this.store.removeNoContact(productId, { eventId })
    if (freed.length === 0) return
    for (const campaign of this.store.campaigns(productId)) {
      for (const e of this.store.events(campaign.id)) {
        if (e.id === eventId || e.source !== 'mail' || e.link === 'dismissed' || !e.labels.includes('stop')) continue
        if (freed.includes(e.from)) this.store.addNoContact(productId, e.from, e.id)
        if (e.wholeCompany && freed.includes(`@${domainOf(e.from)}`)) this.store.addNoContact(productId, `@${domainOf(e.from)}`, e.id)
      }
    }
  }

  /** One notification for what is new and matters, without an address, a subject or a word of the message. */
  private tell(ref: CampaignRef): void {
    const { language } = this.core.settings.app()
    const product = this.core.repos.product(ref.productId).name
    for (const event of this.store.events(ref.campaignId)) {
      if (event.notifiedAt) continue
      this.store.told(event.id)
      const what = event.source === 'reminder' ? 'It has been quiet for the days you chose.' : event.link === 'review' ? 'A message may belong to the campaign: check it.' : event.kind === 'human' ? (event.labels.includes('stop') ? 'Somebody asked not to be written to.' : 'A company answered.') : event.kind === 'bounced' ? 'A letter was not delivered.' : null
      if (!what) continue
      this.base.notify({ id: `outreach:${event.id}`, kind: 'attention', title: `${product}: ${translateText('Work with companies', language)}`, body: translateText(what, language), hash: `#/outreach/${encodeURIComponent(ref.campaignId)}/replies?product=${encodeURIComponent(ref.productId)}` })
    }
  }

  /** One line for the owner after the working days of silence they chose. It writes no letter and nothing into the mailbox. */
  private remind(ref: CampaignRef): void {
    const { watch } = this.store.campaign(ref)
    if (!watch.remind) return
    const events = this.store.events(ref.campaignId)
    const now = this.store.now()
    const silent = this.store.companies(ref.campaignId).filter((company) => {
      const sent = this.store.sends(ref.campaignId).filter((s) => s.companyId === company.id && s.confirmedBy === 'provider')
      const last = sent.at(-1)
      if (!last || this.store.blocked(ref.productId, last.to)) return false
      if (events.some((e) => e.companyId === company.id && (e.source === 'reminder' || e.link === 'review' || ['human', 'bounced'].includes(e.kind) || this.stillAway(e, now)))) return false
      return workingDays(last.sentAt, now, watch.timezone, watch.daysOff) >= watch.remindDays
    })
    for (const company of silent) {
      this.store.addEvent(ref.campaignId, `reminder:${company.id}`, { source: 'reminder', companyId: company.id, sendId: null, link: 'linked', basis: null, kind: 'unknown', labels: [], rules: [], confirmedAt: null, from: '', subject: '', receivedAt: now, threadId: null, gmailId: null, returnAt: null, seenAt: null, corrections: [] })
    }
    const fresh = this.store.events(ref.campaignId).filter((e) => e.source === 'reminder' && !e.notifiedAt)
    // Eight quiet companies are one notification.
    for (const event of fresh.slice(1)) this.store.told(event.id)
    if (fresh.length) this.tell(ref)
  }

  /** Away until a day, or, when no day is said, until the owner has looked at the message. */
  private stillAway(e: MailEvent, now: string): boolean {
    return e.returnAt !== null ? e.returnAt >= now.slice(0, 10) : e.kind === 'away' && e.seenAt === null && e.confirmedAt === null
  }

  /** Called by the scheduler. A sleep or a closed application is made up for by one check from the last boundary. */
  async checkDue(stop: () => boolean = () => false): Promise<number> {
    this.base.cleanup.overdue()
    const now = this.store.now()
    let checked = 0
    for (const campaign of this.store.everyActive()) {
      if (stop() || this.base.closing) break
      const { watch, productId, id: campaignId } = campaign
      if (!watch.enabled || this.store.mailbox(productId).state !== 'connected' || this.base.jobs.has(campaignId)) continue
      const clockSetBack = watch.nextAt !== null && Date.parse(watch.nextAt) - Date.parse(now) > watch.intervalHours * 3_600_000 + 60_000
      if (watch.nextAt !== null && watch.nextAt > now && !clockSetBack) continue
      try { this.check({ productId, campaignId }) } catch { continue }
      await this.base.jobs.get(campaignId)?.done
      checked += 1
    }
    return checked
  }

  // ───────────────────────────── what the owner says about a message ─────────────────────────────

  private correction(event: MailEvent, reason?: string): MailEvent['corrections'] {
    const why = line(reason, 300)
    return [...event.corrections, { at: this.store.now(), ...(why ? { reason: why } : {}), from: JSON.stringify({ link: event.link, companyId: event.companyId, kind: event.kind, labels: event.labels }) }]
  }
  link(ref: CampaignRef, eventId: Id, companyId: Id | null, reason?: string): void {
    this.base.editable(ref)
    const event = this.store.event(ref.campaignId, eventId)
    if (companyId) this.store.company(ref.campaignId, companyId)
    this.store.setEvent(ref.campaignId, eventId, { companyId, sendId: companyId === event.companyId ? event.sendId : null, link: companyId ? 'linked' : 'dismissed', basis: 'owner', corrections: this.correction(event, reason) })
    // A message that belongs to nobody here asked nothing of this product either.
    if (!companyId) this.unban(ref.productId, eventId)
    else if (event.labels.includes('stop')) this.ban(ref.productId, event)
    this.base.changed()
  }
  label(ref: CampaignRef, eventId: Id, input: { kind: MailKind; labels: HumanLabel[]; returnAt: string | null; wholeCompany?: boolean; reason?: string }): void {
    this.base.editable(ref)
    const event = this.store.event(ref.campaignId, eventId)
    const labels = input.kind === 'human' ? HUMAN_LABELS.filter((l) => input.labels.includes(l)) : []
    if (input.kind === 'human' && labels.length === 0) throw new ApiError('invalid_input', 'Choose what the message means.')
    const kind = (['human', 'auto', 'away', 'delayed', 'bounced', 'unknown'] as const).find((k) => k === input.kind) ?? event.kind
    const stops = labels.includes('stop') && event.link !== 'dismissed'
    this.store.setEvent(ref.campaignId, eventId, { kind, labels, wholeCompany: stops && input.wholeCompany === true, rules: [], confirmedAt: this.store.now(), returnAt: kind === 'away' && /^\d{4}-\d\d-\d\d$/.test(input.returnAt ?? '') ? input.returnAt : null, seenAt: event.seenAt ?? this.store.now(), corrections: event.confirmedAt || labels.join() !== event.labels.join() || kind !== event.kind ? this.correction(event, input.reason) : event.corrections })
    this.unban(ref.productId, eventId)
    if (stops) this.ban(ref.productId, { id: eventId, from: event.from, wholeCompany: input.wholeCompany === true })
    this.base.changed()
  }
  seen(ref: CampaignRef, eventId: Id): void {
    this.base.campaign(ref)
    if (this.store.event(ref.campaignId, eventId).seenAt === null) this.store.setEvent(ref.campaignId, eventId, { seenAt: this.store.now() })
    this.base.changed()
  }
  /** The words of one message, read from the mailbox when the owner asks and kept nowhere. */
  async words(ref: CampaignRef, eventId: Id): Promise<{ text: string }> {
    this.base.active(ref)
    const event = this.store.event(ref.campaignId, eventId)
    return this.open(ref, async (session) => {
      const since = new Date(Date.parse(event.receivedAt) - 2 * 86_400_000).toISOString(), before = new Date(Date.parse(event.receivedAt) + 2 * 86_400_000).toISOString()
      for (const area of ['all', 'spam'] as const) {
        if (session.missing.includes(area)) continue
        const item = (await session.find({ area, since, before, from: [event.from], text: true })).find((i) => (event.gmailId ? i.gmailId === event.gmailId : i.at === event.receivedAt && i.subject.trim() === event.subject))
        if (item) return { text: ownWords(item.text) || item.text.trim() }
      }
      throw new ApiError('not_found', 'The message is no longer in the mailbox.')
    })
  }
  /** Whether anybody at the company answered, for the checks before another letter. */
  answered(campaignId: Id, companyId: Id): boolean {
    return humanReplies(this.store.events(campaignId)).some((e) => e.companyId === companyId)
  }
}
