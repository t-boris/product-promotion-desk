// What the owner says about a message (REQ-034): whose it is and what it means. Their word stands over the local rules, and what stood before is kept
// as a correction.
import { ApiError } from '../../shared/api'
import { HUMAN_LABELS, type CampaignRef, type HumanLabel, type MailEvent, type MailKind } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { line, type OutreachBase } from './base'
import type { MailboxConnection } from './mailbox-connection'
import { ban, unban } from './no-contact'
import { ownWords } from './reading'

export interface LabelInput { kind: MailKind; labels: HumanLabel[]; returnAt: string | null; wholeCompany?: boolean; reason?: string }

const KINDS: readonly MailKind[] = ['human', 'auto', 'away', 'delayed', 'bounced', 'unknown']
const dayOrNull = (value: string | null): string | null => (/^\d{4}-\d\d-\d\d$/.test(value ?? '') ? value : null)

export class MailDecisions {
  constructor(private readonly base: OutreachBase, private readonly connection: MailboxConnection) {}
  private get store(): OutreachBase['store'] { return this.base.store }

  private correction(event: MailEvent, reason?: string): MailEvent['corrections'] {
    const why = line(reason, 300)
    return [...event.corrections, { at: this.store.now(), ...(why ? { reason: why } : {}), from: JSON.stringify({ link: event.link, companyId: event.companyId, kind: event.kind, labels: event.labels }) }]
  }
  /** The owner's first look that agrees with the local rules corrects nothing. */
  private correctionsAfter(event: MailEvent, kind: MailKind, labels: HumanLabel[], reason?: string): MailEvent['corrections'] {
    const corrects = event.confirmedAt || labels.join() !== event.labels.join() || kind !== event.kind
    return corrects ? this.correction(event, reason) : event.corrections
  }
  link(ref: CampaignRef, eventId: Id, companyId: Id | null, reason?: string): void {
    this.base.editable(ref)
    const event = this.store.event(ref.campaignId, eventId)
    if (companyId) this.store.company(ref.campaignId, companyId)
    this.store.setEvent(ref.campaignId, eventId, { companyId, sendId: companyId === event.companyId ? event.sendId : null, link: companyId ? 'linked' : 'dismissed', basis: 'owner', corrections: this.correction(event, reason) })
    // A message that belongs to nobody here asked nothing of this product either.
    if (!companyId) unban(this.store, ref.productId, eventId)
    else if (event.labels.includes('stop')) ban(this.store, ref.productId, event)
    this.base.changed()
  }
  label(ref: CampaignRef, eventId: Id, input: LabelInput): void {
    this.base.editable(ref)
    const event = this.store.event(ref.campaignId, eventId)
    const labels = input.kind === 'human' ? HUMAN_LABELS.filter((l) => input.labels.includes(l)) : []
    if (input.kind === 'human' && labels.length === 0) throw new ApiError('invalid_input', 'Choose what the message means.')
    const kind = KINDS.find((k) => k === input.kind) ?? event.kind
    const stops = labels.includes('stop') && event.link !== 'dismissed'
    const wholeCompany = stops && input.wholeCompany === true
    this.store.setEvent(ref.campaignId, eventId, {
      kind, labels, wholeCompany, rules: [], confirmedAt: this.store.now(), returnAt: kind === 'away' ? dayOrNull(input.returnAt) : null, seenAt: event.seenAt ?? this.store.now(),
      corrections: this.correctionsAfter(event, kind, labels, input.reason)
    })
    unban(this.store, ref.productId, eventId)
    if (stops) ban(this.store, ref.productId, { id: eventId, from: event.from, wholeCompany })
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
    return this.connection.open(ref, async (session) => {
      const since = new Date(Date.parse(event.receivedAt) - 2 * 86_400_000).toISOString(), before = new Date(Date.parse(event.receivedAt) + 2 * 86_400_000).toISOString()
      for (const area of ['all', 'spam'] as const) {
        if (session.missing.includes(area)) continue
        const item = (await session.find({ area, since, before, from: [event.from], text: true })).find((i) => (event.gmailId ? i.gmailId === event.gmailId : i.at === event.receivedAt && i.subject.trim() === event.subject))
        if (item) return { text: ownWords(item.text) || item.text.trim() }
      }
      throw new ApiError('not_found', 'The message is no longer in the mailbox.')
    })
  }
}
