import { useState } from 'react'
import { BRIEF_FIELDS, CRITERION_EVENTS, EMPTY_OFFER, EMPTY_SITE_BRIEF, OPTION_FIELDS, siteBriefFrom, type BrandInput, type CriterionEvent, type DomainOption, type Kept, type Material, type OfferOption, type OfferTerms } from '../../../../shared/outreach'
import { Badge, Button, Card, Disclosure, Hint, IconButton } from '../../ui'
import { BRIEF_LABEL, CHECK_LABEL, DNS_LABEL, DOMAIN_LABEL, EVENT_LABEL, MATERIAL_LABEL, OFFER_HINT, OFFER_LABEL, OPTION_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, OutLink, Table, Text, entries, moment, useDesk } from './parts'

const TERMS = Object.keys(EMPTY_OFFER) as (keyof OfferTerms)[]

export function OfferTab() {
  return <><Options /><OfferCard /><CriterionCard /><LetterRules /><BrandCard /></>
}

type OptionForm = Pick<OfferOption, 'name' | 'values' | 'gaps' | 'arguments' | 'against' | 'returnWhen'>
const EMPTY_OPTION: OptionForm = { name: '', values: Object.fromEntries(OPTION_FIELDS.map((f) => [f, ''])) as OptionForm['values'], gaps: '', arguments: '', against: '', returnWhen: '' }

