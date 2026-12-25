import { useState } from 'react'
import type { DraftPlanRow, Letter } from '../../../../shared/outreach'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { outreachHref } from '../../route'
import type { Tone } from '../../tone'
import { Badge, Button, Card, EmptyState, ErrorNote, Hint } from '../../ui'
import { DRAFT_LABEL, DRAFT_TONE, PROBLEM_LABEL } from './labels'
import { LetterView, latest } from './LetterView'
import { MailboxCard } from './MailboxCard'
import { FormBox, Note, Table, nameOf, useDesk } from './parts'

type PlanAction = DraftPlanRow['action']
const ACTION: Record<PlanAction, string> = { new: 'A new draft', update: 'The draft is replaced', same: 'Nothing changes', skip: 'Left out' }
const ACTION_TONE: Record<PlanAction, Tone> = { new: 'good', update: 'good', same: 'neutral', skip: 'warn' }

export function LettersTab() {
  const { view: { letters, mailbox }, campaign, run, idle, locked } = useDesk()
  const [chosen, setChosen] = useState<Id | null>(null)
  const [plan, setPlan] = useState<DraftPlanRow[] | null>(null)
  const [formal, setFormal] = useState<Id[] | null>(null)
  const [ask, asking] = useAction(async () => setPlan(await call('outreach.drafts.plan', { ...campaign, letterIds: letters.map((l) => l.id) })))
  const current = letters.find((l) => l.id === chosen) ?? letters[0]
  if (letters.length === 0) return <><NoLetters /><MailboxCard /></>
  return (
    <>
      <MissingBeforeLetters />
      <Card title="Letters" actions={!locked && <LettersActions asking={asking.busy} onReword={() => setFormal(letters.map((l) => l.id))} onSaveDrafts={() => void ask()} />}>
        {!mailbox.drafts && <Hint>Writing drafts is off. The texts can be prepared here, and answers are still read.</Hint>}
        <ErrorNote error={asking.error} />
        {formal && <RewordForm chosen={formal} onChoose={setFormal} onClose={() => setFormal(null)} />}
        {plan && <DraftPlan plan={plan} onClose={() => setPlan(null)} />}
        <div className="outreach-split">
          <LetterPicks current={current} onChoose={setChosen} />
          {current && <LetterView key={current.id} l={current} />}
        </div>
        {letters.some((l) => l.draft) && !locked && <div><Button disabled={idle} onClick={() => void run('outreach.drafts.check')} data-testid="outreach-drafts-check">Compare with Gmail</Button></div>}
      </Card>
      <MailboxCard />
    </>
  )
}

function NoLetters() {
  const { view: { campaign, sends } } = useDesk()
  return (
    <EmptyState title="No letters yet" art="draft" action={<a className="btn" href={outreachHref(campaign.id, 'companies')}>Open companies</a>}>
      {sends.length > 0 ? 'The letters of this campaign were sent before. They are linked and stay as they were sent.' : 'Put companies into the first group or the reserve, choose a recipient in each, and the AI writes a letter for every one.'}
    </EmptyState>
  )
}

/** What the campaign still lacks before its letters can go out: the postal address and the criterion. */
function MissingBeforeLetters() {
  const { view: { brand, campaign, sends }, locked } = useDesk()
  const offer = outreachHref(campaign.id, 'offer')
  return (
    <>
      {!brand.postal && <Note tone="warn" actions={<a className="btn" href={offer}>Choose the postal address</a>}>No draft can be written: the postal address is not chosen. It is required in every letter, and the recipients see it.</Note>}
      {!campaign.criterion && sends.length === 0 && !locked && <Note tone="warn" testId="outreach-no-criterion" actions={<a className="btn" href={offer}>Set the criterion</a>}>The criterion is not set. Set it before the first letter goes out: afterwards it is a look back, not a test.</Note>}
    </>
  )
}

/** The end of the letter is missing or out of date, which the application can put right itself. */
const lacksEnd = (l: Letter): boolean => l.problems.some((p) => p.code === 'postal_missing' || p.code === 'opt_out_missing' || p.code === 'outdated')

function LettersActions({ asking, onReword, onSaveDrafts }: { asking: boolean; onReword: () => void; onSaveDrafts: () => void }) {
  const { view: { letters, brand, mailbox }, run, idle, busy } = useDesk()
  const ready = letters.filter((l) => !latest(l).approvedAt && l.problems.length === 0).map((l) => l.id)
  const lacking = letters.filter(lacksEnd).map((l) => l.id)
  return (
    <>
      {brand.postal && lacking.length > 0 && <Button disabled={busy} onClick={() => void run('outreach.letters.complete', { letterIds: lacking })} data-testid="outreach-complete">Add the address and the wording</Button>}
      <Button disabled={idle} onClick={onReword} data-testid="outreach-formal">Make more formal…</Button>
      {ready.length > 0 && <Button variant="primary" disabled={busy} onClick={() => void run('outreach.letters.approve', { letterIds: ready })} data-testid="outreach-approve-all">{`Approve: ${ready.length}`}</Button>}
      <Button variant={ready.length === 0 && mailbox.drafts ? 'primary' : 'ghost'} disabled={idle || asking || !mailbox.drafts} title={mailbox.drafts ? undefined : 'Turn on writing drafts in the mailbox card below'} onClick={onSaveDrafts} data-testid="outreach-save-drafts">Save drafts to Gmail…</Button>
    </>
  )
}

