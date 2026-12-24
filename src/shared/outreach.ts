// Work with companies (B2B outreach, REQ-024..REQ-037): one campaign of one product, from a question about a buyer to a repeat order.
// Types and the limits both sides share. What is computed from them is in outreach-metrics.ts and outreach-letters.ts.
import type { Id, IsoTime } from './types'

export const OUTREACH_TABS = ['market', 'offer', 'companies', 'letters', 'replies', 'result'] as const
export type OutreachTab = (typeof OUTREACH_TABS)[number]

/** How long the data of single companies is kept after a campaign is closed (DEC-102, DEC-104). */
export const KEEP_DAYS = 90
export const OUTREACH_LIMITS = { text: 4000, line: 300, queries: 12, findings: 200, companies: 200, letter: 12_000 } as const

export interface CampaignRef {
  productId: Id
  campaignId: Id
}

export type CampaignState = 'active' | 'paused' | 'closed' | 'cleaned'

export interface CampaignBrief {
  title: string
  question: string
  decision: string
  geography: string
  researchLanguage: string
  letterLanguage: string
  companyType: string
  buyerRole: string
  trigger: string
}
export const EMPTY_BRIEF: CampaignBrief = { title: '', question: '', decision: '', geography: '', researchLanguage: '', letterLanguage: '', companyType: '', buyerRole: '', trigger: '' }

/** The conclusion of a study a campaign was made from, as it was then (REQ-024). */
export interface ResearchBasis {
  studyId: Id
  version: number
  question: string
  assumptions: string[]
  conclusion: string
  takenAt: IsoTime
  /** When a newer version took its place: letters sent and conclusions made before that day rest on this one. */
  replacedAt?: IsoTime
}

/** The observable action of a buyer that decides whether to continue (REQ-026). */
export const CRITERION_EVENTS = ['task_and_meeting', 'task', 'reply', 'shown', 'paid', 'repeat'] as const
export type CriterionEvent = (typeof CRITERION_EVENTS)[number]
export interface Criterion {
  event: CriterionEvent
  /** How many companies must do it. */
  threshold: number
  windowDays: number
  /** What is done on success, on a weak result, and when the data does not suffice. */
  success?: string
  weak: string
  insufficient: string
  setAt: IsoTime
  /** A letter had gone out before it was set: its assessment is retrospective. Worked out from the letters that are linked now. */
  afterSending: boolean
}

// ───────────────────────────── records of a campaign ─────────────────────────────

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

// ───────────────────────────── companies ─────────────────────────────

export type Group = 'proposed' | 'first' | 'reserve' | 'later' | 'excluded'
export interface Contact {
  id: Id
  name: string
  role: string
  email: string
  kind: 'personal' | 'shared'
  source: string
  /** When the owner checked the address against its source; empty means not checked. */
  confirmedAt: IsoTime | null
}
export interface Company {
  id: Id
  createdAt: IsoTime
  name: string
  domain: string
  otherDomains: string[]
  segment: string
  /** The public case or service that gives a reason to write, with its address. */
  signal: string
  signalUrl: string
  feature: string
  why: string
  unknown: string
  risk: string
  /** What the company asks for before AI is used, or any other condition a letter must respect. */
  conditions: string
  /** Whom the company works for in the public case, and what for: never the recipient nor the payer. */
  client?: string
  project?: string
  /** Why the owner writes again to a company another campaign of the product wrote to. */
  again?: string
  sources: string[]
  group: Group
  excludeReason: string
  contacts: Contact[]
  contactId: Id | null
  history: { at: IsoTime; what: string; detail: string }[]
}
export type CompanyInput = Pick<Company, 'name' | 'domain' | 'segment' | 'signal' | 'signalUrl' | 'feature' | 'why' | 'unknown' | 'risk' | 'conditions' | 'client' | 'project'> & { otherDomains?: string[] }

// ───────────────────────────── the brand and the working mailbox of a product ─────────────────────────────

