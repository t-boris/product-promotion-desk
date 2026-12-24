import { useState } from 'react'
import type { Company, CompanyInput, Contact, Group } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { usePaging } from '../../list-paging'
import { outreachHref, parseOutreachHash } from '../../route'
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, Hint } from '../../ui'
import { useHash } from '../../use-hash'
import { ShowMore } from '../ShowMore'
import { GROUP_LABEL, GROUP_TONE, KIND_LABEL, ORDER_LABEL, STEP_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, OutLink, Table, Text, gmailLink, moment, useDesk } from './parts'

const EMPTY: CompanyInput = { name: '', domain: '', segment: '', signal: '', signalUrl: '', feature: '', why: '', unknown: '', risk: '', conditions: '' }

function CompanyForm({ id, initial, onClose }: { id: Id | null; initial: CompanyInput; onClose: () => void }) {
  const { run } = useDesk()
  const [form, setForm] = useState(initial)
  const text = (key: keyof CompanyInput, label: string, rows?: number) => <Text label={label} rows={rows} value={String(form[key] ?? '')} onChange={(v) => setForm({ ...form, [key]: v })} testId={`outreach-company-${key}`} />
  return (
    <FormBox testId="outreach-company" disabled={!form.name.trim()} onCancel={onClose} onSubmit={() => run('outreach.company.save', { id, input: form })}>
      <div className="outreach-fields">{text('name', 'Company')}{text('domain', 'Domain')}{text('segment', 'Segment')}{text('signalUrl', 'Page of the public reason')}</div>
      {text('signal', 'Public reason to write', 2)}{text('feature', 'What you could show them', 2)}{text('why', 'Why it may be useful', 2)}{text('unknown', 'What is not known', 2)}
      <div className="outreach-fields">{text('risk', 'Risk')}{text('conditions', 'Conditions to respect in the letter')}</div>
    </FormBox>
  )
}

export function CompaniesTab() {
  const { view, run, idle, locked } = useDesk()
  const open = parseOutreachHash(useHash()).companyId
  const [filter, setFilter] = useState<Group | 'all'>('all')
  const [adding, setAdding] = useState(false)
  const { companies, sends, letters } = view
  const company = companies.find((c) => c.id === open)
  const groups = (['proposed', 'first', 'reserve', 'later', 'excluded'] as const).filter((g) => companies.some((c) => c.group === g))
  const shown = companies.filter((c) => filter === 'all' || c.group === filter)
  const paged = usePaging(shown, filter)
  if (company) return <CompanyCard key={company.id} c={company} />
  if (companies.length === 0 && !adding) {
    return (
      <EmptyState title="No companies yet" art="list" action={!locked && <><Button variant="primary" disabled={idle} onClick={() => void run('outreach.companies.find')} data-testid="outreach-find">Find companies</Button><Button onClick={() => setAdding(true)} data-testid="outreach-company-add">Add by hand</Button></>}>
        Find them by the public pages of their work and services, or add a company you know.
      </EmptyState>
    )
  }
  const chosen = companies.filter((c) => (c.group === 'first' || c.group === 'reserve') && !letters.some((l) => l.companyId === c.id) && !sends.some((s) => s.companyId === c.id))
  return (
    <>
      <Card
        title="Companies"
        actions={!locked && (
          <>
            <Button disabled={idle} onClick={() => void run('outreach.companies.find')} data-testid="outreach-find">Find more</Button>
            <Button onClick={() => setAdding(true)} data-testid="outreach-company-add">Add by hand</Button>
            {chosen.length > 0 && <Button variant="primary" disabled={idle} onClick={() => void run('outreach.letters.write', { companyIds: chosen.map((c) => c.id) }).then((ok) => { if (ok) window.location.hash = outreachHref(view.campaign.id, 'letters') })} data-testid="outreach-write">{`Write letters: ${chosen.length}`}</Button>}
          </>
        )}
      >
        {adding && <CompanyForm id={null} initial={EMPTY} onClose={() => setAdding(false)} />}
        {groups.length > 1 && (
          <div className="row outreach-filter">
            <Button variant={filter === 'all' ? 'secondary' : 'quiet'} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</Button>
            {groups.map((g) => <Button key={g} variant={filter === g ? 'secondary' : 'quiet'} aria-pressed={filter === g} onClick={() => setFilter(g)}>{GROUP_LABEL[g]}</Button>)}
          </div>
        )}
        <Table label="Companies" head={['Company', 'Why it may be useful', 'What is not known', 'Group', 'State']} testId="outreach-companies">
          {paged.visible.map((c) => {
            const contact = c.contacts.find((p) => p.id === c.contactId), banned = c.contacts.some((p) => isBlocked(view.noContact, p.email))
            return (
              <tr key={c.id}>
                <td><a href={outreachHref(view.campaign.id, 'companies', c.id)} className="outreach-name" translate="no">{c.name}</a><div className="muted small" translate="no">{contact ? contact.name || contact.email : ''}</div></td>
                <td translate="no">{c.why || c.signal || '—'}</td>
                <td translate="no">{c.unknown || '—'}</td>
                <td><Badge tone={GROUP_TONE[c.group]}>{GROUP_LABEL[c.group]}</Badge></td>
                <td>
                  <div className="row">
                    {sends.some((s) => s.companyId === c.id && s.confirmedBy === 'provider') ? <Badge tone="good">Letter sent</Badge> : sends.some((s) => s.companyId === c.id) ? <Badge tone="warn">Sent by your word</Badge> : letters.some((l) => l.companyId === c.id) ? <Badge tone="info">Letter prepared</Badge> : contact ? !contact.confirmedAt && <Badge tone="warn">Address not checked</Badge> : <Badge>No recipient</Badge>}
                    {banned && <Badge tone="bad">Do not write</Badge>}
                  </div>
                </td>
              </tr>
            )
          })}
        </Table>
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="outreach-companies-more" />
      </Card>
      <Banned />
    </>
  )
}

