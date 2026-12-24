import { useState, type ReactNode } from 'react'
import { STEP_KINDS, TIME_PARTS, type Amount, type Basis, type Cost, type DecisionKind, type Kept, type OwnerRecordKind, type StepKind, type Trial } from '../../../../shared/outreach'
import { costOf } from '../../../../shared/outreach-metrics'
import type { Id } from '../../../../shared/types'
import { Badge, Button, Card, ConfirmAction, Disclosure, Hint } from '../../ui'
import { ANSWER_LABEL, ANSWER_TEXT, ANSWER_TONE, CRITERION_LABEL, CRITERION_TONE, DECISION_LABEL, EVENT_LABEL, FUNNEL_LABEL, NEXT_LABEL, ORDER_LABEL, STEP_LABEL, TIME_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, Table, Text, entries, moment, nameOf, useDesk } from './parts'

const FACTORS = ['The type of company', 'The offer', 'The text of the letter', 'The material', 'The recipient', 'The time']

export function ResultTab() {
  return <><Conclusion /><Trials /><Path /><Costs /></>
}

/** Removes one record of the owner's own, after asking. */
function Remove({ kind, id }: { kind: OwnerRecordKind; id: Id }) {
  const { run, busy, locked } = useDesk()
  return locked ? null : <ConfirmAction label="Delete" question="Delete this record?" confirmLabel="Delete" variant="quiet" disabled={busy} onConfirm={() => run('outreach.record.remove', { kind, id })} />
}

