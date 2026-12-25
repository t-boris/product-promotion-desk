// The check of answers (REQ-034, REQ-035): by a press or by the schedule, from the last moment everything was read. The words of a message live in
// memory while it is read; what stays is which letter it belongs to, what kind it is and what it seems to say.
import { ApiError } from '../../shared/api'
import type { Campaign, CampaignRef, Company, MailEvent, Send, Watch } from '../../shared/outreach'
import { workingDays } from '../../shared/outreach-metrics'
import { translateText } from '../../shared/i18n/translate'
import type { Id } from '../../shared/types'
import { backoffDelayMs } from '../pipeline/scheduler-timing'
import { domainOf, sharedHost } from './addresses'
import { line, reasonOf, type OutreachBase } from './base'
import { MailError, type MailItem, type MailSession } from './mail-port'
import { missingPlaces, type MailboxConnection } from './mailbox-connection'
import { ban } from './no-contact'
import { keyOf, kindOf, labelsOf, matchOf, stopsCompany } from './reading'
import type { MailboxData } from './store'

/** A check starts this much before the last boundary, so a message that arrived late in the mailbox is not missed. */
const OVERLAP_MS = 60 * 60_000
const RETRY_BASE_MS = 5 * 60_000
const HOUR_MS = 3_600_000
const MAIL_SERVERS = ['mailer-daemon', 'postmaster']

export type WatchInput = Partial<Pick<Watch, 'enabled' | 'external' | 'intervalHours' | 'timezone' | 'remind' | 'remindDays' | 'daysOff'>>
interface CheckJob { signal: AbortSignal; step: (done: number, now: string) => void }
interface OpenMailbox { session: MailSession; own: string[]; mailbox: MailboxData }

const wholeUpTo = (value: number | undefined, max: number): value is number => Number.isInteger(value) && value! >= 1 && value! <= max

/** What of the owner's settings can be taken as it is said; anything else leaves the setting as it was. */
function settingsOf(input: WatchInput): Partial<Watch> {
  const next: Partial<Watch> = {}
  if (typeof input.external === 'boolean') next.external = input.external
  if (typeof input.remind === 'boolean') next.remind = input.remind
  if (wholeUpTo(input.remindDays, 30)) next.remindDays = input.remindDays
  if (wholeUpTo(input.intervalHours, 48)) next.intervalHours = input.intervalHours
  if (Array.isArray(input.daysOff)) next.daysOff = input.daysOff.filter((d) => /^\d{4}-\d\d-\d\d$/.test(d)).slice(0, 60)
  if (typeof input.timezone === 'string') {
    try { new Intl.DateTimeFormat('en', { timeZone: input.timezone }); next.timezone = input.timezone } catch { throw new ApiError('invalid_input', 'This time zone is not known.') }
  }
  return next
}

/** Where a check looks, one place after the other. */
function placesOf(session: MailSession, sends: Send[], companies: Company[], since: string, signal: AbortSignal): { now: string; run: () => Promise<MailItem[]> }[] {
  const addresses = [...new Set(sends.map((s) => s.to))]
  const written = companies.filter((c) => sends.some((s) => s.companyId === c.id))
  const domains = [...new Set([...addresses.map(domainOf), ...written.flatMap((c) => [c.domain, ...c.otherDomains])])].filter((d) => d && !sharedHost(d))
  const people = [...addresses, ...domains.map((d) => `@${d}`)]
  const threads = [...new Set(sends.map((s) => s.threadId).filter((t): t is string => t !== null))]
  return [
    { now: 'Known threads', run: () => session.find({ area: 'all', since, threads, text: true, signal }) },
    { now: 'Letters from the recipients', run: () => session.find({ area: 'all', since, from: people, text: true, signal }) },
    { now: 'Notices of mail servers', run: () => session.find({ area: 'all', since, from: MAIL_SERVERS, text: true, signal }) },
    { now: 'Spam', run: () => (session.missing.includes('spam') ? Promise.resolve([]) : session.find({ area: 'spam', since, from: [...people, ...MAIL_SERVERS], text: true, signal })) }
  ]
}

/** What the owner is told about an event, without a word of the message; null when it is not worth a notification. */
function newsOf(event: MailEvent): string | null {
  if (event.source === 'reminder') return 'It has been quiet for the days you chose.'
  if (event.link === 'review') return 'A message may belong to the campaign: check it.'
  if (event.kind === 'human') return event.labels.includes('stop') ? 'Somebody asked not to be written to.' : 'A company answered.'
  return event.kind === 'bounced' ? 'A letter was not delivered.' : null
}

