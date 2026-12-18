import type {
  AssumptionState,
  CorrectableField,
  EvidenceOrigin,
  LabelReview,
  PaymentState,
  Stance,
  StoryLabel,
  StoryScenario
} from '../../../../shared/research'
import { getLocaleTag } from '../../i18n'
import { formatTime, type Tone } from '../../ui'

export const ASSUMPTION_STATE_LABELS: Record<AssumptionState, string> = {
  no_data: 'No data',
  supported: 'Supported',
  contested: 'Contested',
  mixed: 'Mixed'
}

export const ASSUMPTION_STATE_TONE: Record<AssumptionState, Tone> = {
  no_data: 'neutral',
  supported: 'good',
  contested: 'bad',
  mixed: 'warn'
}

export const LABEL_NAMES: Record<StoryLabel, string> = {
  situation: 'Situation',
  difficulty: 'Difficulty',
  action: 'Action',
  outcome: 'Outcome',
  spending: 'Spending',
  payment: 'Payment status',
  price: 'Stated price',
  scenario: 'Scenario',
  theme: 'Theme'
}

export const FIELD_LABELS: Record<CorrectableField, string> = {
  summary: 'Summary',
  relevance: 'Why included',
  region: 'Region',
  situation: 'Situation',
  difficulty: 'Difficulty',
  action: 'Action',
  outcome: 'Outcome',
  spending: 'Spending',
  quote: 'Key quote'
}

export const PAYMENT_LABELS: Record<PaymentState, string> = {
  paid: 'Completed payment',
  willing: 'Willing to pay',
  free: 'Free solution',
  no_data: 'No payment data'
}

export const PAYMENT_TONE: Record<PaymentState, Tone> = {
  paid: 'good',
  willing: 'info',
  free: 'neutral',
  no_data: 'warn'
}

export const SCENARIO_LABELS: Record<StoryScenario, string> = {
  purchase: 'Described purchases',
  alternative: 'Alternative scenarios',
  search: 'Searches without confirmed deal',
  other: 'Other or unknown'
}

export const STANCE_LABELS: Record<Stance, string> = {
  for: 'For',
  against: 'Against',
  unclear: 'Unclear'
}

export const REVIEW_LABELS: Record<LabelReview, string> = {
  unconfirmed: 'AI · not confirmed',
  confirmed: 'Confirmed by you',
  corrected: 'Corrected by you'
}

export const ORIGIN_LABELS: Record<EvidenceOrigin, string> = {
  web_search: 'Web search',
  community: 'Chosen community',
  reply: 'Reply to your question',
  owner_link: 'Link you added'
}

export function publicationDate(value: string): string {
  return value.length === 10
    ? new Date(value).toLocaleDateString(getLocaleTag(), { dateStyle: 'medium', timeZone: 'UTC' })
    : formatTime(value)
}

export function formatRegionLabel(region: string, geography?: string): string {
  if (region.trim()) return region
  return geography?.trim()
    ? `Region unknown — not counted as ${geography.trim()}`
    : 'Region unknown'
}
