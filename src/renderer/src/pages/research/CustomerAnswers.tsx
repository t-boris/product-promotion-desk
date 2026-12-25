import { useEffect, useRef, useState } from 'react'
import { CUSTOMER_ANSWER_LIMITS, type AssumptionSummary, type CustomerAnswer, type CustomerAnswerInput, type StudyDetail } from '../../../../shared/research'
import { call, useAction, useQuery } from '../../hooks'
import { usePaging } from '../../list-paging'
import { customersAsked } from '../../route'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, Hint } from '../../ui'
import { useHash } from '../../use-hash'
import { ShowMore } from '../ShowMore'
import { publicationDate } from './labels'

const today = (): string => {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10)
}

const newAnswer = (): CustomerAnswerInput => ({ who: '', answeredOn: today(), text: '', assumptionId: null })

const inputOf = (answer: CustomerAnswer): CustomerAnswerInput =>
  ({ id: answer.id, who: answer.who, answeredOn: answer.answeredOn, text: answer.text, assumptionId: answer.assumption?.id ?? null })

function AnswerRow({ answer, busy, onEdit, onRemove }: {
  answer: CustomerAnswer; busy: boolean; onEdit: () => void; onRemove: () => Promise<unknown>
}) {
  return (
    <div className="stack source-row" data-testid="research-customer-answer">
      <strong translate="no">{answer.text}</strong>
      <div className="muted small"><span translate="no">{answer.who}</span> · {publicationDate(answer.answeredOn)}</div>
      {answer.assumption && <div className="muted small"><span>About the assumption</span>: <span translate="no">{answer.assumption.statement}</span></div>}
      <div className="row">
        <Badge>Entered by you</Badge>
        <Button variant="quiet" disabled={busy} data-testid="research-customer-edit" onClick={onEdit}>Edit answer</Button>
        <ConfirmAction label="Delete answer" question="Delete this customer answer for good?" confirmLabel="Delete answer" busyLabel="Deleting" variant="quiet" disabled={busy}
          onConfirm={onRemove} testId="research-customer-delete" confirmTestId="research-customer-delete-confirm" />
      </div>
    </div>
  )
}

function AssumptionSelect({ assumptions, value, disabled, onChange }: {
  assumptions: AssumptionSummary[]; value: string | null; disabled: boolean; onChange: (id: string | null) => void
}) {
  const current = assumptions.filter((assumption) => assumption.inCurrentQuestion)
  return (
    <Field label="Which assumption it is about">
      <select className="input" value={value ?? ''} disabled={disabled} data-testid="research-customer-assumption"
        onChange={(event) => onChange(event.target.value || null)}>
        <option value="">None of them</option>
        {/* An answer about an assumption the study no longer has keeps it. */}
        {[...current, ...assumptions.filter((item) => !item.inCurrentQuestion && item.id === value)].map((item) => (
          <option key={item.id} value={item.id} translate="no">{item.statement}</option>
        ))}
      </select>
    </Field>
  )
}

function AnswerForm({ input, assumptions, busy, onChange, onSave }: {
  input: CustomerAnswerInput
  assumptions: AssumptionSummary[]
  busy: boolean
  /** The answer as it is typed; null closes the form. */
  onChange: (input: CustomerAnswerInput | null) => void
  onSave: () => void
}) {
  return (
    <form className="stack" data-testid="research-customer-form" onSubmit={(event) => { event.preventDefault(); if (!busy) onSave() }}>
      <div className="form-row search-pair">
        <Field label="Who answered" hint="Without a name, phone or address.">
          <input className="input" autoFocus value={input.who} maxLength={CUSTOMER_ANSWER_LIMITS.who} disabled={busy} placeholder="A mother, a party for 20 children" data-testid="research-customer-who"
            onChange={(event) => onChange({ ...input, who: event.target.value })} />
        </Field>
        <Field label="When">
          <input className="input" type="date" value={input.answeredOn} max={today()} disabled={busy} data-testid="research-customer-when"
            onChange={(event) => onChange({ ...input, answeredOn: event.target.value })} />
        </Field>
      </div>
      <Field label="What the customer said">
        <textarea className="input" rows={3} value={input.text} maxLength={CUSTOMER_ANSWER_LIMITS.text} disabled={busy} data-testid="research-customer-text"
          onChange={(event) => onChange({ ...input, text: event.target.value })} />
      </Field>
      <AssumptionSelect assumptions={assumptions} value={input.assumptionId} disabled={busy}
        onChange={(assumptionId) => onChange({ ...input, assumptionId })} />
      <div className="row study-form-actions">
        <Button disabled={busy} onClick={() => onChange(null)}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy || !input.who.trim() || !input.text.trim() || !input.answeredOn} data-testid="research-customer-save">Save answer</Button>
      </div>
    </form>
  )
}

/** What customers told the owner in person: entered by the owner, with a count of its own beside the public stories. */
export function CustomerAnswers({ study, assumptions }: { study: StudyDetail; assumptions: AssumptionSummary[] }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.customerAnswers', ref, ['research'])
  const [editing, setEditing] = useState<CustomerAnswerInput | null>(null)
  const [save, saving] = useAction(async (input: CustomerAnswerInput) => {
    await call('research.customerAnswers.save', { ...ref, input })
    setEditing(null)
  })
  const [remove, removing] = useAction((id: string) => call('research.customerAnswers.remove', { ...ref, id }))
  const answers = query.data ?? []
  const paged = usePaging(answers, study.id)
  // "Ask customers" in the assistant opens this place of the screen; it records nothing by itself.
  const asked = customersAsked(useHash())
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (asked && query.data) box.current?.scrollIntoView({ block: 'start' })
  }, [asked, query.data !== undefined])
  const busy = saving.busy || removing.busy

  return (
    <div ref={box} data-testid="research-customers">
      <Card title="Customer answers" actions={<Badge>{answers.length} · <span>entered by you</span></Badge>}>
        <Hint>What your customers told you in person. A link cannot prove it, so these answers are counted apart and are not part of the stories.</Hint>
        <ErrorNote error={query.error ?? saving.error ?? removing.error} />
        {query.data && answers.length === 0 && !editing && <p className="muted">No answers yet.</p>}
        {paged.visible.filter((answer) => answer.id !== editing?.id).map((answer) => (
          <AnswerRow key={answer.id} answer={answer} busy={busy} onEdit={() => setEditing(inputOf(answer))} onRemove={() => remove(answer.id)} />
        ))}
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="research-customers-more" />
        {editing ? (
          <AnswerForm input={editing} assumptions={assumptions} busy={busy} onChange={setEditing} onSave={() => void save(editing)} />
        ) : (
          <div>
            <Button variant="secondary" icon="plus" disabled={busy || !query.data} data-testid="research-customer-add"
              onClick={() => setEditing(newAnswer())}>Record a customer answer</Button>
          </div>
        )}
      </Card>
    </div>
  )
}
