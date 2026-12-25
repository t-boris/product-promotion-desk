import { ASSUMPTION_STATES, MIN_DECISIVE_STORIES, type AssumptionState, type AssumptionSummary } from '../../../../shared/research'
import { useT } from '../../i18n'
import { Badge, Button, Card, Hint, formatTime } from '../../ui'
import type { OnDrilldown } from './drilldown'
import { ASSUMPTION_STATE_LABELS, ASSUMPTION_STATE_TONE } from './labels'

const isConfirmed = (assumption: AssumptionSummary): boolean => assumption.ownerState !== null

/** The confirmation was given for other evidence than what is counted now, or the evidence now points elsewhere. */
function isOutdated(assumption: AssumptionSummary): boolean {
  return isConfirmed(assumption) && (assumption.suggestedState !== assumption.ownerState || Boolean(assumption.evidenceChangedSinceConfirmation))
}

function AssumptionStatement({ assumption }: { assumption: AssumptionSummary }) {
  return (
    <div className="row">
      <strong translate="no">{assumption.statement}</strong>
      {!assumption.inCurrentQuestion && <Badge>Earlier version</Badge>}
      {assumption.questionVersions.length > 0 && (
        <span className="muted small">
          {assumption.questionVersions.map((v) => `v${v}`).join(', ')}
        </span>
      )}
    </div>
  )
}

function AssumptionCounts({ assumption, onDrilldown }: { assumption: AssumptionSummary; onDrilldown: OnDrilldown }) {
  const counts = [
    { label: 'Linked stories', count: assumption.linked, id: 'linked' },
    { label: 'For', count: assumption.support, id: 'for' },
    { label: 'Against', count: assumption.counter, id: 'against' },
    { label: 'Unclear', count: assumption.unclear, id: 'unclear' }
  ]
  return (
    <div className="row muted small research-assumption-counts">
      {counts.map(({ label, count, id }) => (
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
  )
}

interface StateProps {
  assumption: AssumptionSummary
  /** The state cannot be changed now: something is being saved, or a filter hides a part of the evidence. */
  locked: boolean
  /** Null gives the state back to the AI's suggestion. */
  onSetState: (state: AssumptionState | null) => void
}

function StateSelect({ assumption, locked, onSetState }: StateProps) {
  const t = useT()
  return (
    <select
      aria-label={t('Evidence state for {assumption}').replace('{assumption}', assumption.statement)}
      className="input research-state-select"
      value={assumption.ownerState ?? ''}
      disabled={locked}
      onChange={(event) => onSetState(event.target.value === '' ? null : (event.target.value as AssumptionState))}
      data-testid="research-assumption-state-select"
    >
      <option value="">{isConfirmed(assumption) ? 'Revert to AI suggestion' : 'Confirm state…'}</option>
      {ASSUMPTION_STATES.map((state) => (
        <option key={state} value={state}>{ASSUMPTION_STATE_LABELS[state]}</option>
      ))}
    </select>
  )
}

function AssumptionStateControls({ assumption, locked, onSetState }: StateProps) {
  const confirmed = isConfirmed(assumption)
  return (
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
        <Button variant="quiet" disabled={locked} onClick={() => onSetState(assumption.suggestedState)} data-testid="research-assumption-confirm">
          Confirm
        </Button>
      )}
      {confirmed && assumption.evidenceChangedSinceConfirmation && (
        <Button variant="quiet" disabled={locked} onClick={() => onSetState(assumption.ownerState)} data-testid="research-assumption-reconfirm">
          Confirm again
        </Button>
      )}
      <StateSelect assumption={assumption} locked={locked} onSetState={onSetState} />
    </div>
  )
}

/** How many stories take a side, and how carefully that number is to be read. */
function AssumptionWeight({ assumption }: { assumption: AssumptionSummary }) {
  const decisive = assumption.support.evidenceIds.length + assumption.counter.evidenceIds.length
  return (
    <p className="muted small research-assumption-foot" data-testid="research-assumption-weight">
      <span>Stories that take a side</span>: {decisive} <span>of</span> {assumption.linked.evidenceIds.length}.
      {decisive > 0 && decisive < MIN_DECISIVE_STORIES && <> <span>One or two stories show that this happens, not how common it is.</span></>}
      {assumption.counter.evidenceIds.length > 0 && <> <span>Check the stories counted against: doing it oneself is not a refusal to pay.</span></>}
    </p>
  )
}

function OutdatedHint({ assumption }: { assumption: AssumptionSummary }) {
  return (
    <Hint tone="warn" data-testid="research-assumption-outdated">
      <span>{assumption.evidenceChangedSinceConfirmation
        ? 'The stories counted for or against changed after you confirmed this state.'
        : 'The evidence does not suggest the state you confirmed.'}</span>{' '}
      <span>AI suggestion now</span>: <strong>{ASSUMPTION_STATE_LABELS[assumption.suggestedState]}</strong>
    </Hint>
  )
}

/** One assumption: the stories for and against it, its state and what the owner confirmed. */
export function AssumptionCard({
  code,
  customerAnswers,
  onDrilldown,
  ...state
}: StateProps & {
  /** The short name of the assumption on the screen: A1, A2… */
  code: string
  /** How many answers of customers the owner entered for it. */
  customerAnswers: number
  onDrilldown: OnDrilldown
}) {
  const { assumption } = state
  return (
    <Card>
      <div className="research-assumption-row" data-testid="research-assumption-row">
        <span className="research-assumption-code" aria-hidden="true">{code}</span>
        <div className="research-assumption-main">
          <AssumptionStatement assumption={assumption} />
          <AssumptionCounts assumption={assumption} onDrilldown={onDrilldown} />
        </div>
        <AssumptionStateControls {...state} />
      </div>
      <AssumptionWeight assumption={assumption} />
      {customerAnswers > 0 && (
        <p className="muted small research-assumption-foot" data-testid="research-assumption-customers">
          <span>Customer answers</span>: {customerAnswers}. <span>Entered by you and not part of the stories.</span>
        </p>
      )}
      {isOutdated(assumption) && <OutdatedHint assumption={assumption} />}
      {assumption.ownerConfirmedAt && (
        <div className="muted small research-assumption-foot">
          <span>Confirmed by owner</span> · {formatTime(assumption.ownerConfirmedAt)}
        </div>
      )}
    </Card>
  )
}
