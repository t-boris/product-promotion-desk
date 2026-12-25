import type { SentCandidate } from '../../../../shared/outreach'
import { Badge, Button, Card, Hint, type Tone } from '../../ui'
import { GROUP_LABEL } from './labels'
import { Table, moment, nameOf, useDesk } from './parts'
import { pickedLetters, type ChangeLetter, type FoundLetter } from './useSentLetters'

const MATCH: Record<SentCandidate['state'], { label: string; tone: Tone }> = {
  match: { label: 'Exact', tone: 'good' },
  other_recipient: { label: 'Another recipient', tone: 'warn' },
  new: { label: 'New company', tone: 'info' },
  linked: { label: 'Linked already', tone: 'good' },
  several: { label: 'Several companies fit', tone: 'warn' }
}

/** The letters found in the sent mail: the owner says which of them belong to the campaign, and to which company. */
export function FoundLetters({ rows, onChange, linking, onLink }: { rows: FoundLetter[]; onChange: ChangeLetter; linking: boolean; onLink: () => void }) {
  const picked = pickedLetters(rows)
  return (
    <Card title="Letters found" actions={<Button variant="primary" disabled={picked.length === 0 || linking || picked.some((r) => !r.company && !r.name.trim())} onClick={onLink} data-testid="outreach-import-link">{`Link letters: ${picked.length}`}</Button>}>
      {rows.some((r) => r.state === 'other_recipient' || r.state === 'several') && <Hint tone="warn">Some letters need your decision: the recipient is not the one on the card, or several companies fit. Until you choose, they are not counted.</Hint>}
      <Table label="Letters found" head={['Choose', 'Recipient and subject', 'Sent', 'Company', 'Group', 'Offer', 'Match']} testId="outreach-import-rows">
        {rows.map((r) => <LetterRow key={r.key} r={r} set={(patch) => onChange(r.key, patch)} />)}
      </Table>
    </Card>
  )
}

interface LetterProps {
  r: FoundLetter
  set: (patch: Partial<FoundLetter>) => void
}

function LetterRow({ r, set }: LetterProps) {
  const { view } = useDesk()
  const linked = r.state === 'linked'
  return (
    <tr>
      <td><input type="checkbox" aria-label="Link this letter" checked={r.picked} disabled={linked} onChange={(e) => set({ picked: e.target.checked })} /></td>
      <td translate="no"><div>{r.toName ? `${r.toName} · ${r.to}` : r.to}</div><div className="muted small">{r.subject}</div></td>
      <td>{moment(r.sentAt, view.campaign.watch.timezone)}</td>
      <td>{linked ? <span translate="no">{nameOf(view.companies, r.companyId)}</span> : <CompanyOfLetter r={r} set={set} />}</td>
      <td>{!linked && !r.company && <select className="input" aria-label="Group" value={r.group} onChange={(e) => set({ group: e.target.value as FoundLetter['group'] })}><option value="first">{GROUP_LABEL.first}</option><option value="reserve">{GROUP_LABEL.reserve}</option></select>}</td>
      <td>{!linked && <select className="input" aria-label="Version of the offer" value={r.offer} onChange={(e) => set({ offer: e.target.value })}><option value="">Not known</option>{view.offers.map((o) => <option key={o.id} value={o.version}>{o.version}</option>)}</select>}</td>
      <td><LetterMatch r={r} /></td>
    </tr>
  )
}

/** The company the letter is linked to: one of the campaign, or a new one with the name typed here. */
function CompanyOfLetter({ r, set }: LetterProps) {
  const { view } = useDesk()
  return (
    <div className="stack outreach-tight">
      <select className="input" aria-label="Company" value={r.company} onChange={(e) => set({ company: e.target.value })}>
        <option value="">New company</option>
        {view.companies.map((c) => <option key={c.id} value={c.id} translate="no">{c.name}</option>)}
      </select>
      {!r.company && <input className="input" aria-label="Name of the new company" value={r.name} onChange={(e) => set({ name: e.target.value })} />}
    </div>
  )
}

/** How well the letter fits what the campaign knows, and what the mailbox did not say about it. */
function LetterMatch({ r }: { r: FoundLetter }) {
  const { label, tone } = MATCH[r.state]
  return (
    <>
      <Badge tone={tone}>{label}</Badge>
      {r.text === 'changed' && <Badge tone="warn">Another text than prepared here</Badge>}
      {!r.hasMessageId && <Badge tone="warn">No Message-ID</Badge>}
      {!r.hasThread && <Badge tone="warn">No thread id</Badge>}
    </>
  )
}
