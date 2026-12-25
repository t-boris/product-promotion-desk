// What the owner sees of the campaigns (REQ-024, REQ-036): one campaign with everything it rests on, the list of a product, its inbox, and the
// figures a cleaned campaign keeps.
import type { Aggregate, CampaignRef, CampaignRow, CampaignView, InboxEvent, OutreachHome } from '../../shared/outreach'
import { answerOf, criterionOf, fingerprintOf, nextOf, numbersOf, paidOrders, type Records } from '../../shared/outreach-metrics'
import type { Id } from '../../shared/types'
import type { OutreachBase } from './base'
import type { OutreachLetters } from './letters'
import type { OutreachMailbox } from './mailbox'
import type { OutreachStudy } from './study'

export class OutreachViews {
  constructor(private readonly base: OutreachBase, private readonly mailbox: OutreachMailbox, private readonly letters: OutreachLetters, private readonly study: OutreachStudy) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  /** Whether a letter had gone out before the criterion was set. Letters may be linked later, so it is asked of what is linked now. */
  private judged(ref: CampaignRef, campaign: ReturnType<OutreachBase['store']['campaign']>): ReturnType<OutreachBase['store']['campaign']> {
    const { criterion } = campaign
    if (!criterion || campaign.state === 'cleaned') return campaign
    return { ...campaign, criterion: { ...criterion, afterSending: this.store.sends(ref.campaignId).some((s) => s.sentAt < (s.sentAt.length === 10 ? criterion.setAt.slice(0, 10) : criterion.setAt)) } }
  }
  records(campaignId: Id): Records {
    const { store } = this
    return { companies: store.companies(campaignId), sends: store.sends(campaignId), events: store.events(campaignId), trials: store.records(campaignId, 'trial'), steps: store.records(campaignId, 'step'), orders: store.records(campaignId, 'order'), payments: store.records(campaignId, 'payment') }
  }
  private result(ref: CampaignRef, records: Records): Pick<CampaignView, 'numbers' | 'criterionResult' | 'answer' | 'next'> {
    const campaign = this.judged(ref, this.store.campaign(ref)), now = this.store.now(), { watch } = campaign
    const numbers = numbersOf(records, now)
    const first = records.sends.filter((s) => s.confirmedBy === 'provider').map((s) => s.sentAt).sort()[0]
    // Mail counts as read for the whole window only from the first letter on, and only when every area could be looked at.
    const complete = first !== undefined && watch.checkedFrom !== null && watch.checkedFrom <= first && this.store.mailbox(ref.productId).missing.length === 0
    const criterionResult = criterionOf(campaign.criterion, records, watch.checkedTo, complete, now)
    return { numbers, criterionResult, answer: answerOf(criterionResult, numbers, records.events), next: nextOf({ campaign, records, letters: this.letters.views(ref), mailbox: this.mailbox.view(ref.productId), result: criterionResult, numbers }) }
  }
  aggregate(ref: CampaignRef): Aggregate {
    const records = this.records(ref.campaignId), { numbers: n, criterionResult } = this.result(ref, records)
    return {
      companies: n.companies, letters: n.letters, replied: n.repliedOf.replied.length, humanMessages: n.humanMessages, autoReplies: n.autoReplies, bounced: n.bounced, tasks: n.tasks, shown: n.shown, paidCompanies: new Set(paidOrders(records).map((o) => o.companyId)).size,
      orders: n.orders, repeated: n.funnel.find((r) => r.stage === 'repeat')!.companies.length, criterion: criterionResult.state, decision: this.store.records(ref.campaignId, 'snapshot').findLast((s) => s.decision)?.decision?.kind ?? null
    }
  }

  view(ref: CampaignRef): CampaignView {
    const { researchKept, ...campaign } = this.judged(ref, this.base.campaign(ref))
    const { store } = this, id = ref.campaignId, records = this.records(id), offers = store.records(id, 'offer'), snapshots = store.records(id, 'snapshot'), last = snapshots.at(-1)
    return {
      campaign, researchNow: this.study.changed(ref, campaign.research, researchKept), ...records, events: records.events, letters: this.letters.views(ref), queries: store.records(id, 'query'), findings: store.records(id, 'finding'), options: store.records(id, 'option'),
      offers, costs: store.records(id, 'cost'), snapshots, brand: store.brand(ref.productId), mailbox: this.mailbox.view(ref.productId), noContact: store.noContact(ref.productId).map(({ eventId: _e, ...n }) => n),
      earlier: records.companies.flatMap((c) => this.base.earlier(ref, c)), notNow: records.companies.flatMap((c) => { const reason = this.letters.whyNot(ref, c.id, 'first'); return reason ? [{ companyId: c.id, reason }] : [] }), ...this.result(ref, records),
      stale: last !== undefined && last.fingerprint !== fingerprintOf(records, offers.length, campaign.criterion), job: this.base.jobs.get(id)?.job ?? null, jobError: this.base.errors.get(id) ?? null, cleanup: this.base.cleanup.of(id, campaign.cleanupAt), now: store.now()
    }
  }
  home(rawProduct: Id): OutreachHome {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    return {
      mailbox: this.mailbox.view(productId),
      campaigns: this.store.campaigns(productId).map((c): CampaignRow => {
        const ref = { productId, campaignId: c.id }, { numbers, next, criterionResult } = this.result(ref, this.records(c.id))
        return { id: c.id, title: c.title, question: c.question, state: c.state, companies: c.aggregate?.companies ?? numbers.companies, replied: c.aggregate?.replied ?? numbers.repliedOf.replied.length, next, nextCheckAt: c.state === 'active' ? c.watch.nextAt : null, windowEndsAt: criterionResult.endsAt, cleanupAt: c.cleanupAt, cleanup: this.base.cleanup.of(c.id, c.cleanupAt) }
      })
    }
  }
  inbox(rawProduct: Id): InboxEvent[] {
    const productId = this.base.product(rawProduct)
    this.base.cleanup.overdue()
    const mailbox = this.store.mailbox(productId).connected
    return this.store.campaigns(productId).filter((c) => c.state !== 'cleaned').flatMap((c) => {
      const names = new Map(this.store.companies(c.id).map((x) => [x.id, x.name]))
      return this.store.events(c.id).filter((e) => e.link !== 'dismissed' && (e.seenAt === null || (e.link === 'review' && c.state !== 'closed'))).map((event) => ({ id: event.id, campaignId: c.id, campaign: c.title, company: event.companyId ? names.get(event.companyId) ?? null : null, mailbox, event }))
    }).sort((a, b) => b.event.receivedAt.localeCompare(a.event.receivedAt))
  }
}
