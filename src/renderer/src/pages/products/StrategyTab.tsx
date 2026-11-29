import { useEffect, useState } from 'react'
import {
  MAX_STRATEGY_NOTES,
  PROMOTION_STRATEGIES,
  STRATEGY_FAMILIES,
  STRATEGY_FAMILY_LABEL,
  strategyById,
  type DemandType,
  type PromoMixKind,
  type PromotionStrategy,
  type StrategyFamily,
  type StrategyId
} from '../../../../shared/promotion-strategies'
import type { Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, ConfirmAction, ErrorNote, Field, Hint, More, SegmentedControl, formatTime, type Tone } from '../../ui'

const DEMAND_LABEL: Record<DemandType, string> = {
  pull: 'Pull (intent)',
  push: 'Push (discovery)',
  hybrid: 'Hybrid'
}

const DEMAND_TONE: Record<DemandType, Tone> = {
  pull: 'good',
  push: 'info',
  hybrid: 'neutral'
}

const MIX_LABELS: Record<PromoMixKind, string> = {
  product_post: 'Product post',
  own_update: 'Own update',
  showcase: 'Showcase'
}

const PLATFORM_LABELS: Record<string, string> = {
  reddit: 'Reddit',
  x: 'X',
  linkedin: 'LinkedIn',
  pinterest: 'Pinterest',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  telegram: 'Telegram',
  web: 'Website / Blog'
}

function formatPlatform(slug: string): string {
  return PLATFORM_LABELS[slug] ?? slug
}

function formatMixSummary(strategy: PromotionStrategy): string {
  return (['product_post', 'own_update', 'showcase'] as const)
    .map((k) => `${MIX_LABELS[k]}: every ${strategy.mixPreset[k].everyDays}d`)
    .join(' · ')
}

