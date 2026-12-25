import { useState, type FormEvent } from 'react'
import type { StudyDetail } from '../../../../shared/research'
import { call, useAction } from '../../hooks'
import { Button, Card, Field, Hint } from '../../ui'

/** The form that adds one assumption to the hypothesis of the study, and whether it is open. */
export function useAddAssumption(study: StudyDetail, onReload: () => void) {
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')

  const [save, saving] = useAction(async () => {
    const clean = draft.trim()
    if (!clean) return
    const existing = study.hypothesis
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const nextHypothesis = [...existing, clean].join('\n')
    await call('research.update', {
      productId: study.productId,
      studyId: study.id,
      version: study.version,
      changes: { hypothesis: nextHypothesis }
    })
    setDraft('')
    setAdding(false)
    onReload()
  })

  const cancel = (): void => {
    setAdding(false)
    setDraft('')
  }

  return { adding, draft, setDraft, open: () => setAdding(true), cancel, save, saving }
}

export function AddAssumptionButton({ disabled, onOpen }: { disabled?: boolean; onOpen: () => void }) {
  return (
    <Button variant="secondary" icon="plus" disabled={disabled} onClick={onOpen} data-testid="research-assumption-add-open">
      Add assumption
    </Button>
  )
}

export function AddAssumptionForm({ form, busy }: { form: ReturnType<typeof useAddAssumption>; busy: boolean }) {
  const { draft } = form
  const empty = !draft.trim()
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (!busy && !empty) void form.save()
  }
  return (
    <Card title="Add assumption">
      <form className="stack" onSubmit={submit}>
        <Field label="Assumption statement">
          <input
            className="input"
            maxLength={240}
            value={draft}
            disabled={busy}
            placeholder="e.g. Parents pay most to avoid post-party cleanup"
            onChange={(event) => form.setDraft(event.target.value)}
            data-testid="research-assumption-input"
          />
        </Field>
        <Hint>
          Adding an assumption after collection starts a new question version so earlier answers keep their original assumption context.
        </Hint>
        <div className="row study-form-actions">
          <Button variant="quiet" disabled={busy} onClick={form.cancel}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || empty} data-testid="research-assumption-save">
            Save assumption
          </Button>
        </div>
        {empty && <Hint>Write the assumption to save it.</Hint>}
      </form>
    </Card>
  )
}
