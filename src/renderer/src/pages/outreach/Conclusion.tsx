import { useState } from 'react'
import type { DecisionKind, Kept, OutreachDecision } from '../../../../shared/outreach'
import { outreachHref } from '../../route'
import { Badge, Button, Card, Disclosure, Hint } from '../../ui'
import { ANSWER_LABEL, ANSWER_TEXT, ANSWER_TONE, CRITERION_LABEL, CRITERION_TONE, DECISION_LABEL, EVENT_LABEL, NEXT_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, Text, entries, moment, useDesk } from './parts'
import { Changes, Frozen } from './SavedConclusion'

const FACTORS = ['The type of company', 'The offer', 'The text of the letter', 'The material', 'The recipient', 'The time']

/** The answer to the question of the campaign, and what the owner decided by it. */
export function Conclusion() {
  const { view: { numbers } } = useDesk()
  return (
    <>
      <StaleConclusion />
      <AnswerCard />
      {numbers.letters > 0 && numbers.humanMessages === 0 && <Silence />}
      <DecisionCard />
    </>
  )
}

function StaleConclusion() {
  const { view, run, busy, locked } = useDesk()
  const last = view.snapshots.at(-1)
  if (!view.stale || !last) return null
  return (
    <Note tone="warn" testId="outreach-stale" actions={!locked && <Button disabled={busy} onClick={() => void run('outreach.snapshot', {})}>Save the new conclusion</Button>}>
      Something changed after the last saved conclusion. The earlier one and your decision are kept as they were.
      <Changes then={last} now={view} />
    </Note>
  )
}

function AnswerCard() {
  const { view: { answer, numbers } } = useDesk()
  return (
    <Card title="Answer to the question" actions={<Badge tone={ANSWER_TONE[answer]}>{ANSWER_LABEL[answer]}</Badge>}>
      <p data-testid="outreach-answer-text">{ANSWER_TEXT[answer]}</p>
      <AnswerFacts />
      {numbers.shown === 0 && numbers.letters > 0 && <Hint>Until a showing to a client is confirmed, writing to more companies is not recommended.</Hint>}
      {numbers.repliedOf.replied.length > 0 && numbers.tasks === 0 && <Hint>There is interest but no task. Ask what they still need to show it to their client: a rule, data or a date.</Hint>}
      <Disclosure title="Other explanations">
        <ul><li>Letters may not have reached the inbox: delivery is not known.</li><li>Holidays and the timing can explain silence.</li><li>The company may be able to do the work itself.</li><li>A few companies say nothing about the whole market, and one case shows no cause.</li></ul>
      </Disclosure>
    </Card>
  )
}

function AnswerFacts() {
  const { view: { criterionResult: r, campaign: { criterion, watch }, numbers, next } } = useDesk()
  const zone = watch.timezone
  return (
    <dl className="kv outreach-kv-wide">
      <Fact label="Criterion" own={false}>{criterion ? EVENT_LABEL[criterion.event] : null}</Fact>
      <Fact label="Is it met" own={false}>{criterion && <><Badge tone={CRITERION_TONE[r.state]}>{CRITERION_LABEL[r.state]}</Badge> {r.endsAt && <span className="muted small"><span>The period ends</span> <span>{moment(r.endsAt, zone)}</span></span>}</>}</Fact>
      <Fact label="Showing to a client" own={false}>{numbers.shown > 0 ? 'Confirmed by you' : 'Not confirmed'}</Fact>
      <Fact label="Payment and a return" own={false}>Judged apart, below</Fact>
      <Fact label="Mail that was read" own={false}>{watch.checkedTo ? `${moment(watch.checkedFrom, zone)} – ${moment(watch.checkedTo, zone)}` : null}</Fact>
      <Fact label="Next step" own={false}><strong>{NEXT_LABEL[next]}</strong></Fact>
    </dl>
  )
}

