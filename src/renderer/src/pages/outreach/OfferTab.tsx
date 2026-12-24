import { useState } from 'react'
import { CRITERION_EVENTS, EMPTY_OFFER, OPTION_FIELDS, type BrandInput, type CriterionEvent, type DomainOption, type Kept, type Material, type OfferTerms } from '../../../../shared/outreach'
import { Badge, Button, Card, Disclosure, Hint, IconButton } from '../../ui'
import { CHECK_LABEL, DNS_LABEL, DOMAIN_LABEL, EVENT_LABEL, MATERIAL_LABEL, OFFER_HINT, OFFER_LABEL, OPTION_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, Table, Text, entries, moment, useDesk } from './parts'

const TERMS = Object.keys(EMPTY_OFFER) as (keyof OfferTerms)[]

export function OfferTab() {
  return <><Options /><OfferCard /><CriterionCard /><LetterRules /><BrandCard /></>
}

function Options() {
  const { view: { options }, run, idle, locked, busy } = useDesk()
  const [choosing, setChoosing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const chosen = options.find((o) => o.chosen)
  return (
    <Card title="Comparison" actions={!locked && <Button disabled={idle} onClick={() => void run('outreach.options')} data-testid="outreach-options">{options.length ? 'Compare again' : 'Compare what could be offered'}</Button>}>
      {options.length === 0 ? <Hint>The AI compares several offers by the same questions, from the sources you have found. What is not known stays marked as not known. You choose.</Hint> : (
        <>
          <Table label="Comparison" head={['', ...options.map((o) => o.name)]} testId="outreach-options-table">
            {OPTION_FIELDS.map((field) => <tr key={field}><th scope="row">{OPTION_LABEL[field]}</th>{options.map((o) => <td key={o.id}>{o.values[field] ? <span translate="no">{o.values[field]}</span> : <span className="muted">Not known</span>}</td>)}</tr>)}
            {([['arguments', 'Arguments for'], ['against', 'Arguments against'], ['gaps', 'What is missing'], ['returnWhen', 'When to come back to it']] as const).map(([key, label]) => <tr key={key}><th scope="row">{label}</th>{options.map((o) => <td key={o.id} translate="no">{o[key] || '—'}</td>)}</tr>)}
            <tr><th scope="row">Your choice</th>{options.map((o) => <td key={o.id}>{o.chosen ? <Badge tone="good">Chosen</Badge> : !locked && <Button disabled={busy} onClick={() => { setReason(''); setChoosing(o.id) }}>Choose</Button>}</td>)}</tr>
          </Table>
          {choosing && <FormBox saveLabel="Choose" disabled={!reason.trim()} onCancel={() => setChoosing(null)} onSubmit={() => run('outreach.choose', { id: choosing, reason })}><Text label="Why this one" rows={2} value={reason} onChange={setReason} /></FormBox>}
          {chosen && <Hint><strong>Why it was chosen:</strong> <span translate="no">{chosen.reason}</span></Hint>}
        </>
      )}
    </Card>
  )
}

function OfferCard() {
  const { view: { offers }, run, locked } = useDesk()
  const last = offers.at(-1)
  const [form, setForm] = useState<OfferTerms | null>(null)
  const show = (o: Kept<'offer'>) => <dl className="kv outreach-kv-wide">{TERMS.filter((k) => o[k]).map((k) => <Fact key={k} label={OFFER_LABEL[k]}>{o[k]}</Fact>)}</dl>
  return (
    <Card title={last ? `Offer, version ${last.version}` : 'Offer'} actions={!locked && !form && <Button onClick={() => setForm(last ? { ...EMPTY_OFFER, ...Object.fromEntries(TERMS.map((k) => [k, last[k]])) } : EMPTY_OFFER)} data-testid="outreach-offer-edit">{last ? 'Make a new version' : 'Write the offer'}</Button>}>
      {form ? (
        <FormBox testId="outreach-offer" disabled={!form.promise.trim() || !form.action.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.offer', { input: form })}>
          <div className="outreach-fields">{TERMS.map((k) => <Text key={k} label={OFFER_LABEL[k]} hint={OFFER_HINT[k]} rows={2} value={form[k]} onChange={(v) => setForm({ ...form, [k]: v })} testId={`outreach-offer-${k}`} />)}</div>
        </FormBox>
      ) : last ? show(last) : <Hint>What you promise, what is included and which one action you ask for. The letters are written from this.</Hint>}
      {offers.length > 1 && <Disclosure title="Earlier versions" aside={String(offers.length - 1)}>{offers.slice(0, -1).reverse().map((o) => <Disclosure key={o.id} title={`Version ${o.version}`}>{show(o)}</Disclosure>)}</Disclosure>}
      <Hint>Letters that were sent keep their version when the terms change.</Hint>
    </Card>
  )
}

function CriterionCard() {
  const { view: { campaign: { criterion: c, watch } }, run, locked } = useDesk()
  const [form, setForm] = useState<{ event: CriterionEvent; threshold: string; windowDays: string; weak: string; insufficient: string } | null>(null)
  return (
    <Card title="Criterion" actions={!locked && !form && <Button onClick={() => setForm({ event: c?.event ?? 'task_and_meeting', threshold: String(c?.threshold ?? 1), windowDays: String(c?.windowDays ?? 14), weak: c?.weak ?? '', insufficient: c?.insufficient ?? '' })} data-testid="outreach-criterion-edit">{c ? 'Change' : 'Set the criterion'}</Button>}>
      {form ? (
        <FormBox testId="outreach-criterion" onCancel={() => setForm(null)} onSubmit={() => run('outreach.criterion', { input: { ...form, threshold: Number(form.threshold), windowDays: Number(form.windowDays) } })}>
          <div className="outreach-fields">
            <Choice label="What a company must do" value={form.event} onChange={(event) => setForm({ ...form, event })} options={CRITERION_EVENTS.map((e) => [e, EVENT_LABEL[e]])} />
            <Text label="In how many companies" type="number" value={form.threshold} onChange={(threshold) => setForm({ ...form, threshold })} />
            <Text label="In how many days" type="number" value={form.windowDays} onChange={(windowDays) => setForm({ ...form, windowDays })} />
          </div>
          <Text label="What you do on a weak result" value={form.weak} onChange={(weak) => setForm({ ...form, weak })} />
          <Text label="What you do when the data does not suffice" value={form.insufficient} onChange={(insufficient) => setForm({ ...form, insufficient })} />
        </FormBox>
      ) : c ? (
        <>
          <dl className="kv outreach-kv-wide"><Fact label="A company" own={false}>{EVENT_LABEL[c.event]}</Fact><Fact label="At least, companies" own={false}>{c.threshold}</Fact><Fact label="Within, days" own={false}>{c.windowDays}</Fact>{c.weak && <Fact label="On a weak result">{c.weak}</Fact>}{c.insufficient && <Fact label="When the data does not suffice">{c.insufficient}</Fact>}<Fact label="Set on" own={false}>{moment(c.setAt, watch.timezone)}</Fact></dl>
          {c.afterSending && <Hint tone="warn">Set after letters had gone out: for those letters it is a look back, not a test.</Hint>}
          {c.event === 'task_and_meeting' && <Hint>A task without a date does not count, nor does a date without a task. "Send me an example" is interest, not a task.</Hint>}
        </>
      ) : <Hint>Say before the letters go out what must happen for you to go on. Otherwise any result can be explained away.</Hint>}
    </Card>
  )
}

/** What every letter must hold: the owner's postal address and the wording of refusal. */
function LetterRules() {
  const { view: { brand }, campaign, run, locked } = useDesk()
  const [form, setForm] = useState<{ postal: string; optOut: string } | null>(null)
  return (
    <Card title="In every letter" actions={!locked && !form && <Button onClick={() => setForm({ postal: brand.postal, optOut: brand.optOut })} data-testid="outreach-postal-edit">{brand.postal ? 'Change' : 'Choose the postal address'}</Button>}>
      {!brand.postal && !form && <Note tone="warn">No draft can be written to Gmail: every letter must hold a postal address. The texts can be prepared without it.</Note>}
      {form ? (
        <FormBox testId="outreach-postal" disabled={!form.optOut.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.brand', { productId: campaign.productId, input: form } as never)}>
          <Text label="Postal address to publish" rows={2} value={form.postal} onChange={(postal) => setForm({ ...form, postal })} hint="Everybody who gets a letter sees this address. The application never fills it in itself." testId="outreach-postal-text" />
          <Text label="Wording of refusal" rows={2} value={form.optOut} onChange={(optOut) => setForm({ ...form, optOut })} />
        </FormBox>
      ) : <dl className="kv outreach-kv-wide"><Fact label="Postal address">{brand.postal}</Fact><Fact label="Wording of refusal">{brand.optOut}</Fact></dl>}
      <Hint>The rule is the same for every country and campaign and cannot be turned off. Only their presence is checked, not whether the letter follows the law.</Hint>
    </Card>
  )
}

function BrandCard() {
  const { view: { brand: b, campaign: { watch } }, campaign, run, busy, locked } = useDesk()
  const [form, setForm] = useState<BrandInput | null>(null)
  const save = (input: BrandInput): Promise<boolean> => run('outreach.brand', { productId: campaign.productId, input } as never)
  const open = (): void => setForm({ publicName: b.publicName, founder: b.founder, sender: b.sender, signature: b.signature, description: b.description, site: b.site, siteText: b.siteText, siteBrief: b.siteBrief, replyTested: b.replyTested, materials: b.materials, domains: b.domains })
  const materials = form?.materials ?? [], domains = form?.domains ?? []
  const material = (i: number, patch: Partial<Material>): void => setForm({ ...form, materials: materials.map((m, n) => (n === i ? { ...m, ...patch } : m)) })
  const domain = (i: number, patch: Partial<DomainOption>): void => setForm({ ...form, domains: domains.map((d, n) => (n === i ? { ...d, ...patch } : d)) })
  return (
    <Card title="Site and brand" actions={!locked && !form && <><Button disabled={busy || !b.site} onClick={() => void run('outreach.site')} data-testid="outreach-site">Check the site</Button><Button onClick={open} data-testid="outreach-brand-edit">Change</Button></>}>
      {form ? (
        <FormBox testId="outreach-brand" onCancel={() => setForm(null)} onSubmit={() => save(form)}>
          <div className="outreach-fields">
            <Text label="Public name" value={form.publicName ?? ''} onChange={(publicName) => setForm({ ...form, publicName })} testId="outreach-brand-name" />
            <Text label="Who writes" value={form.founder ?? ''} onChange={(founder) => setForm({ ...form, founder })} />
            <Text label="Sender address" type="email" value={form.sender ?? ''} onChange={(sender) => setForm({ ...form, sender })} />
            <Text label="Site" type="url" value={form.site ?? ''} onChange={(site) => setForm({ ...form, site })} />
            <Text label="Words the site must show" value={form.siteText ?? ''} onChange={(siteText) => setForm({ ...form, siteText })} hint="A page without them is taken for a placeholder." />
            <Text label="How you tested that an answer arrives" value={form.replyTested ?? ''} onChange={(replyTested) => setForm({ ...form, replyTested })} />
          </div>
          <Text label="Signature" rows={3} value={form.signature ?? ''} onChange={(signature) => setForm({ ...form, signature })} />
          <Text label="What you do, in your own words" rows={3} value={form.description ?? ''} onChange={(description) => setForm({ ...form, description })} hint="The AI takes facts about you only from here and from the offer." />
          <Text label="Brief for the site" rows={3} value={form.siteBrief ?? ''} onChange={(siteBrief) => setForm({ ...form, siteBrief })} />
          <h4>Examples you can show</h4>
          {materials.map((m, i) => (
            <div key={i} className="outreach-fields outreach-line-form">
              <Text label="Name" value={m.name} onChange={(name) => material(i, { name })} /><Choice label="What it is" value={m.kind} onChange={(kind) => material(i, { kind })} options={entries(MATERIAL_LABEL)} /><Text label="Address" value={m.url} onChange={(url) => material(i, { url })} />
              <IconButton icon="close" label="Remove the example" onClick={() => setForm({ ...form, materials: materials.filter((_, n) => n !== i) })} />
            </div>
          ))}
          <div><Button onClick={() => setForm({ ...form, materials: [...materials, { name: '', kind: 'simulation', url: '', note: '' }] })}>Add an example</Button></div>
          <h4>Domains</h4>
          {domains.map((d, i) => (
            <div key={i} className="outreach-fields outreach-line-form">
              <Text label="Domain" value={d.domain} onChange={(v) => domain(i, { domain: v })} /><Choice label="State" value={d.state} onChange={(state) => domain(i, { state })} options={entries(DOMAIN_LABEL)} /><Text label="Risk" value={d.risk} onChange={(risk) => domain(i, { risk })} /><Text label="First year and renewal" value={d.firstYear} onChange={(firstYear) => domain(i, { firstYear })} />
              <IconButton icon="close" label="Remove the domain" onClick={() => setForm({ ...form, domains: domains.filter((_, n) => n !== i) })} />
            </div>
          ))}
          <div><Button onClick={() => setForm({ ...form, domains: [...domains, { domain: '', state: 'proposed', risk: '', source: '', firstYear: '', renewal: '', checkedAt: '' }] })}>Add a domain</Button></div>
        </FormBox>
      ) : (
        <>
          <dl className="kv outreach-kv-wide"><Fact label="Public name">{b.publicName}</Fact><Fact label="Who writes">{b.founder}</Fact><Fact label="Sender address">{b.sender}</Fact><Fact label="Site">{b.site}</Fact><Fact label="Signature">{b.signature && <span className="outreach-words">{b.signature}</span>}</Fact><Fact label="An answer arrives">{b.replyTested}</Fact></dl>
          {b.checks.length > 0 && (
            <Table label="Checks of the site" head={['Address', 'Result', 'Checked']}>
              {b.checks.map((c) => <tr key={c.url}><td translate="no">{c.url}</td><td><Badge tone={c.result === 'ok' ? 'good' : 'warn'}>{CHECK_LABEL[c.result]}</Badge> <span className="muted small">{c.status ?? ''}</span>{c.addresses.length > 0 && <div className="muted small" translate="no">{c.addresses.join(', ')}</div>}</td><td>{moment(c.at, watch.timezone)}</td></tr>)}
            </Table>
          )}
          {b.dns && <dl className="kv" data-testid="outreach-dns">{(['mx', 'spf', 'dkim', 'dmarc'] as const).map((k) => <Fact key={k} label={k.toUpperCase()} own={false}>{DNS_LABEL[b.dns![k]]}</Fact>)}</dl>}
          {b.materials.length > 0 && <ul className="outreach-lines">{b.materials.map((m) => <li key={m.name}><span translate="no">{m.name}</span><Badge tone={m.kind === 'working' ? 'good' : 'warn'}>{MATERIAL_LABEL[m.kind]}</Badge></li>)}</ul>}
          {b.domains.length > 0 && <ul className="outreach-lines">{b.domains.map((d) => <li key={d.domain}><span translate="no">{[d.domain, d.risk].filter(Boolean).join(' · ')}</span><Badge tone={d.state === 'connected' ? 'good' : 'neutral'}>{DOMAIN_LABEL[d.state]}</Badge></li>)}</ul>}
        </>
      )}
      <Hint>The mail records are looked up, but whether a letter reaches the inbox is not known from them.</Hint>
    </Card>
  )
}
