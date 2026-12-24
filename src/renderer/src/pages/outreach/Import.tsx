import { useState } from 'react'
import type { ImportChoice, SentCandidate } from '../../../../shared/outreach'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import { Badge, Button, Card, ErrorNote, Hint } from '../../ui'
import { GROUP_LABEL } from './labels'
import { MailboxCard } from './MailboxCard'
import { Note, Table, Text, moment, nameOf, useDesk } from './parts'

const MATCH: Record<SentCandidate['state'], string> = { match: 'Exact', other_recipient: 'Another recipient', new: 'New company', linked: 'Linked already', several: 'Several companies fit' }
const nameFrom = (to: string): string => { const part = to.slice(to.indexOf('@') + 1).split('.')[0] ?? ''; return part.charAt(0).toUpperCase() + part.slice(1) }
const today = (): string => new Date().toISOString().slice(0, 10)
type Row = SentCandidate & { picked: boolean; company: string; name: string; group: 'first' | 'reserve'; offer: string }

/** Links letters the owner has sent before. It only reads: no draft and no letter is made. */
export function ImportLetters() {
  const { view, campaign, idle } = useDesk()
  const zone = view.campaign.watch.timezone
  const known = [...new Set(view.companies.flatMap((c) => [c.domain, ...c.contacts.filter((p) => p.id === c.contactId).map((p) => p.email)]).filter(Boolean))]
  const [from, setFrom] = useState(today())
  const [to, setTo] = useState(today())
  const [domains, setDomains] = useState(known.join(', '))
  const [words, setWords] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [linked, setLinked] = useState<number | null>(null)
  const [find, finding] = useAction(async () => {
    const found = await call('outreach.sent.find', { ...campaign, input: { from, to, domains: domains.split(/[\s,;]+/).filter(Boolean), words } })
    setLinked(null)
    // A letter whose recipient differs from the card waits for the owner's own choice.
    setRows(found.map((f) => ({ ...f, picked: f.state === 'match' || f.state === 'new', company: f.state === 'match' ? f.companyId ?? '' : '', name: nameFrom(f.to), group: 'first', offer: f.offerVersion === null ? '' : String(f.offerVersion) })))
  })
  const [link, linking] = useAction(async () => {
    const choices: ImportChoice[] = (rows ?? []).filter((r) => r.picked && r.state !== 'linked').map((r) => ({ key: r.key, companyId: r.company || null, companyName: r.company ? '' : r.name, group: r.group, offerVersion: r.offer ? Number(r.offer) : null }))
    const done = await call('outreach.sent.link', { ...campaign, choices })
    setRows(null)
    setLinked(done.linked)
  })
  const set = (key: string, patch: Partial<Row>): void => setRows((now) => now?.map((r) => (r.key === key ? { ...r, ...patch } : r)) ?? null)
  const picked = rows?.filter((r) => r.picked && r.state !== 'linked') ?? []
  const connected = view.mailbox.state === 'connected'
  const toCampaign = <Button onClick={() => (window.location.hash = outreachHref(campaign.campaignId, 'replies'))} data-testid="outreach-import-done">Open the campaign</Button>
  return (
    <>
      <Card title="Link sent letters" actions={toCampaign}>
        <Hint>The application only reads the mail. No letter and no draft is made. Letters that were sent already need neither a postal address nor the wording of refusal.</Hint>
      </Card>
      {!connected && <MailboxCard />}
      {connected && (
        <Card title="Where to look">
          <form className="outreach-form" onSubmit={(e) => { e.preventDefault(); if (!idle && !finding.busy) void find() }} data-testid="outreach-import">
            <p><Badge tone="good">Reading</Badge> <span translate="no">{view.mailbox.connected}</span></p>
            <div className="outreach-fields">
              <Text label="Sent from" type="date" value={from} onChange={setFrom} testId="outreach-import-from" />
              <Text label="Sent until" type="date" value={to} onChange={setTo} testId="outreach-import-to" />
              <Text label="Words in the subject" value={words} onChange={setWords} />
            </div>
            <Text label="Domains or addresses of the recipients" rows={2} value={domains} onChange={setDomains} hint="Separated by commas." testId="outreach-import-domains" />
            <div className="row outreach-form-actions"><Button type="submit" variant={rows?.length ? 'ghost' : 'primary'} disabled={idle || finding.busy || !domains.trim()} data-testid="outreach-import-find">{finding.busy ? 'Looking in the sent mail…' : 'Find letters'}</Button></div>
          </form>
          <ErrorNote error={finding.error ?? linking.error} />
        </Card>
      )}
      {rows?.length === 0 && <Note>No letter fits. The sent mail of these days was read completely. Check the period, the domains and the mailbox. A company can also be added by hand, but then its letter is not confirmed.</Note>}
      {rows && rows.length > 0 && (
        <Card title="Letters found" actions={<Button variant="primary" disabled={picked.length === 0 || linking.busy || picked.some((r) => !r.company && !r.name.trim())} onClick={() => void link()} data-testid="outreach-import-link">{`Link letters: ${picked.length}`}</Button>}>
          {rows.some((r) => r.state === 'other_recipient' || r.state === 'several') && <Hint tone="warn">Some letters need your decision: the recipient is not the one on the card, or several companies fit. Until you choose, they are not counted.</Hint>}
          <Table label="Letters found" head={['Choose', 'Recipient and subject', 'Sent', 'Company', 'Group', 'Offer', 'Match']} testId="outreach-import-rows">
            {rows.map((r) => (
              <tr key={r.key}>
                <td><input type="checkbox" aria-label="Link this letter" checked={r.picked} disabled={r.state === 'linked'} onChange={(e) => set(r.key, { picked: e.target.checked })} /></td>
                <td translate="no"><div>{r.toName ? `${r.toName} · ${r.to}` : r.to}</div><div className="muted small">{r.subject}</div></td>
                <td>{moment(r.sentAt, zone)}</td>
                <td>
                  {r.state === 'linked' ? <span translate="no">{nameOf(view.companies, r.companyId)}</span> : (
                    <div className="stack outreach-tight">
                      <select className="input" aria-label="Company" value={r.company} onChange={(e) => set(r.key, { company: e.target.value })}>
                        <option value="">New company</option>
                        {view.companies.map((c) => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
                      </select>
                      {!r.company && <input className="input" aria-label="Name of the new company" value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} />}
                    </div>
                  )}
                </td>
                <td>{r.state !== 'linked' && !r.company && <select className="input" aria-label="Group" value={r.group} onChange={(e) => set(r.key, { group: e.target.value as Row['group'] })}><option value="first">{GROUP_LABEL.first}</option><option value="reserve">{GROUP_LABEL.reserve}</option></select>}</td>
                <td>{r.state !== 'linked' && <select className="input" aria-label="Version of the offer" value={r.offer} onChange={(e) => set(r.key, { offer: e.target.value })}><option value="">Not known</option>{view.offers.map((o) => <option key={o.id} value={o.version}>{o.version}</option>)}</select>}</td>
                <td><Badge tone={r.state === 'match' || r.state === 'linked' ? 'good' : r.state === 'new' ? 'info' : 'warn'}>{MATCH[r.state]}</Badge>{r.text === 'changed' && <Badge tone="warn">Another text than prepared here</Badge>}{!r.hasMessageId && <Badge tone="warn">No Message-ID</Badge>}{!r.hasThread && <Badge tone="warn">No thread id</Badge>}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {linked !== null && (
        <Note tone="good" actions={toCampaign} testId="outreach-import-result">{linked > 0 ? `Letters linked: ${linked}. Whether they were delivered is not known.` : 'Nothing new: these letters are linked already.'}</Note>
      )}
    </>
  )
}