function Conclusion() {
  const { view, run, busy, locked } = useDesk()
  const { answer, criterionResult: r, campaign: { criterion, watch }, numbers, snapshots, stale } = view
  const zone = watch.timezone
  const [form, setForm] = useState<{ kind: DecisionKind; grounds: string; next: string; factor: string } | null>(null)
  const decided = snapshots.findLast((s) => s.decision), last = snapshots.at(-1)
  return (
    <>
      {stale && last && (
        <Note tone="warn" testId="outreach-stale" actions={!locked && <Button disabled={busy} onClick={() => void run('outreach.snapshot', {})}>Save the new conclusion</Button>}>
          Something changed after the last saved conclusion. The earlier one and your decision are kept as they were.
          <Table label="Then and now" head={['', 'Then', 'Now']}>
            <tr><td>Letters sent</td><td>{last.numbers.letters}</td><td>{numbers.letters}</td></tr><tr><td>Companies that answered</td><td>{last.numbers.repliedOf.replied.length}</td><td>{numbers.repliedOf.replied.length}</td></tr><tr><td>Tasks</td><td>{last.numbers.tasks}</td><td>{numbers.tasks}</td></tr><tr><td>Showings</td><td>{last.numbers.shown}</td><td>{numbers.shown}</td></tr>
          </Table>
        </Note>
      )}
      <Card title="Answer to the question" actions={<Badge tone={ANSWER_TONE[answer]}>{ANSWER_LABEL[answer]}</Badge>}>
        <p data-testid="outreach-answer-text">{ANSWER_TEXT[answer]}</p>
        <dl className="kv outreach-kv-wide">
          <Fact label="Criterion" own={false}>{criterion ? EVENT_LABEL[criterion.event] : null}</Fact>
          <Fact label="Is it met" own={false}>{criterion && <><Badge tone={CRITERION_TONE[r.state]}>{CRITERION_LABEL[r.state]}</Badge> {r.endsAt && <span className="muted small"><span>The period ends</span> <span>{moment(r.endsAt, zone)}</span></span>}</>}</Fact>
          <Fact label="Showing to a client" own={false}>{numbers.shown > 0 ? 'Confirmed by you' : 'Not confirmed'}</Fact>
          <Fact label="Payment and a return" own={false}>Judged apart, below</Fact>
          <Fact label="Mail that was read" own={false}>{watch.checkedTo ? `${moment(watch.checkedFrom, zone)} – ${moment(watch.checkedTo, zone)}` : null}</Fact>
          <Fact label="Next step" own={false}><strong>{NEXT_LABEL[view.next]}</strong></Fact>
        </dl>
        {numbers.shown === 0 && numbers.letters > 0 && <Hint>Until a showing to a client is confirmed, writing to more companies is not recommended.</Hint>}
        <Disclosure title="Other explanations">
          <ul><li>Letters may not have reached the inbox: delivery is not known.</li><li>Holidays and the timing can explain silence.</li><li>The company may be able to do the work itself.</li><li>A few companies say nothing about the whole market, and one case shows no cause.</li></ul>
        </Disclosure>
      </Card>
      <Card title="Your decision" actions={!locked && !form && <Button variant={decided ? 'ghost' : 'primary'} onClick={() => setForm({ kind: 'insufficient', grounds: '', next: '', factor: FACTORS[0]! })} data-testid="outreach-decision-open">Write down a decision</Button>}>
        {form && (
          <FormBox testId="outreach-decide-form" disabled={!form.grounds.trim() || !form.next.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.snapshot', { decision: { ...form, factor: form.kind === 'change' ? form.factor : '' } })}>
            <Choice label="Decision" value={form.kind} onChange={(kind) => setForm({ ...form, kind })} options={entries(DECISION_LABEL)} />
            {form.kind === 'change' && <Choice label="The one thing to change" value={form.factor} onChange={(factor) => setForm({ ...form, factor })} options={FACTORS.map((f) => [f, f])} hint="With one change the next test can be compared with this one." />}
            <Text label="Grounds" rows={3} value={form.grounds} onChange={(grounds) => setForm({ ...form, grounds })} />
            <Text label="What happens next, or why it ends here" rows={2} value={form.next} onChange={(next) => setForm({ ...form, next })} />
          </FormBox>
        )}
        {!decided?.decision && !form && <Hint>No decision is written yet. The application does not decide for you.</Hint>}
        {snapshots.filter((s) => s.decision).reverse().map((s) => (
          <div key={s.id} className="outreach-decision">
            <div className="row"><Badge tone="info">{DECISION_LABEL[s.decision!.kind]}</Badge><span className="muted small">{moment(s.decision!.at, zone)}</span><span className="muted small">{ANSWER_LABEL[s.answer]}</span></div>
            <p translate="no" className="outreach-words">{s.decision!.grounds}</p><p translate="no" className="outreach-words">{s.decision!.next}</p>{s.decision!.factor && <Hint><span>What changes:</span> <span>{s.decision!.factor}</span></Hint>}
          </div>
        ))}
      </Card>
    </>
  )
}

const EMPTY_TRIAL = { basis: '', executor: '', project: '', input: '', action: '', expected: '', limits: '', meetingAt: '', confirmed: false }

function Trials() {
  const { view, run, busy, locked } = useDesk()
  const zone = view.campaign.watch.timezone
  const people = view.companies.filter((c) => c.group !== 'excluded')
  const [form, setForm] = useState<{ id: Id | null; companyId: Id; data: Omit<Trial, 'moved'>; before: string; reason: string } | null>(null)
  const [step, setStep] = useState<{ companyId: Id; kind: StepKind; at: string; note: string; source: string } | null>(null)
  const set = (patch: Partial<Trial>): void => setForm((f) => f && { ...f, data: { ...f.data, ...patch } })
  const moved = form !== null && form.before !== '' && form.before !== form.data.meetingAt
  const newStep = (companyId: Id, kind: StepKind): void => setStep({ companyId, kind, at: view.now.slice(0, 10), note: '', source: '' })
  const stepForm = step && (
    <FormBox testId="outreach-step" disabled={!step.at || !step.source.trim()} onCancel={() => setStep(null)} onSubmit={() => run('outreach.record.save', { kind: 'step', id: null, companyId: step.companyId, input: { kind: step.kind, at: step.at, note: step.note, source: step.source } })}>
      <div className="outreach-fields"><Choice label="What happened" value={step.kind} onChange={(kind) => setStep({ ...step, kind })} options={STEP_KINDS.map((k) => [k, STEP_LABEL[k]])} /><Text label="When" type="date" value={step.at} onChange={(at) => setStep({ ...step, at })} /><Text label="How you know" value={step.source} onChange={(source) => setStep({ ...step, source })} /><Text label="Note" value={step.note} onChange={(note) => setStep({ ...step, note })} /></div>
      <Hint>Handing over a link is not a showing.</Hint>
    </FormBox>
  )
  const known = [...new Set([...view.trials.map((x) => x.companyId), ...view.steps.map((s) => s.companyId)])].filter((id): id is Id => id !== null)
  return (
    <Card title="Trials" actions={!locked && people.length > 0 && !form && <Button onClick={() => setForm({ id: null, companyId: view.events.find((e) => e.labels.includes('task') && e.companyId)?.companyId ?? people[0]!.id, data: EMPTY_TRIAL, before: '', reason: '' })} data-testid="outreach-trial-new">Write down a task</Button>}>
      {form && (
        <FormBox testId="outreach-trial" disabled={!form.data.action.trim() || (moved && !form.reason.trim())} onCancel={() => setForm(null)} onSubmit={() => run('outreach.record.save', { kind: 'trial', id: form.id, companyId: form.companyId, input: { ...form.data, reason: form.reason } })}>
          <div className="outreach-fields">
            <Choice label="Company" own value={form.companyId} onChange={(companyId) => setForm({ ...form, companyId })} options={people.map((c) => [c.id, c.name])} />
            <Text label="Date of the meeting" type="date" value={form.data.meetingAt} onChange={(meetingAt) => set({ meetingAt })} testId="outreach-trial-date" />
            <Text label="Project, without names" value={form.data.project} onChange={(project) => set({ project })} /><Text label="Who does it" value={form.data.executor} onChange={(executor) => set({ executor })} />
          </div>
          {moved && <Text label="Why the meeting moved" value={form.reason} onChange={(reason) => setForm({ ...form, reason })} />}
          <Text label="The one action the client should be able to do" rows={2} value={form.data.action} onChange={(action) => set({ action })} testId="outreach-trial-action" /><Text label="Expected result" rows={2} value={form.data.expected} onChange={(expected) => set({ expected })} />
          <div className="outreach-fields"><Text label="Data to work with" value={form.data.input} onChange={(input) => set({ input })} /><Text label="Limits" value={form.data.limits} onChange={(limits) => set({ limits })} /><Text label="How the task was given" value={form.data.basis} onChange={(basis) => set({ basis })} /></div>
          <label className="row"><input type="checkbox" checked={form.data.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} /> <span>The company agreed on this</span></label>
          <Hint>Leave out what the company has not made public.</Hint>
        </FormBox>
      )}
      {known.length === 0 && !form && <Hint>No task yet. "Send me an example" is interest: ask which rule the client should try at the meeting, and write the task down here.</Hint>}
      {known.map((companyId) => {
        const trials = view.trials.filter((x) => x.companyId === companyId), steps = view.steps.filter((s) => s.companyId === companyId).sort((a, b) => a.at.localeCompare(b.at)), shown = steps.some((s) => s.kind === 'shown')
        return (
          <section key={companyId} className="outreach-trial" data-testid="outreach-trial-card">
            <h4 translate="no">{nameOf(view.companies, companyId)}</h4>
            {trials.map((x: Kept<'trial'>) => (
              <div key={x.id}>
                <dl className="kv outreach-kv-wide"><Fact label="Project">{x.project}</Fact><Fact label="Action">{x.action}</Fact><Fact label="Expected result">{x.expected}</Fact><Fact label="Data to work with">{x.input}</Fact><Fact label="Limits">{x.limits}</Fact><Fact label="Date of the meeting" own={false}>{x.meetingAt && moment(x.meetingAt, zone)}</Fact>{x.moved.map((m, i) => <Fact key={i} label="It was planned for" own={false}>{moment(m.from, zone)} <span className="muted" translate="no">{m.reason}</span></Fact>)}<Fact label="Agreed" own={false}>{x.confirmed ? 'Yes' : 'Not confirmed'}</Fact></dl>
                {!locked && <div className="row"><Button disabled={busy} onClick={() => setForm({ id: x.id, companyId, data: { ...EMPTY_TRIAL, basis: x.basis, executor: x.executor, project: x.project, input: x.input, action: x.action, expected: x.expected, limits: x.limits, meetingAt: x.meetingAt, confirmed: x.confirmed }, before: x.meetingAt, reason: '' })}>Edit or move the meeting</Button>{!shown && <Button variant="secondary" disabled={busy} onClick={() => newStep(companyId, 'shown')} data-testid="outreach-shown">Confirm the showing</Button>}<Remove kind="trial" id={x.id} /></div>}
              </div>
            ))}
            <ol className="outreach-history">{steps.map((s) => <li key={s.id}><span className="muted small">{moment(s.at, zone)}</span> <span>{STEP_LABEL[s.kind]}</span> <span className="muted" translate="no">{[s.note, s.source].filter(Boolean).join(' · ')}</span> <Remove kind="step" id={s.id} /></li>)}</ol>
            {!locked && step?.companyId !== companyId && <div><Button onClick={() => newStep(companyId, 'asked_example')}>Add what happened</Button></div>}
            {step?.companyId === companyId && stepForm}
          </section>
        )
      })}
    </Card>
  )
}

function Path() {
  const { view, run, locked } = useDesk()
  const { numbers: n, orders, payments } = view
  const zone = view.campaign.watch.timezone
  const [order, setOrder] = useState<{ companyId: Id; title: string; payer: string; project: string; kind: 'paid' | 'trial' | 'own_fix' | 'estimate'; at: string; deliveredAt: string } | null>(null)
  const [pay, setPay] = useState<{ orderId: Id; amount: string; currency: string; at: string; kind: 'payment' | 'trial_charge' } | null>(null)
  const records = (stage: string, count: number): ReactNode => (stage === 'paid' ? <><span>Orders:</span> {n.orders} · <span>payments:</span> {n.payments}</> : count)
  const r = n.repeat30
  return (
    <Card title="Path of the companies" actions={!locked && view.companies.length > 0 && !order && <Button onClick={() => setOrder({ companyId: view.companies[0]!.id, title: '', payer: '', project: '', kind: 'paid', at: view.now.slice(0, 10), deliveredAt: '' })} data-testid="outreach-order-new">Add an order</Button>}>
      <Table label="Path of the companies" head={['Stage', 'Companies', 'Records']} testId="outreach-funnel">
        {n.funnel.map((row) => <tr key={row.stage}><td>{FUNNEL_LABEL[row.stage]}</td><td className="outreach-number">{row.companies.length}</td><td>{records(row.stage, row.records)}</td></tr>)}
      </Table>
      <Hint>{r.eligible.length > 0 ? `Came back within 30 days: ${r.repeated.length} of ${r.eligible.length} companies whose 30 days are over.` : 'Share of returns within 30 days: no data, no company has 30 full days behind it yet.'}</Hint>
      {n.ownerSaid > 0 && <Hint><span>Letters sent by your word, counted apart:</span> <span>{n.ownerSaid}</span></Hint>}
      {order && (
        <FormBox testId="outreach-order" disabled={!order.title.trim() || !order.payer.trim() || !order.at} onCancel={() => setOrder(null)} onSubmit={() => { const { companyId, ...input } = order; return run('outreach.record.save', { kind: 'order', id: null, companyId, input }) }}>
          <div className="outreach-fields"><Choice label="Company" own value={order.companyId} onChange={(companyId) => setOrder({ ...order, companyId })} options={view.companies.map((c) => [c.id, c.name])} /><Text label="What was ordered" value={order.title} onChange={(title) => setOrder({ ...order, title })} /><Text label="Who pays" value={order.payer} onChange={(payer) => setOrder({ ...order, payer })} /><Text label="Project" value={order.project} onChange={(project) => setOrder({ ...order, project })} /><Choice label="Kind of order" value={order.kind} onChange={(kind) => setOrder({ ...order, kind })} options={entries(ORDER_LABEL)} /><Text label="Ordered on" type="date" value={order.at} onChange={(at) => setOrder({ ...order, at })} /><Text label="Delivered on" type="date" value={order.deliveredAt} onChange={(deliveredAt) => setOrder({ ...order, deliveredAt })} /></div>
        </FormBox>
      )}
      <ul className="outreach-lines">
        {orders.map((o) => (
          <li key={o.id}>
            <div className="outreach-grow"><strong translate="no">{o.title}</strong> <Badge>{ORDER_LABEL[o.kind]}</Badge><div className="muted small"><span translate="no">{[nameOf(view.companies, o.companyId), o.payer, o.project].filter(Boolean).join(' · ')}</span> · <span>{moment(o.at, zone)}</span></div>
              <ul className="outreach-lines">{payments.filter((p) => p.orderId === o.id).map((p) => <li key={p.id}><span><span translate="no">{`${p.amount} ${p.currency}`}</span> <span className="muted small">{moment(p.at, zone)}</span>{p.kind === 'trial_charge' && <Badge>Test charge</Badge>}</span><Remove kind="payment" id={p.id} /></li>)}</ul>
              {pay?.orderId === o.id && <FormBox testId="outreach-payment" disabled={!(Number(pay.amount) > 0) || !pay.at} onCancel={() => setPay(null)} onSubmit={() => run('outreach.record.save', { kind: 'payment', id: null, companyId: null, input: { ...pay, amount: Number(pay.amount) } })}><div className="outreach-fields"><Text label="Amount" type="number" value={pay.amount} onChange={(amount) => setPay({ ...pay, amount })} /><Text label="Currency" value={pay.currency} onChange={(currency) => setPay({ ...pay, currency })} /><Text label="Arrived on" type="date" value={pay.at} onChange={(at) => setPay({ ...pay, at })} /><Choice label="Kind of payment" value={pay.kind} onChange={(kind) => setPay({ ...pay, kind })} options={[['payment', 'Payment'], ['trial_charge', 'Test charge']]} /></div></FormBox>}
            </div>
            {!locked && <div className="row"><Button onClick={() => setPay({ orderId: o.id, amount: '', currency: 'USD', at: view.now.slice(0, 10), kind: 'payment' })}>Add a payment</Button><Remove kind="order" id={o.id} /></div>}
          </li>
        ))}
      </ul>
    </Card>
  )
}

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

function Costs() {
  const { view: { costs }, run, locked } = useDesk()
  const [form, setForm] = useState<{ id: Id | null; data: Cost } | null>(null)
  const set = (patch: Partial<Cost>): void => setForm((f) => f && { ...f, data: { ...f.data, ...patch } })
  const show = (value: number | null, currency: string): ReactNode => (value === null ? <span className="muted">Not known</span> : <span translate="no">{`${value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)} ${currency}`}</span>)
  return (
    <Card title="Cost of one task" actions={!locked && !form && <Button onClick={() => setForm({ id: null, data: EMPTY_COST })} data-testid="outreach-cost-new">Count a task</Button>}>
      {form && (
        <FormBox testId="outreach-cost" disabled={!form.data.task.trim()} onCancel={() => setForm(null)} onSubmit={() => run('outreach.record.save', { kind: 'cost', id: form.id, companyId: null, input: form.data as unknown as Record<string, unknown> })}>
          <div className="outreach-fields"><Text label="Task" value={form.data.task} onChange={(task) => set({ task })} /><Text label="Currency" value={form.data.currency} onChange={(currency) => set({ currency })} /></div>
          <div className="outreach-fields"><AmountField label="Income" value={form.data.revenue} onChange={(revenue) => set({ revenue })} /><AmountField label="Machine costs" value={form.data.machine} onChange={(machine) => set({ machine })} /><AmountField label="Fixes and refunds" value={form.data.fixes} onChange={(fixes) => set({ fixes })} /></div>
          <h4>Your minutes</h4>
          <div className="outreach-fields">{TIME_PARTS.map((p) => <AmountField key={p} label={TIME_LABEL[p]} value={form.data.minutes[p]} onChange={(v) => set({ minutes: { ...form.data.minutes, [p]: v } })} />)}<Text label="Worth of your hour" type="number" value={form.data.hourRate === null ? '' : String(form.data.hourRate)} onChange={(v) => set({ hourRate: v === '' ? null : Number(v) })} /></div>
          <label className="row"><input type="checkbox" checked={!form.data.human} onChange={(e) => set({ human: !e.target.checked })} /> <span>The machine did it all, without a person</span></label>
        </FormBox>
      )}
      {costs.length === 0 && !form && <Hint>See what is left of one task when your own time is counted. What is not known stays not known and is never taken for zero.</Hint>}
      {costs.length > 0 && (
        <Table label="Cost of one task" head={['Task', 'Before your time', 'Your time', 'After your time', '']} testId="outreach-costs">
          {costs.map((c) => { const x = costOf(c); return <tr key={c.id}><td><span translate="no">{c.task}</span> {x.estimated && <Badge>With estimates</Badge>} {!c.human && <Badge>By the machine alone</Badge>}</td><td>{show(x.before, c.currency)}</td><td>{show(x.time === null ? null : -x.time, c.currency)}</td><td><strong>{show(x.after, c.currency)}</strong></td><td><div className="row">{!locked && <Button variant="quiet" onClick={() => setForm({ id: c.id, data: { task: c.task, currency: c.currency, revenue: c.revenue, machine: c.machine, fixes: c.fixes, minutes: c.minutes, hourRate: c.hourRate, human: c.human } })}>Edit</Button>}<Remove kind="cost" id={c.id} /></div></td></tr> })}
        </Table>
      )}
      <Hint>This is your own calculation. The application sends no invoices.</Hint>
    </Card>
  )
}
