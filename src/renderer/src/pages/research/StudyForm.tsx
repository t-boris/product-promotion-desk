import { useState } from 'react'
import { EVIDENCE_LIMITS, RESEARCH_STAGES, visibleText, type ResearchStage, type StudyContext, type StudyDetail } from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, Card, Disclosure, ErrorNote, Field, Hint, useOpenForm } from '../../ui'

export const STAGE_LABELS: Record<ResearchStage, string> = {
  question: 'Question', search: 'Search', own_question: 'Own question', replies: 'Collecting replies',
  summary: 'Summary', decision: 'Decision', ended: 'Reading only — ended'
}

/** The optional details of a study: the field, its label, and what the application does with it (said under the field). */
const CONTEXT_FIELDS: [keyof StudyContext, string, string][] = [
  ['audience', 'Audience', 'Whose experience you want to hear. The AI uses it to choose stories and the first search phrases.'],
  ['geography', 'Geography', 'The place you care about. The AI reads it as context; a story that names no place is never counted as this place.'],
  ['language', 'Language', 'The language of the sources to search. It fills the search plan, where you can change it.'],
  ['period', 'Period', 'How far back to look, for example 2025 or 2025-06-01. It fills the search plan, where you can change it.'],
  ['hypothesis', 'Hypothesis', 'What you expect to be true, one assumption per line. Each story is marked for, against or unclear on every assumption.'],
  ['changeCondition', 'What would change your mind', 'Optional. For example: three or more families say that cleaning did not bother them. When a search ends, the assistant says whether this is met and on what basis. Empty means no such judgement.'],
  ['pendingDecision', 'Decision this should inform', 'The decision this study should help you make. It is shown in the study header as the goal; the AI does not read it.']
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
  // The same rule as the application: a question of spaces or invisible characters only is blank.
  const blank = !visibleText(question)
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
            {CONTEXT_FIELDS.map(([key, label, purpose]) => (
              <Field key={key} label={label} hint={purpose}>
                {key === 'hypothesis'
                  ? <textarea className="input" name={key} rows={2} value={changes[key] ?? study?.[key] ?? ''} disabled={saving.busy}
                      onChange={(event) => setChanges({ ...changes, [key]: event.target.value })} />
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
