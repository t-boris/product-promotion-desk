import { useState, type Dispatch, type SetStateAction } from 'react'
import { STEP_KINDS, type CampaignView, type Company, type Kept, type StepKind, type Trial } from '../../../../shared/outreach'
import { taskDay } from '../../../../shared/outreach-metrics'
import type { Id } from '../../../../shared/types'
import { Button, Card, Hint } from '../../ui'
import { STEP_LABEL } from './labels'
import { Choice, Fact, FormBox, Note, Text, moment, nameOf, useDesk } from './parts'
import { RemoveRecord } from './RemoveRecord'

/** A task as it is typed. `before` is the date the meeting had, so that a move of it asks for a reason. */
interface TrialDraft {
  id: Id | null
  companyId: Id
  data: Omit<Trial, 'moved'>
  before: string
  reason: string
}
interface StepDraft {
  companyId: Id
  kind: StepKind
  at: string
  note: string
  source: string
}
type SetDraft<T> = Dispatch<SetStateAction<T | null>>

const EMPTY_TRIAL = { basis: '', executor: '', project: '', input: '', action: '', expected: '', limits: '', meetingAt: '', confirmed: false, givenAt: '', datedAt: '', unclear: false }

/** A new task: of the company that gave one in a letter, else of the first. */
function newTrial(view: CampaignView, people: Company[]): TrialDraft {
  const today = view.now.slice(0, 10)
  const asked = view.events.find((e) => e.labels.includes('task') && e.companyId)?.companyId
  return { id: null, companyId: asked ?? people[0]!.id, data: { ...EMPTY_TRIAL, givenAt: today, datedAt: today }, before: '', reason: '' }
}

function draftOf(x: Kept<'trial'>, companyId: Id): TrialDraft {
  const { basis, executor, project, input, action, expected, limits, meetingAt, confirmed } = x
  return { id: x.id, companyId, data: { basis, executor, project, input, action, expected, limits, meetingAt, confirmed, givenAt: x.givenAt ?? '', datedAt: x.datedAt ?? '', unclear: x.unclear ?? false }, before: meetingAt, reason: '' }
}

/** The tasks companies gave, and what happened with each. */
export function Trials() {
  const { view, locked } = useDesk()
  const people = view.companies.filter((c) => c.group !== 'excluded')
  const [form, setForm] = useState<TrialDraft | null>(null)
  const [step, setStep] = useState<StepDraft | null>(null)
  const known = [...new Set([...view.trials.map((x) => x.companyId), ...view.steps.map((s) => s.companyId)])].filter((id): id is Id => id !== null)
  return (
    <Card title="Trials" actions={!locked && people.length > 0 && !form && <Button onClick={() => setForm(newTrial(view, people))} data-testid="outreach-trial-new">Write down a task</Button>}>
      {form && <TrialForm form={form} setForm={setForm} people={people} />}
      {known.length === 0 && !form && <Hint>No task yet. "Send me an example" is interest: ask which rule the client should try at the meeting, and write the task down here.</Hint>}
      {known.map((companyId) => <CompanyTrials key={companyId} companyId={companyId} setForm={setForm} step={step} setStep={setStep} />)}
    </Card>
  )
}

function TrialForm({ form, setForm, people }: { form: TrialDraft; setForm: SetDraft<TrialDraft>; people: Company[] }) {
  const { run } = useDesk()
  const { data } = form
  const set = (patch: Partial<Trial>): void => setForm((f) => f && { ...f, data: { ...f.data, ...patch } })
  const moved = form.before !== '' && form.before !== data.meetingAt
  return (
    <FormBox testId="outreach-trial" disabled={!data.action.trim() || (moved && !form.reason.trim())} onCancel={() => setForm(null)} onSubmit={() => run('outreach.record.save', { kind: 'trial', id: form.id, companyId: form.companyId, input: { ...data, reason: form.reason } })}>
      <div className="outreach-fields">
        <Choice label="Company" own value={form.companyId} onChange={(companyId) => setForm({ ...form, companyId })} options={people.map((c) => [c.id, c.name])} />
        <Text label="Date of the meeting" type="date" value={data.meetingAt} onChange={(meetingAt) => set({ meetingAt })} testId="outreach-trial-date" />
        <Text label="Day the task was given" type="date" value={data.givenAt ?? ''} onChange={(givenAt) => set({ givenAt })} testId="outreach-trial-given" />
        {data.meetingAt && <Text label="Day the meeting date was named" type="date" value={data.datedAt ?? ''} onChange={(datedAt) => set({ datedAt })} />}
        <Text label="Project, without names" value={data.project} onChange={(project) => set({ project })} />
        <Text label="Who does it" value={data.executor} onChange={(executor) => set({ executor })} />
      </div>
      {moved && <Text label="Why the meeting moved" value={form.reason} onChange={(reason) => setForm({ ...form, reason })} />}
      <Text label="The one action the client should be able to do" rows={2} value={data.action} onChange={(action) => set({ action })} testId="outreach-trial-action" />
      <Text label="Expected result" rows={2} value={data.expected} onChange={(expected) => set({ expected })} />
      <div className="outreach-fields">
        <Text label="Data to work with" value={data.input} onChange={(input) => set({ input })} />
        <Text label="Limits" value={data.limits} onChange={(limits) => set({ limits })} />
        <Text label="How the task was given" value={data.basis} onChange={(basis) => set({ basis })} />
      </div>
      <label className="row"><input type="checkbox" checked={data.confirmed} onChange={(e) => set({ confirmed: e.target.checked })} /> <span>The company agreed on this</span></label>
      <Hint>Only a task the company agreed on counts for the criterion, by the day it was given.</Hint>
      <label className="row"><input type="checkbox" checked={data.unclear ?? false} onChange={(e) => set({ unclear: e.target.checked })} /> <span>The rule, the rights or the permission to work are not clear</span></label>
      <Hint>Leave out what the company has not made public.</Hint>
    </FormBox>
  )
}

