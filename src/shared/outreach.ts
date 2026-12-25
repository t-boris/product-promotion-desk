// Work with companies (B2B outreach, REQ-024..REQ-037): one campaign of one product, from a question about a buyer to a repeat order.
// Types and the limits both sides share. What is computed from them is in outreach-metrics.ts and outreach-letters.ts.
import type { Brand, MailboxView } from './outreach-brand'
import type { DecisionKind, Kept, OutreachDecision, Stance } from './outreach-records'
import type { Id, IsoTime } from './types'

export * from './outreach-brand'
export * from './outreach-records'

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
