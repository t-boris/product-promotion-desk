import { useState } from 'react'
import type { CampaignView, FunnelRow, Kept, Numbers, Order, Payment } from '../../../../shared/outreach'
import { humanReplies, numbersOf, paidOrders, repeatOrders, taskDay } from '../../../../shared/outreach-metrics'
import type { Id } from '../../../../shared/types'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Disclosure, Hint } from '../../ui'
import { FUNNEL_LABEL, KIND_LABEL, ORDER_LABEL, STEP_LABEL } from './labels'
import { Choice, FormBox, Table, Text, entries, moment, nameOf, useDesk } from './parts'
import { RemoveRecord } from './RemoveRecord'

/** An order as it is typed. */
interface OrderDraft extends Order {
  id: Id | null
  companyId: Id
}
interface PaymentDraft extends Omit<Payment, 'amount'> {
  amount: string
}
const PAYMENT_KINDS = [['payment', 'Payment'], ['trial_charge', 'Test charge']] as const

/** The records behind one number of the path. */
function recordsBehind(stage: FunnelRow['stage'], view: CampaignView, companies: Id[]): { id: string; companyId: Id | null; at: string; what?: string; own: string }[] {
  const mine = <T extends { companyId: Id | null }>(list: T[]): T[] => list.filter((x) => x.companyId !== null && companies.includes(x.companyId))
  if (stage === 'sent') return mine(view.sends.filter((s) => s.confirmedBy === 'provider')).map((s) => ({ id: s.id, companyId: s.companyId, at: s.sentAt, own: s.subject }))
  if (stage === 'replied') return mine(humanReplies(view.events)).map((e) => ({ id: e.id, companyId: e.companyId, at: e.receivedAt, what: KIND_LABEL[e.kind], own: e.subject }))
  if (stage === 'task') return [...mine(view.trials.filter((x) => x.confirmed && x.action)).map((x) => ({ id: x.id, companyId: x.companyId, at: taskDay(x), own: x.action })), ...mine(view.steps.filter((s) => s.kind === 'task')).map((s) => ({ id: s.id, companyId: s.companyId, at: s.at, what: STEP_LABEL.task, own: s.note || s.source }))]
  if (stage === 'shown') return mine(view.steps.filter((s) => s.kind === 'shown')).map((s) => ({ id: s.id, companyId: s.companyId, at: s.at, own: s.note || s.source }))
  return (stage === 'paid' ? mine(paidOrders(view)) : mine(repeatOrders(view).flatMap((p) => p.again))).map((o) => ({ id: o.id, companyId: o.companyId, at: o.at, own: [o.title, o.project].filter(Boolean).join(' · ') }))
}

/** The first site again, or another project of the same company. */
function returnOf(o: Kept<'order'>, view: CampaignView): string | null {
  const first = repeatOrders(view).find((p) => p.again.some((x) => x.id === o.id))?.first
  if (!first || !first.project.trim() || !o.project.trim()) return null
  return first.project.trim().toLowerCase() === o.project.trim().toLowerCase() ? 'The same project again' : 'Another project of the same payer'
}

/** How many companies reached every stage, from a letter to a second order, and the orders and payments behind it. */
export function Path() {
  const { view, locked } = useDesk()
  const { companies, orders } = view
  const [period, setPeriod] = useState({ from: '', to: '' })
  const [order, setOrder] = useState<OrderDraft | null>(null)
  const [pay, setPay] = useState<PaymentDraft | null>(null)
  const numbers = numbersOf(view, view.now, { ...period, timezone: view.campaign.watch.timezone })
  const newOrder = (): void => setOrder({ id: null, companyId: companies[0]!.id, title: '', payer: '', project: '', kind: 'paid', at: view.now.slice(0, 10), deliveredAt: '' })
  return (
    <Card title="Path of the companies" actions={!locked && companies.length > 0 && !order && <Button onClick={newOrder} data-testid="outreach-order-new">Add an order</Button>}>
      <div className="outreach-fields">
        <Text label="Letters sent from" type="date" value={period.from} onChange={(from) => setPeriod({ ...period, from })} />
        <Text label="Letters sent until" type="date" value={period.to} onChange={(to) => setPeriod({ ...period, to })} />
      </div>
      <Table label="Path of the companies" head={['Stage', 'Companies', 'Records']} testId="outreach-funnel">
        {numbers.funnel.map((row) => <StageRow key={row.stage} row={row} numbers={numbers} />)}
      </Table>
      <Shares numbers={numbers} />
      {order && <OrderForm order={order} setOrder={setOrder} />}
      <ul className="outreach-lines">
        {orders.map((o) => <OrderLine key={o.id} order={o} edit={setOrder} pay={pay} setPay={setPay} />)}
      </ul>
    </Card>
  )
}

