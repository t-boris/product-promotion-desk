import type { Company } from '../../../../shared/outreach'
import { outreachHref } from '../../route'
import { Badge, Card, Hint } from '../../ui'
import { Fact, Note, OutLink, Table, useDesk } from './parts'

/** A company that gets no letter now, and why. */
export interface NotNow {
  c: Company
  reason: string
}

/** What the letters will rest on, before the AI writes them (REQ-029), and why some companies get none. */
export function LetterGrounds({ chosen, left }: { chosen: Company[]; left: NotNow[] }) {
  const { view } = useDesk(), offer = view.offers.at(-1)
  return (
    <Card title="Before the letters are written">
      {offer ? (
        <dl className="kv outreach-kv-wide" data-testid="outreach-grounds"><Fact label="What we can do now">{offer.promise}</Fact><Fact label="What we do not promise">{offer.excludes}</Fact><Fact label="Conditions of the free trial">{offer.test}</Fact><Fact label="What we ask">{offer.action}</Fact></dl>
      ) : <Note tone="warn" actions={<a className="btn" href={outreachHref(view.campaign.id, 'offer')}>Write the offer</a>}>There is no offer yet, so the letters would have nothing to promise and nothing to ask for.</Note>}
      {chosen.length > 0 && (
        <Table label="Before the letters are written" head={['Company', 'Public reason to write', 'Why it may be useful', 'What you could show them']}>
          {chosen.map((c) => <GroundsRow key={c.id} c={c} />)}
        </Table>
      )}
      {left.length > 0 && <ul className="outreach-lines" data-testid="outreach-not-now">{left.map(({ c, reason }) => <li key={c.id}><div><a href={outreachHref(view.campaign.id, 'companies', c.id)} translate="no">{c.name}</a> <span className="muted">{reason}</span></div><Badge tone="warn">No letter now</Badge></li>)}</ul>}
      <Hint>These notes are for you. The letter is written from the offer and from what is public.</Hint>
    </Card>
  )
}

function GroundsRow({ c }: { c: Company }) {
  return (
    <tr>
      <td translate="no">{c.name}</td>
      <td>
        {c.signal ? <span translate="no">{c.signal}</span> : <span className="muted">Not known</span>}
        {c.signal && (c.signalUrl ? <div className="small"><OutLink href={c.signalUrl}>Source</OutLink></div> : <div><Badge tone="warn">No source</Badge></div>)}
      </td>
      <td translate="no">{c.why || '—'}</td>
      <td translate="no">{c.feature || '—'}</td>
    </tr>
  )
}