export function isBlocked(list: { address: string }[], email: string): boolean {
  const at = email.lastIndexOf('@')
  return list.some((n) => n.address === email || (n.address.startsWith('@') && (email.slice(at) === n.address || email.slice(at + 1).endsWith(`.${n.address.slice(1)}`))))
}

/** Who asked not to be written to, for every campaign of the product. */
function Banned() {
  const { view: { noContact, campaign }, run, busy } = useDesk()
  const [address, setAddress] = useState('')
  return (
    <Disclosure title="Do not write to" aside={String(noContact.length)} testId="outreach-banned">
      <Hint>It holds for every campaign of this product, and stays after a campaign is closed and cleaned. Other products are not told.</Hint>
      <ul className="outreach-lines">
        {noContact.map((n) => <li key={n.id}><span><span translate="no">{n.address}</span> <span className="muted small">{moment(n.createdAt, campaign.watch.timezone)}</span></span><ConfirmAction label="Allow again" question="Allow letters to this address again? Do it only if the person said so." confirmLabel="Allow again" variant="quiet" disabled={busy} onConfirm={() => run('outreach.unblock', { id: n.id })} /></li>)}
      </ul>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void run('outreach.block', { address }).then((ok) => { if (ok) setAddress('') }) }}>
        <input className="input" aria-label="Address, or @domain for a whole company" placeholder="name@company.com, @company.com" value={address} onChange={(e) => setAddress(e.target.value)} />
        <Button type="submit" disabled={busy || !address.trim()}>Add</Button>
      </form>
    </Disclosure>
  )
}

