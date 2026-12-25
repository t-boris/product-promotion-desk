// The records a campaign of the work with companies keeps (REQ-024..REQ-037): what was searched and found, the offer and its versions, the trials,
// the steps of a client, orders, payments, costs and decisions.
import type { ResultSnapshot } from './outreach'
import type { Id, IsoTime } from './types'

export const SOURCE_TYPES = ['discussion', 'job', 'client_review', 'portfolio', 'service', 'pricing', 'study', 'other'] as const
export type SourceType = (typeof SOURCE_TYPES)[number]

export interface Query {
  direction: string
  question: string
  query: string
  sourceTypes: SourceType[]
  status: 'waiting' | 'running' | 'done' | 'failed'
  error: string | null
  checkedAt: IsoTime | null
  found: number
}

/** What a source shows happened. "Hires" is not "bought", "named a price" is not "was paid", "showed" is not "used" (REQ-025). */
export const FACTS = ['asks', 'hires', 'offers', 'priced', 'paid', 'showed', 'won', 'refused', 'reduced', 'handed_over', 'unknown'] as const
export type Fact = (typeof FACTS)[number]
export type Stance = 'for' | 'against' | 'unclear'

export interface Finding {
  url: string
  title: string
  sourceType: SourceType
  authorRole: string
  publishedAt: string
  checkedAt: IsoTime
  summary: string
  region: string
  /** The company or the case the source speaks of: two sources of one case are two pieces of evidence and one company. */
  about: string
  task: string
  difficulty: string
  before: string
  consequence: string
  payer: string
  facts: Fact[]
  /** The direction of the offer the finding speaks about, and which way. */
  direction: string
  stance: Stance
  /** Other directions the same page speaks about: one address stays one finding. */
  also?: { direction: string; stance: Stance }[]
  /** A number of the source with everything needed to read it; null when the source gives none. */
  estimate: { value: string; unit: string; basis: string; sample: string; limits: string } | null
  read: 'full' | 'partial' | 'unavailable'
  excluded: string | null
  corrected: boolean
  by: 'ai' | 'owner'
}

export const OPTION_FIELDS = ['customer', 'trigger', 'frequency', 'alternative', 'costs', 'handover', 'access', 'manualTime', 'risk', 'repeat'] as const
export type OptionField = (typeof OPTION_FIELDS)[number]
export interface OfferOption {
  name: string
  /** An empty value is unknown; `gaps` says why. */
  values: Record<OptionField, string>
  gaps: string
  arguments: string
  against: string
  returnWhen: string
  chosen: boolean
  reason: string
}

export interface OfferTerms {
  promise: string
  includes: string
  excludes: string
  test: string
  paid: string
  brand: string
  data: string
  aiRole: string
  inReturn: string
  action: string
  /** What may be said about time and price: only what is written here may stand in a letter. */
  confirmed: string
  /** Never put into a letter nor shown to the AI that writes one. */
  internal: string
}
export const EMPTY_OFFER: OfferTerms = { promise: '', includes: '', excludes: '', test: '', paid: '', brand: '', data: '', aiRole: '', inReturn: '', action: '', confirmed: '', internal: '' }
export interface Offer extends OfferTerms {
  version: number
}

export interface Trial {
  basis: string
  executor: string
  project: string
  input: string
  action: string
  expected: string
  limits: string
  meetingAt: string
  /** Every date the meeting had before, with why it moved. */
  moved: { from: string; reason: string; at: IsoTime }[]
  confirmed: boolean
  /** The day the company gave the task, and the day it named the date of the meeting. Empty in older records: the day of the record stands for them. */
  givenAt?: string
  datedAt?: string
  /** The rule, the rights or the permission are not clear: a conversation comes before the work. */
  unclear?: boolean
}

export const STEP_KINDS = ['asked_example', 'task', 'agreed', 'handed_over', 'shown', 'rule_changed', 'estimate_asked', 'cancelled', 'moved', 'refused', 'unknown'] as const
export type StepKind = (typeof STEP_KINDS)[number]
export interface Step {
  kind: StepKind
  at: string
  note: string
  source: string
}

export interface Order {
  title: string
  payer: string
  project: string
  kind: 'paid' | 'trial' | 'own_fix' | 'estimate'
  at: string
  deliveredAt: string
}
export interface Payment {
  orderId: Id
  amount: number
  currency: string
  at: string
  kind: 'payment' | 'trial_charge'
}

export type Basis = 'fact' | 'estimate' | 'unknown'
export interface Amount {
  value: number | null
  basis: Basis
}
export const TIME_PARTS = ['acquisition', 'onboarding', 'clarification', 'review', 'rework'] as const
export type TimePart = (typeof TIME_PARTS)[number]
export interface Cost {
  task: string
  currency: string
  revenue: Amount
  machine: Amount
  fixes: Amount
  minutes: Record<TimePart, Amount>
  /** What an hour of the owner's own time is worth. */
  hourRate: number | null
  /** Whether a person took part, or the task was done fully by the machine. */
  human: boolean
}

export type DecisionKind = 'continue' | 'change' | 'stop' | 'insufficient'
export interface OutreachDecision {
  kind: DecisionKind
  grounds: string
  next: string
  factor: string
  /** Whom the next test is compared with, when one thing changes. */
  group?: string
  at: IsoTime
}

/** Everything a campaign keeps as a list of plain records; `company` says whether the record belongs to one company. */
export interface RecordData {
  query: Query
  finding: Finding
  option: OfferOption
  offer: Offer
  trial: Trial
  step: Step
  order: Order
  payment: Payment
  cost: Cost
  snapshot: ResultSnapshot
}
export type RecordKind = keyof RecordData
export type Kept<K extends RecordKind> = RecordData[K] & { id: Id; companyId: Id | null; createdAt: IsoTime }
/** The records the owner writes by hand through one pair of calls. */
export const OWNER_RECORDS = ['query', 'option', 'trial', 'step', 'order', 'payment', 'cost'] as const
export type OwnerRecordKind = (typeof OWNER_RECORDS)[number]
