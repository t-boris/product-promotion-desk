import { useState } from 'react'
import { CRITERION_EVENTS, EMPTY_OFFER, type Criterion, type CriterionEvent, type Kept, type OfferTerms } from '../../../../shared/outreach'
import { Button, Card, Disclosure, Hint } from '../../ui'
import { BrandCard } from './BrandCard'
import { EVENT_LABEL, OFFER_HINT, OFFER_LABEL } from './labels'
import { OfferOptions } from './OfferOptions'
import { Choice, Fact, FormBox, Note, Text, moment, useDesk } from './parts'

const TERMS = Object.keys(EMPTY_OFFER) as (keyof OfferTerms)[]

export function OfferTab() {
  return <><OfferOptions /><OfferCard /><CriterionCard /><LetterRules /><BrandCard /></>
}

// ───────────────────────────── the offer ─────────────────────────────

/** The terms of a version without what it is kept with. */
const termsOf = (offer: Kept<'offer'>): OfferTerms => ({ ...EMPTY_OFFER, ...Object.fromEntries(TERMS.map((k) => [k, offer[k]])) })

function OfferCard() {
  const { view: { offers }, locked } = useDesk()
  const last = offers.at(-1)
  const [form, setForm] = useState<OfferTerms | null>(null)
  return (
    <Card title={last ? `Offer, version ${last.version}` : 'Offer'} actions={!locked && !form && <Button onClick={() => setForm(last ? termsOf(last) : EMPTY_OFFER)} data-testid="outreach-offer-edit">{last ? 'Make a new version' : 'Write the offer'}</Button>}>
      {form && <OfferForm form={form} onChange={setForm} onClose={() => setForm(null)} />}
      {!form && (last ? <Terms offer={last} /> : <Hint>What you promise, what is included and which one action you ask for. The letters are written from this.</Hint>)}
      <EarlierVersions offers={offers} />
      <Hint>Letters that were sent keep their version when the terms change.</Hint>
    </Card>
  )
}

/** Every version but the last, the newest first. */
function EarlierVersions({ offers }: { offers: Kept<'offer'>[] }) {
  if (offers.length < 2) return null
  return (
    <Disclosure title="Earlier versions" aside={String(offers.length - 1)}>
      {offers.slice(0, -1).reverse().map((o) => <Disclosure key={o.id} title={`Version ${o.version}`}><Terms offer={o} /></Disclosure>)}
    </Disclosure>
  )
}

function OfferForm({ form, onChange, onClose }: { form: OfferTerms; onChange: (next: OfferTerms) => void; onClose: () => void }) {
  const { run } = useDesk()
  return (
    <FormBox testId="outreach-offer" disabled={!form.promise.trim() || !form.action.trim()} onCancel={onClose} onSubmit={() => run('outreach.offer', { input: form })}>
      <div className="outreach-fields">{TERMS.map((k) => <Text key={k} label={OFFER_LABEL[k]} hint={OFFER_HINT[k]} rows={2} value={form[k]} onChange={(v) => onChange({ ...form, [k]: v })} testId={`outreach-offer-${k}`} />)}</div>
    </FormBox>
  )
}

function Terms({ offer }: { offer: Kept<'offer'> }) {
  return <dl className="kv outreach-kv-wide">{TERMS.filter((k) => offer[k]).map((k) => <Fact key={k} label={OFFER_LABEL[k]}>{offer[k]}</Fact>)}</dl>
}

// ───────────────────────────── the criterion ─────────────────────────────

/** The criterion while it is typed: numbers are text until they are saved. */
interface CriterionDraft { event: CriterionEvent; threshold: string; windowDays: string; success: string; weak: string; insufficient: string }
const draftOf = (c: Partial<Criterion>): CriterionDraft => ({
  event: c.event ?? 'task_and_meeting', threshold: String(c.threshold ?? 1), windowDays: String(c.windowDays ?? 14), success: c.success ?? '', weak: c.weak ?? '', insufficient: c.insufficient ?? ''
})

function CriterionCard() {
  const { view: { campaign: { criterion } }, locked } = useDesk()
  const [form, setForm] = useState<CriterionDraft | null>(null)
  return (
    <Card title="Criterion" actions={!locked && !form && <Button onClick={() => setForm(draftOf(criterion ?? {}))} data-testid="outreach-criterion-edit">{criterion ? 'Change' : 'Set the criterion'}</Button>}>
      {form && <CriterionForm form={form} onChange={setForm} onClose={() => setForm(null)} />}
      {!form && criterion && <CriterionTerms c={criterion} />}
      {!form && !criterion && <Hint>Say before the letters go out what must happen for you to go on. Otherwise any result can be explained away.</Hint>}
    </Card>
  )
}

function CriterionForm({ form, onChange, onClose }: { form: CriterionDraft; onChange: (next: CriterionDraft) => void; onClose: () => void }) {
  const { run } = useDesk()
  const change = (patch: Partial<CriterionDraft>): void => onChange({ ...form, ...patch })
  return (
    <FormBox testId="outreach-criterion" onCancel={onClose} onSubmit={() => run('outreach.criterion', { input: { ...form, threshold: Number(form.threshold), windowDays: Number(form.windowDays) } })}>
      <div className="outreach-fields">
        <Choice label="What a company must do" value={form.event} onChange={(event) => change({ event })} options={CRITERION_EVENTS.map((e) => [e, EVENT_LABEL[e]])} />
        <Text label="In how many companies" type="number" value={form.threshold} onChange={(threshold) => change({ threshold })} />
        <Text label="In how many days" type="number" value={form.windowDays} onChange={(windowDays) => change({ windowDays })} />
      </div>
      <Text label="What you do on success" value={form.success} onChange={(success) => change({ success })} />
      <Text label="What you do on a weak result" value={form.weak} onChange={(weak) => change({ weak })} />
      <Text label="What you do when the data does not suffice" value={form.insufficient} onChange={(insufficient) => change({ insufficient })} />
    </FormBox>
  )
}

function CriterionTerms({ c }: { c: Criterion }) {
  const { view: { campaign: { watch } } } = useDesk()
  return (
    <>
      <dl className="kv outreach-kv-wide">
        <Fact label="A company" own={false}>{EVENT_LABEL[c.event]}</Fact>
        <Fact label="At least, companies" own={false}>{c.threshold}</Fact>
        <Fact label="Within, days" own={false}>{c.windowDays}</Fact>
        {c.success && <Fact label="On success">{c.success}</Fact>}
        {c.weak && <Fact label="On a weak result">{c.weak}</Fact>}
        {c.insufficient && <Fact label="When the data does not suffice">{c.insufficient}</Fact>}
        <Fact label="Set on" own={false}>{moment(c.setAt, watch.timezone)}</Fact>
      </dl>
      {c.afterSending && <Hint tone="warn">Set after letters had gone out: for those letters it is a look back, not a test.</Hint>}
      {c.event === 'task_and_meeting' && <Hint>A task without a date does not count, nor does a date without a task. "Send me an example" is interest, not a task.</Hint>}
    </>
  )
}

// ───────────────────────────── what every letter holds ─────────────────────────────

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