function RewordForm({ chosen, onChoose, onClose }: { chosen: Id[]; onChoose: (next: Id[]) => void; onClose: () => void }) {
  const { view: { letters, companies }, run, idle } = useDesk()
  const toggle = (id: Id, on: boolean): void => onChoose(on ? [...chosen, id] : chosen.filter((x) => x !== id))
  return (
    <FormBox testId="outreach-formal-form" saveLabel="Reword the chosen" disabled={idle || chosen.length === 0} onCancel={onClose} onSubmit={() => run('outreach.letters.rewrite', { letterIds: chosen, how: 'formal' })}>
      <fieldset className="outreach-checks">
        <legend>Which letters</legend>
        {letters.map((l) => <label key={l.id}><input type="checkbox" checked={chosen.includes(l.id)} onChange={(e) => toggle(l.id, e.target.checked)} /> <span translate="no">{nameOf(companies, l.companyId)}</span></label>)}
      </fieldset>
      <Hint>Each letter keeps its own example, conditions and end. A reworded letter needs your approval again.</Hint>
    </FormBox>
  )
}

/** What saving would do to every draft, shown before anything is written to Gmail. */
function DraftPlan({ plan, onClose }: { plan: DraftPlanRow[]; onClose: () => void }) {
  const { view: { mailbox }, run, idle } = useDesk()
  const count = (action: PlanAction): number => plan.filter((r) => r.action === action).length
  const wouldSave = plan.filter((r) => r.action === 'new' || r.action === 'update')
  const save = (): void => void run('outreach.drafts.save', { letterIds: wouldSave.map((r) => r.letterId) }).then((ok) => { if (ok) onClose() })
  return (
    <div className="stack outreach-plan" data-testid="outreach-draft-plan">
      <dl className="kv">
        <dt>Mailbox</dt><dd translate="no">{mailbox.connected}</dd>
        <dt>From</dt><dd translate="no">{mailbox.alias || mailbox.connected}</dd>
        <dt>New drafts</dt><dd>{count('new')}</dd>
        <dt>Replaced drafts</dt><dd>{count('update')}</dd>
        <dt>Left out</dt><dd>{count('skip')}</dd>
      </dl>
      <Table label="What will happen" head={['Company', 'To', 'What will happen', 'Why']}>
        {plan.map((r) => (
          <tr key={r.letterId}>
            <td translate="no">{r.company}</td>
            <td translate="no">{r.to}</td>
            <td><Badge tone={ACTION_TONE[r.action]}>{ACTION[r.action]}</Badge></td>
            <td>{r.reason}{r.problems.map((p, i) => <div key={i} className="small">{PROBLEM_LABEL[p.code]}</div>)}</td>
          </tr>
        ))}
      </Table>
      <Hint>Each draft is written, read again and compared. No letter is sent: you send them in Gmail.</Hint>
      <div className="row outreach-form-actions">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" disabled={idle || wouldSave.length === 0} onClick={save} data-testid="outreach-save-confirm">{`Save drafts: ${wouldSave.length}`}</Button>
      </div>
    </div>
  )
}

function LetterPicks({ current, onChoose }: { current: Letter | undefined; onChoose: (id: Id) => void }) {
  const { view: { letters, companies } } = useDesk()
  return (
    <ul className="outreach-picks" aria-label="Letters">
      {letters.map((l) => (
        <li key={l.id}>
          <button type="button" className={l.id === current?.id ? 'on' : undefined} aria-pressed={l.id === current?.id} onClick={() => onChoose(l.id)}>
            <strong translate="no">{nameOf(companies, l.companyId)}</strong>
            <LetterState l={l} />
          </button>
        </li>
      ))}
    </ul>
  )
}

function LetterState({ l }: { l: Letter }) {
  const approved = latest(l).approvedAt
  return (
    <span className="row">
      {l.kind === 'reply' && <Badge>Answer</Badge>}
      {l.problems.length > 0 ? <Badge tone="warn">{`To correct: ${l.problems.length}`}</Badge> : <Badge tone={approved ? 'good' : 'info'}>{approved ? 'Approved' : 'To approve'}</Badge>}
      {l.draft && <Badge tone={DRAFT_TONE[l.draft.state]}>{DRAFT_LABEL[l.draft.state]}</Badge>}
    </span>
  )
}
