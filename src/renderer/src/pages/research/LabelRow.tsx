import { useState, type FormEvent } from 'react'
import type { LabelReview } from '../../../../shared/research'
import { Button, Hint } from '../../ui'
import { PAYMENT_LABELS, ReviewBadge, SCENARIO_LABELS, STANCE_LABELS } from './labels'

const VALUE_NAMES: Record<string, string> = {
  ...PAYMENT_LABELS,
  ...SCENARIO_LABELS,
  ...STANCE_LABELS
}

function LabelValue({ value, fixed, pending }: { value: string; /** One of a closed list of values, not free text. */ fixed: boolean; pending: boolean }) {
  if (pending) return <span className="muted">Labels awaiting extraction</span>
  if (!value) return <span className="muted">Not stated</span>
  return fixed ? <span>{VALUE_NAMES[value] ?? value}</span> : <span translate="no">{value}</span>
}

function LabelInput({ title, options, draft, onChange }: { title: string; options?: readonly string[]; draft: string; onChange: (draft: string) => void }) {
  if (!options) return <input aria-label={title} className="input" value={draft} onChange={(e) => onChange(e.target.value)} />
  return (
    <select aria-label={title} className="input" value={draft} onChange={(e) => onChange(e.target.value)}>
      {options.map((option) => (
        <option key={option} value={option}>{VALUE_NAMES[option] ?? option}</option>
      ))}
    </select>
  )
}

interface LabelRowProps {
  title: string
  value: string
  review: LabelReview
  options?: readonly string[]
  pending?: boolean
  busy: boolean
  onReview: (value?: string | null) => Promise<unknown>
}

/** The correction of one label. It starts from the value shown when it was opened and closes only when the correction was saved. */
function LabelForm({ title, value, options, busy, onReview, onClose }: Omit<LabelRowProps, 'review' | 'pending'> & { onClose: () => void }) {
  const [draft, setDraft] = useState(value)
  const unchanged = draft.trim() === value.trim()
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (!unchanged && !busy && await onReview(draft)) onClose()
  }
  return (
    <form className="row research-label-edit" onSubmit={submit}>
      <LabelInput title={title} options={options} draft={draft} onChange={setDraft} />
      <Button type="submit" disabled={busy || unchanged} data-testid="research-label-save">Save</Button>
      <Button variant="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
      {unchanged && <Hint>No changes to save.</Hint>}
    </form>
  )
}

export function LabelRow({ title, value, review, options, pending = false, busy, onReview }: LabelRowProps) {
  const [editing, setEditing] = useState(false)
  return (
    <div className="research-label">
      <div>
        <span className="muted small">{title}</span>
        <div>
          <LabelValue value={value} fixed={options !== undefined} pending={pending} />
        </div>
      </div>
      {/* A placeholder is not an AI label: there is nothing to confirm until the AI has labelled the story. */}
      {!pending && <ReviewBadge review={review} />}
      {editing ? (
        <LabelForm title={title} value={value} options={options} busy={busy} onReview={onReview} onClose={() => setEditing(false)} />
      ) : (
        <div className="row">
          <Button variant="quiet" disabled={busy} onClick={() => setEditing(true)} data-testid="research-label-correct">
            Correct
          </Button>
          {review !== 'unconfirmed' && (
            <Button variant="quiet" disabled={busy} onClick={() => void onReview(null)}>Revert to AI</Button>
          )}
        </div>
      )}
    </div>
  )
}
