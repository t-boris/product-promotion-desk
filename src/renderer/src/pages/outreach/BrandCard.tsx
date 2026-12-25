// The site and the brand the letters speak for: what is known about them, and what a look at the site and its records has shown.
import { useState } from 'react'
import { BRIEF_FIELDS, type Brand, type BrandInput, type DomainOption, type SiteCheck } from '../../../../shared/outreach'
import { Badge, Button, Card, Disclosure, Hint } from '../../ui'
import { BrandForm } from './BrandForm'
import { BRIEF_LABEL, CHECK_LABEL, DNS_LABEL, DOMAIN_LABEL, MATERIAL_LABEL } from './labels'
import { Fact, OutLink, Table, moment, useDesk } from './parts'

const DNS_RECORDS = ['mx', 'spf', 'dkim', 'dmarc'] as const

/** What the owner may change; the results of the checks are not among it. */
const inputOf = (b: Brand): BrandInput => ({
  publicName: b.publicName, founder: b.founder, sender: b.sender, signature: b.signature, description: b.description, language: b.language, brief: b.brief, site: b.site, siteText: b.siteText, siteBrief: b.siteBrief,
  replyTested: b.replyTested, materials: b.materials, domains: b.domains
})

export function BrandCard() {
  const { view: { brand }, run, busy, locked } = useDesk()
  const [form, setForm] = useState<BrandInput | null>(null)
  return (
    <Card title="Site and brand" actions={!locked && !form && <><Button disabled={busy || !brand.site} onClick={() => void run('outreach.site')} data-testid="outreach-site">Check the site</Button><Button onClick={() => setForm(inputOf(brand))} data-testid="outreach-brand-edit">Change</Button></>}>
      {form ? <BrandForm form={form} onChange={setForm} onClose={() => setForm(null)} /> : <BrandFacts b={brand} />}
      <Hint>The mail records are looked up, but whether a letter reaches the inbox is not known from them.</Hint>
    </Card>
  )
}

function BrandFacts({ b }: { b: Brand }) {
  const { dns } = b
  return (
    <>
      <BrandWords b={b} />
      {(BRIEF_FIELDS.some((f) => b.brief[f]) || b.siteBrief) && <SiteBriefFacts b={b} />}
      {b.checks.length > 0 && <SiteChecks checks={b.checks} />}
      {dns && <dl className="kv" data-testid="outreach-dns">{DNS_RECORDS.map((k) => <Fact key={k} label={k.toUpperCase()} own={false}>{DNS_LABEL[dns[k]]}</Fact>)}</dl>}
      {b.materials.length > 0 && <Materials materials={b.materials} />}
      {b.domains.length > 0 && <ul className="outreach-lines">{b.domains.map((d) => <DomainLine key={d.domain} d={d} />)}</ul>}
    </>
  )
}

function BrandWords({ b }: { b: Brand }) {
  return (
    <dl className="kv outreach-kv-wide">
      <Fact label="Public name">{b.publicName}</Fact>
      <Fact label="Who writes">{b.founder}</Fact>
      <Fact label="Sender address">{b.sender}</Fact>
      <Fact label="Site">{b.site}</Fact>
      <Fact label="Signature">{b.signature && <span className="outreach-words">{b.signature}</span>}</Fact>
      <Fact label="An answer arrives">{b.replyTested}</Fact>
      <Fact label="What you do, in your own words">{b.description && <span className="outreach-words">{b.description}</span>}</Fact>
      {b.description && <Fact label="Version and language" own={false}>{Math.max(b.descriptionVersion, 1)}{b.language && <> · <span translate="no">{b.language}</span></>}</Fact>}
    </dl>
  )
}

function SiteBriefFacts({ b }: { b: Brand }) {
  return (
    <Disclosure title="Brief for the site" testId="outreach-brief">
      <dl className="kv outreach-kv-wide">
        {BRIEF_FIELDS.map((f) => <Fact key={f} label={BRIEF_LABEL[f]}>{b.brief[f]}</Fact>)}
        {b.siteBrief && <Fact label="Notes to the brief"><span className="outreach-words">{b.siteBrief}</span></Fact>}
      </dl>
    </Disclosure>
  )
}

// ───────────────────────────── the checks of the site ─────────────────────────────

function SiteChecks({ checks }: { checks: SiteCheck[] }) {
  const { view: { campaign: { watch } } } = useDesk()
  return (
    <>
      <Table label="Checks of the site" head={['Address', 'Result', 'Checked']}>
        {checks.map((c, i) => <tr key={`${c.url}-${i}`}><td><CheckedPage c={c} /></td><td><CheckResult c={c} /></td><td>{moment(c.at, watch.timezone)}</td></tr>)}
      </Table>
      {checks.some((c) => c.forms?.length) && <Hint>Who reads what is typed into a form cannot be seen from outside. Write to yourself through it once.</Hint>}
    </>
  )
}

function CheckedPage({ c }: { c: SiteCheck }) {
  return (
    <>
      <span translate="no">{c.url}</span>
      {c.finalUrl && c.finalUrl !== c.url && <div className="muted small"><span>Leads to</span> <span translate="no">{c.finalUrl}</span></div>}
      {c.title && <div className="muted small" translate="no">{c.title}</div>}
    </>
  )
}

function CheckResult({ c }: { c: SiteCheck }) {
  const forms = c.forms ?? []
  return (
    <>
      <Badge tone={c.result === 'ok' ? 'good' : 'warn'}>{CHECK_LABEL[c.result]}</Badge> <span className="muted small">{c.status ?? ''}</span>
      <div className="muted small">{c.https ? 'HTTPS works' : 'No HTTPS'}</div>
      {c.addresses.length > 0 && <div className="muted small"><span>Addresses on the page:</span> <span translate="no">{c.addresses.join(', ')}</span></div>}
      {forms.length > 0 && <div className="muted small"><span>The form sends to:</span> <span translate="no">{forms.join(', ')}</span></div>}
    </>
  )
}

// ───────────────────────────── examples and domains ─────────────────────────────

function Materials({ materials }: { materials: Brand['materials'] }) {
  return (
    <ul className="outreach-lines">
      {materials.map((m) => (
        <li key={m.name}>
          <span><span translate="no">{m.name}</span> {m.url && m.kind !== 'local' && <OutLink href={m.url}><span translate="no">{m.url}</span></OutLink>}</span>
          <Badge tone={m.kind === 'working' ? 'good' : 'warn'}>{MATERIAL_LABEL[m.kind]}</Badge>
        </li>
      ))}
    </ul>
  )
}

function DomainLine({ d }: { d: DomainOption }) {
  const { view: { campaign: { watch } } } = useDesk()
  return (
    <li>
      <div className="outreach-grow">
        <span translate="no">{[d.domain, d.risk].filter(Boolean).join(' · ')}</span>
        <div className="muted small">
          {d.checkedAt && <><span>Checked on</span> <span>{moment(d.checkedAt.slice(0, 10), watch.timezone)}</span> </>}
          {d.source && <span translate="no">{d.source} </span>}
          {d.firstYear && <><span>Price of the first year</span>: <span translate="no">{d.firstYear}</span> </>}
          {d.renewal && <><span>Price of a renewal</span>: <span translate="no">{d.renewal}</span></>}
        </div>
      </div>
      <Badge tone={d.state === 'connected' ? 'good' : 'neutral'}>{DOMAIN_LABEL[d.state]}</Badge>
    </li>
  )
}
