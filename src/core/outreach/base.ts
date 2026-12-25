// What the parts of the work with companies share: the campaign checked against its product, one piece of work at a time per campaign, and the
// words of a refusal.
import { ApiError } from '../../shared/api'
import type { CampaignRef, Company, Earlier, Job, MailEvent } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { found, requireText } from '../channels/errors'
import type { Core } from '../core'
import { AiError } from '../ports'
import type { AppNotification, NotificationSink } from '../pipeline/attention-notify'
import type { OutreachCleanup } from './cleanup'
import { MailError, type OutreachMailPort } from './mail-port'
import { domainOf, sharedHost } from './reading'
import { OutreachStore } from './store'

interface Running { job: Job; abort: AbortController; done: Promise<void> }
type Work = (job: { signal: AbortSignal; step: (done: number, now: string) => void }) => Promise<void>

/** Whether a message of the mail is a refusal, or a wish to hear no more, from one of these companies. */
const refusedBy = (event: MailEvent, companies: Set<Id>): boolean =>
  event.source === 'mail' && event.link === 'linked' && event.companyId !== null && companies.has(event.companyId) && event.labels.some((l) => l === 'refusal' || l === 'stop')

export class OutreachBase {
  readonly store: OutreachStore
  readonly jobs = new Map<Id, Running>()
  readonly errors = new Map<Id, string>()
  cleanup!: OutreachCleanup
  sink: NotificationSink | null = null
  closing = false

  constructor(readonly core: Core, readonly mail: OutreachMailPort | null) {
    this.store = new OutreachStore(core)
  }

  product(raw: Id): Id {
    const id = requireText(raw, 'The product')
    return found(() => this.core.repos.product(id), 'The product').id
  }
  /** The campaign, once what is overdue was deleted: nothing past its time is ever shown. */
  campaign(ref: CampaignRef): ReturnType<OutreachStore['campaign']> {
    this.product(ref.productId)
    this.cleanup.overdue()
    return this.store.campaign(ref)
  }
  /** What the other campaigns of the product had with this company, by the person's address or by a domain that is the company's own (REQ-027). */
  earlier(ref: CampaignRef, company: Company): Earlier[] {
    const domains = [company.domain, ...company.otherDomains].filter((d) => d && !sharedHost(d)), emails = company.contacts.map((c) => c.email)
    const same = (address: string): boolean => emails.includes(address) || domains.includes(domainOf(address))
    const sameCompany = (x: Company): boolean => [x.domain, ...x.otherDomains].some((d) => domains.includes(d)) || x.contacts.some((p) => same(p.email))
    return this.store.campaigns(ref.productId).filter((c) => c.id !== ref.campaignId && c.state !== 'cleaned').flatMap((c): Earlier[] => {
      const cards = new Set(this.store.companies(c.id).filter(sameCompany).map((x) => x.id))
      const sends = this.store.sends(c.id).filter((s) => cards.has(s.companyId) || same(s.to))
      const no = this.store.events(c.id).filter((e) => refusedBy(e, cards))
      const at = [...sends.map((s) => s.sentAt), ...no.map((e) => e.receivedAt)].sort().at(-1)
      return at === undefined ? [] : [{ companyId: company.id, campaign: c.title, sentAt: at, refused: no.length > 0 }]
    })
  }
  /** For changes: a closed campaign keeps its records as they are, a cleaned one has none. */
  editable(ref: CampaignRef): ReturnType<OutreachStore['campaign']> {
    const campaign = this.campaign(ref)
    if (campaign.state === 'closed' || campaign.state === 'cleaned') throw new ApiError('invalid_state', campaign.state === 'closed' ? 'The campaign is closed. Open it again to change it.' : 'The data of this campaign was deleted.')
    return campaign
  }
  /** For new searches, writing, drafts and checks: a pause stops them all. */
  active(ref: CampaignRef): ReturnType<OutreachStore['campaign']> {
    const campaign = this.editable(ref)
    if (campaign.state === 'paused') throw new ApiError('invalid_state', 'The campaign is paused. Resume it first.')
    if (!this.core.acceptsNewWork()) throw new ApiError('invalid_state', 'This computer cannot start work right now.')
    return campaign
  }
  changed(): void {
    this.core.events.changed('outreach')
  }

  /** Runs one piece of work of a campaign in the background; a second one waits for the first to end. */
  start(ref: CampaignRef, kind: Job['kind'], total: number, work: Work): void {
    if (this.jobs.has(ref.campaignId)) throw new ApiError('busy', 'Something is still running in this campaign. Wait or press Stop.')
    const abort = new AbortController()
    const job: Job = { kind, done: 0, total, now: '' }
    this.errors.delete(ref.campaignId)
    const running: Running = { job, abort, done: Promise.resolve() }
    this.jobs.set(ref.campaignId, running)
    running.done = this.carryOut(ref.campaignId, running, work)
    this.changed()
  }
  /** One piece of work to its end, whatever the end: the campaign is free again, and a failure is kept in words. */
  private async carryOut(campaignId: Id, { job, abort }: Running, work: Work): Promise<void> {
    try {
      await work({ signal: abort.signal, step: (done, now) => { job.done = done; job.now = now; this.changed() } })
    } catch (error) {
      const stopped = abort.signal.aborted
      const reason = stopped ? 'You stopped it. What was done stays.' : reasonOf(error)
      this.errors.set(campaignId, reason)
      if (!stopped) this.core.log.warn('outreach', `Work with companies: ${job.kind} did not finish: ${reason}`)
    } finally {
      this.jobs.delete(campaignId)
      if (!this.closing) this.changed()
    }
  }
  stop(campaignId: Id): void {
    this.jobs.get(campaignId)?.abort.abort()
  }
  async idle(): Promise<void> {
    while (this.jobs.size) await Promise.all([...this.jobs.values()].map((r) => r.done))
  }

  notify(notification: AppNotification): void {
    if (this.core.settings.app().notifications) this.sink?.notify(notification)
  }
}

export function reasonOf(error: unknown): string {
  return error instanceof ApiError || error instanceof AiError || error instanceof MailError ? error.message : 'It did not work. Try again.'
}

export const line = (value: unknown, max = 300): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
export const long = (value: unknown, max = 4000): string => (typeof value === 'string' ? value.replace(/\r/g, '').trim().slice(0, max) : '')
export const pick = <T extends string>(value: unknown, options: readonly T[], otherwise: T): T => options.find((o) => o === value) ?? otherwise