function StrategyDetails({ strategy }: { strategy: PromotionStrategy }) {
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
  const [familyFilter, setFamilyFilter] = useState<'all' | StrategyFamily>('all')
  const [notes, setNotes] = useState('')
  const [secondaryDraft, setSecondaryDraft] = useState<string>('')
  const [statusNote, setStatusNote] = useState<string | null>(null)

  const stamp = view ? `${view.activeId ?? ''}|${view.secondaryId ?? ''}|${view.customNotes}|${view.chosenAt ?? ''}` : null
  useEffect(() => {
    if (!view) return
    setNotes(view.customNotes)
    setSecondaryDraft(view.secondaryId ?? '')
  }, [stamp])

  const [autoSelect, autoSelecting] = useAction(async () => {
    const res = await call('strategy.autoSelect', { productId: product.id, applyToChannels: true })
    const name = strategyById(res.view.activeId)?.name ?? 'Strategy'
    setStatusNote(
      `AI selected "${name}". Focus limit set to ${res.channelLimit} channels${res.channelsUpdated > 0 ? ` and draft-only content mix updated on ${res.channelsUpdated} channel${res.channelsUpdated === 1 ? '' : 's'}` : ''}. Nothing was approved or published.`
    )
  })
  const [propose, proposing] = useAction(async () => {
    await call('strategy.propose', { productId: product.id })
    setStatusNote('AI prepared a strategy recommendation below for your review.')
  })
  const [selectStrategy, selecting] = useAction(
    async (args: { primaryId: StrategyId; secondaryId?: StrategyId | null; rationale?: string; customNotes?: string }) => {
      await call('strategy.select', { productId: product.id, ...args })
      setStatusNote(`Active strategy set to "${strategyById(args.primaryId)?.name ?? args.primaryId}".`)
    }
  )
  const [applyDefaults, applying] = useAction(async () => {
    const res = await call('strategy.apply', { productId: product.id, applyToChannels: true })
    setStatusNote(
      `Applied focus limit (${res.channelLimit} channels)${res.software ? ', enabled Launch Venues' : ''}${res.channelsUpdated > 0 ? `, and updated draft-only mix rhythm on ${res.channelsUpdated} channel${res.channelsUpdated === 1 ? '' : 's'}` : ''}.`
    )
  })
  const [dismiss, dismissing] = useAction(async () => {
    await call('strategy.dismiss', { productId: product.id })
    setStatusNote(null)
  })
  const [clear, clearing] = useAction(async () => {
    await call('strategy.clear', { productId: product.id })
    setStatusNote('Active strategy cleared. Existing channel settings were kept.')
  })

  if (!view) return query.error ? <ErrorNote error={query.error} /> : null

  const active = strategyById(view.activeId)
  const secondary = strategyById(view.secondaryId)
  const proposedPrimary = view.proposed ? strategyById(view.proposed.primaryId) : null
  const proposedSecondary = view.proposed ? strategyById(view.proposed.secondaryId) : null
  const busy = autoSelecting.busy || proposing.busy || selecting.busy || applying.busy || dismissing.busy || clearing.busy
  const error = query.error ?? autoSelecting.error ?? proposing.error ?? selecting.error ?? applying.error ?? dismissing.error ?? clearing.error

  const visibleFamilies = familyFilter === 'all' ? STRATEGY_FAMILIES : [familyFilter]
  const notesChanged = active !== null && (notes.trim() !== view.customNotes.trim() || (secondaryDraft || null) !== view.secondaryId)

  return (
    <div className="stack" style={{ gap: 'var(--space-3)' }} data-testid="strategy-tab">
      <Card
        title="Promotion strategy"
        actions={
          <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              onClick={() => void propose()}
              disabled={busy || !view.passportApproved}
              data-testid="strategy-propose"
            >
              {proposing.busy ? 'Evaluating…' : 'Propose for review'}
            </Button>
            <Button
              variant={view.passportApproved ? 'primary' : 'secondary'}
              onClick={() => void autoSelect()}
              disabled={busy || !view.passportApproved}
              data-testid="strategy-auto-select"
            >
              {autoSelecting.busy ? 'Selecting with AI…' : active ? 'Re-select automatically' : 'Auto-select with AI'}
            </Button>
          </div>
        }
      >
        <Hint>
          Pick one primary growth strategy (plus an optional secondary) instead of spreading across every channel. The active strategy guides AI post drafts, channel suggestions, channel plans, and your Weekly Review — and can set your channel focus limit and draft-only content-mix rhythm in one click.
          {!view.passportApproved && ' Approve the product passport first so the AI can choose a strategy automatically, or pick one from the catalog below.'}
        </Hint>

        {statusNote && (
          <div className="note good" data-testid="strategy-status-note">
            {statusNote}
          </div>
        )}
        <ErrorNote error={error} />

        {view.proposed && proposedPrimary && (
          <div
            className="stack"
            style={{
              gap: 'var(--space-2)',
              padding: 'var(--space-3)',
              background: 'var(--surface-2)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--line)'
            }}
            data-testid="strategy-proposal"
          >
            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
              <Badge tone="warn">AI recommendation</Badge>
              <strong>{proposedPrimary.name}</strong>
              {proposedSecondary && <span className="muted small">+ secondary: {proposedSecondary.name}</span>}
              <span className="muted small">{formatTime(view.proposed.proposedAt)}</span>
            </div>
            <p style={{ margin: 0 }}>{view.proposed.rationale}</p>
            {view.proposed.alternatives.length > 0 && (
              <div className="stack" style={{ gap: 'var(--space-1)' }}>
                <span className="muted small">Runner-up alternatives:</span>
                {view.proposed.alternatives.map((alt) => {
                  const s = strategyById(alt.id)
                  return (
                    <div key={alt.id} className="small">
                      <strong>{s?.name ?? alt.id}:</strong> <span className="muted">{alt.reason}</span>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="row" style={{ gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                onClick={() =>
                  void selectStrategy({
                    primaryId: proposedPrimary.id,
                    secondaryId: view.proposed?.secondaryId ?? null,
                    rationale: view.proposed?.rationale ?? ''
                  })
                }
                disabled={busy}
                data-testid="strategy-accept-proposal"
              >
                Use this strategy
              </Button>
              <Button variant="quiet" onClick={() => void dismiss()} disabled={busy} data-testid="strategy-dismiss-proposal">
                Dismiss proposal
              </Button>
            </div>
          </div>
        )}

        {active ? (
          <div
            className="stack"
            style={{
              gap: 'var(--space-2)',
              padding: 'var(--space-3)',
              background: 'var(--surface-2)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--line)'
            }}
            data-testid="strategy-active"
          >
            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center' }}>
                <Badge tone="good">Active</Badge>
                <strong>{active.name}</strong>
                <Badge tone={DEMAND_TONE[active.demandType]}>{DEMAND_LABEL[active.demandType]}</Badge>
                <Badge>{active.timeToSignal}</Badge>
                {active.executionMode === 'advisory' && <Badge tone="warn">External advisory</Badge>}
                {secondary && <Badge>Secondary: {secondary.name}</Badge>}
              </div>
              <span className="muted small">
                {view.chosenBy === 'ai' ? 'Auto-selected by AI' : 'Chosen by you'}
                {view.chosenAt ? ` · ${formatTime(view.chosenAt)}` : ''}
              </span>
            </div>

            {view.rationale && (
              <p className="small" style={{ margin: 0 }} data-testid="strategy-rationale">
                <strong>Why this fits:</strong> {view.rationale}
              </p>
            )}

            <StrategyDetails strategy={active} />

            <div className="form-row" style={{ marginTop: 'var(--space-1)' }}>
              <Field label="Optional secondary strategy" hint="Bullseye rule: 1 primary + at most 1 complementary strategy.">
                <select
                  className="input"
                  value={secondaryDraft}
                  onChange={(e) => setSecondaryDraft(e.target.value)}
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

            <Field
              label="Your strategic notes (optional)"
              hint="Passed alongside the active strategy to AI drafts (for example: seasonal focus, key themes, or tone preferences)."
            >
              <textarea
                className="input short"
                value={notes}
                maxLength={MAX_STRATEGY_NOTES}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Focus on gift seasons 6 weeks ahead; avoid hard sales pitches in Reddit replies."
                disabled={busy}
                data-testid="strategy-custom-notes"
              />
            </Field>

            <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {notesChanged && (
                <Button
                  variant="secondary"
                  onClick={() =>
                    void selectStrategy({
                      primaryId: active.id,
                      secondaryId: (secondaryDraft || null) as StrategyId | null,
                      rationale: view.rationale,
                      customNotes: notes
                    })
                  }
                  disabled={busy}
                  data-testid="strategy-save-notes"
                >
                  Save notes & secondary
                </Button>
              )}
              <Button variant="secondary" onClick={() => void applyDefaults()} disabled={busy} data-testid="strategy-apply">
                {applying.busy ? 'Applying…' : `Apply rhythm & focus (${active.recommendedChannelLimit} channels)`}
              </Button>
              <ConfirmAction
                label="Clear strategy"
                question="Clears the active promotion strategy for this product. Your channels and drafts stay unchanged."
                confirmLabel="Clear strategy"
                onConfirm={() => void clear()}
                testId="strategy-clear"
                confirmTestId="strategy-clear-confirm"
              />
            </div>
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }} data-testid="strategy-empty">
            No promotion strategy selected yet. Press <strong>Auto-select with AI</strong> to let the app choose and apply the best fit from your passport, or pick one below.
          </p>
        )}
      </Card>

      <Card title="Strategy catalog (10 strategies in 4 families)">
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--space-2)', alignItems: 'center', justifyContent: 'space-between' }}>
          <SegmentedControl<'all' | StrategyFamily>
            label="Strategy family filter"
            name="strategy-family"
            testIdPrefix="strategy-family-"
            value={familyFilter}
            onChange={setFamilyFilter}
            options={[
              { value: 'all', label: 'All (10)' },
              { value: 'trust', label: 'Trust' },
              { value: 'pull', label: 'Search & Visual' },
              { value: 'loops', label: 'Loops & Video' },
              { value: 'external', label: 'External' }
            ]}
          />
        </div>

        <div className="stack" style={{ gap: 'var(--space-3)' }} data-testid="strategy-catalog">
          {visibleFamilies.map((family) => {
            const items = PROMOTION_STRATEGIES.filter((s) => s.family === family)
            return (
              <div key={family} className="stack" style={{ gap: 'var(--space-2)' }}>
                <div>
                  <strong>{STRATEGY_FAMILY_LABEL[family].title}</strong>
                  <div className="muted small">{STRATEGY_FAMILY_LABEL[family].subtitle}</div>
                </div>
                <div className="stack" style={{ gap: 'var(--space-2)' }}>
                  {items.map((item) => {
                    const isActive = view.activeId === item.id
                    return (
                      <div
                        key={item.id}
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
                              <Badge tone={DEMAND_TONE[item.demandType]}>{DEMAND_LABEL[item.demandType]}</Badge>
                              <Badge>{item.timeToSignal}</Badge>
                              {item.executionMode === 'advisory' && <Badge tone="warn">External advisory</Badge>}
                            </div>
                            <span className="muted small">{item.tagline}</span>
                          </div>
                          {!isActive && (
                            <Button
                              variant="secondary"
                              onClick={() => void selectStrategy({ primaryId: item.id, secondaryId: view.secondaryId === item.id ? null : view.secondaryId, rationale: '' })}
                              disabled={busy}
                              data-testid={`strategy-choose-${item.id}`}
                            >
                              Choose
                            </Button>
                          )}
                        </div>
                        <More label="Anatomy, channels & signals">
                          <StrategyDetails strategy={item} />
                        </More>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      </Card>
    </div>
  )
}
