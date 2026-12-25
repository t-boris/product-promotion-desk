// The names of the parts of a promotion strategy, as the Strategy step shows them.

import type { DemandType, PromoMixKind, PromotionStrategy } from '../../../../shared/promotion-strategies'
import type { Tone } from '../../ui'

export const DEMAND_LABEL: Record<DemandType, string> = {
  pull: 'Pull (intent)',
  push: 'Push (discovery)',
  hybrid: 'Hybrid'
}

export const DEMAND_TONE: Record<DemandType, Tone> = {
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

export function formatPlatform(slug: string): string {
  return PLATFORM_LABELS[slug] ?? slug
}

export function formatMixSummary(strategy: PromotionStrategy): string {
  return (['product_post', 'own_update', 'showcase'] as const)
    .map((k) => `${MIX_LABELS[k]}: every ${strategy.mixPreset[k].everyDays}d`)
    .join(' · ')
}

/** The box a proposed and an active strategy stand in. */
export const STRATEGY_BOX = {
  gap: 'var(--space-2)',
  padding: 'var(--space-3)',
  background: 'var(--surface-2)',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--line)'
}
