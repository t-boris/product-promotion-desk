import { useState } from 'react'
import {
  ASSUMPTION_STATES,
  type AssumptionState,
  type AssumptionSummary,
  type StudyDetail
} from '../../../../shared/research'
import { hasActiveFilters, type ResearchFilters } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, EmptyState, ErrorNote, Field, Hint, formatTime } from '../../ui'
import { ASSUMPTION_STATE_LABELS, ASSUMPTION_STATE_TONE } from './labels'

export function AssumptionsTab({
  study,
  assumptions,
  filters,
  totalIncluded,
  filteredIncludedCount,
  onDrilldown,
  onReload
}: {
  study: StudyDetail
  assumptions: AssumptionSummary[]
  filters: ResearchFilters
  totalIncluded: number
  filteredIncludedCount: number
  onDrilldown: (label: string, evidenceIds: Id[]) => void
  onReload: () => void
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState('')

  const [setState, settingState] = useAction(async (assumptionId: Id, state: AssumptionState | null) => {
    await call('research.analysis.setAssumptionState', { ...ref, assumptionId, state })
    onReload()
  })

  const [addAssumption, addingAction] = useAction(async () => {
    const clean = draft.trim()
    if (!clean) return
    const existing = study.hypothesis
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const nextHypothesis = [...existing, clean].join('\n')
    await call('research.update', {
      ...ref,
      version: study.version,
      changes: { hypothesis: nextHypothesis }
    })
    setDraft('')
    setAdding(false)
    onReload()
  })

  const busy = settingState.busy || addingAction.busy

  return (
    <div className="stack" data-testid="research-panel-assumptions">
      <ErrorNote error={settingState.error ?? addingAction.error} />
      {hasActiveFilters(filters) && (
        <Hint>
          <span>Story counts below reflect the active filters</span> ({filteredIncludedCount} <span>of</span> {totalIncluded} <span>included stories</span>).{' '}
          <span>Owner-confirmed states remain on the assumption.</span>
        </Hint>
      )}
      {assumptions.length === 0 ? (
        <EmptyState
          title="No assumptions yet"
          art="list"
          action={
            !adding && (
              <Button variant="secondary" icon="plus" onClick={() => setAdding(true)} data-testid="research-assumption-add-open">
                Add assumption
              </Button>
            )
          }
        >
          List the assumptions you want to test, one per line. Each story can be marked for, against or unclear per assumption.
        </EmptyState>
      ) : (
        <div className="stack">
          {assumptions.map((assumption, index) => {
            const code = `A${index + 1}`
            const linkedCount = assumption.linked.evidenceIds.length
            const confirmed = assumption.ownerState !== null
            return (
              <Card key={assumption.id} className="research-assumption-card">
                <div className="research-assumption-row" data-testid="research-assumption-row">
                  <span className="research-assumption-code" aria-hidden="true">{code}</span>
                  <div className="research-assumption-main">
                    <div className="row">
                      <strong translate="no">{assumption.statement}</strong>
                      {!assumption.inCurrentQuestion && <Badge>Earlier version</Badge>}
                      {assumption.questionVersions.length > 0 && (
                        <span className="muted small">
                          {assumption.questionVersions.map((v) => `v${v}`).join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="row muted small research-assumption-counts">
                      {linkedCount === 0 ? (
                        <span>No linked stories yet</span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="link-btn"
                            onClick={() => onDrilldown(`${code}: ${assumption.statement}`, assumption.linked.evidenceIds)}
                            data-testid="research-assumption-linked"
                          >
                            {linkedCount} <span>linked stories</span>
                          </button>
                          <span>·</span>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={!assumption.support.evidenceIds.length}
                            onClick={() => onDrilldown(`${code} — For`, assumption.support.evidenceIds)}
                            data-testid="research-assumption-for"
                          >
                            {assumption.support.evidenceIds.length} <span>for</span>
                          </button>
                          <span>·</span>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={!assumption.counter.evidenceIds.length}
                            onClick={() => onDrilldown(`${code} — Against`, assumption.counter.evidenceIds)}
                            data-testid="research-assumption-against"
                          >
                            {assumption.counter.evidenceIds.length} <span>against</span>
                          </button>
                          <span>·</span>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={!assumption.unclear.evidenceIds.length}
                            onClick={() => onDrilldown(`${code} — Unclear`, assumption.unclear.evidenceIds)}
                            data-testid="research-assumption-unclear"
                          >
                            {assumption.unclear.evidenceIds.length} <span>unclear</span>
                          </button>
                          {assumption.linked.unconfirmedLabels > 0 && (
                            <Badge tone="warn">
                              {assumption.linked.unconfirmedLabels} <span>unconfirmed labels</span>
                            </Badge>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="row research-assumption-state">
                    <Badge tone={ASSUMPTION_STATE_TONE[assumption.state]}>
                      {ASSUMPTION_STATE_LABELS[assumption.state]}
                    </Badge>
                    {confirmed ? (
                      <Badge tone="good">Confirmed by owner</Badge>
                    ) : (
                      <Badge tone="warn">AI suggestion · not confirmed</Badge>
                    )}
                    {!confirmed && (
                      <Button
                        variant="quiet"
                        disabled={busy}
                        onClick={() => void setState(assumption.id, assumption.suggestedState)}
                        data-testid="research-assumption-confirm"
                      >
                        Confirm
                      </Button>
                    )}
                    <select
                      aria-label={`Evidence state for ${assumption.statement}`}
                      className="input research-state-select"
                      value={assumption.ownerState ?? ''}
                      disabled={busy}
                      onChange={(event) => {
                        const val = event.target.value
                        if (val === '') void setState(assumption.id, null)
                        else void setState(assumption.id, val as AssumptionState)
                      }}
                      data-testid="research-assumption-state-select"
                    >
                      <option value="">{confirmed ? 'Revert to AI suggestion' : 'Confirm state…'}</option>
                      {ASSUMPTION_STATES.map((state) => (
                        <option key={state} value={state}>{ASSUMPTION_STATE_LABELS[state]}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {assumption.ownerConfirmedAt && (
                  <div className="muted small research-assumption-foot">
                    <span>Confirmed by owner</span> · {formatTime(assumption.ownerConfirmedAt)}
                  </div>
                )}
              </Card>
            )
          })}
          {!adding && (
            <div>
              <Button variant="secondary" icon="plus" disabled={busy} onClick={() => setAdding(true)} data-testid="research-assumption-add-open">
                Add assumption
              </Button>
            </div>
          )}
        </div>
      )}

      {adding && (
        <Card title="Add assumption">
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault()
              if (!busy && draft.trim()) void addAssumption()
            }}
          >
            <Field label="Assumption statement">
              <input
                className="input"
                maxLength={240}
                value={draft}
                disabled={busy}
                placeholder="e.g. Parents pay most to avoid post-party cleanup"
                onChange={(event) => setDraft(event.target.value)}
                data-testid="research-assumption-input"
              />
            </Field>
            <Hint>
              Adding an assumption after collection starts a new question version so earlier answers keep their original assumption context.
            </Hint>
            <div className="row study-form-actions">
              <Button variant="quiet" disabled={busy} onClick={() => { setAdding(false); setDraft('') }}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={busy || !draft.trim()} data-testid="research-assumption-save">
                Save assumption
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Hint>
        Evidence states: No data, Supported, Contested, Mixed. No numeric confidence score is shown; the owner confirms the final state.
      </Hint>
    </div>
  )
}
