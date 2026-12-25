import { useState } from 'react'
import { strategyById, type ProductStrategyView } from '../../../../shared/promotion-strategies'
import type { Product } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { Button, Card, ErrorNote, Hint } from '../../ui'
import { ActiveStrategy } from './ActiveStrategy'
import { StrategyCatalog, type FamilyFilter } from './StrategyCatalog'
import { StrategyProposal } from './StrategyProposal'
import { useStrategyActions, type StrategyActions } from './useStrategyActions'
import { useStrategyDraft } from './useStrategyDraft'

/** The two ways to let the AI choose: a proposal to look at first, or the choice made at once. Both read the approved passport. */
function AiChoiceButtons({ view, actions }: { view: ProductStrategyView; actions: StrategyActions }) {
  const disabled = actions.busy || !view.passportApproved
  const autoSelectLabel = strategyById(view.activeId) ? 'Re-select automatically' : 'Auto-select with AI'
  return (
    <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
      <Button variant="secondary" onClick={() => void actions.propose()} disabled={disabled} data-testid="strategy-propose">
        {actions.proposing ? 'Evaluating…' : 'Propose for review'}
      </Button>
      <Button
        variant={view.passportApproved ? 'primary' : 'secondary'}
        onClick={() => void actions.autoSelect()}
        disabled={disabled}
        data-testid="strategy-auto-select"
      >
        {actions.autoSelecting ? 'Selecting with AI…' : autoSelectLabel}
      </Button>
    </div>
  )
}

function NoStrategy() {
  return (
    <p className="muted" style={{ margin: 0 }} data-testid="strategy-empty">
      No promotion strategy selected yet. Press <strong>Auto-select with AI</strong> to let the app choose and apply the best fit from your passport, or pick one below.
    </p>
  )
}

/**
 * Promotion Strategy step of Setup (DEC-101, 0.103.0):
 * - Systematized library of 10 promotion strategies in 4 families (8 directly operable in-app + 2 external advisory).
 * - One-click automatic AI selection (`strategy.autoSelect`) that chooses the best primary (+ optional secondary)
 *   strategy from the product's passport, positioning, goals, and channels, activates it, and applies safe operational
 *   defaults (channel focus limit, launch venues when fitting, and draft-only content-mix rhythm).
 * - Or propose for review / choose any strategy manually and add custom strategic notes.
 */
export function StrategyTab({ product }: { product: Product }) {
  const query = useQuery('strategy.get', { productId: product.id }, ['products', 'channels'])
  const view = query.data
  const [familyFilter, setFamilyFilter] = useState<FamilyFilter>('all')
  const draft = useStrategyDraft(view)
  const actions = useStrategyActions(product.id)

  if (!view) return query.error ? <ErrorNote error={query.error} /> : null

  const active = strategyById(view.activeId)
  return (
    <div className="stack" style={{ gap: 'var(--space-3)' }} data-testid="strategy-tab">
      <Card title="Promotion strategy" actions={<AiChoiceButtons view={view} actions={actions} />}>
        <Hint>
          Pick one primary growth strategy (plus an optional secondary) instead of spreading across every channel. The active strategy guides AI post drafts, channel suggestions, channel plans, and your Weekly Review — and can set your channel focus limit and draft-only content-mix rhythm in one click.
          {!view.passportApproved && ' Approve the product passport first so the AI can choose a strategy automatically, or pick one from the catalog below.'}
        </Hint>

        {actions.statusNote && (
          <div className="note good" data-testid="strategy-status-note">
            {actions.statusNote}
          </div>
        )}
        <ErrorNote error={query.error ?? actions.error} />

        {view.proposed && <StrategyProposal proposed={view.proposed} actions={actions} />}
        {active ? <ActiveStrategy view={view} active={active} draft={draft} actions={actions} /> : <NoStrategy />}
      </Card>

      <StrategyCatalog view={view} actions={actions} filter={familyFilter} onFilter={setFamilyFilter} />
    </div>
  )
}