function CompanyLinks({ ids }: { ids: Id[] }) {
  const { view } = useDesk()
  return <>{ids.map((id, i) => <span key={id}>{i > 0 && ', '}<a href={outreachHref(view.campaign.id, 'companies', id)} translate="no">{nameOf(view.companies, id)}</a></span>)}</>
}

function StageRow({ row, numbers }: { row: FunnelRow; numbers: Numbers }) {
  return (
    <tr>
      <td>{FUNNEL_LABEL[row.stage]}</td>
      <td>{row.companies.length === 0 ? <span className="outreach-number">0</span> : <StageRecords row={row} />}</td>
      <td>{row.stage === 'paid' ? <><span>Orders:</span> {numbers.orders} · <span>payments:</span> {numbers.payments}</> : row.records}</td>
    </tr>
  )
}

function StageRecords({ row }: { row: FunnelRow }) {
  const { view } = useDesk()
  return (
    <Disclosure title={String(row.companies.length)}>
      <ul>
        {recordsBehind(row.stage, view, row.companies).map((x) => (
          <li key={x.id}><CompanyLinks ids={[x.companyId!]} /> <span className="muted small">{moment(x.at, view.campaign.watch.timezone)}</span> {x.what && <span>{x.what}</span>} <span translate="no" className="muted">{x.own}</span></li>
        ))}
      </ul>
    </Disclosure>
  )
}

/** Who answered and who came back, as a share of those it can be said about. */
function Shares({ numbers: { repeat30, repliedOf: { replied, sent }, ownerSaid } }: { numbers: Numbers }) {
  const { eligible, repeated, waiting } = repeat30
  return (
    <>
      <p data-testid="outreach-share"><strong>Companies that answered, of those written to:</strong> <span>{sent.length === 0 ? 'No data' : `${replied.length} / ${sent.length} (${Math.round((replied.length / sent.length) * 100)}%)`}</span></p>
      <Hint>The period chooses the letters. Tasks, showings, orders and payments are shown in full.</Hint>
      <Hint>{eligible.length > 0 ? `Came back within 30 days: ${repeated.length} of ${eligible.length} companies whose 30 days are over.` : 'Share of returns within 30 days: no data, no company has 30 full days behind it yet.'}</Hint>
      {waiting.length > 0 && <Hint><span>Their 30 days are not over yet:</span> <CompanyLinks ids={waiting} /></Hint>}
      {ownerSaid > 0 && <Hint><span>Letters sent by your word, counted apart:</span> <span>{ownerSaid}</span></Hint>}
    </>
  )
}

function OrderForm({ order, setOrder }: { order: OrderDraft; setOrder: (next: OrderDraft | null) => void }) {
  const { view, run } = useDesk()
  const { id, companyId, ...input } = order
  return (
    <FormBox testId="outreach-order" disabled={!order.title.trim() || !order.payer.trim() || !order.at} onCancel={() => setOrder(null)} onSubmit={() => run('outreach.record.save', { kind: 'order', id, companyId, input })}>
      <div className="outreach-fields">
        <Choice label="Company" own value={companyId} onChange={(companyId) => setOrder({ ...order, companyId })} options={view.companies.map((c) => [c.id, c.name])} />
        <Text label="What was ordered" value={order.title} onChange={(title) => setOrder({ ...order, title })} />
        <Text label="Who pays" value={order.payer} onChange={(payer) => setOrder({ ...order, payer })} />
        <Text label="Project" value={order.project} onChange={(project) => setOrder({ ...order, project })} />
        <Choice label="Kind of order" value={order.kind} onChange={(kind) => setOrder({ ...order, kind })} options={entries(ORDER_LABEL)} />
        <Text label="Ordered on" type="date" value={order.at} onChange={(at) => setOrder({ ...order, at })} />
        <Text label="Delivered on" type="date" value={order.deliveredAt} onChange={(deliveredAt) => setOrder({ ...order, deliveredAt })} />
      </div>
    </FormBox>
  )
}

