// Who must not be written to because a message asked for it (REQ-034): the address of its author, or the whole company when the message names it.
import type { MailEvent } from '../../shared/outreach'
import type { Id } from '../../shared/types'
import { domainOf, sharedHost } from './addresses'
import type { OutreachStore } from './store'

export function ban(store: OutreachStore, productId: Id, event: Pick<MailEvent, 'id' | 'from' | 'wholeCompany'>): void {
  store.addNoContact(productId, event.from, event.id)
  if (event.wholeCompany && !sharedHost(domainOf(event.from))) store.addNoContact(productId, `@${domainOf(event.from)}`, event.id)
}

/** Takes back what one message asked for. Another message that asked the same, in any campaign of the product, keeps the address blocked. */
export function unban(store: OutreachStore, productId: Id, eventId: Id): void {
  const freed = store.noContact(productId).filter((n) => n.eventId === eventId).map((n) => n.address)
  store.removeNoContact(productId, { eventId })
  if (freed.length === 0) return
  const stillAsks = (e: MailEvent): boolean => e.id !== eventId && e.source === 'mail' && e.link !== 'dismissed' && e.labels.includes('stop')
  for (const campaign of store.campaigns(productId)) {
    for (const e of store.events(campaign.id).filter(stillAsks)) {
      if (freed.includes(e.from)) store.addNoContact(productId, e.from, e.id)
      if (e.wholeCompany && freed.includes(`@${domainOf(e.from)}`)) store.addNoContact(productId, `@${domainOf(e.from)}`, e.id)
    }
  }
}
