import { useState } from 'react'
import type { CampaignView, Company, Contact, Group } from '../../../../shared/outreach'
import { usePaging } from '../../list-paging'
import { outreachHref, parseOutreachHash } from '../../route'
import { Badge, Button, Card, EmptyState } from '../../ui'
import { useHash } from '../../use-hash'
import { ShowMore } from '../ShowMore'
import { BannedAddresses } from './BannedAddresses'
import { CompanyCard } from './CompanyCard'
import { CompanyForm, EMPTY_COMPANY } from './CompanyForm'
import { GROUP_LABEL, GROUP_TONE } from './labels'
import { LetterGrounds, type NotNow } from './LetterGrounds'
import { isBlocked } from './no-contact'
import { Table, useDesk } from './parts'

export { isBlocked }

type GroupChoice = Group | 'all'

export function CompaniesTab() {
  const { view, locked } = useDesk()
  const open = parseOutreachHash(useHash()).companyId
  const [filter, setFilter] = useState<GroupChoice>('all')
  const [adding, setAdding] = useState(false)
  const { companies } = view
  const company = companies.find((c) => c.id === open)
  const shown = companies.filter((c) => filter === 'all' || c.group === filter)
  const paged = usePaging(shown, filter)
  if (company) return <CompanyCard key={company.id} c={company} />
  if (companies.length === 0 && !adding) return <NoCompanies onAdd={() => setAdding(true)} />
  const { chosen, left } = withoutLetter(view)
  return (
    <>
      <Card title="Companies" actions={!locked && <ListActions chosen={chosen} onAdd={() => setAdding(true)} />}>
        {adding && <CompanyForm id={null} initial={EMPTY_COMPANY} onClose={() => setAdding(false)} />}
        <GroupFilter companies={companies} filter={filter} onChange={setFilter} />
        <Table label="Companies" head={['Company', 'Why it may be useful', 'What is not known', 'Group', 'State']} testId="outreach-companies">
          {paged.visible.map((c) => <CompanyRow key={c.id} c={c} />)}
        </Table>
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="outreach-companies-more" />
      </Card>
      {!locked && chosen.length + left.length > 0 && <LetterGrounds chosen={chosen} left={left} />}
      <BannedAddresses />
    </>
  )
}

/** The companies to write to that have no letter yet: those that can get one now, and those that cannot, with the reason. */
function withoutLetter(view: CampaignView): { chosen: Company[]; left: NotNow[] } {
  const { companies, letters, sends, notNow } = view
  const wanted = companies.filter((c) => (c.group === 'first' || c.group === 'reserve') && !letters.some((l) => l.companyId === c.id) && !sends.some((s) => s.companyId === c.id))
  const chosen: Company[] = []
  const left: NotNow[] = []
  for (const c of wanted) {
    const reason = notNow.find((n) => n.companyId === c.id)?.reason
    if (reason) left.push({ c, reason })
    else chosen.push(c)
  }
  return { chosen, left }
}

function NoCompanies({ onAdd }: { onAdd: () => void }) {
  const { run, idle, locked } = useDesk()
  return (
    <EmptyState title="No companies yet" art="list" action={!locked && <><Button variant="primary" disabled={idle} onClick={() => void run('outreach.companies.find')} data-testid="outreach-find">Find companies</Button><Button onClick={onAdd} data-testid="outreach-company-add">Add by hand</Button></>}>
      Find them by the public pages of their work and services, or add a company you know.
    </EmptyState>
  )
}

function ListActions({ chosen, onAdd }: { chosen: Company[]; onAdd: () => void }) {
  const { view, run, idle } = useDesk()
  const write = async (): Promise<void> => {
    if (await run('outreach.letters.write', { companyIds: chosen.map((c) => c.id) })) window.location.hash = outreachHref(view.campaign.id, 'letters')
  }
  return (
    <>
      <Button disabled={idle} onClick={() => void run('outreach.companies.find')} data-testid="outreach-find">Find more</Button>
      <Button onClick={onAdd} data-testid="outreach-company-add">Add by hand</Button>
      {chosen.length > 0 && <Button variant="primary" disabled={idle} onClick={() => void write()} data-testid="outreach-write">{`Write letters: ${chosen.length}`}</Button>}
    </>
  )
}

/** The groups that have a company; with one group there is nothing to choose. */
function GroupFilter({ companies, filter, onChange }: { companies: Company[]; filter: GroupChoice; onChange: (next: GroupChoice) => void }) {
  const groups = (['proposed', 'first', 'reserve', 'later', 'excluded'] as const).filter((g) => companies.some((c) => c.group === g))
  if (groups.length <= 1) return null
  return (
    <div className="row outreach-filter">
      <Button variant={filter === 'all' ? 'secondary' : 'quiet'} aria-pressed={filter === 'all'} onClick={() => onChange('all')}>All</Button>
      {groups.map((g) => <Button key={g} variant={filter === g ? 'secondary' : 'quiet'} aria-pressed={filter === g} onClick={() => onChange(g)}>{GROUP_LABEL[g]}</Button>)}
    </div>
  )
}

function CompanyRow({ c }: { c: Company }) {
  const { view } = useDesk()
  const contact = c.contacts.find((p) => p.id === c.contactId), banned = c.contacts.some((p) => isBlocked(view.noContact, p.email))
  return (
    <tr>
      <td><a href={outreachHref(view.campaign.id, 'companies', c.id)} className="outreach-name" translate="no">{c.name}</a><div className="muted small" translate="no">{contact ? contact.name || contact.email : ''}</div></td>
      <td translate="no">{c.why || c.signal || '—'}</td>
      <td translate="no">{c.unknown || '—'}</td>
      <td><Badge tone={GROUP_TONE[c.group]}>{GROUP_LABEL[c.group]}</Badge></td>
      <td>
        <div className="row">
          <LetterState companyId={c.id} contact={contact} />
          {banned && <Badge tone="bad">Do not write</Badge>}
        </div>
      </td>
    </tr>
  )
}

/** How far the letter to a company got, or what it still lacks; nothing when only the letter itself is missing. */
function LetterState({ companyId, contact }: { companyId: string; contact: Contact | undefined }) {
  const { view: { sends, letters } } = useDesk()
  const sent = sends.filter((s) => s.companyId === companyId)
  if (sent.some((s) => s.confirmedBy === 'provider')) return <Badge tone="good">Letter sent</Badge>
  if (sent.length > 0) return <Badge tone="warn">Sent by your word</Badge>
  if (letters.some((l) => l.companyId === companyId)) return <Badge tone="info">Letter prepared</Badge>
  if (!contact) return <Badge>No recipient</Badge>
  return contact.confirmedAt ? null : <Badge tone="warn">Address not checked</Badge>
}
