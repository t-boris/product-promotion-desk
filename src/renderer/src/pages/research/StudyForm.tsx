import { useState } from 'react'
import { EVIDENCE_LIMITS, RESEARCH_STAGES, type ResearchStage, type StudyContext, type StudyDetail } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, Card, Disclosure, ErrorNote, Field, Hint, useOpenForm } from '../../ui'

export const STAGE_LABELS: Record<ResearchStage, string> = {
  question: 'Question', search: 'Search', own_question: 'Own question', replies: 'Collecting replies',
  summary: 'Summary', decision: 'Decision', ended: 'Reading only — ended'
}

export const CONTEXT_FIELDS: [keyof StudyContext, string][] = [
  ['audience', 'Audience'], ['geography', 'Geography'], ['language', 'Language'], ['period', 'Period'],
  ['hypothesis', 'Hypothesis'], ['pendingDecision', 'Decision this should inform']
]

interface StudyFormProps {
  productId: Id
  study?: StudyDetail
  onCancel: () => void
  onSaved: (id: Id) => void
}

export function StudyForm({ productId, study, onCancel, onSaved }: StudyFormProps) {
  const variant = useOpenForm()
  const [question, setQuestion] = useState(study?.question ?? '')
  const [stage, setStage] = useState<ResearchStage>(study?.stage ?? 'question')
  const [changes, setChanges] = useState<Partial<StudyContext>>({})
  const [touched, setTouched] = useState(false)
  const blank = !question.trim()
  const hypothesis = changes.hypothesis ?? study?.hypothesis ?? ''
  const hypothesisChanged = !study || hypothesis.trim() !== study.hypothesis
  const assumptionTooLong = hypothesisChanged && hypothesis.split(/\r?\n/).some((line) => line.trim().length > EVIDENCE_LIMITS.field)
  const changed = !study || question.trim() !== study.question || stage !== study.stage ||
    CONTEXT_FIELDS.some(([key]) => changes[key] !== undefined && changes[key]?.trim() !== study[key])
  const [save, saving] = useAction(async () => {
    const saved = study
      ? await call('research.update', {
          productId, studyId: study.id, version: study.version,
          changes: { ...changes, question, ...(stage !== study.stage ? { stage } : {}) }
        })
      : await call('research.create', { productId, question, ...changes })
    onSaved(saved.id)
  })

  return (
    <Card title={study ? 'Edit study' : 'New study'} className="study-form">
      <form onSubmit={(event) => { event.preventDefault(); if (!blank && !assumptionTooLong && changed && !saving.busy) void save() }}>
        <Field label="Your question, in plain words">
          <textarea
            autoFocus className="input" required rows={3} value={question} disabled={saving.busy} data-testid="research-question"
            placeholder="What took more time than buyers expected?"
            aria-invalid={touched && blank} aria-describedby={touched && blank ? 'study-question-error' : undefined}
            onChange={(event) => { setQuestion(event.target.value); setTouched(true) }}
            onBlur={() => setTouched(true)}
          />
        </Field>
        {touched && blank && <div id="study-question-error"><ErrorNote error="Write a question to start. Everything else can be added later." /></div>}
        {study && (
          <>
            {question.trim() !== study.question && !blank && (
              <Hint tone="warn">{study.summaryVersion === null
                ? 'The previous wording will stay in the question history.'
                : 'The previous wording will stay in the history. The summary will need review.'}</Hint>
            )}
            <Field label="Stage">
              <select className="input" value={stage} onChange={(event) => setStage(event.target.value as ResearchStage)} disabled={saving.busy}>
                {RESEARCH_STAGES.map((item) => <option key={item} value={item}>{STAGE_LABELS[item]}</option>)}
              </select>
            </Field>
          </>
        )}
        <Disclosure title="Optional details" defaultOpen>
          <div className="form-row study-fields">
            {CONTEXT_FIELDS.map(([key, label]) => (
              <Field key={key} label={label}>
                {key === 'hypothesis'
                  ? <><textarea className="input" name={key} rows={2} value={changes[key] ?? study?.[key] ?? ''} disabled={saving.busy}
                      onChange={(event) => setChanges({ ...changes, [key]: event.target.value })} /><Hint>One assumption per line.</Hint></>
                  : <input className="input" name={key} value={changes[key] ?? study?.[key] ?? ''} disabled={saving.busy}
                      onChange={(event) => setChanges({ ...changes, [key]: event.target.value })} />}
              </Field>
            ))}
          </div>
        </Disclosure>
        {!changed && <Hint>No changes to save.</Hint>}
        {assumptionTooLong && <Hint tone="warn">Each assumption must be at most 240 characters.</Hint>}
        <ErrorNote error={saving.error} />
        <div className="row study-form-actions">
          <Button onClick={onCancel} disabled={saving.busy}>Cancel</Button>
          <Button type="submit" variant={variant} disabled={blank || assumptionTooLong || !changed || saving.busy} data-testid="research-save">{study ? 'Save changes' : 'Create study'}</Button>
        </div>
      </form>
    </Card>
  )
}