export type MaterialKind = 'working' | 'simulation' | 'local'
export interface Material {
  name: string
  kind: MaterialKind
  url: string
  note: string
}
export type DomainState = 'proposed' | 'free' | 'bought' | 'connected' | 'rejected'
export interface DomainOption {
  domain: string
  state: DomainState
  risk: string
  source: string
  firstYear: string
  renewal: string
  checkedAt: string
}
export interface SiteCheck {
  url: string
  at: IsoTime
  finalUrl: string
  status: number | null
  https: boolean
  result: 'ok' | 'placeholder' | 'different' | 'unavailable'
  title: string
  /** The addresses the page gives for an answer. */
  addresses: string[]
  /** Where the forms of the page send what is typed. Who reads it there cannot be seen from outside. */
  forms?: string[]
}
/** What a page about the offer must tell (REQ-028). */
export const BRIEF_FIELDS = ['audience', 'firstScreen', 'example', 'trial', 'limits', 'contact'] as const
export type SiteBrief = Record<(typeof BRIEF_FIELDS)[number], string>
export const EMPTY_SITE_BRIEF: SiteBrief = { audience: '', firstScreen: '', example: '', trial: '', limits: '', contact: '' }
/** The brief as the campaign and its offer already say it. Only the owner's own terms: nothing is made up for a field nobody filled. */
export function siteBriefFrom(campaign: Pick<CampaignBrief, 'companyType' | 'buyerRole' | 'geography'>, offer: OfferTerms | null, brand: Pick<Brand, 'sender' | 'materials'>): SiteBrief {
  const shown = brand.materials.find((m) => m.kind !== 'local' && m.url)
  return {
    audience: [campaign.companyType, campaign.buyerRole, campaign.geography].filter(Boolean).join(', '), firstScreen: offer?.promise ?? '', example: shown ? `${shown.name}: ${shown.url}` : '',
    trial: offer?.test ?? '', limits: offer?.excludes ?? '', contact: brand.sender
  }
}

export type DnsFact = 'found' | 'absent' | 'unknown'
export interface Brand {
  publicName: string
  founder: string
  description: string
  /** Grows with every change of the description. */
  descriptionVersion: number
  language: string
  signature: string
  sender: string
  postal: string
  optOut: string
  site: string
  siteText: string
  siteBrief: string
  brief: SiteBrief
  materials: Material[]
  domains: DomainOption[]
  checks: SiteCheck[]
  dns: { at: IsoTime; domain: string; mx: DnsFact; spf: DnsFact; dkim: DnsFact; dmarc: DnsFact } | null
  /** The owner tested that an answer arrives: when, in the owner's words. */
  replyTested: string
  /** Postal addresses and signatures used before: a letter that still has one is out of date. */
  earlier: string[]
}
export const EMPTY_BRAND: Brand = {
  publicName: '', founder: '', description: '', descriptionVersion: 0, language: '', signature: '', sender: '', postal: '', optOut: 'If you would prefer not to hear from me again, please reply and let me know.', site: '', siteText: '', siteBrief: '', brief: EMPTY_SITE_BRIEF,
  materials: [], domains: [], checks: [], dns: null, replyTested: '', earlier: []
}
export type BrandInput = Partial<Pick<Brand, 'publicName' | 'founder' | 'description' | 'signature' | 'sender' | 'postal' | 'optOut' | 'site' | 'siteText' | 'siteBrief' | 'brief' | 'language' | 'materials' | 'domains' | 'replyTested'>>

export type MailboxState = 'none' | 'wrong' | 'connected' | 'lost' | 'off'
export interface MailboxView {
  state: MailboxState
  expected: string
  /** The address the provider let in. */
  connected: string
  alias: string
  drafts: boolean
  /** Places of the mailbox a check cannot read, in words. */
  missing: string[]
  error: string | null
  since: IsoTime | null
  /** The cloud copy is on: correspondence leaves this computer with it. */
  cloudOn: boolean
}

// ───────────────────────────── letters ─────────────────────────────

export interface LetterFact {
  text: string
  source: string
  confirmed: boolean
  /** The owner confirmed it; otherwise the source was named by the AI and only its numbers and names were compared. */
  by?: 'owner'
}
export interface LetterVersion {
  n: number
  subject: string
  body: string
  origin: 'ai' | 'owner' | 'tone' | 'restored' | 'gmail'
  offerVersion: number | null
  at: IsoTime
  approvedAt: IsoTime | null
}
export type DraftState = 'saved' | 'unknown' | 'failed' | 'conflict' | 'missing' | 'sent'
export interface Draft {
  state: DraftState
  /** The version Gmail was last seen to hold. */
  version: number
  at: IsoTime
  detail: string
}
export interface LetterProblem {
  code: 'no_postal' | 'postal_missing' | 'opt_out_missing' | 'outdated' | 'variable' | 'term' | 'price' | 'link' | 'demo' | 'company' | 'fact' | 'name' | 'contact' | 'no_contact' | 'subject' | 'secret'
  /** The place in the letter, exactly as it stands there; empty when something is missing. */
  text: string
}
export interface Letter {
  id: Id
  companyId: Id
  contactId: Id
  kind: 'first' | 'reply'
  versions: LetterVersion[]
  facts: LetterFact[]
  /** For the owner only; never part of the letter. */
  reasons: { useful: string; now: string; never: string; ask: string }
  draft: Draft | null
  problems: LetterProblem[]
}

