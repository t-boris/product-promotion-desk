import type { PromotionStrategy } from '../../../../shared/promotion-strategies'
import { Badge } from '../../ui'
import { DEMAND_LABEL, DEMAND_TONE, formatMixSummary, formatPlatform } from './strategy-labels'

/** The marks beside the name of a strategy: how demand is met, how soon a signal comes, and whether the app can carry it out. */
export function StrategyTraits({ strategy }: { strategy: PromotionStrategy }) {
  return (
    <>
      <Badge tone={DEMAND_TONE[strategy.demandType]}>{DEMAND_LABEL[strategy.demandType]}</Badge>
      <Badge>{strategy.timeToSignal}</Badge>
      {strategy.executionMode === 'advisory' && <Badge tone="warn">External advisory</Badge>}
    </>
  )
}

export function StrategyDetails({ strategy }: { strategy: PromotionStrategy }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <p style={{ margin: 0 }}>{strategy.summary}</p>
      <div className="stack" style={{ gap: 'var(--space-1)', fontSize: 'var(--fs-body)' }}>
        <div>
          <strong>Growth loop:</strong> <span className="muted">{strategy.mechanism}</span>
        </div>
        <div>
          <strong>Core value asset:</strong> <span className="muted">{strategy.coreAsset}</span>
        </div>
        <div>
          <strong>Best for:</strong> <span className="muted">{strategy.bestFor}</span>
        </div>
        <div>
          <strong>Recommended platforms:</strong> <span className="muted">{strategy.recommendedPlatforms.map(formatPlatform).join(', ')} (focus limit: {strategy.recommendedChannelLimit} channels)</span>
        </div>
        <div>
          <strong>Draft-only mix rhythm:</strong> <span className="muted">{formatMixSummary(strategy)}</span>
        </div>
        <div>
          <strong>Leading signals (2–4 weeks):</strong> <span className="muted">{strategy.leadingSignals.join('; ')}</span>
        </div>
        <div>
          <strong>Avoid:</strong> <span className="muted">{strategy.antiPatterns.join('; ')}</span>
        </div>
      </div>
    </div>
  )
}
