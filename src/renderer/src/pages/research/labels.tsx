import { Fragment } from 'react'
import type {
  AssumptionState,
  CorrectableField,
  EvidenceOrigin,
  LabelReview,
  SearchStatus,
  PaymentState,
  ResearchCount,
  ResearchTheme,
  Stance,
  StoryLabel,
  StoryScenario
} from '../../../../shared/research'
import { getLocaleTag, useT } from '../../i18n'
import { Badge, formatTime, type Tone } from '../../ui'
import { AddressLink } from '../AddressLink'

export const ASSUMPTION_STATE_LABELS: Record<AssumptionState, string> = {
  no_data: 'No data',
  insufficient: 'Not enough data',
  supported: 'Supported',
  contested: 'Contested',
  mixed: 'Mixed'
}

export const ASSUMPTION_STATE_TONE: Record<AssumptionState, Tone> = {
  no_data: 'neutral',
  insufficient: 'neutral',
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

/** The owner's own word on a label. An AI label the owner has not touched carries no mark: it is used as given. */
export function ReviewBadge({ review }: { review: LabelReview }) {
  return review === 'unconfirmed' ? null : <Badge tone="good">{REVIEW_LABELS[review]}</Badge>
}

export const REVIEW_LABELS: Record<LabelReview, string> = {
  unconfirmed: 'AI label',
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

export const STATUS_LABELS: Record<SearchStatus | 'takeover', string> = {
  pending: 'Waiting for results',
  found: 'Stories found',
  empty: 'No matching stories',
  unreachable: 'Page unreachable',
  login: 'Sign-in required',
  partial: 'Incomplete read',
  failed: 'Search failed',
  removed: 'Original deleted · no longer verifiable',
  interrupted: 'Search interrupted',
  takeover: 'Account in your hands'
}

/** Summaries the application writes itself when it has no AI paraphrase: they are the application's words, so they follow its language. */
const FALLBACK_TEXT = new Set(['Reply in linked research thread.', 'Manually attached verifiable link.'])
const FALLBACK_REPLY = /^Buyer reply in .+ \((?:1 message in thread|\d+ messages in one story)\)\.$/

export function evidenceDisplayText(text: string, t: (value: string) => string): string {
  return FALLBACK_TEXT.has(text) || FALLBACK_REPLY.test(text) ? t(text) : text
}

/**
 * The counts on the "for" side of a theme, each with its name. A topic shows a purchase or a payment apart from a stated willingness to pay:
 * a purchase is the stronger evidence of demand. A conclusion saved before the two were counted apart shows its one combined count.
 */
export function themeForCounts(theme: ResearchTheme): { label: string; count: ResearchCount; key: string }[] {
  if (theme.kind === 'assumption') return [{ label: 'Supporting stories', count: theme.support, key: 'support' }]
  if (!theme.paid || !theme.willing) return [{ label: 'Paid or willing stories', count: theme.support, key: 'support' }]
  return [
    { label: 'Bought or paid', count: theme.paid, key: 'paid' },
    { label: 'Willing to pay, no payment', count: theme.willing, key: 'willing' }
  ]
}

/**
 * Why a study starts no new work, or null while it can. Every action that reads a source or starts the AI is disabled by this one
 * sentence and shows it beside the button, so the reason cannot drift from the condition.
 */
export function studyStoppedReason(study: { paused: boolean; stage: string }): string | null {
  if (study.stage === 'ended') return 'Study ended: no new searches, reply reads or AI work will start. To continue, set an earlier stage in Edit study.'
  if (study.paused) return 'Study paused: no new searches, reply reads or AI work will start. Press Resume to continue.'
  return null
}

export function EvidenceSummary({ text }: { text: string }) {
  const t = useT()
  return <span translate="no">{evidenceDisplayText(text, t)}</span>
}

export function ResearchAddressLink({ url, showAddress = false, testId }: { url: string; showAddress?: boolean; testId?: string }) {
  if (url === '[link removed for privacy]') return <span>Source address removed for privacy.</span>
  if (!/^https?:\/\//i.test(url)) return <span>Source address unavailable.</span>
  return <AddressLink url={url} testId={testId}>{showAddress ? url : 'Open the original'}</AddressLink>
}

export function RegionLabel({ region, geography }: { region: string; geography?: string }) {
  return region.trim() ? <span translate="no">{region}</span>
    : <><span>Region unknown</span>{geography?.trim() && <> — <span>not counted as</span> <span translate="no">{geography.trim()}</span></>}</>
}

export function CollectionIssue({ source, status, questionVersion }: { source: string; status: string; questionVersion: number }) {
  const sourceLabel = source === 'web' ? 'Web search' : source === 'community' ? 'Chosen community' : source === 'link' ? 'Thread link' : null
  const statusLabel = (key: string) => STATUS_LABELS[key as keyof typeof STATUS_LABELS] ?? 'Search failed'
  return <>
    <span translate={sourceLabel ? undefined : 'no'}>{sourceLabel ?? source}</span>
    {' · '}
    {status.split(': ').map((part, index) => <Fragment key={index}>{index > 0 && ' · '}<span>{statusLabel(part)}</span></Fragment>)}
    {' · '}<span>Question version</span> v{questionVersion}
  </>
}
