import {
  PROMOTION_STRATEGIES,
  STRATEGY_FAMILIES,
  STRATEGY_FAMILY_LABEL,
  type ProductStrategyView,
  type PromotionStrategy,
  type StrategyFamily
} from '../../../../shared/promotion-strategies'
import { Badge, Button, Card, More, SegmentedControl } from '../../ui'
import { StrategyDetails, StrategyTraits } from './StrategyDetails'
import type { StrategyActions } from './useStrategyActions'

export type FamilyFilter = 'all' | StrategyFamily

const FAMILY_OPTIONS: { value: FamilyFilter; label: string }[] = [
  { value: 'all', label: 'All (10)' },
  { value: 'trust', label: 'Trust' },
  { value: 'pull', label: 'Search & Visual' },
  { value: 'loops', label: 'Loops & Video' },
  { value: 'external', label: 'External' }
]

interface ChoiceProps {
  view: ProductStrategyView
  actions: StrategyActions
}

function StrategyCard({ item, view, actions }: ChoiceProps & { item: PromotionStrategy }) {
  const isActive = view.activeId === item.id
  // A strategy cannot be its own secondary: choosing the secondary one as primary leaves the second place empty.
  const choose = () => void actions.select({ primaryId: item.id, secondaryId: view.secondaryId === item.id ? null : view.secondaryId, rationale: '' })
  return (
    <div
      className="stack"
      style={{
        gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--surface-1)',
        borderRadius: 'var(--radius-md)',
        border: isActive ? '1px solid var(--accent)' : '1px solid var(--line)'
      }}
      data-testid={`strategy-card-${item.id}`}
    >
      <div className="group-row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
        <div className="row-main stack" style={{ gap: 'var(--space-half)' }}>
          <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-1)', alignItems: 'center' }}>
            <strong>{item.name}</strong>
            {isActive && <Badge tone="good">Active</Badge>}
            <StrategyTraits strategy={item} />
          </div>
          <span className="muted small">{item.tagline}</span>
        </div>
        {!isActive && (
          <Button variant="secondary" onClick={choose} disabled={actions.busy} data-testid={`strategy-choose-${item.id}`}>
            Choose
          </Button>
        )}
      </div>
      <More label="Anatomy, channels & signals">
        <StrategyDetails strategy={item} />
      </More>
    </div>
  )
}

function FamilySection({ family, view, actions }: ChoiceProps & { family: StrategyFamily }) {
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <div>
        <strong>{STRATEGY_FAMILY_LABEL[family].title}</strong>
        <div className="muted small">{STRATEGY_FAMILY_LABEL[family].subtitle}</div>
      </div>
      <div className="stack" style={{ gap: 'var(--space-2)' }}>
        {PROMOTION_STRATEGIES.filter((s) => s.family === family).map((item) => (
          <StrategyCard key={item.id} item={item} view={view} actions={actions} />
        ))}
      </div>
    </div>
  )
}

/** All the strategies by family, each with a button that makes it the active one. */
export function StrategyCatalog({ view, actions, filter, onFilter }: ChoiceProps & { filter: FamilyFilter; onFilter: (filter: FamilyFilter) => void }) {
  const families = filter === 'all' ? STRATEGY_FAMILIES : [filter]
  return (
    <Card title="Strategy catalog (10 strategies in 4 families)">
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', justifyContent: 'space-between' }}>
        <SegmentedControl<FamilyFilter>
          label="Strategy family filter"
          name="strategy-family"
          testIdPrefix="strategy-family-"
          value={filter}
          onChange={onFilter}
          options={FAMILY_OPTIONS}
        />
      </div>

      <div className="stack" style={{ gap: 'var(--space-3)' }} data-testid="strategy-catalog">
        {families.map((family) => (
          <FamilySection key={family} family={family} view={view} actions={actions} />
        ))}
      </div>
    </Card>
  )
}
