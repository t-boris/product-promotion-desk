import {
  MAX_STRATEGY_NOTES,
  PROMOTION_STRATEGIES,
  strategyById,
  type ProductStrategyView,
  type PromotionStrategy,
  type StrategyId
} from '../../../../shared/promotion-strategies'
import { Badge, Button, ConfirmAction, Field, formatTime } from '../../ui'
import { STRATEGY_BOX } from './strategy-labels'
import { StrategyDetails, StrategyTraits } from './StrategyDetails'
import type { StrategyActions } from './useStrategyActions'
import type { StrategyDraft } from './useStrategyDraft'

interface ActiveStrategyProps {
  view: ProductStrategyView
  active: PromotionStrategy
  draft: StrategyDraft
  actions: StrategyActions
}

function ActiveHead({ view, active }: Pick<ActiveStrategyProps, 'view' | 'active'>) {
  const secondary = strategyById(view.secondaryId)
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', justifyContent: 'space-between' }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
        <Badge tone="good">Active</Badge>
        <strong>{active.name}</strong>
        <StrategyTraits strategy={active} />
        {secondary && <Badge>Secondary: {secondary.name}</Badge>}
      </div>
      <span className="muted small">
        {view.chosenBy === 'ai' ? 'Auto-selected by AI' : 'Chosen by you'}
        {view.chosenAt ? ` · ${formatTime(view.chosenAt)}` : ''}
      </span>
    </div>
  )
}

function SecondaryField({ active, draft, busy }: Pick<ActiveStrategyProps, 'active' | 'draft'> & { busy: boolean }) {
  return (
    <div className="form-row" style={{ marginTop: 'var(--space-1)' }}>
      <Field label="Optional secondary strategy" hint="Bullseye rule: 1 primary + at most 1 complementary strategy.">
        <select
          className="input"
          value={draft.secondary}
          onChange={(e) => draft.setSecondary(e.target.value)}
          disabled={busy}
          data-testid="strategy-secondary-select"
        >
          <option value="">None (focus on primary only)</option>
          {PROMOTION_STRATEGIES.filter((s) => s.id !== active.id).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </Field>
    </div>
  )
}

function NotesField({ draft, busy }: { draft: StrategyDraft; busy: boolean }) {
  return (
    <Field
      label="Your strategic notes (optional)"
      hint="Passed alongside the active strategy to AI drafts (for example: seasonal focus, key themes, or tone preferences)."
    >
      <textarea
        className="input short"
        value={draft.notes}
        maxLength={MAX_STRATEGY_NOTES}
        onChange={(e) => draft.setNotes(e.target.value)}
        placeholder="e.g. Focus on gift seasons 6 weeks ahead; avoid hard sales pitches in Reddit replies."
        disabled={busy}
        data-testid="strategy-custom-notes"
      />
    </Field>
  )
}

function ActiveActions({ view, active, draft, actions }: ActiveStrategyProps) {
  const secondaryId = (draft.secondary || null) as StrategyId | null
  const changed = draft.notes.trim() !== view.customNotes.trim() || secondaryId !== view.secondaryId
  const save = () => void actions.select({ primaryId: active.id, secondaryId, rationale: view.rationale, customNotes: draft.notes })
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
      {changed && (
        <Button variant="secondary" onClick={save} disabled={actions.busy} data-testid="strategy-save-notes">
          Save notes & secondary
        </Button>
      )}
      <Button variant="secondary" onClick={() => void actions.applyDefaults()} disabled={actions.busy} data-testid="strategy-apply">
        {actions.applying ? 'Applying…' : `Apply rhythm & focus (${active.recommendedChannelLimit} channels)`}
      </Button>
      <ConfirmAction
        label="Clear strategy"
        question="Clears the active promotion strategy for this product. Your channels and drafts stay unchanged."
        confirmLabel="Clear strategy"
        onConfirm={() => void actions.clear()}
        testId="strategy-clear"
        confirmTestId="strategy-clear-confirm"
      />
    </div>
  )
}

/** The strategy the product follows now, with the owner's notes to it and the secondary one. */
export function ActiveStrategy({ view, active, draft, actions }: ActiveStrategyProps) {
  return (
    <div className="stack" style={STRATEGY_BOX} data-testid="strategy-active">
      <ActiveHead view={view} active={active} />

      {view.rationale && (
        <p className="small" style={{ margin: 0 }} data-testid="strategy-rationale">
          <strong>Why this fits:</strong> {view.rationale}
        </p>
      )}

      <StrategyDetails strategy={active} />
      <SecondaryField active={active} draft={draft} busy={actions.busy} />
      <NotesField draft={draft} busy={actions.busy} />
      <ActiveActions view={view} active={active} draft={draft} actions={actions} />
    </div>
  )
}
