import { strategyById, type ProductStrategyView, type StrategyAlternative } from '../../../../shared/promotion-strategies'
import { Badge, Button, formatTime } from '../../ui'
import { STRATEGY_BOX } from './strategy-labels'
import type { StrategyActions } from './useStrategyActions'

function Alternatives({ alternatives }: { alternatives: StrategyAlternative[] }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      <span className="muted small">Runner-up alternatives:</span>
      {alternatives.map((alt) => (
        <div key={alt.id} className="small">
          <strong>{strategyById(alt.id)?.name ?? alt.id}:</strong> <span className="muted">{alt.reason}</span>
        </div>
      ))}
    </div>
  )
}

/** The strategy the AI recommends, waiting for the owner to use it or put it away. */
export function StrategyProposal({ proposed, actions }: { proposed: NonNullable<ProductStrategyView['proposed']>; actions: StrategyActions }) {
  const primary = strategyById(proposed.primaryId)
  const secondary = strategyById(proposed.secondaryId)
  if (!primary) return null

  const accept = () => void actions.select({ primaryId: primary.id, secondaryId: proposed.secondaryId ?? null, rationale: proposed.rationale ?? '' })
  return (
    <div className="stack" style={STRATEGY_BOX} data-testid="strategy-proposal">
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
        <Badge tone="warn">AI recommendation</Badge>
        <strong>{primary.name}</strong>
        {secondary && <span className="muted small">+ secondary: {secondary.name}</span>}
        <span className="muted small">{formatTime(proposed.proposedAt)}</span>
      </div>
      <p style={{ margin: 0 }}>{proposed.rationale}</p>
      {proposed.alternatives.length > 0 && <Alternatives alternatives={proposed.alternatives} />}
      <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
        <Button variant="secondary" onClick={accept} disabled={actions.busy} data-testid="strategy-accept-proposal">
          Use this strategy
        </Button>
        <Button variant="quiet" onClick={() => void actions.dismiss()} disabled={actions.busy} data-testid="strategy-dismiss-proposal">
          Dismiss proposal
        </Button>
      </div>
    </div>
  )
}