/** What to look at when nobody answered, before the offer is blamed (REQ-037). */
function Silence() {
  const { view } = useDesk(), { watch, id } = view.campaign, zone = watch.timezone
  const unchecked = view.companies.filter((c) => view.sends.some((s) => s.companyId === c.id) && !c.contacts.find((p) => p.id === c.contactId)?.confirmedAt).length
  return (
    <Card title="Nobody answered: what to check">
      <ul className="outreach-lines" data-testid="outreach-silence">
        <li><div><strong>Was the mail read completely</strong><Hint>{watch.checkedTo ? <><span>Read up to</span> <span>{moment(watch.checkedTo, zone)}</span></> : 'The mail was not read completely yet, so whether there are answers is not known.'}</Hint></div><a className="btn" href={outreachHref(id, 'replies')}>Open answers</a></li>
        <li><div><strong>Are the addresses right</strong><Hint>{unchecked > 0 ? <><span>Companies with an address nobody checked:</span> <span>{unchecked}</span></> : 'You checked every address.'}</Hint></div><a className="btn" href={outreachHref(id, 'companies')}>Open companies</a></li>
        <li><div><strong>Was it a good time</strong><Hint>Holidays and the time between projects can explain silence.</Hint></div></li>
        <li><div><strong>Is the offer clear</strong><Hint>One promise and one action, with nothing the company must find out by itself.</Hint></div><a className="btn" href={outreachHref(id, 'offer')}>Open the offer</a></li>
        <li><div><strong>Does the letter speak about them</strong><Hint>A public reason of their own and one question that is easy to answer.</Hint></div><a className="btn" href={outreachHref(id, 'letters')}>Open letters</a></li>
      </ul>
      <Hint>Change one of these for the next test, not all of them.</Hint>
    </Card>
  )
}

/** A decision as it is typed. */
interface DecisionDraft {
  kind: DecisionKind
  grounds: string
  next: string
  factor: string
  group: string
}
const EMPTY_DECISION: DecisionDraft = { kind: 'insufficient', grounds: '', next: '', factor: FACTORS[0]!, group: '' }

function DecisionCard() {
  const { view: { snapshots }, locked } = useDesk()
  const [form, setForm] = useState<DecisionDraft | null>(null)
  const decided = snapshots.some((s) => s.decision), last = snapshots.at(-1)
  return (
    <Card title="Your decision" actions={!locked && !form && <Button variant={decided ? 'ghost' : 'primary'} onClick={() => setForm(EMPTY_DECISION)} data-testid="outreach-decision-open">Write down a decision</Button>}>
      {form && <DecisionForm form={form} setForm={setForm} />}
      {!decided && !form && <Hint>No decision is written yet. The application does not decide for you.</Hint>}
      {snapshots.filter((s) => s.decision).reverse().map((s) => <Decided key={s.id} snapshot={s} decision={s.decision!} />)}
      {last && !last.decision && <UndecidedConclusion snapshot={last} />}
    </Card>
  )
}

function DecisionForm({ form, setForm }: { form: DecisionDraft; setForm: (next: DecisionDraft | null) => void }) {
  const { run } = useDesk()
  const { kind, grounds, next, factor, group } = form
  // What changes and whom to compare with belong only to the decision to change one thing.
  const change = kind === 'change'
  return (
    <FormBox testId="outreach-decide-form" disabled={!grounds.trim() || !next.trim() || (change && !group.trim())} onCancel={() => setForm(null)} onSubmit={() => run('outreach.snapshot', { decision: { ...form, factor: change ? factor : '', group: change ? group : '' } })}>
      <Choice label="Decision" value={kind} onChange={(kind) => setForm({ ...form, kind })} options={entries(DECISION_LABEL)} />
      {change && <Choice label="The one thing to change" value={factor} onChange={(factor) => setForm({ ...form, factor })} options={FACTORS.map((f) => [f, f])} hint="With one change the next test can be compared with this one." />}
      {change && <Text label="Companies the next test is compared with" value={group} onChange={(group) => setForm({ ...form, group })} hint="Of the same type, size and place, written to at the same time of the week." />}
      <Text label="Grounds" rows={3} value={grounds} onChange={(grounds) => setForm({ ...form, grounds })} />
      <Text label="What happens next, or why it ends here" rows={2} value={next} onChange={(next) => setForm({ ...form, next })} />
    </FormBox>
  )
}

function Decided({ snapshot, decision }: { snapshot: Kept<'snapshot'>; decision: OutreachDecision }) {
  const { view } = useDesk(), zone = view.campaign.watch.timezone
  return (
    <div className="outreach-decision">
      <div className="row"><Badge tone="info">{DECISION_LABEL[decision.kind]}</Badge><span className="muted small">{moment(decision.at, zone)}</span><span className="muted small">{ANSWER_LABEL[snapshot.answer]}</span></div>
      <p translate="no" className="outreach-words">{decision.grounds}</p>
      <p translate="no" className="outreach-words">{decision.next}</p>
      {decision.factor && <Hint><span>What changes:</span> <span>{decision.factor}</span></Hint>}
      {decision.group && <Hint><span>Compared with:</span> <span translate="no">{decision.group}</span></Hint>}
      <Frozen s={snapshot} zone={zone} />
    </div>
  )
}

function UndecidedConclusion({ snapshot }: { snapshot: Kept<'snapshot'> }) {
  const { view } = useDesk()
  return <div className="outreach-decision"><Hint>The last saved conclusion has no decision.</Hint><Frozen s={snapshot} zone={view.campaign.watch.timezone} /></div>
}
