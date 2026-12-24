import { useState } from 'react'
import {
  ASSUMPTION_STATES,
  MIN_DECISIVE_STORIES,
  type AssumptionState,
  type AssumptionSummary,
  type StudyDetail
} from '../../../../shared/research'
import { hasActiveFilters, hasNarrowingFilters, type ResearchDrilldownOptions, type ResearchFilters } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { useT } from '../../i18n'
import { call, useAction, useQuery } from '../../hooks'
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
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
  onReload: () => void
}) {
  const t = useT()
  const ref = { productId: study.productId, studyId: study.id }
  const customers = useQuery('research.customerAnswers', ref, ['research']).data ?? []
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
  const filtered = hasNarrowingFilters(filters) || filters.inclusion === "excluded"

  return (
    <div className="stack" data-testid="research-panel-assumptions">
      <ErrorNote error={settingState.error ?? addingAction.error} />
      {hasActiveFilters(filters) && (
        <Hint>
          <span>Story counts below reflect the active filters</span> ({filteredIncludedCount} <span>of</span> {totalIncluded} <span>included stories</span>).{' '}
          <span>Owner-confirmed states remain on the assumption.</span>
          {filtered && <> <span>Clear the filters to confirm an assumption state for the complete sample.</span></>}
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
          Add the assumptions you want to test, one at a time. Each story can be marked for, against or unclear per assumption.
        </EmptyState>
      ) : (
        <div className="stack">
          {assumptions.map((assumption, index) => {
            const code = `A${index + 1}`
            const confirmed = assumption.ownerState !== null
            // The confirmation was given for other evidence than what is counted now, or the evidence now points elsewhere.
            const outdated = confirmed && (assumption.suggestedState !== assumption.ownerState || Boolean(assumption.evidenceChangedSinceConfirmation))
            const decisive = assumption.support.evidenceIds.length + assumption.counter.evidenceIds.length
            return (
              <Card key={assumption.id}>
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
                      {[
                        { label: 'Linked stories', count: assumption.linked, id: 'linked' },
                        { label: 'For', count: assumption.support, id: 'for' },
                        { label: 'Against', count: assumption.counter, id: 'against' },
                        { label: 'Unclear', count: assumption.unclear, id: 'unclear' }
                      ].map(({ label, count, id }) => (
                        <div className="research-count-pair" key={id}>
                          <button
                            type="button"
                            className="link-btn"
                            disabled={!count.evidenceIds.length}
                            onClick={() => onDrilldown(label, count.evidenceIds, { detail: assumption.statement, detailLiteral: true })}
                            data-testid={`research-assumption-${id}`}
                          >
                            {count.evidenceIds.length} <span>{label}</span>
                          </button>
                        </div>
                      ))}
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
                        disabled={busy || filtered}
                        onClick={() => void setState(assumption.id, assumption.suggestedState)}
                        data-testid="research-assumption-confirm"
                      >
                        Confirm
                      </Button>
                    )}
                    {outdated && assumption.evidenceChangedSinceConfirmation && (
                      <Button
                        variant="quiet"
                        disabled={busy || filtered}
                        onClick={() => void setState(assumption.id, assumption.ownerState)}
                        data-testid="research-assumption-reconfirm"
                      >
                        Confirm again
                      </Button>
                    )}
                    <select
                      aria-label={t('Evidence state for {assumption}').replace('{assumption}', assumption.statement)}
                      className="input research-state-select"
                      value={assumption.ownerState ?? ''}
                      disabled={busy || filtered}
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
                <p className="muted small research-assumption-foot" data-testid="research-assumption-weight">
                  <span>Stories that take a side</span>: {decisive} <span>of</span> {assumption.linked.evidenceIds.length}.
                  {decisive > 0 && decisive < MIN_DECISIVE_STORIES && <> <span>One or two stories show that this happens, not how common it is.</span></>}
                  {assumption.counter.evidenceIds.length > 0 && <> <span>Check the stories counted against: doing it oneself is not a refusal to pay.</span></>}
                </p>
                {customers.some((answer) => answer.assumption?.id === assumption.id) && (
                  <p className="muted small research-assumption-foot" data-testid="research-assumption-customers">
                    <span>Customer answers</span>: {customers.filter((answer) => answer.assumption?.id === assumption.id).length}. <span>Entered by you and not part of the stories.</span>
                  </p>
                )}
                {outdated && (
                  <Hint tone="warn" data-testid="research-assumption-outdated">
                    <span>{assumption.evidenceChangedSinceConfirmation
                      ? 'The stories counted for or against changed after you confirmed this state.'
                      : 'The evidence does not suggest the state you confirmed.'}</span>{' '}
                    <span>AI suggestion now</span>: <strong>{ASSUMPTION_STATE_LABELS[assumption.suggestedState]}</strong>
                  </Hint>
                )}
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
            {!draft.trim() && <Hint>Write the assumption to save it.</Hint>}
          </form>
        </Card>
      )}

      <Hint>
Evidence states: No data, Not enough data, Supported, Contested, Mixed. A state other than "Not enough data" is suggested only from three stories that take a side. No numeric confidence score is shown; the owner confirms the final state.
      </Hint>
    </div>
  )
}
