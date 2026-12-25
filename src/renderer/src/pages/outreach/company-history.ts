import type { CampaignView, Company } from '../../../../shared/outreach'
import { KIND_LABEL, ORDER_LABEL, STEP_LABEL } from './labels'

export interface HistoryLine {
  at: string
  /** What happened, in the words of the interface. */
  what: string
  /** The owner's or the company's own words about it. */
  own: string
}

/** Everything that happened with a company in the campaign, oldest first. */
export function companyHistory(view: CampaignView, c: Company): HistoryLine[] {
  const ofCompany = (item: { companyId?: string | null }): boolean => item.companyId === c.id
  return [
    ...c.history.map((h) => ({ at: h.at, what: h.what, own: h.detail })),
    ...view.sends.filter(ofCompany).map((s) => ({ at: s.sentAt, what: s.confirmedBy === 'provider' ? 'Letter sent, confirmed by the mailbox' : 'Letter sent, by your word', own: s.subject || s.basis })),
    ...view.events.filter((e) => ofCompany(e) && e.link === 'linked' && e.source === 'mail').map((e) => ({ at: e.receivedAt, what: KIND_LABEL[e.kind], own: e.subject })),
    ...view.steps.filter(ofCompany).map((s) => ({ at: s.at, what: STEP_LABEL[s.kind], own: s.note })),
    ...view.orders.filter(ofCompany).map((o) => ({ at: o.at, what: ORDER_LABEL[o.kind], own: o.title }))
  ].sort((a, b) => a.at.localeCompare(b.at))
}