/** Away until a day, or, when no day is said, until the owner has looked at the message. */
function stillAway(e: MailEvent, now: string): boolean {
  return e.returnAt !== null ? e.returnAt >= now.slice(0, 10) : e.kind === 'away' && e.seenAt === null && e.confirmedAt === null
}

/** Whether an event of a company means its silence is not to be told of: it was told already, somebody answered, or an answer is awaited later. */
const endsSilence = (e: MailEvent, now: string): boolean => e.source === 'reminder' || e.link === 'review' || ['human', 'bounced'].includes(e.kind) || stillAway(e, now)

/** What is kept of a reminder: an event without a message. */
const reminderOf = (companyId: Id, now: string): Omit<MailEvent, 'id'> => ({
  source: 'reminder', companyId, sendId: null, link: 'linked', basis: null, kind: 'unknown', labels: [], rules: [], confirmedAt: null, from: '', subject: '', receivedAt: now, threadId: null, gmailId: null, returnAt: null, seenAt: null, corrections: []
})

export class AnswersCheck {
  constructor(private readonly base: OutreachBase, private readonly connection: MailboxConnection) {}
  private get store(): OutreachBase['store'] { return this.base.store }
  private get core(): OutreachBase['core'] { return this.base.core }

  setWatch(ref: CampaignRef, input: WatchInput): void {
    const { watch } = this.base.editable(ref)
    const next = settingsOf(input)
    if (typeof input.enabled === 'boolean') {
      if (input.enabled && this.store.mailbox(ref.productId).state !== 'connected') throw new ApiError('not_connected', 'Connect the working mailbox first.')
      next.enabled = input.enabled
      next.nextAt = input.enabled ? this.store.now() : null
    } else if (next.intervalHours && watch.enabled) next.nextAt = new Date((watch.lastSuccessAt ? Date.parse(watch.lastSuccessAt) : this.core.clock.now().getTime()) + next.intervalHours * HOUR_MS).toISOString()
    this.store.setWatch(ref, next)
    this.base.changed()
  }

  /** A press or the schedule: one check of a campaign at a time, whoever asked. */
  check(ref: CampaignRef): void {
    this.base.active(ref)
    if (!this.store.sends(ref.campaignId).some((s) => s.confirmedBy === 'provider')) throw new ApiError('invalid_state', 'There are no sent letters to look for answers to. Link them first.')
    this.base.start(ref, 'check', 4, (job) => this.read(ref, job))
  }

  private async read(ref: CampaignRef, job: CheckJob): Promise<void> {
    const startedMs = this.core.clock.now().getTime()
    const started = new Date(startedMs).toISOString()
    const { watch } = this.store.campaign(ref)
    const sends = this.sent(ref)
    const first = sends.map((s) => s.sentAt).sort()[0]!
    // A letter linked later may be older than what was read so far: the reading then starts from it.
    const known = watch.checkedTo !== null && watch.checkedFrom !== null && watch.checkedFrom <= first ? watch.checkedTo : null
    const since = known ? new Date(Math.max(Date.parse(first), Date.parse(known) - OVERLAP_MS)).toISOString() : first
    this.store.setWatch(ref, { lastAttemptAt: started })
    try {
      const fresh = await this.connection.open(ref, (session, own, mailbox) => this.readPlaces(ref, { session, own, mailbox }, sends, since, job))
      if (job.signal.aborted) throw new MailError('stopped', 'Stopped.')
      // Only now, with every place read to the end, does the boundary move.
      this.store.setWatch(ref, { checkedTo: this.readTo(ref, sends, started), checkedFrom: known ? watch.checkedFrom : first, lastSuccessAt: started, error: null, failures: 0, nextAt: this.nextAt(ref, startedMs) })
      this.core.log.info('outreach', `Answers were checked: ${fresh} new message(s).`)
      this.tell(ref)
      this.remind(ref)
    } catch (error) {
      if (job.signal.aborted) this.store.setWatch(ref, { nextAt: this.nextAt(ref, startedMs) })
      else this.brokeOff(ref, startedMs, error)
      throw error
    }
  }
  private sent(ref: CampaignRef): Send[] {
    return this.store.sends(ref.campaignId).filter((s) => s.confirmedBy === 'provider')
  }
  /** Reads every place to its end and keeps what belongs to the campaign. The number of messages that were not known before. */
  private async readPlaces(ref: CampaignRef, { session, own, mailbox }: OpenMailbox, sends: Send[], since: string, job: CheckJob): Promise<number> {
    const companies = this.store.companies(ref.campaignId)
    const missing = missingPlaces(session.missing)
    if (missing.join() !== mailbox.missing.join()) this.store.setMailbox(ref.productId, { missing })
    let fresh = 0
    for (const [index, place] of placesOf(session, sends, companies, since, job.signal).entries()) {
      job.step(index, place.now)
      for (const item of await place.run()) {
        if (job.signal.aborted) throw new MailError('stopped', 'Stopped.')
        if (item.at >= since && this.keep(ref, item, sends, companies, own)) fresh += 1
      }
    }
    job.step(4, '')
    return fresh
  }
  /** Up to where everything is read now. A letter linked while this check ran was not among those it looked for. */
  private readTo(ref: CampaignRef, sends: Send[], started: string): string {
    const late = this.sent(ref).filter((s) => !sends.some((x) => x.id === s.id)).map((s) => s.sentAt).sort()[0]
    return late !== undefined && late < started ? late : started
  }
  /** The check failed: it is tried again later. What was read before the break is kept and told; the boundary stays where it was. */
  private brokeOff(ref: CampaignRef, startedMs: number, error: unknown): void {
    const { watch } = this.store.campaign(ref)
    const failures = watch.failures + 1
    this.store.setWatch(ref, { error: reasonOf(error), failures, nextAt: watch.enabled ? new Date(startedMs + backoffDelayMs(failures, RETRY_BASE_MS, watch.intervalHours * HOUR_MS)).toISOString() : null })
    this.tell(ref)
  }
  private nextAt(ref: CampaignRef, fromMs: number): string | null {
    const { watch } = this.store.campaign(ref)
    return watch.enabled ? new Date(fromMs + watch.intervalHours * HOUR_MS).toISOString() : null
  }

