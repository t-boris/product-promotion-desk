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
  const current = assumptions.filter((assumption) => assumption.inCurrentQuestion)

  const row = (answer: CustomerAnswer) => (
    <div className="stack source-row" key={answer.id} data-testid="research-customer-answer">
      <strong translate="no">{answer.text}</strong>
      <div className="muted small"><span translate="no">{answer.who}</span> · {publicationDate(answer.answeredOn)}</div>
      {answer.assumption && <div className="muted small"><span>About the assumption</span>: <span translate="no">{answer.assumption.statement}</span></div>}
      <div className="row">
        <Badge>Entered by you</Badge>
        <Button variant="quiet" disabled={busy} data-testid="research-customer-edit"
          onClick={() => setEditing({ id: answer.id, who: answer.who, answeredOn: answer.answeredOn, text: answer.text, assumptionId: answer.assumption?.id ?? null })}>Edit answer</Button>
        <ConfirmAction label="Delete answer" question="Delete this customer answer for good?" confirmLabel="Delete answer" busyLabel="Deleting" variant="quiet" disabled={busy}
          onConfirm={() => remove(answer.id)} testId="research-customer-delete" confirmTestId="research-customer-delete-confirm" />
      </div>
    </div>
  )

  return (
    <div ref={box} data-testid="research-customers">
      <Card title="Customer answers" actions={<Badge>{answers.length} · <span>entered by you</span></Badge>}>
        <Hint>What your customers told you in person. A link cannot prove it, so these answers are counted apart and are not part of the stories.</Hint>
        <ErrorNote error={query.error ?? saving.error ?? removing.error} />
        {query.data && answers.length === 0 && !editing && <p className="muted">No answers yet.</p>}
        {paged.visible.filter((answer) => answer.id !== editing?.id).map(row)}
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="research-customers-more" />
        {editing ? (
          <form className="stack" data-testid="research-customer-form" onSubmit={(event) => { event.preventDefault(); if (!busy) void save(editing) }}>
            <div className="form-row search-pair">
              <Field label="Who answered" hint="Without a name, phone or address.">
                <input className="input" autoFocus value={editing.who} maxLength={CUSTOMER_ANSWER_LIMITS.who} disabled={busy} placeholder="A mother, a party for 20 children" data-testid="research-customer-who"
                  onChange={(event) => setEditing({ ...editing, who: event.target.value })} />
              </Field>
              <Field label="When">
                <input className="input" type="date" value={editing.answeredOn} max={today()} disabled={busy} data-testid="research-customer-when"
                  onChange={(event) => setEditing({ ...editing, answeredOn: event.target.value })} />
              </Field>
            </div>
            <Field label="What the customer said">
              <textarea className="input" rows={3} value={editing.text} maxLength={CUSTOMER_ANSWER_LIMITS.text} disabled={busy} data-testid="research-customer-text"
                onChange={(event) => setEditing({ ...editing, text: event.target.value })} />
            </Field>
            <Field label="Which assumption it is about">
              <select className="input" value={editing.assumptionId ?? ''} disabled={busy} data-testid="research-customer-assumption"
                onChange={(event) => setEditing({ ...editing, assumptionId: event.target.value || null })}>
                <option value="">None of them</option>
                {/* An answer about an assumption the study no longer has keeps it. */}
                {[...current, ...assumptions.filter((item) => !item.inCurrentQuestion && item.id === editing.assumptionId)].map((item) => (
                  <option key={item.id} value={item.id} translate="no">{item.statement}</option>
                ))}
              </select>
            </Field>
            <div className="row study-form-actions">
              <Button disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy || !editing.who.trim() || !editing.text.trim() || !editing.answeredOn} data-testid="research-customer-save">Save answer</Button>
            </div>
          </form>
        ) : (
          <div>
            <Button variant="secondary" icon="plus" disabled={busy || !query.data} data-testid="research-customer-add"
              onClick={() => setEditing({ who: '', answeredOn: today(), text: '', assumptionId: null })}>Record a customer answer</Button>
          </div>
        )}
      </Card>
    </div>
  )
}