function Options() {
  const { view: { options }, run, idle, locked, busy } = useDesk()
  const [choosing, setChoosing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState<{ id: string | null; data: OptionForm } | null>(null)
  const chosen = options.find((o) => o.chosen)
  return (
    <Card title="Comparison" actions={!locked && !form && <><Button onClick={() => setForm({ id: null, data: EMPTY_OPTION })} data-testid="outreach-option-add">Add an option</Button><Button disabled={idle} onClick={() => void run('outreach.options')} data-testid="outreach-options">{options.length ? 'Compare again' : 'Compare what could be offered'}</Button></>}>
      {form && (
        <FormBox testId="outreach-option" disabled={!form.data.name.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.record.save', { kind: 'option', id: form.id, companyId: null, input: { ...form.data } })}>
          <Text label="Name" value={form.data.name} onChange={(name) => setForm({ ...form, data: { ...form.data, name } })} testId="outreach-option-name" />
          <div className="outreach-fields">{OPTION_FIELDS.map((f) => <Text key={f} label={OPTION_LABEL[f]} rows={2} value={form.data.values[f]} onChange={(v) => setForm({ ...form, data: { ...form.data, values: { ...form.data.values, [f]: v } } })} />)}</div>
          <div className="outreach-fields">{([['arguments', 'Arguments for'], ['against', 'Arguments against'], ['gaps', 'What is missing'], ['returnWhen', 'When to come back to it']] as const).map(([key, label]) => <Text key={key} label={label} rows={2} value={form.data[key]} onChange={(v) => setForm({ ...form, data: { ...form.data, [key]: v } })} />)}</div>
          <Hint>Leave empty what you do not know, and say under "What is missing" why.</Hint>
        </FormBox>
      )}
      {options.length === 0 ? <Hint>The AI compares several offers by the same questions, from the sources you have found. What is not known stays marked as not known. You choose.</Hint> : (
        <>
          <Table label="Comparison" head={['', ...options.map((o) => o.name)]} own testId="outreach-options-table">
            {OPTION_FIELDS.map((field) => <tr key={field}><th scope="row">{OPTION_LABEL[field]}</th>{options.map((o) => <td key={o.id}>{o.values[field] ? <span translate="no">{o.values[field]}</span> : <span className="muted">Not known</span>}</td>)}</tr>)}
            {([['arguments', 'Arguments for'], ['against', 'Arguments against'], ['gaps', 'What is missing'], ['returnWhen', 'When to come back to it']] as const).map(([key, label]) => <tr key={key}><th scope="row">{label}</th>{options.map((o) => <td key={o.id} translate="no">{o[key] || '—'}</td>)}</tr>)}
            <tr><th scope="row">Your choice</th>{options.map((o) => <td key={o.id}><div className="row">{o.chosen ? <Badge tone="good">Chosen</Badge> : !locked && <Button disabled={busy} onClick={() => { setReason(''); setChoosing(o.id) }}>Choose</Button>}{!locked && <Button variant="quiet" disabled={busy} onClick={() => setForm({ id: o.id, data: { name: o.name, values: { ...EMPTY_OPTION.values, ...o.values }, gaps: o.gaps, arguments: o.arguments, against: o.against, returnWhen: o.returnWhen } })}>Edit</Button>}</div></td>)}</tr>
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
  const [form, setForm] = useState<{ event: CriterionEvent; threshold: string; windowDays: string; success: string; weak: string; insufficient: string } | null>(null)
  return (
    <Card title="Criterion" actions={!locked && !form && <Button onClick={() => setForm({ event: c?.event ?? 'task_and_meeting', threshold: String(c?.threshold ?? 1), windowDays: String(c?.windowDays ?? 14), success: c?.success ?? '', weak: c?.weak ?? '', insufficient: c?.insufficient ?? '' })} data-testid="outreach-criterion-edit">{c ? 'Change' : 'Set the criterion'}</Button>}>
      {form ? (
        <FormBox testId="outreach-criterion" onCancel={() => setForm(null)} onSubmit={() => run('outreach.criterion', { input: { ...form, threshold: Number(form.threshold), windowDays: Number(form.windowDays) } })}>
          <div className="outreach-fields">
            <Choice label="What a company must do" value={form.event} onChange={(event) => setForm({ ...form, event })} options={CRITERION_EVENTS.map((e) => [e, EVENT_LABEL[e]])} />
            <Text label="In how many companies" type="number" value={form.threshold} onChange={(threshold) => setForm({ ...form, threshold })} />
            <Text label="In how many days" type="number" value={form.windowDays} onChange={(windowDays) => setForm({ ...form, windowDays })} />
          </div>
          <Text label="What you do on success" value={form.success} onChange={(success) => setForm({ ...form, success })} />
          <Text label="What you do on a weak result" value={form.weak} onChange={(weak) => setForm({ ...form, weak })} />
          <Text label="What you do when the data does not suffice" value={form.insufficient} onChange={(insufficient) => setForm({ ...form, insufficient })} />
        </FormBox>
      ) : c ? (
        <>
          <dl className="kv outreach-kv-wide"><Fact label="A company" own={false}>{EVENT_LABEL[c.event]}</Fact><Fact label="At least, companies" own={false}>{c.threshold}</Fact><Fact label="Within, days" own={false}>{c.windowDays}</Fact>{c.success && <Fact label="On success">{c.success}</Fact>}{c.weak && <Fact label="On a weak result">{c.weak}</Fact>}{c.insufficient && <Fact label="When the data does not suffice">{c.insufficient}</Fact>}<Fact label="Set on" own={false}>{moment(c.setAt, watch.timezone)}</Fact></dl>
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
  const { view: { brand: b, campaign: c, offers }, campaign, run, busy, locked } = useDesk()
  const [form, setForm] = useState<BrandInput | null>(null)
  const save = (input: BrandInput): Promise<boolean> => run('outreach.brand', { productId: campaign.productId, input } as never)
  const open = (): void => setForm({ publicName: b.publicName, founder: b.founder, sender: b.sender, signature: b.signature, description: b.description, language: b.language, brief: b.brief, site: b.site, siteText: b.siteText, siteBrief: b.siteBrief, replyTested: b.replyTested, materials: b.materials, domains: b.domains })
  const { watch } = c, drawn = siteBriefFrom(c, offers.at(-1) ?? null, b), brief = form?.brief ?? EMPTY_SITE_BRIEF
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
          <Text label="Language of the description" value={form.language ?? ''} onChange={(language) => setForm({ ...form, language })} />
          <h4>Brief for the site</h4>
          <Hint>What a page about the offer must tell. Take it from the campaign and the offer, then correct it.</Hint>
          <div><Button onClick={() => setForm({ ...form, brief: Object.fromEntries(BRIEF_FIELDS.map((f) => [f, brief[f] || drawn[f]])) as unknown as typeof brief })} data-testid="outreach-brief-fill">Fill what is empty from the campaign</Button></div>
          <div className="outreach-fields">{BRIEF_FIELDS.map((f) => <Text key={f} label={BRIEF_LABEL[f]} rows={2} value={brief[f]} onChange={(v) => setForm({ ...form, brief: { ...brief, [f]: v } })} />)}</div>
          <Text label="Notes to the brief" rows={3} value={form.siteBrief ?? ''} onChange={(siteBrief) => setForm({ ...form, siteBrief })} />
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
              <Text label="Domain" value={d.domain} onChange={(v) => domain(i, { domain: v })} /><Choice label="State" value={d.state} onChange={(state) => domain(i, { state })} options={entries(DOMAIN_LABEL)} /><Text label="Risk" value={d.risk} onChange={(risk) => domain(i, { risk })} /><Text label="Where you looked it up" value={d.source} onChange={(source) => domain(i, { source })} /><Text label="Checked on" type="date" value={d.checkedAt.slice(0, 10)} onChange={(checkedAt) => domain(i, { checkedAt })} /><Text label="Price of the first year" value={d.firstYear} onChange={(firstYear) => domain(i, { firstYear })} /><Text label="Price of a renewal" value={d.renewal} onChange={(renewal) => domain(i, { renewal })} />
              <IconButton icon="close" label="Remove the domain" onClick={() => setForm({ ...form, domains: domains.filter((_, n) => n !== i) })} />
            </div>
          ))}
          <div><Button onClick={() => setForm({ ...form, domains: [...domains, { domain: '', state: 'proposed', risk: '', source: '', firstYear: '', renewal: '', checkedAt: '' }] })}>Add a domain</Button></div>
        </FormBox>
      ) : (
        <>
          <dl className="kv outreach-kv-wide"><Fact label="Public name">{b.publicName}</Fact><Fact label="Who writes">{b.founder}</Fact><Fact label="Sender address">{b.sender}</Fact><Fact label="Site">{b.site}</Fact><Fact label="Signature">{b.signature && <span className="outreach-words">{b.signature}</span>}</Fact><Fact label="An answer arrives">{b.replyTested}</Fact><Fact label="What you do, in your own words">{b.description && <span className="outreach-words">{b.description}</span>}</Fact>{b.description && <Fact label="Version and language" own={false}>{Math.max(b.descriptionVersion, 1)}{b.language && <> · <span translate="no">{b.language}</span></>}</Fact>}</dl>
          {(BRIEF_FIELDS.some((f) => b.brief[f]) || b.siteBrief) && <Disclosure title="Brief for the site" testId="outreach-brief"><dl className="kv outreach-kv-wide">{BRIEF_FIELDS.map((f) => <Fact key={f} label={BRIEF_LABEL[f]}>{b.brief[f]}</Fact>)}{b.siteBrief && <Fact label="Notes to the brief"><span className="outreach-words">{b.siteBrief}</span></Fact>}</dl></Disclosure>}
          {b.checks.length > 0 && (
            <>
            <Table label="Checks of the site" head={['Address', 'Result', 'Checked']}>
              {b.checks.map((c, i) => <tr key={`${c.url}-${i}`}><td><span translate="no">{c.url}</span>{c.finalUrl && c.finalUrl !== c.url && <div className="muted small"><span>Leads to</span> <span translate="no">{c.finalUrl}</span></div>}{c.title && <div className="muted small" translate="no">{c.title}</div>}</td><td><Badge tone={c.result === 'ok' ? 'good' : 'warn'}>{CHECK_LABEL[c.result]}</Badge> <span className="muted small">{c.status ?? ''}</span><div className="muted small">{c.https ? 'HTTPS works' : 'No HTTPS'}</div>{c.addresses.length > 0 && <div className="muted small"><span>Addresses on the page:</span> <span translate="no">{c.addresses.join(', ')}</span></div>}{(c.forms?.length ?? 0) > 0 && <div className="muted small"><span>The form sends to:</span> <span translate="no">{c.forms!.join(', ')}</span></div>}</td><td>{moment(c.at, watch.timezone)}</td></tr>)}
            </Table>
            {b.checks.some((x) => x.forms?.length) && <Hint>Who reads what is typed into a form cannot be seen from outside. Write to yourself through it once.</Hint>}
            </>
          )}
          {b.dns && <dl className="kv" data-testid="outreach-dns">{(['mx', 'spf', 'dkim', 'dmarc'] as const).map((k) => <Fact key={k} label={k.toUpperCase()} own={false}>{DNS_LABEL[b.dns![k]]}</Fact>)}</dl>}
          {b.materials.length > 0 && <ul className="outreach-lines">{b.materials.map((m) => <li key={m.name}><span><span translate="no">{m.name}</span> {m.url && m.kind !== 'local' && <OutLink href={m.url}><span translate="no">{m.url}</span></OutLink>}</span><Badge tone={m.kind === 'working' ? 'good' : 'warn'}>{MATERIAL_LABEL[m.kind]}</Badge></li>)}</ul>}
          {b.domains.length > 0 && <ul className="outreach-lines">{b.domains.map((d) => <li key={d.domain}><div className="outreach-grow"><span translate="no">{[d.domain, d.risk].filter(Boolean).join(' · ')}</span><div className="muted small">{d.checkedAt && <><span>Checked on</span> <span>{moment(d.checkedAt.slice(0, 10), watch.timezone)}</span> </>}{d.source && <span translate="no">{d.source} </span>}{d.firstYear && <><span>Price of the first year</span>: <span translate="no">{d.firstYear}</span> </>}{d.renewal && <><span>Price of a renewal</span>: <span translate="no">{d.renewal}</span></>}</div></div><Badge tone={d.state === 'connected' ? 'good' : 'neutral'}>{DOMAIN_LABEL[d.state]}</Badge></li>)}</ul>}
        </>
      )}
      <Hint>The mail records are looked up, but whether a letter reaches the inbox is not known from them.</Hint>
    </Card>
  )
}
