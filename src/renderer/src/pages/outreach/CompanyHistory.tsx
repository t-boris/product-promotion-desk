import { useState } from 'react'
import type { Company, Send } from '../../../../shared/outreach'
import { Badge, Button, Card, ConfirmAction, Disclosure, Hint } from '../../ui'
import { companyHistory } from './company-history'
import { Fact, FormBox, OutLink, Text, gmailLink, moment, useDesk } from './parts'

/** What happened with a company, and the letters it got. `adding`: the form of a letter sent elsewhere is open. */
export function CompanyHistory({ c, adding, onAdd, onClose }: { c: Company; adding: boolean; onAdd: () => void; onClose: () => void }) {
  const { view, run, locked } = useDesk()
  const zone = view.campaign.watch.timezone
  const [sent, setSent] = useState({ at: '', basis: '' })
  const offer = view.offers.at(-1)
  const save = (): Promise<boolean> => run('outreach.sent.owner', { input: { companyId: c.id, at: new Date(sent.at).toISOString(), basis: sent.basis } })
  return (
    <Card title="History" actions={!locked && <Button onClick={onAdd}>I sent a letter elsewhere</Button>}>
      {adding && (
        <FormBox disabled={!sent.at || !sent.basis.trim()} onCancel={onClose} onSubmit={save}>
          <div className="outreach-fields"><Text label="When" type="datetime-local" value={sent.at} onChange={(at) => setSent({ ...sent, at })} /><Text label="How you know" value={sent.basis} onChange={(basis) => setSent({ ...sent, basis })} /></div>
          <Hint>It is counted apart: the mailbox does not confirm it.</Hint>
        </FormBox>
      )}
      {offer && <Hint><span>Current offer:</span> <span translate="no">{offer.promise}</span></Hint>}
      <ol className="outreach-history">{companyHistory(view, c).map((h, i) => <li key={i}><span className="muted small">{moment(h.at, zone)}</span> <span>{h.what}</span> <span translate="no" className="muted">{h.own}</span></li>)}</ol>
      <ul className="outreach-lines">
        {view.sends.filter((s) => s.companyId === c.id).map((s) => <SentLetter key={s.id} s={s} />)}
      </ul>
    </Card>
  )
}

function SentLetter({ s }: { s: Send }) {
  const { view, run, busy, locked } = useDesk()
  const href = gmailLink(view, s.gmailId)
  return (
    <li>
      <div className="outreach-grow">
        <span translate="no">{s.subject || s.basis}</span>
        {s.text === 'changed' && <> <Badge tone="warn">Another text than prepared here</Badge></>}
        {s.confirmedBy === 'provider' && <MailboxRecord s={s} zone={view.campaign.watch.timezone} />}
      </div>
      <span className="row">
        {href && <OutLink href={href}>Open in Gmail</OutLink>}
        {!locked && <ConfirmAction label="Unlink" question="Take this letter out of the campaign? The letter in Gmail stays." confirmLabel="Unlink" variant="quiet" disabled={busy} onConfirm={() => run('outreach.sent.unlink', { id: s.id })} />}
      </span>
    </li>
  )
}

function MailboxRecord({ s, zone }: { s: Send; zone: string }) {
  return (
    <Disclosure title="Where it stands in the mailbox">
      <dl className="kv">
        <Fact label="Mailbox">{s.mailbox}</Fact>
        <Fact label="From">{s.from}</Fact>
        <Fact label="To">{s.to}</Fact>
        <Fact label="Sent" own={false}>{moment(s.sentAt, zone)} <span translate="no">{zone}</span></Fact>
        <Fact label="Version of the offer" own={false}>{s.offerVersion}</Fact>
        <Fact label="Version of the letter" own={false}>{s.letterVersion}</Fact>
        <Fact label="Message-ID">{s.messageId}</Fact>
        <Fact label="Id of the message in Gmail">{s.gmailId}</Fact>
        <Fact label="Id of the thread in Gmail">{s.threadId}</Fact>
      </dl>
    </Disclosure>
  )
}