function CompanyCard({ c }: { c: Company }) {
  const { view, run, busy, locked } = useDesk()
  const zone = view.campaign.watch.timezone
  const [mode, setMode] = useState<'edit' | 'exclude' | 'contact' | 'sent' | null>(null)
  const [contact, setContact] = useState<Partial<Contact>>({})
  const [reason, setReason] = useState('')
  const [sent, setSent] = useState({ at: '', basis: '' })
  const sends = view.sends.filter((s) => s.companyId === c.id), offer = view.offers.at(-1)
  const history = [
    ...c.history.map((h) => ({ at: h.at, what: h.what, own: h.detail })), ...sends.map((s) => ({ at: s.sentAt, what: s.confirmedBy === 'provider' ? 'Letter sent, confirmed by the mailbox' : 'Letter sent, by your word', own: s.subject || s.basis })),
    ...view.events.filter((e) => e.companyId === c.id && e.link === 'linked' && e.source === 'mail').map((e) => ({ at: e.receivedAt, what: KIND_LABEL[e.kind], own: e.subject })), ...view.steps.filter((s) => s.companyId === c.id).map((s) => ({ at: s.at, what: STEP_LABEL[s.kind], own: s.note })),
    ...view.orders.filter((o) => o.companyId === c.id).map((o) => ({ at: o.at, what: ORDER_LABEL[o.kind], own: o.title }))
  ].sort((a, b) => a.at.localeCompare(b.at))
  return (
    <>
      <div className="row outreach-between">
        <Button variant="quiet" onClick={() => (window.location.hash = outreachHref(view.campaign.id, 'companies'))}>All companies</Button>
        {!locked && <div className="row"><Button onClick={() => setMode('edit')}>Edit</Button><ConfirmAction label="Delete" question="Delete the card of this company?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={async () => { if (await run('outreach.company.remove', { id: c.id })) window.location.hash = outreachHref(view.campaign.id, 'companies') }} /></div>}
      </div>
      <Card title={<span translate="no">{c.name}</span>} actions={<Badge tone={GROUP_TONE[c.group]}>{GROUP_LABEL[c.group]}</Badge>}>
        {mode === 'edit' ? <CompanyForm id={c.id} initial={{ ...EMPTY, ...Object.fromEntries((Object.keys(EMPTY) as (keyof CompanyInput)[]).map((k) => [k, c[k as keyof Company]])), otherDomains: c.otherDomains }} onClose={() => setMode(null)} /> : (
          <dl className="kv outreach-kv-wide">
            <Fact label="Domain">{[c.domain, ...c.otherDomains].filter(Boolean).join(', ')}</Fact><Fact label="Public reason to write">{c.signal}</Fact>{c.signalUrl && <Fact label="Where it stands"><OutLink href={c.signalUrl}>{c.signalUrl}</OutLink></Fact>}<Fact label="What you could show them">{c.feature}</Fact><Fact label="Why it may be useful">{c.why}</Fact><Fact label="What is not known">{c.unknown}</Fact><Fact label="Risk">{c.risk}</Fact><Fact label="Conditions to respect in the letter">{c.conditions}</Fact>{c.excludeReason && <Fact label="Why it is left out">{c.excludeReason}</Fact>}
          </dl>
        )}
        {!locked && mode !== 'edit' && (
          <div className="row outreach-filter" data-testid="outreach-decide">
            {(['first', 'reserve', 'later'] as const).map((g) => <Button key={g} variant={c.group === g ? 'secondary' : 'ghost'} aria-pressed={c.group === g} disabled={busy} onClick={() => void run('outreach.company.decide', { id: c.id, group: g, reason: '' })}>{GROUP_LABEL[g]}</Button>)}
            <Button disabled={busy} onClick={() => setMode('exclude')}>Leave out…</Button>
          </div>
        )}
        {mode === 'exclude' && <FormBox saveLabel="Leave out" disabled={!reason.trim()} onCancel={() => setMode(null)} onSubmit={() => run('outreach.company.decide', { id: c.id, group: 'excluded', reason })}><Text label="Why it is left out" value={reason} onChange={setReason} /></FormBox>}
      </Card>
      <Card title="Recipient" actions={!locked && <Button onClick={() => { setContact({ kind: 'personal' }); setMode('contact') }}>Add a contact</Button>}>
        {c.contacts.length === 0 && mode !== 'contact' && <Hint>Nobody yet. Take an address the company publishes itself.</Hint>}
        {mode === 'contact' && (
          <FormBox testId="outreach-contact" disabled={!contact.email?.trim()} onCancel={() => setMode(null)} onSubmit={() => run('outreach.contact.save', { companyId: c.id, input: { ...(contact.id ? { id: contact.id } : {}), name: contact.name ?? '', role: contact.role ?? '', email: contact.email ?? '', kind: contact.kind ?? 'personal', source: contact.source ?? '' } })}>
            <div className="outreach-fields">
              <Text label="Name" value={contact.name ?? ''} onChange={(name) => setContact({ ...contact, name })} /><Text label="Role" value={contact.role ?? ''} onChange={(role) => setContact({ ...contact, role })} /><Text label="Address" type="email" value={contact.email ?? ''} onChange={(email) => setContact({ ...contact, email })} />
              <Choice label="Kind of address" value={contact.kind ?? 'personal'} onChange={(kind) => setContact({ ...contact, kind })} options={[['personal', 'Personal work address'], ['shared', 'Shared address']]} /><Text label="Where the address is published" value={contact.source ?? ''} onChange={(source) => setContact({ ...contact, source })} />
            </div>
          </FormBox>
        )}
        <ul className="outreach-lines">
          {c.contacts.map((p) => {
            const no = isBlocked(view.noContact, p.email)
            return (
              <li key={p.id}>
                <div><strong translate="no">{[p.name, p.role].filter(Boolean).join(' · ') || p.email}</strong><div className="muted small" translate="no">{[p.email, p.source].filter(Boolean).join(' · ')}</div><div className="row">{c.contactId === p.id && <Badge tone="info">Letters go here</Badge>}<Badge tone={p.confirmedAt ? 'good' : 'warn'}>{p.confirmedAt ? 'Address checked' : 'Address not checked'}</Badge>{no && <Badge tone="bad">Do not write</Badge>}</div></div>
                {!locked && <div className="row">
                  {!p.confirmedAt && <Button disabled={busy || !p.source} title={p.source ? undefined : 'Say where the address is published first'} onClick={() => void run('outreach.contact', { companyId: c.id, contactId: p.id, action: 'confirm' })}>I checked it</Button>}
                  {c.contactId !== p.id && !no && <Button disabled={busy} onClick={() => void run('outreach.contact', { companyId: c.id, contactId: p.id, action: 'choose' })}>Write to this person</Button>}
                  <Button variant="quiet" onClick={() => { setContact(p); setMode('contact') }}>Edit</Button>
                  <Button variant="quiet" disabled={busy} onClick={() => void run('outreach.contact', { companyId: c.id, contactId: p.id, action: 'remove' })}>Remove</Button>
                </div>}
              </li>
            )
          })}
        </ul>
        {c.contacts.some((p) => isBlocked(view.noContact, p.email)) && <Note tone="warn">A person of this company asked not to be written to. This holds for their address in every campaign of the product. Another person of the company can be written to.</Note>}
      </Card>
      <Card title="History" actions={!locked && <Button onClick={() => setMode('sent')}>I sent a letter elsewhere</Button>}>
        {mode === 'sent' && <FormBox disabled={!sent.at || !sent.basis.trim()} onCancel={() => setMode(null)} onSubmit={() => run('outreach.sent.owner', { input: { companyId: c.id, at: new Date(sent.at).toISOString(), basis: sent.basis } })}><div className="outreach-fields"><Text label="When" type="datetime-local" value={sent.at} onChange={(at) => setSent({ ...sent, at })} /><Text label="How you know" value={sent.basis} onChange={(basis) => setSent({ ...sent, basis })} /></div><Hint>It is counted apart: the mailbox does not confirm it.</Hint></FormBox>}
        {offer && <Hint><span>Current offer:</span> <span translate="no">{offer.promise}</span></Hint>}
        <ol className="outreach-history">{history.map((h, i) => <li key={i}><span className="muted small">{moment(h.at, zone)}</span> <span>{h.what}</span> <span translate="no" className="muted">{h.own}</span></li>)}</ol>
        <ul className="outreach-lines">
          {sends.map((s) => { const href = gmailLink(view, s.gmailId); return <li key={s.id}><span translate="no">{s.subject || s.basis}</span><span className="row">{href && <OutLink href={href}>Open in Gmail</OutLink>}{!locked && <ConfirmAction label="Unlink" question="Take this letter out of the campaign? The letter in Gmail stays." confirmLabel="Unlink" variant="quiet" disabled={busy} onConfirm={() => run('outreach.sent.unlink', { id: s.id })} />}</span></li> })}
        </ul>
      </Card>
    </>
  )
}
