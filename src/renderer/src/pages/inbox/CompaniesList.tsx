import type { InboxEvent } from '../../../../shared/outreach'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import { Badge, Button, EmptyState, ErrorNote, formatTime } from '../../ui'
import { HUMAN_LABEL, KIND_LABEL, KIND_TONE } from '../outreach/labels'
import { OutLink, messageLink } from '../outreach/parts'

/** What came from companies and waits for the owner: answers, notices, messages to decide on, reminders (REQ-037). */
export function CompaniesList({ productId, items }: { productId: string; items: InboxEvent[] }) {
  const [seen, seeing] = useAction(async (item: InboxEvent) => { await call('outreach.event.seen', { productId, campaignId: item.campaignId, id: item.id }) })
  if (items.length === 0) return <EmptyState fill art="inbox" title="Nothing new from companies" action={<a className="btn" href={outreachHref()}>Open work with companies</a>}>Answers to your letters and notices of non-delivery appear here.</EmptyState>
  return (
    <div className="stack" data-testid="inbox-companies">
      <ErrorNote error={seeing.error} />
      <ul className="inbox-companies">
        {items.map((item) => <CompanyMessage key={item.id} item={item} busy={seeing.busy} onNoted={() => void seen(item)} />)}
      </ul>
    </div>
  )
}

function CompanyMessage({ item, busy, onNoted }: { item: InboxEvent; busy: boolean; onNoted: () => void }) {
  const { event } = item
  const href = messageLink(item.mailbox, event.gmailId)
  return (
    <li>
      <div>
        <MessageBadges event={event} />
        {item.company && event.companyId ? <a href={outreachHref(item.campaignId, 'companies', event.companyId)} translate="no"><strong>{item.company}</strong></a> : <strong translate="no">{event.from}</strong>} <span className="muted" translate="no">{event.subject}</span>
        <div className="muted small" translate="no">{item.campaign}</div>
      </div>
      <div className="row">
        {href && <OutLink href={href}>Open in Gmail</OutLink>}
        <a className="btn" href={outreachHref(item.campaignId, 'replies')}>Open</a>
        {event.seenAt === null && event.link !== 'review' && <Button variant="quiet" disabled={busy} onClick={onNoted}>Noted</Button>}
      </div>
    </li>
  )
}

/** What kind of message it is, what a person meant by it, and when it came. */
function MessageBadges({ event }: { event: InboxEvent['event'] }) {
  return (
    <div className="row">
      {event.source === 'reminder' ? <Badge>It has been quiet</Badge> : <Badge tone={KIND_TONE[event.kind]}>{KIND_LABEL[event.kind]}</Badge>}
      {event.link === 'review' && <Badge tone="warn">Needs your decision</Badge>}
      {event.labels.map((l) => <Badge key={l} tone={l === 'stop' ? 'bad' : 'info'}>{HUMAN_LABEL[l]}</Badge>)}
      {event.labels.length > 0 && !event.confirmedAt && <Badge>By rules</Badge>}
      <span className="muted small">{formatTime(event.receivedAt)}</span>
    </div>
  )
}