/** What saving a letter as a draft would do, and why it is left out. */
export interface DraftPlanRow {
  letterId: Id
  company: string
  to: string
  action: 'new' | 'update' | 'same' | 'skip'
  reason: string
  problems: LetterProblem[]
}

// ───────────────────────────── mail ─────────────────────────────

export interface Send {
  id: Id
  companyId: Id
  contactId: Id | null
  /** `provider`: read in the mailbox; `owner`: the owner says so, with grounds, and it is counted apart. */
  confirmedBy: 'provider' | 'owner'
  mailbox: string
  from: string
  to: string
  sentAt: IsoTime
  subject: string
  messageId: string | null
  threadId: string | null
  gmailId: string | null
  offerVersion: number | null
  /** The letter differs from the version prepared here, or matches it, or there was none. */
  text: 'same' | 'changed' | 'none'
  /** The version prepared here that was sent as it stood. */
  letterVersion?: number | null
  basis: string
}

export type MailKind = 'human' | 'auto' | 'away' | 'delayed' | 'bounced' | 'unknown'
export const HUMAN_LABELS = ['interest', 'example', 'task', 'question', 'redirect', 'refusal', 'stop', 'unclear'] as const
export type HumanLabel = (typeof HUMAN_LABELS)[number]
export type LinkBasis = 'reply_to' | 'thread' | 'report' | 'colleague' | 'address' | 'domain' | 'conflict' | 'owner'
export interface MailEvent {
  id: Id
  /** `reminder` is the program's own line for the owner: days of silence passed. */
  source: 'mail' | 'reminder'
  companyId: Id | null
  sendId: Id | null
  link: 'linked' | 'review' | 'dismissed'
  basis: LinkBasis | null
  kind: MailKind
  labels: HumanLabel[]
  /** The rules that gave the labels, in words; empty after the owner set them. */
  rules: string[]
  confirmedAt: IsoTime | null
  from: string
  subject: string
  receivedAt: IsoTime
  threadId: string | null
  gmailId: string | null
  returnAt: string | null
  seenAt: IsoTime | null
  /** The request to stop named the whole company, not only its author. */
  wholeCompany?: boolean
  corrections: { at: IsoTime; from: string; reason?: string }[]
}

export interface Watch {
  enabled: boolean
  /** The owner kept a check outside the application running as well. */
  external: boolean
  intervalHours: number
  timezone: string
  /** Everything up to here was read completely. */
  checkedTo: IsoTime | null
  checkedFrom: IsoTime | null
  lastAttemptAt: IsoTime | null
  lastSuccessAt: IsoTime | null
  nextAt: IsoTime | null
  error: string | null
  failures: number
  remind: boolean
  remindDays: number
  daysOff: string[]
}

export interface SentCandidate {
  key: string
  to: string
  toName: string
  subject: string
  sentAt: IsoTime
  hasMessageId: boolean
  hasThread: boolean
  companyId: Id | null
  state: 'match' | 'other_recipient' | 'new' | 'linked' | 'several'
  offerVersion: number | null
  text: Send['text']
}
export interface ImportSearch {
  from: string
  to: string
  domains: string[]
  words: string
}
export interface ImportChoice {
  key: string
  companyId: Id | null
  companyName: string
  group: 'first' | 'reserve'
  offerVersion: number | null
}

export interface NoContact {
  id: Id
  /** One address, or "@domain" when the person asked for the whole company. */
  address: string
  createdAt: IsoTime
}

// ───────────────────────────── the result ─────────────────────────────

export interface CriterionResult {
  state: 'not_started' | 'open' | 'met' | 'not_met' | 'insufficient'
  startsAt: IsoTime | null
  endsAt: IsoTime | null
  companies: Id[]
}
export interface FunnelRow {
  stage: 'sent' | 'replied' | 'task' | 'shown' | 'paid' | 'repeat'
  companies: Id[]
  records: number
}
export interface Numbers {
  companies: number
  letters: number
  ownerSaid: number
  repliedOf: { replied: Id[]; sent: Id[] }
  humanMessages: number
  autoReplies: number
  delayed: number
  bounced: number
  tasks: number
  shown: number
  payments: number
  orders: number
  funnel: FunnelRow[]
  repeat30: { eligible: Id[]; repeated: Id[]; waiting: Id[] }
}
export type AnswerKey = 'none' | 'early' | 'interest' | 'met' | 'shown' | 'not_met' | 'insufficient'
export type NextStep = 'link_sent' | 'connect' | 'check_mail' | 'find_companies' | 'write' | 'approve' | 'wait' | 'ask_rule' | 'agree_example' | 'talk' | 'open_trial' | 'confirm_shown' | 'next_task' | 'review_reply' | 'check_address' | 'check_reading' | 'decide'

