import { useState } from 'react'
import type { Company } from '../../../../shared/outreach'
import { outreachHref } from '../../route'
import { Badge, Button, Card, ConfirmAction, Disclosure } from '../../ui'
import { CompanyContacts } from './CompanyContacts'
import { CompanyDecision, type CardMode } from './CompanyDecision'
import { CompanyForm, companyInput } from './CompanyForm'
import { CompanyHistory } from './CompanyHistory'
import { GROUP_LABEL, GROUP_TONE, STANCE_LABEL, STANCE_TONE } from './labels'
import { Fact, Note, OutLink, moment, useDesk } from './parts'

/** One company: what is known about it, the owner's decision, its people and its history. */
export function CompanyCard({ c }: { c: Company }) {
  const { view } = useDesk()
  const [mode, setMode] = useState<CardMode>(null)
  const close = (): void => setMode(null)
  const earlier = view.earlier.filter((e) => e.companyId === c.id)
  return (
    <>
      <CardTop c={c} onEdit={() => setMode('edit')} />
      <Card title={<span translate="no">{c.name}</span>} actions={<Badge tone={GROUP_TONE[c.group]}>{GROUP_LABEL[c.group]}</Badge>}>
        {mode === 'edit' ? <CompanyForm id={c.id} initial={companyInput(c)} onClose={close} /> : <CompanyFacts c={c} />}
        <CompanySigns name={c.name} />
        {earlier.map((e) => <Note key={e.campaign + e.sentAt} tone="warn" testId="outreach-earlier"><span>{e.refused ? 'This company said no in another campaign of the product.' : 'Another campaign of the product wrote to this company already.'}</span> <span translate="no">{e.campaign}</span> <span>{moment(e.sentAt, view.campaign.watch.timezone)}</span></Note>)}
        <CompanyDecision c={c} mode={mode} setMode={setMode} wroteBefore={earlier.length > 0} />
      </Card>
      <CompanyContacts c={c} editing={mode === 'contact'} onEdit={() => setMode('contact')} onClose={close} />
      <CompanyHistory c={c} adding={mode === 'sent'} onAdd={() => setMode('sent')} onClose={close} />
    </>
  )
}

/** The way back to the list, and what is done with the card as a whole. */
function CardTop({ c, onEdit }: { c: Company; onEdit: () => void }) {
  const { view, run, busy, locked } = useDesk()
  const toList = (): void => { window.location.hash = outreachHref(view.campaign.id, 'companies') }
  const remove = async (): Promise<void> => {
    if (await run('outreach.company.remove', { id: c.id })) toList()
  }
  return (
    <div className="row outreach-between">
      <Button variant="quiet" onClick={toList}>All companies</Button>
      {!locked && <div className="row"><Button onClick={onEdit}>Edit</Button><ConfirmAction label="Delete" question="Delete the card of this company?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={remove} /></div>}
    </div>
  )
}

function CompanyFacts({ c }: { c: Company }) {
  return (
    <dl className="kv outreach-kv-wide">
      <Fact label="Domain">{c.domain}</Fact>
      {c.otherDomains.length > 0 && <Fact label="Other domains of the company">{c.otherDomains.join(', ')}</Fact>}
      <Fact label="Segment">{c.segment}</Fact>
      {(c.client || c.project) && <><Fact label="Its client in the public case">{c.client}</Fact><Fact label="Project for that client">{c.project}</Fact></>}
      <Fact label="Public reason to write">{c.signal}</Fact>
      {c.signalUrl && <Fact label="Where it stands"><OutLink href={c.signalUrl}>{c.signalUrl}</OutLink></Fact>}
      <Fact label="What you could show them">{c.feature}</Fact>
      <Fact label="Why it may be useful">{c.why}</Fact>
      <Fact label="What is not known">{c.unknown}</Fact>
      <Fact label="Risk">{c.risk}</Fact>
      <Fact label="Conditions to respect in the letter">{c.conditions}</Fact>
      <Fact label="Pages it was taken from">{c.sources.length > 0 && <ul>{c.sources.map((s) => <li key={s}><OutLink href={s}>{s}</OutLink></li>)}</ul>}</Fact>
      {c.again && <Fact label="Why you write again">{c.again}</Fact>}
      {c.excludeReason && <Fact label="Why it is left out">{c.excludeReason}</Fact>}
    </dl>
  )
}

/** What the study of the market found about this very company. */
function CompanySigns({ name }: { name: string }) {
  const { view } = useDesk()
  const signs = view.findings.filter((f) => !f.excluded && f.about && f.about.toLowerCase() === name.toLowerCase())
  if (signs.length === 0) return null
  return (
    <Disclosure title="What the sources say about it" aside={String(signs.length)}>
      <ul className="outreach-lines">{signs.map((f) => <li key={f.id}><div className="outreach-grow"><OutLink href={f.url}><span translate="no">{f.title || f.url}</span></OutLink><div translate="no" className="muted small">{f.summary}</div></div><Badge tone={STANCE_TONE[f.stance]}>{STANCE_LABEL[f.stance]}</Badge></li>)}</ul>
    </Disclosure>
  )
}