interface OrderLineProps {
  order: Kept<'order'>
  edit: (order: OrderDraft) => void
  pay: PaymentDraft | null
  setPay: (next: PaymentDraft | null) => void
}
function OrderLine({ order: o, edit, pay, setPay }: OrderLineProps) {
  const { view, locked } = useDesk()
  const newPayment = (): void => setPay({ orderId: o.id, amount: '', currency: 'USD', at: view.now.slice(0, 10), kind: 'payment' })
  const editOrder = (): void => edit({ id: o.id, companyId: o.companyId!, title: o.title, payer: o.payer, project: o.project, kind: o.kind, at: o.at, deliveredAt: o.deliveredAt })
  return (
    <li>
      <div className="outreach-grow">
        <OrderFacts order={o} />
        <Payments orderId={o.id} />
        {pay?.orderId === o.id && <PaymentForm pay={pay} setPay={setPay} />}
      </div>
      {!locked && <div className="row"><Button onClick={newPayment}>Add a payment</Button><Button variant="quiet" onClick={editOrder}>Edit</Button><RemoveRecord kind="order" id={o.id} /></div>}
    </li>
  )
}

function OrderFacts({ order: o }: { order: Kept<'order'> }) {
  const { view } = useDesk()
  const zone = view.campaign.watch.timezone, again = returnOf(o, view)
  return (
    <>
      <strong translate="no">{o.title}</strong> <Badge>{ORDER_LABEL[o.kind]}</Badge>{again && <Badge tone="info">{again}</Badge>}
      <div className="muted small"><span translate="no">{[nameOf(view.companies, o.companyId), o.payer, o.project].filter(Boolean).join(' · ')}</span> · <span>{moment(o.at, zone)}</span>{o.deliveredAt && <> · <span>Delivered on</span> <span>{moment(o.deliveredAt, zone)}</span></>}</div>
    </>
  )
}

function Payments({ orderId }: { orderId: Id }) {
  const { view } = useDesk()
  return (
    <ul className="outreach-lines">
      {view.payments.filter((p) => p.orderId === orderId).map((p) => (
        <li key={p.id}><span><span translate="no">{`${p.amount} ${p.currency}`}</span> <span className="muted small">{moment(p.at, view.campaign.watch.timezone)}</span>{p.kind === 'trial_charge' && <Badge>Test charge</Badge>}</span><RemoveRecord kind="payment" id={p.id} /></li>
      ))}
    </ul>
  )
}

function PaymentForm({ pay, setPay }: { pay: PaymentDraft; setPay: (next: PaymentDraft | null) => void }) {
  const { run } = useDesk()
  return (
    <FormBox testId="outreach-payment" disabled={!(Number(pay.amount) > 0) || !pay.at} onCancel={() => setPay(null)} onSubmit={() => run('outreach.record.save', { kind: 'payment', id: null, companyId: null, input: { ...pay, amount: Number(pay.amount) } })}>
      <div className="outreach-fields">
        <Text label="Amount" type="number" value={pay.amount} onChange={(amount) => setPay({ ...pay, amount })} />
        <Text label="Currency" value={pay.currency} onChange={(currency) => setPay({ ...pay, currency })} />
        <Text label="Arrived on" type="date" value={pay.at} onChange={(at) => setPay({ ...pay, at })} />
        <Choice label="Kind of payment" value={pay.kind} onChange={(kind) => setPay({ ...pay, kind })} options={PAYMENT_KINDS} />
      </div>
    </FormBox>
  )
}
