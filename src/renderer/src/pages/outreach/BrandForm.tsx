// The form of the site and the brand: who writes, what the site must tell, what can be shown, and the domains looked at.
import { BRIEF_FIELDS, EMPTY_SITE_BRIEF, siteBriefFrom, type BrandInput, type DomainOption, type Material, type SiteBrief } from '../../../../shared/outreach'
import { Button, Hint, IconButton } from '../../ui'
import { BRIEF_LABEL, DOMAIN_LABEL, MATERIAL_LABEL } from './labels'
import { Choice, FormBox, Text, entries, useDesk } from './parts'

/** What is typed so far, and the one way to change it. */
interface Editing { form: BrandInput; onChange: (next: BrandInput) => void }
type WordField = 'publicName' | 'founder' | 'sender' | 'site' | 'siteText' | 'replyTested' | 'signature' | 'description' | 'language' | 'siteBrief'

export function BrandForm({ form, onChange, onClose }: Editing & { onClose: () => void }) {
  const { campaign, run } = useDesk()
  const editing: Editing = { form, onChange }
  return (
    <FormBox testId="outreach-brand" onCancel={onClose} onSubmit={() => run('outreach.brand', { productId: campaign.productId, input: form } as never)}>
      <div className="outreach-fields">
        <Words {...editing} field="publicName" label="Public name" testId="outreach-brand-name" />
        <Words {...editing} field="founder" label="Who writes" />
        <Words {...editing} field="sender" label="Sender address" type="email" />
        <Words {...editing} field="site" label="Site" type="url" />
        <Words {...editing} field="siteText" label="Words the site must show" hint="A page without them is taken for a placeholder." />
        <Words {...editing} field="replyTested" label="How you tested that an answer arrives" />
      </div>
      <Words {...editing} field="signature" label="Signature" rows={3} />
      <Words {...editing} field="description" label="What you do, in your own words" rows={3} hint="The AI takes facts about you only from here and from the offer." />
      <Words {...editing} field="language" label="Language of the description" />
      <BriefFields {...editing} />
      <Words {...editing} field="siteBrief" label="Notes to the brief" rows={3} />
      <MaterialFields {...editing} />
      <DomainFields {...editing} />
    </FormBox>
  )
}

/** One text of the brand under its label. */
function Words({ form, onChange, field, ...shown }: Editing & { field: WordField; label: string; type?: string; rows?: number; hint?: string; testId?: string }) {
  return <Text {...shown} value={form[field] ?? ''} onChange={(next) => onChange({ ...form, [field]: next })} />
}

function BriefFields({ form, onChange }: Editing) {
  const { view: { campaign, offers, brand } } = useDesk()
  const brief = form.brief ?? EMPTY_SITE_BRIEF
  const save = (next: SiteBrief): void => onChange({ ...form, brief: next })
  const fill = (): void => {
    const drawn = siteBriefFrom(campaign, offers.at(-1) ?? null, brand)
    save(Object.fromEntries(BRIEF_FIELDS.map((f) => [f, brief[f] || drawn[f]])) as SiteBrief)
  }
  return (
    <>
      <h4>Brief for the site</h4>
      <Hint>What a page about the offer must tell. Take it from the campaign and the offer, then correct it.</Hint>
      <div><Button onClick={fill} data-testid="outreach-brief-fill">Fill what is empty from the campaign</Button></div>
      <div className="outreach-fields">{BRIEF_FIELDS.map((f) => <Text key={f} label={BRIEF_LABEL[f]} rows={2} value={brief[f]} onChange={(v) => save({ ...brief, [f]: v })} />)}</div>
    </>
  )
}

/** The list with one line changed. */
const changed = <T,>(list: T[], at: number, patch: Partial<T>): T[] => list.map((x, n) => (n === at ? { ...x, ...patch } : x))

function MaterialFields({ form, onChange }: Editing) {
  const materials = form.materials ?? []
  const save = (next: Material[]): void => onChange({ ...form, materials: next })
  return (
    <>
      <h4>Examples you can show</h4>
      {materials.map((m, i) => <MaterialLine key={i} m={m} onChange={(patch) => save(changed(materials, i, patch))} onRemove={() => save(materials.filter((_, n) => n !== i))} />)}
      <div><Button onClick={() => save([...materials, { name: '', kind: 'simulation', url: '', note: '' }])}>Add an example</Button></div>
    </>
  )
}

function MaterialLine({ m, onChange, onRemove }: { m: Material; onChange: (patch: Partial<Material>) => void; onRemove: () => void }) {
  return (
    <div className="outreach-fields outreach-line-form">
      <Text label="Name" value={m.name} onChange={(name) => onChange({ name })} />
      <Choice label="What it is" value={m.kind} onChange={(kind) => onChange({ kind })} options={entries(MATERIAL_LABEL)} />
      <Text label="Address" value={m.url} onChange={(url) => onChange({ url })} />
      <IconButton icon="close" label="Remove the example" onClick={onRemove} />
    </div>
  )
}

function DomainFields({ form, onChange }: Editing) {
  const domains = form.domains ?? []
  const save = (next: DomainOption[]): void => onChange({ ...form, domains: next })
  return (
    <>
      <h4>Domains</h4>
      {domains.map((d, i) => <DomainLine key={i} d={d} onChange={(patch) => save(changed(domains, i, patch))} onRemove={() => save(domains.filter((_, n) => n !== i))} />)}
      <div><Button onClick={() => save([...domains, { domain: '', state: 'proposed', risk: '', source: '', firstYear: '', renewal: '', checkedAt: '' }])}>Add a domain</Button></div>
    </>
  )
}

function DomainLine({ d, onChange, onRemove }: { d: DomainOption; onChange: (patch: Partial<DomainOption>) => void; onRemove: () => void }) {
  return (
    <div className="outreach-fields outreach-line-form">
      <Text label="Domain" value={d.domain} onChange={(domain) => onChange({ domain })} />
      <Choice label="State" value={d.state} onChange={(state) => onChange({ state })} options={entries(DOMAIN_LABEL)} />
      <Text label="Risk" value={d.risk} onChange={(risk) => onChange({ risk })} />
      <Text label="Where you looked it up" value={d.source} onChange={(source) => onChange({ source })} />
      <Text label="Checked on" type="date" value={d.checkedAt.slice(0, 10)} onChange={(checkedAt) => onChange({ checkedAt })} />
      <Text label="Price of the first year" value={d.firstYear} onChange={(firstYear) => onChange({ firstYear })} />
      <Text label="Price of a renewal" value={d.renewal} onChange={(renewal) => onChange({ renewal })} />
      <IconButton icon="close" label="Remove the domain" onClick={onRemove} />
    </div>
  )
}