export interface ResultSnapshot {
  answer: AnswerKey
  next: NextStep
  criterion: Criterion | null
  criterionResult: CriterionResult
  numbers: Numbers
  checkedFrom: IsoTime | null
  checkedTo: IsoTime | null
  missing: string[]
  segment: string
  offerVersions: number[]
  groups: { first: number; reserve: number; excluded: number }
  observations: { text: string; url: string; stance: Stance }[]
  /** Which versions of the letters were sent as they stood here, and how many went out in other words or without a version. */
  letters?: { versions: number[]; changed: number; none: number }
  study?: { version: number; takenAt: IsoTime } | null
  fingerprint: string
  decision: OutreachDecision | null
}

/** What is left of a cleaned campaign: figures of the whole campaign, nothing of one company. */
export interface Aggregate {
  companies: number
  letters: number
  replied: number
  humanMessages: number
  autoReplies: number
  bounced: number
  tasks: number
  shown: number
  paidCompanies: number
  orders: number
  repeated: number
  criterion: CriterionResult['state']
  decision: DecisionKind | null
}

export interface Cleanup {
  dueAt: IsoTime
  /** The rows of the work here, the copies in the cloud, the copies set aside on this computer. */
  local: boolean
  cloud: 'done' | 'waiting' | 'signed_out' | 'none'
  aside: boolean
  computers: { id: string; name: string }[]
  finishedAt: IsoTime | null
  error: string | null
}

export interface Job {
  kind: 'market' | 'companies' | 'options' | 'plan' | 'letters' | 'tone' | 'drafts' | 'check' | 'site'
  done: number
  total: number
  /** What is under way, in words of the program. */
  now: string
}

export interface Campaign extends CampaignBrief {
  id: Id
  productId: Id
  state: CampaignState
  createdAt: IsoTime
  closedAt: IsoTime | null
  cleanupAt: IsoTime | null
  research: ResearchBasis | null
  /** The versions of the study the campaign rested on before, the oldest first. */
  researchHistory?: ResearchBasis[]
  criterion: Criterion | null
  watch: Watch
  aggregate: Aggregate | null
}

/** What another campaign of the same product already had with this company. */
export interface Earlier {
  companyId: Id
  campaign: string
  sentAt: IsoTime
  refused: boolean
}

export interface CampaignView {
  campaign: Campaign
  /** The study changed since its conclusion was taken: what it says now. Null when it did not, or the owner kept the old version. */
  researchNow: ResearchBasis | null
  companies: Company[]
  letters: Letter[]
  sends: Send[]
  events: MailEvent[]
  queries: Kept<'query'>[]
  findings: Kept<'finding'>[]
  options: Kept<'option'>[]
  offers: Kept<'offer'>[]
  trials: Kept<'trial'>[]
  steps: Kept<'step'>[]
  orders: Kept<'order'>[]
  payments: Kept<'payment'>[]
  costs: Kept<'cost'>[]
  snapshots: Kept<'snapshot'>[]
  brand: Brand
  mailbox: MailboxView
  noContact: NoContact[]
  earlier: Earlier[]
  /** Why no first letter can be prepared for a company now. */
  notNow: { companyId: Id; reason: string }[]
  numbers: Numbers
  criterionResult: CriterionResult
  answer: AnswerKey
  next: NextStep
  /** The newest snapshot no longer matches what is known. */
  stale: boolean
  job: Job | null
  /** Why the last piece of work ended without a result; null after a good one. */
  jobError: string | null
  cleanup: Cleanup | null
  now: IsoTime
}

export interface CampaignRow {
  id: Id
  title: string
  question: string
  state: CampaignState
  companies: number
  replied: number
  next: NextStep
  nextCheckAt: IsoTime | null
  windowEndsAt: IsoTime | null
  cleanupAt: IsoTime | null
  cleanup: Cleanup | null
}
export interface OutreachHome {
  campaigns: CampaignRow[]
  mailbox: MailboxView
}

export interface InboxEvent {
  id: Id
  campaignId: Id
  campaign: string
  company: string | null
  /** The account the message is in, for its address in Gmail. */
  mailbox: string
  event: MailEvent
}