function CompanyTrials({ companyId, setForm, step, setStep }: { companyId: Id; setForm: SetDraft<TrialDraft>; step: StepDraft | null; setStep: SetDraft<StepDraft> }) {
  const { view, locked } = useDesk()
  const trials = view.trials.filter((x) => x.companyId === companyId)
  const steps = view.steps.filter((s) => s.companyId === companyId).sort((a, b) => a.at.localeCompare(b.at))
  const shown = steps.some((s) => s.kind === 'shown'), adding = step?.companyId === companyId
  const newStep = (kind: StepKind): void => setStep({ companyId, kind, at: view.now.slice(0, 10), note: '', source: '' })
  return (
    <section className="outreach-trial" data-testid="outreach-trial-card">
      <h4 translate="no">{nameOf(view.companies, companyId)}</h4>
      {trials.map((x) => <TrialEntry key={x.id} trial={x} shown={shown} edit={() => setForm(draftOf(x, companyId))} confirmShown={() => newStep('shown')} />)}
      <StepHistory steps={steps} />
      {!locked && !adding && <div><Button onClick={() => newStep('asked_example')}>Add what happened</Button></div>}
      {adding && <StepForm step={step} setStep={setStep} />}
    </section>
  )
}

function TrialEntry({ trial, shown, edit, confirmShown }: { trial: Kept<'trial'>; shown: boolean; edit: () => void; confirmShown: () => void }) {
  const { busy, locked } = useDesk()
  return (
    <div>
      <TrialFacts trial={trial} />
      {!locked && (
        <div className="row">
          <Button disabled={busy} onClick={edit}>Edit or move the meeting</Button>
          {!shown && <Button variant="secondary" disabled={busy} onClick={confirmShown} data-testid="outreach-shown">Confirm the showing</Button>}
          <RemoveRecord kind="trial" id={trial.id} />
        </div>
      )}
    </div>
  )
}

function TrialFacts({ trial: x }: { trial: Kept<'trial'> }) {
  const { view } = useDesk(), zone = view.campaign.watch.timezone
  return (
    <>
      {x.unclear && <Note tone="warn">Talk to the company before the work begins: the rule, the rights or the permission are not clear. Do not ask for their code or real data.</Note>}
      <dl className="kv outreach-kv-wide">
        <Fact label="How the task was given">{x.basis}</Fact>
        <Fact label="Day the task was given" own={false}>{moment(taskDay(x), zone)}</Fact>
        <Fact label="Who does it">{x.executor}</Fact>
        <Fact label="Project">{x.project}</Fact>
        <Fact label="Action">{x.action}</Fact>
        <Fact label="Expected result">{x.expected}</Fact>
        <Fact label="Data to work with">{x.input}</Fact>
        <Fact label="Limits">{x.limits}</Fact>
        <Fact label="Date of the meeting" own={false}>{x.meetingAt && moment(x.meetingAt, zone)}</Fact>
        {x.moved.map((m, i) => <Fact key={i} label="It was planned for" own={false}>{moment(m.from, zone)} <span className="muted" translate="no">{m.reason}</span></Fact>)}
        <Fact label="Agreed" own={false}>{x.confirmed ? 'Yes' : 'Not confirmed'}</Fact>
      </dl>
    </>
  )
}

function StepHistory({ steps }: { steps: Kept<'step'>[] }) {
  const { view } = useDesk()
  return (
    <ol className="outreach-history">
      {steps.map((s) => (
        <li key={s.id}><span className="muted small">{moment(s.at, view.campaign.watch.timezone)}</span> <span>{STEP_LABEL[s.kind]}</span> <span className="muted" translate="no">{[s.note, s.source].filter(Boolean).join(' · ')}</span> <RemoveRecord kind="step" id={s.id} /></li>
      ))}
    </ol>
  )
}

function StepForm({ step, setStep }: { step: StepDraft; setStep: SetDraft<StepDraft> }) {
  const { run } = useDesk()
  const { companyId, ...input } = step
  return (
    <FormBox testId="outreach-step" disabled={!step.at || !step.source.trim()} onCancel={() => setStep(null)} onSubmit={() => run('outreach.record.save', { kind: 'step', id: null, companyId, input })}>
      <div className="outreach-fields">
        <Choice label="What happened" value={step.kind} onChange={(kind) => setStep({ ...step, kind })} options={STEP_KINDS.map((k) => [k, STEP_LABEL[k]])} />
        <Text label="When" type="date" value={step.at} onChange={(at) => setStep({ ...step, at })} />
        <Text label="How you know" value={step.source} onChange={(source) => setStep({ ...step, source })} />
        <Text label="Note" value={step.note} onChange={(note) => setStep({ ...step, note })} />
      </div>
      <Hint>Handing over a link is not a showing.</Hint>
    </FormBox>
  )
}
