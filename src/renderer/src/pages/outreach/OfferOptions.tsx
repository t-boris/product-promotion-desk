// The offers that could be made, compared by the same questions, and the owner's choice of one.
import { useState } from 'react'
import { OPTION_FIELDS, type Kept, type OfferOption, type OptionField } from '../../../../shared/outreach'
import { Badge, Button, Card, Hint } from '../../ui'
import { OPTION_LABEL } from './labels'
import { FormBox, Table, Text, useDesk } from './parts'

type OptionData = Pick<OfferOption, 'name' | 'values' | 'gaps' | 'arguments' | 'against' | 'returnWhen'>
/** An option while the owner writes it; `id` is empty for a new one. */
interface OptionDraft { id: string | null; data: OptionData }
const EMPTY_OPTION: OptionData = { name: '', values: Object.fromEntries(OPTION_FIELDS.map((f) => [f, ''])) as OptionData['values'], gaps: '', arguments: '', against: '', returnWhen: '' }
const REMARKS = [['arguments', 'Arguments for'], ['against', 'Arguments against'], ['gaps', 'What is missing'], ['returnWhen', 'When to come back to it']] as const

const draftOf = (o: Kept<'option'>): OptionDraft => ({
  id: o.id, data: { name: o.name, values: { ...EMPTY_OPTION.values, ...o.values }, gaps: o.gaps, arguments: o.arguments, against: o.against, returnWhen: o.returnWhen }
})

export function OfferOptions() {
  const { view: { options }, run, idle, locked } = useDesk()
  const [choosing, setChoosing] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [form, setForm] = useState<OptionDraft | null>(null)
  const chosen = options.find((o) => o.chosen)
  return (
    <Card title="Comparison" actions={!locked && !form && <><Button onClick={() => setForm({ id: null, data: EMPTY_OPTION })} data-testid="outreach-option-add">Add an option</Button><Button disabled={idle} onClick={() => void run('outreach.options')} data-testid="outreach-options">{options.length ? 'Compare again' : 'Compare what could be offered'}</Button></>}>
      {form && <OptionForm draft={form} onChange={setForm} onClose={() => setForm(null)} />}
      {options.length === 0 ? <Hint>The AI compares several offers by the same questions, from the sources you have found. What is not known stays marked as not known. You choose.</Hint> : (
        <>
          <OptionsTable onChoose={(id) => { setReason(''); setChoosing(id) }} onEdit={(o) => setForm(draftOf(o))} />
          {choosing && <ChoiceForm id={choosing} reason={reason} onReason={setReason} onClose={() => setChoosing(null)} />}
          {chosen && <Hint><strong>Why it was chosen:</strong> <span translate="no">{chosen.reason}</span></Hint>}
        </>
      )}
    </Card>
  )
}

function ChoiceForm({ id, reason, onReason, onClose }: { id: string; reason: string; onReason: (next: string) => void; onClose: () => void }) {
  const { run } = useDesk()
  return (
    <FormBox saveLabel="Choose" disabled={!reason.trim()} onCancel={onClose} onSubmit={() => run('outreach.choose', { id, reason })}>
      <Text label="Why this one" rows={2} value={reason} onChange={onReason} />
    </FormBox>
  )
}

function OptionForm({ draft: { id, data }, onChange, onClose }: { draft: OptionDraft; onChange: (next: OptionDraft) => void; onClose: () => void }) {
  const { run } = useDesk()
  const change = (patch: Partial<OptionData>): void => onChange({ id, data: { ...data, ...patch } })
  const answer = (field: OptionField, text: string): void => change({ values: { ...data.values, [field]: text } })
  return (
    <FormBox testId="outreach-option" disabled={!data.name.trim()} onCancel={onClose} onSubmit={() => run('outreach.record.save', { kind: 'option', id, companyId: null, input: { ...data } })}>
      <Text label="Name" value={data.name} onChange={(name) => change({ name })} testId="outreach-option-name" />
      <div className="outreach-fields">{OPTION_FIELDS.map((f) => <Text key={f} label={OPTION_LABEL[f]} rows={2} value={data.values[f]} onChange={(v) => answer(f, v)} />)}</div>
      <div className="outreach-fields">{REMARKS.map(([key, label]) => <Text key={key} label={label} rows={2} value={data[key]} onChange={(v) => change({ [key]: v })} />)}</div>
      <Hint>Leave empty what you do not know, and say under "What is missing" why.</Hint>
    </FormBox>
  )
}

function OptionsTable({ onChoose, onEdit }: { onChoose: (id: string) => void; onEdit: (option: Kept<'option'>) => void }) {
  const { view: { options } } = useDesk()
  return (
    <Table label="Comparison" head={['', ...options.map((o) => o.name)]} own testId="outreach-options-table">
      {OPTION_FIELDS.map((field) => <tr key={field}><th scope="row">{OPTION_LABEL[field]}</th>{options.map((o) => <td key={o.id}><Answer text={o.values[field]} /></td>)}</tr>)}
      {REMARKS.map(([key, label]) => <tr key={key}><th scope="row">{label}</th>{options.map((o) => <td key={o.id} translate="no">{o[key] || '—'}</td>)}</tr>)}
      <tr><th scope="row">Your choice</th>{options.map((o) => <td key={o.id}><OptionActions option={o} onChoose={onChoose} onEdit={onEdit} /></td>)}</tr>
    </Table>
  )
}

function Answer({ text }: { text: string }) {
  return text ? <span translate="no">{text}</span> : <span className="muted">Not known</span>
}

function OptionActions({ option, onChoose, onEdit }: { option: Kept<'option'>; onChoose: (id: string) => void; onEdit: (option: Kept<'option'>) => void }) {
  const { busy, locked } = useDesk()
  return (
    <div className="row">
      {option.chosen ? <Badge tone="good">Chosen</Badge> : !locked && <Button disabled={busy} onClick={() => onChoose(option.id)}>Choose</Button>}
      {!locked && <Button variant="quiet" disabled={busy} onClick={() => onEdit(option)}>Edit</Button>}
    </div>
  )
}
