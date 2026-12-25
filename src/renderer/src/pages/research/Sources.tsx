import { useState } from 'react'
import { CORRECTABLE_FIELDS, EVIDENCE_LIMITS, type ConclusionSnapshot, type CorrectableField, type Evidence, type EvidenceCorrections } from '../../../../shared/research'
import { Button, Disclosure, Field, Hint, formatTime, useOpenForm } from '../../ui'
import { FIELD_LABELS } from './labels'

const LIMITS: Record<CorrectableField, number> = {
  summary: EVIDENCE_LIMITS.summary, relevance: EVIDENCE_LIMITS.field, region: EVIDENCE_LIMITS.region, quote: EVIDENCE_LIMITS.quote,
  situation: EVIDENCE_LIMITS.field, difficulty: EVIDENCE_LIMITS.field, action: EVIDENCE_LIMITS.field, outcome: EVIDENCE_LIMITS.field, spending: EVIDENCE_LIMITS.field
}

const fieldText = (item: Evidence, changes: EvidenceCorrections, field: CorrectableField): string => changes[field] ?? item[field]

/** Only the fields whose text differs from the saved one: spaces around it are not a correction. */
function changedFields(item: Evidence, changes: EvidenceCorrections): EvidenceCorrections {
  const changed = CORRECTABLE_FIELDS.filter((field) => fieldText(item, changes, field).trim() !== item[field].trim())
  return Object.fromEntries(changed.map((field) => [field, fieldText(item, changes, field)]))
}

export function CorrectionForm({ item, busy, onCancel, onSave }: { item: Evidence; busy: boolean; onCancel: () => void; onSave: (changes: EvidenceCorrections) => Promise<void> }) {
  const [changes, setChanges] = useState<EvidenceCorrections>({})
  const variant = useOpenForm()
  const corrections = changedFields(item, changes)
  const changed = Object.keys(corrections).length > 0
  const canSave = !busy && changed && !!fieldText(item, changes, 'summary').trim()
  const undo: EvidenceCorrections = Object.fromEntries(item.corrected.map((field) => [field, null]))
  return (
    <form className="source-form" onSubmit={(event) => { event.preventDefault(); if (canSave) void onSave(corrections) }} data-testid="research-source-form">
      <div className="form-row study-fields">
        {CORRECTABLE_FIELDS.map((field) => (
          <CorrectionField key={field} field={field} text={fieldText(item, changes, field)} disabled={busy}
            onType={(text) => setChanges({ ...changes, [field]: text })} />
        ))}
      </div>
      <Hint>Your corrections stay when the search runs again. Names of children, contacts and exact dates are removed from them too.</Hint>
      {!changed && <Hint>No changes to save.</Hint>}
      <div className="row study-form-actions">
        {item.corrected.length > 0 && <Button variant="quiet" disabled={busy} onClick={() => void onSave(undo)} data-testid="research-source-undo">Undo my corrections</Button>}
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button type="submit" variant={variant} disabled={!canSave} data-testid="research-source-save">Save corrections</Button>
      </div>
    </form>
  )
}

function CorrectionField({ field, text, disabled, onType }: { field: CorrectableField; text: string; disabled: boolean; onType: (text: string) => void }) {
  return (
    <Field label={FIELD_LABELS[field]}>
      {field === 'summary'
        ? <textarea className="input" rows={3} maxLength={LIMITS[field]} value={text} disabled={disabled} onChange={(event) => onType(event.target.value)} />
        : <input className="input" name={field} maxLength={LIMITS[field]} value={text} disabled={disabled} onChange={(event) => onType(event.target.value)} />}
    </Field>
  )
}

export function Conclusions({ conclusions }: { conclusions: ConclusionSnapshot[] }) {
  if (!conclusions.length) return null
  return (
    <Disclosure title="Earlier conclusions" aside={String(conclusions.length)} testId="research-conclusions">
      <Hint>Each conclusion is kept as it was made, with the sources it stood on then.</Hint>
      <ol className="study-history">
        {conclusions.map((snapshot) => (
          <li key={snapshot.id}>
            {snapshot.privacyRedaction && <Hint tone="warn">Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.</Hint>}
            <div translate="no">{snapshot.text}</div>
            <span className="muted small">{formatTime(snapshot.createdAt)} · {snapshot.evidence.length} <span>sources</span></span>
          </li>
        ))}
      </ol>
    </Disclosure>
  )
}