  private keep(ref: CampaignRef, item: MailItem, sends: Send[], companies: Company[], own: string[]): Id | null {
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
    if (id && read.labels.includes('stop')) ban(this.store, ref.productId, { id, from: item.from, wholeCompany })
    return id
  }

  /** One notification for what is new and matters, without an address, a subject or a word of the message. */
  private tell(ref: CampaignRef): void {
    const { language } = this.core.settings.app()
    const product = this.core.repos.product(ref.productId).name
    for (const event of this.store.events(ref.campaignId)) {
      if (event.notifiedAt) continue
      this.store.told(event.id)
      const what = newsOf(event)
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
    const silent = this.store.companies(ref.campaignId).filter((company) => this.isSilent(ref, company.id, watch, events, now))
    for (const company of silent) this.store.addEvent(ref.campaignId, `reminder:${company.id}`, reminderOf(company.id, now))
    const fresh = this.store.events(ref.campaignId).filter((e) => e.source === 'reminder' && !e.notifiedAt)
    // Eight quiet companies are one notification.
    for (const event of fresh.slice(1)) this.store.told(event.id)
    if (fresh.length) this.tell(ref)
  }

  /** Whether a company has not answered its last letter for the working days the owner chose. */
  private isSilent(ref: CampaignRef, companyId: Id, watch: Watch, events: MailEvent[], now: string): boolean {
    const last = this.sent(ref).filter((s) => s.companyId === companyId).at(-1)
    if (!last || this.store.blocked(ref.productId, last.to)) return false
    if (events.some((e) => e.companyId === companyId && endsSilence(e, now))) return false
    return workingDays(last.sentAt, now, watch.timezone, watch.daysOff) >= watch.remindDays
  }

  /** Called by the scheduler. A sleep or a closed application is made up for by one check from the last boundary. */
  async checkDue(stop: () => boolean): Promise<number> {
    this.base.cleanup.overdue()
    const now = this.store.now()
    let checked = 0
    for (const campaign of this.store.everyActive()) {
      if (stop() || this.base.closing) break
      if (!this.isDue(campaign, now)) continue
      const { productId, id: campaignId } = campaign
      try { this.check({ productId, campaignId }) } catch { continue }
      await this.base.jobs.get(campaignId)?.done
      checked += 1
    }
    return checked
  }
  private isDue({ watch, productId, id }: Campaign, now: string): boolean {
    if (!watch.enabled || this.store.mailbox(productId).state !== 'connected' || this.base.jobs.has(id)) return false
    if (watch.nextAt === null || watch.nextAt <= now) return true
    // The clock was set back: no check is ever planned further ahead than one interval.
    return Date.parse(watch.nextAt) - Date.parse(now) > watch.intervalHours * HOUR_MS + 60_000
  }
}
