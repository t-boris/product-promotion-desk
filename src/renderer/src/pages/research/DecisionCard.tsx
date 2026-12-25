import { useState, type FormEvent } from 'react'
import type { AnalysisView, DecisionStatus, ResearchDecision, StudyDetail } from '../../../../shared/research'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, Hint, formatTime } from '../../ui'
import { correctionChanged, decisionReasons, savedDecision, type DecisionDraft, type DecisionReasons, type SavedDecision } from './decision-reasons'

const STATUS_NAMES: Record<DecisionStatus, string> = {
  insufficient: 'Data insufficient',
  decided: 'Decision saved',
  open: 'Decision open'
}

function LatestDecision({ latest }: { latest: ResearchDecision }) {
  return (
    <div className="row">
      <Badge tone={latest.status === 'insufficient' ? 'warn' : 'info'}>{STATUS_NAMES[latest.status]}</Badge>
      <span className="muted small">
        {formatTime(latest.createdAt)} · <span>Question version</span> v{latest.questionVersion}
      </span>
    </div>
  )
}

function DecisionField({ label, value, disabled, onChange, testId }: { label: string; value: string; disabled: boolean; onChange: (value: string) => void; testId: string }) {
  return (
    <Field label={label}>
      <textarea className="input" rows={2} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)} data-testid={testId} />
    </Field>
  )
}

function EndStudy({ disabled, onEnd }: { disabled: boolean; onEnd: () => Promise<unknown> }) {
  return (
    <ConfirmAction
      label="End study"
      question="End this study? New searches, reply reads and AI work will no longer start in it. Everything collected stays readable, and Edit study can set an earlier stage again."
      confirmLabel="End study"
      variant="quiet"
      disabled={disabled}
      onConfirm={onEnd}
      testId="research-end-study"
      confirmTestId="research-end-study-confirm"
    />
  )
}

interface DecisionActionsProps {
  status: DecisionStatus | undefined
  reasons: DecisionReasons
  /** There is a saved conclusion, so there is something to correct. */
  hasConclusion: boolean
  ended: boolean
  busy: boolean
  onSave: (status: DecisionStatus) => void
  onEndStudy: () => Promise<unknown>
}

function DecisionActions({ status, reasons, hasConclusion, ended, busy, onSave, onEndStudy }: DecisionActionsProps) {
  return (
    <div className="row study-form-actions research-draft-actions">
      <Button variant="quiet" disabled={busy || !!reasons.insufficient} onClick={() => onSave('insufficient')} data-testid="research-mark-insufficient">
        Mark data as insufficient
      </Button>
      {status === 'insufficient' && (
        <Button variant="quiet" disabled={busy} onClick={() => onSave('open')}>
          Undo insufficient status
        </Button>
      )}
      {!ended && <EndStudy disabled={busy} onEnd={onEndStudy} />}
      {hasConclusion && (
        <Button disabled={busy || !!reasons.correction} onClick={() => onSave(status ?? 'open')} data-testid="research-save-correction">
          Save conclusion correction
        </Button>
      )}
      <Button type="submit" disabled={busy || !!reasons.decision} data-testid="research-save-decision">
        Save decision
      </Button>
    </div>
  )
}

/** What is sent to be saved. A correction goes along only when there is a conclusion to correct and the text was changed. */
function decisionInput(draft: DecisionDraft, saved: SavedDecision, status: DecisionStatus) {
  const { decision, nextTest, correction } = draft
  return {
    expectedDecisionId: saved.latest?.id ?? null,
    snapshotId: saved.snapshotId,
    status,
    decision,
    nextTest,
    ...(saved.snapshotId && correctionChanged(draft, saved) ? { conclusionCorrection: correction } : {})
  }
}

/** The fields of the card, what may be done with them now, and the save. */
function useDecision(study: StudyDetail, view: AnalysisView, onSaved: () => void) {
  const saved = savedDecision(view)
  const [draft, setDraft] = useState<DecisionDraft>({
    decision: saved.latest?.decision ?? '',
    nextTest: saved.latest?.nextTest ?? '',
    correction: saved.correction
  })
  const change = (field: keyof DecisionDraft) => (value: string) => setDraft((now) => ({ ...now, [field]: value }))

  const [save, saving] = useAction(async (status: DecisionStatus) => {
    await call('research.analysis.decide', { productId: study.productId, studyId: study.id, input: decisionInput(draft, saved, status) })
    onSaved()
  })

  return { latest: saved.latest, draft, change, reasons: decisionReasons(draft, saved), save, saving }
}

/** What the owner decides from the conclusion and what is tested next. */
export function DecisionCard({
  study,
  view,
  endingBusy,
  onEndStudy,
  onSaved
}: {
  study: StudyDetail
  view: AnalysisView
  endingBusy: boolean
  onEndStudy: () => Promise<unknown>
  onSaved: () => void
}) {
  const { latest, draft, change, reasons, save, saving } = useDecision(study, view, onSaved)
  const hasConclusion = view.snapshots.length > 0
  const busy = saving.busy || endingBusy
  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (!busy && !reasons.decision) void save('decided')
  }

  return (
    <Card title="Your decision" data-testid="research-decision-card">
      <form onSubmit={submit}>
        {latest && <LatestDecision latest={latest} />}
        <DecisionField label="Decision" value={draft.decision} disabled={busy} onChange={change('decision')} testId="research-decision-text" />
        <DecisionField label="Next test" value={draft.nextTest} disabled={busy} onChange={change('nextTest')} testId="research-next-test-text" />
        {hasConclusion && (
          <DecisionField label="Correction to the conclusion (optional)" value={draft.correction} disabled={busy} onChange={change('correction')} testId="research-conclusion-correction" />
        )}
        <ErrorNote error={saving.error} />
        <DecisionActions
          status={latest?.status}
          reasons={reasons}
          hasConclusion={hasConclusion}
          ended={study.stage === 'ended'}
          busy={busy}
          onSave={(status) => void save(status)}
          onEndStudy={onEndStudy}
        />
        {reasons.insufficient && <Hint>{reasons.insufficient}</Hint>}
        {hasConclusion && reasons.correction && <Hint>{reasons.correction}</Hint>}
        {reasons.decision && <Hint>{reasons.decision}</Hint>}
      </form>
    </Card>
  )
}
