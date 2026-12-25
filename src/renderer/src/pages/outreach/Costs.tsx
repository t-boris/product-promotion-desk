import { useState, type Dispatch, type SetStateAction } from 'react'
import { TIME_PARTS, type Amount, type Basis, type Cost, type Kept, type TimePart } from '../../../../shared/outreach'
import { costOf } from '../../../../shared/outreach-metrics'
import type { Id } from '../../../../shared/types'
import { Badge, Button, Card, Hint } from '../../ui'
import { TIME_LABEL } from './labels'
import { FormBox, Table, Text, entries, useDesk } from './parts'
import { RemoveRecord } from './RemoveRecord'

const BASIS: Record<Basis, string> = { fact: 'Known', estimate: 'Estimate', unknown: 'Not known' }
const UNKNOWN: Amount = { value: null, basis: 'unknown' }
const EMPTY_COST: Cost = { task: '', currency: 'USD', revenue: UNKNOWN, machine: UNKNOWN, fixes: UNKNOWN, minutes: { acquisition: UNKNOWN, onboarding: UNKNOWN, clarification: UNKNOWN, review: UNKNOWN, rework: UNKNOWN }, hourRate: null, human: true }

function AmountField({ label, value, onChange }: { label: string; value: Amount; onChange: (next: Amount) => void }) {
  return (
    <div className="outreach-amount">
      <Text label={label} type="number" value={value.value === null ? '' : String(value.value)} onChange={(v) => onChange(v === '' ? UNKNOWN : { value: Number(v), basis: value.basis === 'unknown' ? 'fact' : value.basis })} />
      <select className="input" aria-label={`${label}: how it is known`} value={value.basis} onChange={(e) => onChange(e.target.value === 'unknown' ? UNKNOWN : { value: value.value ?? 0, basis: e.target.value as Basis })}>{entries(BASIS).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
    </div>
  )
}

/** The count of one task as it is typed; without an id it is a new one. */
interface CostDraft {
  id: Id | null
  data: Cost
}

/** What is left of one task when the owner's own time is counted. */
export function Costs() {
  const { view: { costs }, locked } = useDesk()
  const [form, setForm] = useState<CostDraft | null>(null)
  return (
    <Card title="Cost of one task" actions={!locked && !form && <Button onClick={() => setForm({ id: null, data: EMPTY_COST })} data-testid="outreach-cost-new">Count a task</Button>}>
      {form && <CostForm form={form} setForm={setForm} />}
      {costs.length === 0 && !form && <Hint>See what is left of one task when your own time is counted. What is not known stays not known and is never taken for zero.</Hint>}
      {costs.length > 0 && (
        <Table label="Cost of one task" head={['Task', 'Before your time', 'Your time', 'After your time', '']} testId="outreach-costs">
          {costs.map((c) => <CostRow key={c.id} cost={c} edit={setForm} />)}
        </Table>
      )}
      {costs.length > 0 && <dl className="kv" data-testid="outreach-cost-totals"><dt>Tasks with a person</dt><dd>{costs.filter((c) => c.human).length}</dd><dt>By the machine alone</dt><dd>{costs.filter((c) => !c.human).length}</dd></dl>}
      <Hint>This is your own calculation. The application sends no invoices.</Hint>
    </Card>
  )
}

function CostForm({ form: { id, data }, setForm }: { form: CostDraft; setForm: Dispatch<SetStateAction<CostDraft | null>> }) {
  const { run } = useDesk()
  const set = (patch: Partial<Cost>): void => setForm((f) => f && { ...f, data: { ...f.data, ...patch } })
  const setMinutes = (part: TimePart, minutes: Amount): void => set({ minutes: { ...data.minutes, [part]: minutes } })
  return (
    <FormBox testId="outreach-cost" disabled={!data.task.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.record.save', { kind: 'cost', id, companyId: null, input: data as unknown as Record<string, unknown> })}>
      <div className="outreach-fields"><Text label="Task" value={data.task} onChange={(task) => set({ task })} /><Text label="Currency" value={data.currency} onChange={(currency) => set({ currency })} /></div>
      <div className="outreach-fields">
        <AmountField label="Income" value={data.revenue} onChange={(revenue) => set({ revenue })} />
        <AmountField label="Machine costs" value={data.machine} onChange={(machine) => set({ machine })} />
        <AmountField label="Fixes and refunds" value={data.fixes} onChange={(fixes) => set({ fixes })} />
      </div>
      <h4>Your minutes</h4>
      <div className="outreach-fields">
        {TIME_PARTS.map((p) => <AmountField key={p} label={TIME_LABEL[p]} value={data.minutes[p]} onChange={(minutes) => setMinutes(p, minutes)} />)}
        <Text label="Worth of your hour" type="number" value={data.hourRate === null ? '' : String(data.hourRate)} onChange={(v) => set({ hourRate: v === '' ? null : Number(v) })} />
      </div>
      <label className="row"><input type="checkbox" checked={!data.human} onChange={(e) => set({ human: !e.target.checked })} /> <span>The machine did it all, without a person</span></label>
    </FormBox>
  )
}

function CostRow({ cost: c, edit }: { cost: Kept<'cost'>; edit: (draft: CostDraft) => void }) {
  const { locked } = useDesk()
  const left = costOf(c)
  const draft: CostDraft = { id: c.id, data: { task: c.task, currency: c.currency, revenue: c.revenue, machine: c.machine, fixes: c.fixes, minutes: c.minutes, hourRate: c.hourRate, human: c.human } }
  return (
    <tr>
      <td><span translate="no">{c.task}</span> {left.estimated && <Badge>With estimates</Badge>} {!c.human && <Badge>By the machine alone</Badge>}</td>
      <td><Money value={left.before} currency={c.currency} /></td>
      <td><Money value={left.time === null ? null : -left.time} currency={c.currency} /></td>
      <td><strong><Money value={left.after} currency={c.currency} /></strong></td>
      <td><div className="row">{!locked && <Button variant="quiet" onClick={() => edit(draft)}>Edit</Button>}<RemoveRecord kind="cost" id={c.id} /></div></td>
    </tr>
  )
}

function Money({ value, currency }: { value: number | null; currency: string }) {
  if (value === null) return <span className="muted">Not known</span>
  return <span translate="no">{`${value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)} ${currency}`}</span>
}
