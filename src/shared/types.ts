// Domain types shared by the core, the main process and the UI.
// Everything here is plain serializable data (it crosses IPC / HTTP boundaries).

import type { PlanStep } from './mix-plan'
import type { LocationOutcome, PlaceSource } from './post-location'
import type { CalendarKind, OwnDate } from './seasonal'
import type { FindKind } from './listening'
import type { LinkShare, Reach, WarmUp } from './account-health'
import type { PositioningAnswers, WordKind } from './positioning'
import type { ChannelTrial, TrialMetric, TrialProgress } from './channel-trial'
import type { WeekNumbers, WeekSums } from './weekly-review'
import type { PostNumbers } from './post-numbers'
import type { PostType, QuickCard } from './quick-post'
import type { MediaSuggestion } from './studio'
import type { InstagramPostForm, InstagramUserTag } from './instagram-media'
import type { PostingSlot } from './schedule'
import type { ThemeChoice } from './themes'
import type { UiLanguage } from './language'

export type { InstagramPostForm, InstagramUserTag } from './instagram-media'
export type { UiLanguage } from './language'

export type Id = string
export type IsoTime = string

// ───────────────────────────── AI engines ─────────────────────────────

export type EngineId = 'claude' | 'codex'

/** A model an AI engine offers: `id` is the name `--model` takes, `label` and `description` are the engine's own words for it. */
export interface EngineModel {
  id: string
  label: string
  description: string
}

export interface EngineStatus {
  id: EngineId
  label: string
  installed: boolean
  version: string | null
  path: string | null
  /** True when a trivial task completed successfully. */
  ready: boolean
  detail: string
  checkedAt: IsoTime
}

// ───────────────────────────── Products & passports (REQ-001) ─────────────────────────────

export type SourceKind = 'url' | 'text' | 'document' | 'image' | 'code_folder'

export interface SourceScope {
  /** Code folder: extra glob-like path prefixes to include. Empty = whole folder minus default exclusions. */
  include: string[]
  /** Code folder: extra path prefixes to exclude on top of the default exclusions. */
  exclude: string[]
}

export interface ProductSource {
  id: Id
  productId: Id
  kind: SourceKind
  /** URL, absolute path, or the text itself for kind 'text'. */
  ref: string
  label: string
  scope: SourceScope | null
  addedAt: IsoTime
}

/** One promotion goal of a product; a product may have several (REQ-006, DEC-012). */
export interface PromotionGoal {
  id: Id
  targetAction: string
  successMetrics: string[]
  notes: string
}

/** A goal as the owner edits it: no id yet while it is new. */
export type PromotionGoalInput = Omit<PromotionGoal, 'id'> & { id?: Id }

/** The text fields the AI can write or improve (assist.refine). The core holds the rules of each one. */
export type AssistField =
  | 'goal.targetAction'
  | 'goal.metrics'
  | 'goal.notes'
  | 'product.description'
  | 'channel.style'
  | 'channel.topics'
  | 'channel.queries'
  | 'picture.description'

/** What the AI helps with in a draft: the title, the text, or a whole new post (title and text). */
export type DraftHelpField = 'title' | 'text' | 'post'

/** A page the AI found on the web and built the text on: the title it has, the address (https, a public site) and the fact it took from it. */
export interface DraftSource {
  title: string
  url: string
  fact: string
}

/** What the AI wrote for a draft. Only the asked parts are set. Nothing is stored: the owner reads it and saves the draft. */
export interface DraftHelpResult {
  title?: string
  text?: string
  /** The pages the AI searched and used for the text (only when it searched), never put into the text itself. */
  sources?: DraftSource[]
  /** Asked with `propose` for a whole post: which picture or video would suit it, in the application's language. Kept by the core. */
  suggestion?: MediaSuggestion
}

/** How long the post made from material is: a few lines, an ordinary post, or an article with headings. */
export type PostLength = 'short' | 'medium' | 'long'

export const POST_LENGTHS: readonly PostLength[] = ['short', 'medium', 'long']

/** What a file of the material is, to the post: a document the AI reads, a picture or a video it may place, or something it only lists. */
export type MaterialKind = 'text' | 'picture' | 'video' | 'other'

/** One file found in the material the owner gave. */
export interface MaterialFileInfo {
  /** The absolute path: the screen sends it back to leave the file out. */
  path: string
  name: string
  /** Where it is from the folder the owner chose. */
  relative: string
  kind: MaterialKind
  size: number
}

/** What is in the material the owner gave (files and folders), before anything is written. */
export interface MaterialPreview {
  files: MaterialFileInfo[]
  /** "2 documents, 14 pictures, 1 video". */
  summary: string
  /** Left out, and why, in words the owner can read. */
  skipped: { relative: string; reason: string }[]
  /** The folder held more than was listed. */
  cut: boolean
}

/** A post the AI made from the owner's material. Nothing is stored: the owner reads it, changes it and saves the post. */
/** The quick words of "Change a part": what the owner may ask of a selected section without typing. */
export type SectionQuick = 'shorter' | 'longer' | 'simpler' | 'warmer' | 'rewrite'
export const SECTION_QUICKS: readonly SectionQuick[] = ['shorter', 'longer', 'simpler', 'warmer', 'rewrite']

/** What "Change a part" hands back: the new section to put in place of the characters `start` to `end` of the text it was asked about. Nothing is stored. */
export interface SectionEditResult {
  start: number
  end: number
  /** The new section, with the blank space of the old one around it. */
  replacement: string
  sources?: DraftSource[]
  notes: string[]
}

export interface ComposeResult {
  title: string
  /** Markdown; the pictures the AI placed are already pictures of the library (`![alt](media:ID)`). */
  text: string
  /** The pictures placed in the text, as the post carries them. */
  attachments: Attachment[]
  sources?: DraftSource[]
  /** What the owner should know about what was done, in words (a picture that could not be used, files the AI was not shown). */
  notes: string[]
}

/** One thing the owner's own text breaks: what the panel before an approval lists. */
export interface DraftFinding {
  rule: 'prohibited' | 'price' | 'discount' | 'free' | 'link' | 'unsafe_link' | 'credential'
  /** The rule, in words. */
  title: string
  /** The words of the text it is about, or what the rule is about; null when there are none to show. */
  quote: string | null
  /** Why it is a problem. */
  why: string
}

/** What a check of the owner's text found, the findings that block first. An empty list means nothing was found. */
export interface DraftCheckResult {
  findings: DraftFinding[]
}

/** One goal the AI proposes. Nothing is stored: the owner turns it into a goal by pressing "Use this" and "Add goal". */
export interface GoalIdea {
  targetAction: string
  successMetrics: string[]
  /** One plain sentence on why this goal fits the product. */
  reason: string
}

export type AnalysisStatus = 'idle' | 'running' | 'paused' | 'failed' | 'complete'

export interface Product {
  id: Id
  name: string
  websiteUrl: string | null
  /** The site's address ends every new post where a link works in the text, and on Instagram "Link in bio" does (DEC-044). On unless the owner switched it off. */
  addSiteLink: boolean
  /** The site's address in a post names the platform and the channel (utm tags), so the site's analytics can tell where a visit came from. Off unless the owner turned it on. */
  tagSiteLink: boolean
  /** The place the product's posts are published with when a channel has none of its own (DEC-002); null: the application's (Settings). */
  location: string | null
  description: string | null
  goals: PromotionGoal[]
  /** Currently approved passport version (null until the first approval). */
  activePassportVersionId: Id | null
  analysisStatus: AnalysisStatus
  createdAt: IsoTime
  updatedAt: IsoTime
}

export type PassportSection =
  | 'identity'
  | 'offer'
  | 'audience'
  | 'terms'
  | 'geo_languages'
  | 'communication'
  | 'materials'
  | 'goals'

export const PASSPORT_SECTIONS: PassportSection[] = [
  'identity',
  'offer',
  'audience',
  'terms',
  'geo_languages',
  'communication',
  'materials',
  'goals'
]

export type ClaimKind = 'fact' | 'assumption' | 'unknown' | 'contradiction'
export type ClaimStatus = 'proposed' | 'approved' | 'rejected' | 'prohibited'

export interface ClaimSourceRef {
  sourceId: Id | null
  /** Human-readable pointer (URL, file path, quote location). */
  ref: string
  verifiedAt: IsoTime
}

export interface Claim {
  id: Id
  /** Stable across passport versions: a claim copied into a new version keeps its lineage. */
  lineageId: Id
  passportVersionId: Id
  section: PassportSection
  text: string
  kind: ClaimKind
  status: ClaimStatus
  sources: ClaimSourceRef[]
  /** Latest verification date over the sources; null for assumptions/unknowns. */
  verifiedAt: IsoTime | null
  /** Capability found only in source code: availability to users is unconfirmed. */
  unconfirmedAvailability: boolean
  /** Other claims this one contradicts (never resolved silently). */
  conflictsWith: Id[]
  createdAt: IsoTime
  updatedAt: IsoTime
}

export type PassportStatus = 'draft' | 'approved' | 'superseded'

export interface PassportVersion {
  id: Id
  productId: Id
  version: number
  status: PassportStatus
  createdAt: IsoTime
  approvedAt: IsoTime | null
}

export type AnalysisStageName =
  | 'read_site'
  | 'analyze_documents'
  | 'scan_code'
  | 'synthesize'
  | 'find_contradictions'

export type AnalysisStageStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface AnalysisStage {
  productId: Id
  name: AnalysisStageName
  status: AnalysisStageStatus
  detail: string
  updatedAt: IsoTime
}

export interface PassportView {
  product: Product
  /** Draft being edited if any, otherwise the approved version. */
  version: PassportVersion | null
  claims: Claim[]
  sources: ProductSource[]
  stages: AnalysisStage[]
}

// ───────────────────────────── Accounts, channels, capabilities (REQ-002) ─────────────────────────────

export type AccountStatus = 'ready' | 'login_required' | 'captcha' | 'suspended'

/** Which browser an account works in (DEC-026): the application's own, or the owner's installed Google Chrome. */
export type BrowserChoice = 'internal' | 'chrome'

export type AccountAccess = 'browser' | 'api'

export interface Account {
  id: Id
  platform: string
  label: string
  /** Platform identity confirmed after login (e.g. Reddit username). */
  identity: string | null
  /** Persistent browser partition name holding this account's session. */
  partition: string
  status: AccountStatus
  createdAt: IsoTime
  /**
   * The product this account was first created for, as information only (DEC-015). Accounts are one library: a channel of
   * any product may use any account of its platform, and the shared-account rules (aggregate limits, one controller of
   * the session) apply whenever an account has more than one channel. Null when it was created without a product.
   */
  productId: Id | null
  /**
   * Who this login speaks as (DEC-010): a short name and the voice (how it writes, what it may talk about). Null
   * means no role: drafts use the channel's reply style. A role never presents itself as an independent user.
   */
  role: AccountRole | null
  /** The name or e-mail the account signs in with (DEC-014). Not a secret; the password is only in the vault. */
  loginName: string | null
  /** The e-mail address of this account (DEC-015): what it signs up with and where its mail arrives. Null until given. */
  email: string | null
  /** The base mailbox the address was proposed from, if any. */
  mailboxId: Id | null
  /** The profile (person) this login belongs to; null for a login that has none (DEC-019). At most one account per platform for a profile. */
  profileId: Id | null
  /** The browser this account's session lives in and every operation on it uses (DEC-026). A session made in one browser is not in the other. */
  browser: BrowserChoice
  /** How the application works with the account (DEC-055): in its browser session, or through the platform's own API with a key kept in the vault (a Telegram bot). */
  access: AccountAccess
  /** The account this one signs in through (DEC-027): a Threads account signs in through its Instagram account. Null for a login with its own credentials. */
  signsInVia: Id | null
  /** The kind of the account on its platform, as the owner said it (DEC-074): one of the platform's `kinds`. Null when not said, or when the platform has one kind. */
  kind: string | null
  /** When sign-in (or the API key) was last checked, or null if it has not been checked yet (DEC-095). */
  lastCheckedAt: IsoTime | null
  /** Plain-language summary of what the last sign-in check saw; never holds credentials (DEC-095). */
  lastCheckSignal: string | null
  /**
   * The address of the one place the account's key names, as the platform gives it (a Facebook Page token's Page, an Instagram or Threads
   * profile): the address a channel of the account takes. Null when the account's connector does not say (a browser login, a Telegram bot).
   */
  identityUrl: string | null
}

/** IMAP status of a base mailbox (REQ-013, DEC-100). */
export type MailboxImapStatus = 'unconfigured' | 'ready' | 'error'

/** A base mailbox (DEC-015, REQ-013, DEC-100): an ordinary mailbox of the owner, with optional read-only IMAP connection. */
export interface Mailbox {
  id: Id
  address: string
  kind: 'existing'
  createdAt: IsoTime
  imapHost: string | null
  imapPort: number
  imapSecure: boolean
  imapUser: string | null
  webmailUrl: string | null
  imapStatus: MailboxImapStatus
  imapError: string | null
  lastSyncedAt: IsoTime | null
  /** True when an IMAP app password is stored in the encrypted vault (the password itself is never returned). */
  hasPassword: boolean
  /** True when an optional webmail login password is stored in the encrypted vault (for assisted mailbox browser sign-in). */
  hasWebPassword: boolean
}

/** Result of assisted sign-in in a mailbox's own isolated browser session. */
export interface MailboxSignInResult {
  mailbox: Mailbox
  outcome: 'opened' | 'needs_you'
  detail: string
}

/** One header-only message synced from a mailbox via IMAP (REQ-013, DEC-100). Never stores bodies, codes or magic links. */
export interface MailMessage {
  id: Id
  mailboxId: Id
  mailboxAddress: string
  uid: number
  messageId: string | null
  fromAddress: string
  toAddress: string
  subject: string
  /** Redacted preview without links, verification codes, or tokens. */
  preview: string
  receivedAt: IsoTime
  unread: boolean
  /** Matched account whose email equals `toAddress` (or null when unattributed). */
  accountId: Id | null
  accountLabel: string | null
  platform: string | null
  /** Direct webmail link (Gmail message search or configured webmail URL), opened in the app's own browser. */
  webmailUrl: string | null
}

/** On-demand plain-text body fetched live over IMAP (never persisted to SQLite, REQ-013). */
export interface MailBodyView {
  message: MailMessage
  text: string
  codes: string[]
  links: string[]
}

/** Result of checking recent account mail for a verification code or confirmation link (REQ-013, DEC-100). */
export interface VerificationLookup {
  accountId: Id
  email: string
  checkedAt: IsoTime
  matches: {
    messageId: Id
    subject: string
    fromAddress: string
    receivedAt: IsoTime
    codes: string[]
    links: string[]
  }[]
}

/** Result of syncing one or all configured IMAP mailboxes. */
export interface MailSyncResult {
  synced: number
  added: number
  errors: { mailboxId: Id; error: string }[]
}

/**
 * Why the vault cannot encrypt, as far as a real attempt has shown: `refused` is macOS not letting the app use its keychain item (the
 * owner pressed Deny, or the keychain is locked); `no_keychain` is a system without one.
 */
export type VaultUnavailable = 'refused' | 'no_keychain'

/**
 * What the vault holds, without any secret: whether it can encrypt, and which accounts have a password saved (DEC-014). Asking never
 * touches the keychain, so `available` is true until a save, a reveal or a sign-in has found otherwise.
 */
export interface VaultStatus {
  available: boolean
  /** Why `available` is false; null while it is true. */
  unavailable: VaultUnavailable | null
  accountIds: Id[]
  /** The accounts that have an API key saved (DEC-055); the key itself is never read for this. */
  apiKeyAccountIds: Id[]
  /** When the saved key of an account ends, for the accounts whose key has an end the application knows (by the platform's word or its own count). */
  apiKeyEnds: Record<Id, IsoTime>
}

/** The result of "Sign in with saved password" (DEC-014). */
/** Who holds an account's browser, and whether the person's window for it is open. */
export interface BrowserState {
  holder: 'agent' | 'user' | 'none'
  windowOpen: boolean
  /** Whether Google Chrome is installed on this Mac: the choice of Chrome for an account needs it (DEC-026). */
  chromeFound: boolean
}

/** One request the page made that is worth knowing about: what was sent to where, and what came back. Never a query string, header or body. */
export interface PageRequestNote {
  method: string
  /** Electron's resource type: mainFrame, subFrame, xhr (fetch too), ping ... */
  kind: string
  /** Host and path only. */
  target: string
  status: number | null
  error: string | null
  /** The same request, repeated one after another. */
  count: number
}

/**
 * What an account's page shows and did, taken when the owner asks (DEC-016). Text comes from what a person can read on the page;
 * the value of a form field is never read, so a password typed there is not in it.
 */
export interface PageReport {
  takenAt: IsoTime
  /** Whose page: the owner's own window, or the page the app works in. */
  where: 'owner_window' | 'app_page'
  /** Host and path only. */
  address: string
  title: string
  /** Visible messages a site shows for a problem or a state (alerts, live regions). */
  alerts: string[]
  /** The start of the readable text of the page. */
  text: string
  requests: PageRequestNote[]
  consoleErrors: string[]
  /** PNG as a data URL; null when the page could not be captured. */
  screenshot: string | null
  /** The file the report was also saved to (screenshot and details), or null. */
  savedAs: string | null
}

export interface SignInResult {
  account: Account
  /** `signed_in`: the site confirmed the sign-in. `needs_you`: a check or a changed page needs the owner in the account browser. */
  outcome: 'signed_in' | 'needs_you'
  detail: string
}

/** Read-only check of an account's web browser session without altering API connection status. */
export interface BrowserLoginCheck {
  loggedIn: boolean
  identity: string | null
  captcha: boolean
  detail: string
}

/** What the browser agent can be asked to do on an account's own browser (DEC-017). More kinds follow: read, answer, set up a profile. */
/**
 * `signup`: create the account on the platform. `profile`: fill in the profile of an account that exists (about-text, place, website, picture).
 * `join` (DEC-029): press the Join control of one community, for one channel; the only click the mission may make.
 */
export type AgentTaskKind = 'signup' | 'profile' | 'signin' | 'join' | 'create_page' | 'fill_page'
/**
 * What a run of the browser agent is. The first four are started by the owner (`agent.start`); `post` is started only by the send flow,
 * for one approved publication, `watch` (DEC-042) only by the monitor, to look at a channel the app has no connector for, and `research` (REQ-004) only by
 * the quick-post helper, to search a platform for what its people talk about. None of the three can be started through the API. `check` (DEC-105) is the
 * account check alone, started only by "Check the account now" on a channel's page (`channels.runAccountCheck`).
 */
export type MissionKind = AgentTaskKind | 'post' | 'watch' | 'research' | 'check'
export type AgentRunStatus = 'running' | 'done' | 'needs_owner' | 'failed' | 'stopped'

/** Whether the browser agent can start on an account now, and if not, the one thing to do first, in plain words. */
export interface AgentReadiness {
  ready: boolean
  reason: string | null
}

/** What the AI asked the owner and is waiting for (a CAPTCHA, a code): shown as a pop-up on any screen. */
export interface AgentQuestion {
  text: string
  askedAt: IsoTime
}

/** A question of a run, with the account it is about, for the pop-up that appears on any screen. */
export interface AgentAsk extends AgentQuestion {
  accountId: Id
  accountLabel: string
}

/** One run of the browser agent on one account: what it is doing or why it stopped, and what it did. Kept in memory; no secret is ever in it. */
export interface AgentRun {
  accountId: Id
  kind: MissionKind
  /** The channel the run is about (a `join` run), so the channel's own card can tell its run from another on the same account. */
  channelId?: Id
  status: AgentRunStatus
  /** One sentence for the owner: what it is doing now, or why it stopped and what to do. */
  summary: string
  /** What it did, oldest first (a password is named, never shown). */
  lines: string[]
  /** Plain values the AI chose itself on the site (names, a birth date): the owner may need them later. */
  typed: { label: string; value: string }[]
  /** Set while the AI waits for the owner's answer; the pop-up shows it. */
  question: AgentQuestion | null
  /** Rules the AI kept from the owner's answers during this run (it called remember_lesson); the owner may undo each. */
  learned: { id: Id; rule: string }[]
  startedAt: IsoTime
  finishedAt: IsoTime | null
}

/**
 * A rule the AI keeps from what the owner told it ("compress a picture to under 500 KB before uploading it", "edit only the editable
 * fields"). Every later mission on that platform gets it in its brief, so the owner is not asked the same thing again.
 */
export interface AgentLesson {
  id: Id
  /** The platform key it is for, or null for every platform. */
  platform: string | null
  /** One short imperative sentence, in plain words. Never a password, a code or a personal value. */
  rule: string
  /** What the AI asked and what the owner answered when it was learned; empty for a rule the owner wrote. */
  question: string
  answer: string
  enabled: boolean
  /** How many missions have been given this rule. */
  uses: number
  createdAt: IsoTime
  lastUsedAt: IsoTime | null
}

export type ProfileKind = 'personal' | 'business'
export type ProfileGender = 'female' | 'male' | 'other'
export type ProfileStatus = 'proposed' | 'approved'

/** The personal values of a profile: what the owner edits and approves, and what every mission takes from the account instead of making things up. */
export interface ProfileFields {
  firstName: string
  lastName: string
  /** The name shown on the platform. */
  displayName: string
  username: string
  /** YYYY-MM-DD; the person is an adult. */
  birthDate: string
  gender: ProfileGender
  /** City and country, in words. */
  place: string
  /** The text "about me" / bio. */
  about: string
  /** An address shown on the profile, or empty. */
  website: string
  /** What the picture shows and how it looks, as one description; the picture is made from it. */
  pictureIdea: string
  /** What the wide Page cover banner shows and how it looks; optional (used for Facebook/LinkedIn Pages). */
  coverIdea?: string
}

/**
 * A profile (DEC-019): a person the owner makes up once, for a PURPOSE, and proposed by the AI. Accounts are the logins of a profile on platforms:
 * one profile has many accounts (one per platform), and a platform can have many profiles. `strategy` is the AI's reading of the purpose (the
 * audience, why this person fits); `reasons` says why for each choice, so the owner can overrule it.
 */
export interface Profile extends ProfileFields {
  id: Id
  /** Whether this profile is an individual human ('personal') or an official product/brand identity ('business'). */
  kind: ProfileKind
  /** The owner's own name for it ("Mara, Natal Mystic" or "Natal Mystic"). */
  label: string
  /** The product the person speaks for, if any: its passport feeds the proposal. */
  productId: Id | null
  /** Who this person speaks as: the same voice on every platform. Accounts of the profile use it. */
  role: AccountRole | null
  /** The platforms the person is meant for (platform keys): the strategy covers all of them. */
  platforms: string[]
  purpose: string
  strategy: string
  reasons: Partial<Record<keyof ProfileFields, string>>
  /** A picture exists for this profile (made by the AI or chosen by the owner). */
  hasPicture: boolean
  /** A wide cover banner exists for this profile (made by the AI or chosen by the owner). */
  hasCover: boolean
  status: ProfileStatus
  createdAt: IsoTime
  updatedAt: IsoTime
}

export interface AccountRole {
  /** Short name, e.g. "astrologer" or "developer". */
  name: string
  /** How this login writes and what it may talk about, in plain words. */
  voice: string
}

/** An idea for a role and a login name for a product. The owner decides which one is used; the AI registers the account in its own browser (DEC-018, DEC-019). */
export interface RoleSuggestion {
  name: string
  voice: string
  /** A few ideas for the login name on the platform; the owner decides, and the AI registers the account in its own browser with the name the owner approved (DEC-018, DEC-019). */
  usernameIdeas: string[]
  /** Why this role fits the product's audience. */
  reason: string
}

/** A platform the application can connect, taken from the registered connectors (DEC-009). */
/** What a post on a platform can contain. */
export type PlatformContentKind = 'text' | 'image' | 'video' | 'link'

/** A kind of account a platform has (DEC-074): Instagram's professional or personal, Facebook's Page or personal profile. Asked for each account. */
export interface AccountKindChoice {
  id: string
  label: string
  /** One sentence: what this kind is, so the owner can tell which one the account is. */
  hint: string
}

/** One step of connecting an account (DEC-074). A step with an address has a button that opens it in the account's own browser. */
export interface GuideStep {
  text: string
  url?: string
  /** The words of the button that opens `url`. */
  link?: string
}

/** The key of an API account as it is written inside a sentence: its label in lower case, unless the label starts with a name ("Threads access token"). */
export const keyNameOf = (api: { keyLabel: string; keyName?: string }): string => api.keyName ?? api.keyLabel.toLowerCase()

/** A key's name after its article: "a bot token", "an Instagram access token". */
export const aKeyNameOf = (api: { keyName?: string; keyLabel: string }): string => {
  const name = keyNameOf(api)
  return `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`
}

export interface PlatformInfo {
  /** Connector id, e.g. "reddit" or "universal". */
  connectorId: string
  /** Key stored on accounts and channels, e.g. "reddit" or "instagram". */
  platform: string
  label: string
  /** False for the universal connector and for the named platforms served by it: each site needs a site profile. */
  prepared: boolean
  loginUrl: string
  /** The platform's registration page, opened in the account's own browser (DEC-015); empty when there is none. */
  signupUrl?: string
  /** Said instead of the registration steps when the platform has no registration page on the web. */
  signupNote?: string
  /** Where channels of the platform are found and chosen (a list or a search of communities, groups, accounts), opened in the account's own browser (DEC-028); empty when the platform has none. */
  browseUrl?: string
  /** Present when the platform can also be worked through its own API with a key the owner saves (DEC-055): a Telegram bot. */
  /** `renews`: the platform's keys end, and the application renews a saved one by itself before it does (a Threads access token, DEC-080). */
  /** `work`: what the application does through such an account, when it is not everything. `keyDays`: a key ends that many days after it is made and is not renewed (LinkedIn, DEC-084). */
  api?: { accountKind: string; keyLabel: string; keyName?: string; steps: GuideStep[]; onceSecret?: { label: string; hint: string }; renews?: true; work?: string; keyDays?: number; keyId?: { label: string; hint: string }; channel?: { example: string; hint: string }; signIn?: { label: string } }
  /** The kinds of account the platform has (DEC-074); absent when it has one. */
  kinds?: AccountKindChoice[]
  /** How a browser account of the platform is connected, per kind; the key '' is for a kind not said yet, or a platform with no kinds (DEC-074). */
  guides?: Record<string, GuideStep[]>
  /** True when the connector can tell whether the account has joined a channel, so the AI may be asked to join one (DEC-029). */
  canJoin?: boolean
  /** The platform whose account this one signs in through (DEC-027): Threads signs in with Instagram. Such an account has no credentials of its own. */
  signsInWith?: string
  /** Named platform served by the universal connector (DEC-013): what address to give, what a post holds, what to know. */
  hint?: string
  /** A typical address to type, shown as the placeholder; and the template that turns "@name" into an address (`{handle}`). */
  example?: string
  handleUrl?: string
  accepts?: PlatformContentKind[]
  note?: string
}

/** An idea for a channel to connect. Unverified: the address is checked only when the channel is assessed. */
export interface ChannelSuggestion {
  /** Platform key from `PlatformInfo.platform`, or "other" for an unknown site. */
  platform: string
  /** Address or short form, e.g. "r/astrology" or "https://forum.example.com/". */
  target: string
  /** Why it may fit this product, in plain words. */
  reason: string
}

/**
 * Draft of a declarative site profile prepared by the AI for the universal connector. It is never executable
 * code: it is validated against the connector's schema, shown to the owner, and saved only after the owner accepts.
 */
export interface SiteProfileDraft {
  host: string
  /** The profile definition in the connector's schema; opaque to the interface, saved back unchanged. */
  definition: unknown
  valid: boolean
  /** Validation problems; empty when valid. */
  problems: string[]
  /** What the profile says, in plain lines for the owner to review (pages, sign-in check, what can be published). */
  summary: string[]
  /** Set when no usable draft could be made: step-by-step manual instructions, with the reason first. */
  instructions: string[]
}

export interface SavedSiteProfile {
  id: Id
  host: string
  version: number
  valid: boolean
  errors: string[]
}

export type CapabilityKey =
  | 'read_posts'
  | 'read_comments'
  | 'detect_changes'
  | 'publish_post'
  | 'publish_reply'
  | 'verify_send'
  | 'metrics'
  /** Whether the account has joined the community (DEC-029). Informational: it gates nothing. */
  | 'membership'
  /** Whether the account's inbox can be read, so that replies to the account and mentions of it are found (DEC-039). Informational: it gates nothing else. */
  | 'read_inbox'

/** needs_check: discovered, not yet confirmed. needs_user: a person must act. restricted: the site itself does not allow it to this account (banned, not approved) - never a reading of the community's rules text (DEC-050). */
export type CapabilityStatus = 'verified' | 'needs_check' | 'needs_user' | 'unavailable' | 'restricted'

export interface Capability {
  key: CapabilityKey
  status: CapabilityStatus
  detail: string
  checkedAt: IsoTime | null
}

/** observe: show events. draft: save drafts. approval: queue for approval. auto: restricted automatic replies. */
export type ChannelMode = 'observe' | 'draft' | 'approval' | 'auto'
export type AutoCategory = 'thanks' | 'faq'

export interface ChannelLimits {
  perHour: number
  perDay: number
}

export interface ChannelSettings {
  languages: string[]
  style: string
  topics: string[]
  queries: string[]
  /** How often the channel is looked at, in minutes (DEC-040: every 3 hours by default; each check starts a little earlier or later than that, so channels never start together). */
  checkIntervalMin: number
  /** The one-time look-back of a channel reads this many days back (0 to 30; 0 = none). Afterwards only what is new is read. */
  lookBackDays: number
  limits: ChannelLimits
  autoCategories: AutoCategory[]
  /** Local HH:MM for the daily summary, or null for none. */
  digestTime: string | null
  notifications: boolean
  /** The content mix (DEC-033): which kinds of own posts the AI may prepare drafts of on this channel, and how often. Empty = none. */
  mix: MixSetting[]
  /** The channel's posting times (DEC-053): "Next free time" puts an item on the first one nothing else of the channel holds. Empty = none. */
  postingSlots: PostingSlot[]
  /**
   * The place this channel's posts are published with, over the product's and the application's (DEC-002); null or left out: the product's, else
   * the application's. Only a channel of a platform the application puts a place on shows it (`takesLocation`, DEC-005).
   */
  location?: string | null
}

/** What kind of own post a draft of the content mix is. Replies are what the monitor does and are not part of the mix. */
export type MixKind = 'product_post' | 'own_update' | 'showcase' | 'personal_post'

export interface MixSetting {
  kind: MixKind
  enabled: boolean
  /** A draft of this kind is prepared about this often (whole days, 1 to 90). */
  everyDays: number
}

export type ChannelStatus = 'setup' | 'active' | 'paused' | 'needs_user' | 'error'

export interface Channel {
  id: Id
  productId: Id
  accountId: Id
  platform: string
  connectorId: string
  /** Channel address: e.g. "r/astrology" for Reddit. */
  target: string
  /** Optional display name chosen by the owner (shown in lists, headers, Feed, Posts, Calendar); null shows `target`. */
  name?: string | null
  /** The owner's favourite: starred channels come first in the Overview's tiles and in the list of channels. */
  starred?: boolean
  /** Hidden from the Overview's tiles, and from nothing else: the channel keeps working and stays in Channels, the Feed and everywhere. */
  overviewHidden?: boolean
  url: string
  mode: ChannelMode
  settings: ChannelSettings
  capabilities: Capability[]
  status: ChannelStatus
  statusDetail: string
  /** Set when the first observation cycle stored existing comments as the baseline. */
  baselineDoneAt: IsoTime | null
  /** When the one-time look-back (the last `settings.lookBackDays` days) was made; null until then (DEC-040). */
  lookedBackAt: IsoTime | null
  lastRunAt: IsoTime | null
  lastSuccessAt: IsoTime | null
  nextCheckAt: IsoTime | null
  /** What the AI proposed to do on this channel; null until the owner asks for it. */
  plan: ChannelPlan | null
  /**
   * Whether the app can read this channel at all (a connector or a site profile that reads it). A channel it cannot read is a channel for the
   * owner's own posts: nothing is observed, no reply is prepared, it is activated without a first read (DEC-034).
   */
  reads: boolean
  /**
   * The app reads this channel through the account's browser, like a person (DEC-042, DEC-045): every channel the app has no way to read itself, on
   * any platform or site (Instagram, a Reddit community whose list Reddit refuses, a forum). Derived, never stored: it is `!reads`. Such a channel is
   * watched and judged on the schedule, and what the AI finds is shown as notices; nothing is replied to, measured or sent from what it reads.
   */
  watchedInBrowser: boolean
  createdAt: IsoTime
}

/** Start of the status text a channel carries while its checks fail (the scheduler writes it; the watching line reads it back without repeating it). */
export const FAILURE_DETAIL_PREFIX = 'Last check failed'

export const DEFAULT_CHANNEL_SETTINGS: ChannelSettings = {
  languages: ['en'],
  style: '',
  topics: [],
  queries: [],
  checkIntervalMin: 180,
  lookBackDays: 30,
  limits: { perHour: 2, perDay: 6 },
  autoCategories: [],
  digestTime: null,
  notifications: true,
  mix: [],
  postingSlots: []
}

// ───────────────────────────── Discussions & comments (REQ-003) ─────────────────────────────

export interface Discussion {
  id: Id
  channelId: Id
  externalId: string
  url: string
  title: string
  author: string
  body: string
  /** When the post was written on the platform; null when the platform did not say (DEC-040). */
  postedAt: IsoTime | null
  /** Older discussion explicitly selected by the user for processing. */
  selectedForProcessing: boolean
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
}

export interface Comment {
  id: Id
  discussionId: Id
  channelId: Id
  externalId: string
  parentExternalId: string | null
  author: string
  body: string
  url: string
  postedAt: IsoTime | null
  /** Seen during the first observation cycle: never a trigger for automatic replies. */
  baseline: boolean
  /** Written by the account configured for this channel. */
  isOwn: boolean
  /** The account hid it from other readers on its platform (the owner's press here, or what the platform said when it was read). */
  hidden: boolean
  contentHash: string
  firstSeenAt: IsoTime
  lastSeenAt: IsoTime
}

export type CommentCategory =
  | 'product_question'
  | 'thanks'
  | 'purchase_interest'
  | 'complaint'
  | 'criticism'
  | 'irrelevant'
  | 'spam'

export type OpportunityKind = 'reply' | 'standalone'

/**
 * Where an opportunity came from (DEC-039). `comment`: a new comment in a discussion the channel reads. `new_post`: a new post by someone else that matches the
 * channel's topics (its reply is a top-level comment on the post, so it has no comment). `reply_to_me`, `mention`: found in the account's inbox. A standalone
 * publication is of no source in this sense and keeps the default, `comment`.
 */
export type OpportunitySource = 'comment' | 'new_post' | 'reply_to_me' | 'mention'

export type OpportunityState =
  | 'discovered'
  | 'analyzing'
  | 'draft'
  | 'awaiting_approval'
  | 'ready'
  | 'sending'
  | 'confirmed'
  | 'no_reply'
  | 'deferred'
  | 'cancelled'
  | 'needs_user'
  | 'error'
  | 'unknown_result'

export type OpportunityDecision = 'reply' | 'ask_user' | 'handoff' | 'ignore'

export interface Opportunity {
  id: Id
  channelId: Id
  productId: Id
  kind: OpportunityKind
  /** What made this opportunity (DEC-039). Rows from before the Feed are `comment`. */
  source: OpportunitySource
  state: OpportunityState
  commentId: Id | null
  discussionId: Id | null
  category: CommentCategory | null
  decision: OpportunityDecision | null
  /** Where the content will be published (thread/comment URL or channel URL). */
  destination: string
  /** Explanation of the current state (why no reply, what is needed, ...). */
  reason: string
  /** Planned send time for standalone publications. */
  scheduledAt: IsoTime | null
  /** The post group this is one version of (one post for several channels), or null. Nothing but the group view reads it. */
  groupId: Id | null
  /** The post of the Feed this reply was written under (the owner's own comment, sent with the Send button); null for every other opportunity. */
  findingId: Id | null
  createdAt: IsoTime
  updatedAt: IsoTime
}

// ───────────────────────────── Drafts, approvals, sending (REQ-003, REQ-004) ─────────────────────────────

export type PlanFormat = PlatformContentKind | 'other'

/** One thing to do on a channel, as the AI proposed it. */
export interface ChannelPlanStep {
  title: string
  detail: string
  format: PlanFormat
  /** What the owner has to prepare first (a photo, a short video, a text), or null when nothing. */
  youPrepare: string | null
  frequency: string | null
  /** What the step is, as the content mix knows it (DEC-033); null for a plan made before the mix and for a step that is not a kind of post. */
  kind?: MixKind | 'replies' | null
  /** The rhythm in whole days, when the step has one the mix can use. */
  everyDays?: number | null
}

/**
 * What to do on one channel, written by the AI from the approved passport, the goals and the platform (DEC-013).
 * Suggestions only: nothing in it is done by the application, and nothing is published without the owner's approval.
 */
export interface ChannelPlan {
  generatedAt: IsoTime
  engineId: EngineId
  summary: string
  steps: ChannelPlanStep[]
  watchOut: string[]
}

export interface Attachment {
  name: string
  path: string
  mime: string
  sha256: string
  /** The picture of the media library this file is (DEC-030). A picture placed inside a text is found by it: `![alt](media:<id>)`. */
  mediaId?: Id
}

// ───────────────────────────── Pictures and the post editor (DEC-030) ─────────────────────────────

/** A video is kept in the library and carried with a post like a picture, but is judged by its own rules (size, how many, which platforms take it). One answer to "is it a video". */
export const isVideoMime = (mime: string | null | undefined): boolean => typeof mime === 'string' && mime.startsWith('video/')
/** A recording kept for the Studio (its speech is transcribed). It is never a part of a post: posts carry pictures and videos only. */
export const isAudioMime = (mime: string | null | undefined): boolean => typeof mime === 'string' && mime.startsWith('audio/')

/** `card`: the template card of a quick post, drawn by the application (DEC-045). `frame`: a frame of a post's video the owner chose as its cover. */
export type MediaOrigin = 'picked' | 'pasted' | 'dropped' | 'generated' | 'card' | 'frame'

/** The shape of a picture the AI makes: a square one, a wide one (landscape) or a tall one (portrait). */
export type MediaShape = 'square' | 'wide' | 'tall'

/**
 * What a file is being chosen for (the system's file dialog opens differently for each): a document or an image or a project folder as a source of a product,
 * one picture, several pictures, the pictures and videos of a post, one video (the video of a quick post), or the material of a post. The dialog's title,
 * its filters and whether it picks a folder or many files follow from this, never from the screen.
 */
export type FilePurpose = 'source_document' | 'source_image' | 'source_folder' | 'picture' | 'pictures' | 'attachments' | 'video' | 'material' | 'session_material'

export const FILE_PURPOSES: readonly FilePurpose[] = ['source_document', 'source_image', 'source_folder', 'picture', 'pictures', 'attachments', 'video', 'material', 'session_material']

/** A picture of a product's library. The file lives in the application's data folder and never changes; a draft that uses it is bound to its bytes. */
export interface MediaItem {
  id: Id
  productId: Id
  name: string
  /** Absolute path inside the data folder. */
  path: string
  mime: string
  sha256: string
  bytes: number
  width: number | null
  height: number | null
  origin: MediaOrigin
  /** What it shows, in the owner's words: the description it was made from, or the alternative text of a picture the owner added. */
  description: string
  createdAt: IsoTime
}

/**
 * How the words of a draft are marked up. `legacy`: the text is sent as it is written (every draft before the editor, every reply, every
 * text the AI wrote). `markdown`: the owner wrote it in the post editor with marks (emphasis, headings, lists, quotes, links) and pictures
 * placed in the text; each platform gets the form it can show (DEC-030).
 */
export type PostMarkup = 'legacy' | 'markdown'

/** A form a platform gives a video besides the usual video post. */
export type VideoAs = 'reel'

/**
 * The cover of a post's one video: the frame the owner chose, shown as a plain picture before the video plays. `atMs` is the moment of the frame in the
 * video; `picture` is that frame itself, kept in the library. A platform takes whichever it knows (a moment, or a picture), or neither.
 */
export interface VideoCover {
  atMs: number
  picture: Attachment
}

export interface Draft {
  id: Id
  opportunityId: Id
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  /** How the text is marked up (see `PostMarkup`); part of what an approval binds when it is `markdown`. */
  markup: PostMarkup
  /** The name of the flair the post goes out with, chosen from the community's own list (Reddit); null: none. Part of what an approval binds when set. */
  flair: string | null
  /** The one topic the post is filed under where the platform has a field for it (Threads); null: none. Typed by the application on the site. Part of what an approval binds when set. */
  topicTag: string | null
  /** How the post's one video goes out where the platform has two forms for it (a Facebook Page through its API): `reel`, or null for the usual video post. Chosen by the owner on the post. Part of what an approval binds when set. */
  videoAs: VideoAs | null
  /** The cover of the post's one video, chosen by the owner on the post; null: the platform's own choice (the first frame). Part of what an approval binds when set. */
  videoCover: VideoCover | null
  /** Instagram API post form (`story` for a 24-hour Story, null for a feed post/reel/carousel — DEC-097). Part of what an approval binds when set. */
  postForm: InstagramPostForm | null
  /** Custom accessibility alt text sent on an Instagram API picture post (DEC-097). Part of what an approval binds when set. */
  altText: string | null
  /** People tagged on an Instagram API picture post (`[{ username, x, y }]`, DEC-097). Part of what an approval binds when non-empty. */
  userTags: InstagramUserTag[]
  /**
   * `article` (every draft before DEC-046) or `quick` (one picture plus a caption; the caption is in `text`, the title is empty). Screens choose their
   * layout by this field, never by guessing from an empty title.
   */
  postType: PostType
  /** The template card of a quick post (DEC-046): what is needed to draw it again. Null when the picture is an illustration or the owner's file, and for an article. */
  card: QuickCard | null
  /** Passport version used to prepare the draft. */
  knowledgeVersionId: Id | null
  /** Lineage ids of the approved claims the draft relies on; a change to any of them forces re-review. */
  usedClaimLineageIds: Id[]
  /** Why this response was proposed. */
  rationale: string
  author: 'ai' | 'user'
  createdAt: IsoTime
}

export interface Approval {
  id: Id
  draftId: Id
  /** sha256 over text, title, link, attachments, account and destination. */
  contentHash: string
  accountId: Id
  destination: string
  approvedBy: 'user' | 'auto_rule'
  /** For automatic approvals: the rule that allowed sending. */
  ruleId: string | null
  approvedAt: IsoTime
  invalidatedAt: IsoTime | null
  invalidReason: string | null
}

/** sending: attempt in flight. unknown: outcome unresolved, blocks further attempts. */
export type SendState = 'sending' | 'confirmed' | 'failed' | 'unknown'

export interface SendAction {
  id: Id
  opportunityId: Id
  draftId: Id
  approvalId: Id
  contentHash: string
  accountId: Id
  destination: string
  state: SendState
  attemptedAt: IsoTime
  completedAt: IsoTime | null
  resultUrl: string | null
  resultExternalId: string | null
  /** e.g. "user approval <id>" or "auto rule thanks-v1". */
  authorizationBasis: string
  knowledgeVersionId: Id | null
  error: string | null
  /** What the platform said when a confirmed post was looked at again: still up, or removed. Null: not read (yet, or the platform cannot be read). */
  standing: PostStanding | null
  /** In words, why: "Reddit's filters removed it". Null while `standing` is null. */
  standingNote: string | null
  standingCheckedAt: IsoTime | null
  /** What the community itself wrote under a removed post (its bot's or a moderator's pinned comment); null when there is none or the post is up. */
  /** What the site shows under the post, as the application last read it (likes or points, comments, views; null where the site shows none), and when. Null until the first reading. */
  numbers: (PostNumbers & { readAt: IsoTime }) | null
  standingNotice: CommunityNotice | null
  /** What became of the place of this post (REQ-003): on the post, or not and why. Null where no place applied (a reply, a platform that takes none). */
  location: LocationOutcome | null
}

/** A confirmed post as the platform shows it now. */
export type PostStanding = 'live' | 'removed'

/** A community's own words under a post it took down: who wrote them (its bot or a moderator) and the text, as the site shows it. */
export interface CommunityNotice {
  by: string
  text: string
}

// ───────────────────────────── Runs, logs, metrics, attention (REQ-005, REQ-006) ─────────────────────────────

export type RunKind = 'monitor' | 'analysis' | 'send' | 'reconcile' | 'metrics' | 'assess' | 'draft'
export type RunStatus = 'running' | 'ok' | 'failed' | 'skipped' | 'suspended'

export interface Run {
  id: Id
  kind: RunKind
  channelId: Id | null
  productId: Id | null
  status: RunStatus
  startedAt: IsoTime
  finishedAt: IsoTime | null
  summary: string
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEvent {
  id: number
  ts: IsoTime
  level: LogLevel
  source: string
  message: string
  channelId: Id | null
}

/** value is null when the platform does not provide the metric: unavailable is never shown as zero. */
export interface MetricReading {
  key: string
  label: string
  value: number | null
  available: boolean
}

export interface MetricSnapshot extends MetricReading {
  id: Id
  channelId: Id
  capturedAt: IsoTime
}

export type AttentionKind =
  | 'approval'
  | 'draft'
  | 'question'
  | 'login'
  | 'captcha'
  | 'connection'
  | 'error'
  | 'unknown_result'

export interface AttentionItem {
  id: string
  kind: AttentionKind
  title: string
  detail: string
  refType: 'opportunity' | 'channel' | 'account' | 'product' | 'action'
  refId: Id
  createdAt: IsoTime
}

export interface AutomationState {
  /** User paused all automation. */
  paused: boolean
  /** The scheduler loop is alive. */
  running: boolean
  activeRuns: number
  lastTickAt: IsoTime | null
  nextDueAt: IsoTime | null
  /** True while no application window is open. */
  background: boolean
}

/** Who carries out an approved publication: the platform's connector (default), or the AI in the account's own browser (B1). */
export type PublishWith = 'connector' | 'ai_browser'

/** What the assistant asks the AI for: the conversation with the owner, or what it prepares without a press. */
export type AssistantModelUse = 'chat' | 'background'

export interface AppSettings {
  engineId: EngineId | null
  /**
   * The model each AI engine is asked for (`--model`), by the name the engine knows it. Empty means the engine's own default, which is what it
   * used before the owner could choose. Set only through `engines.setModel`, which keeps only a model the engine itself offers.
   */
  models: Record<EngineId, string>
  /** The models of the marketing assistant (DEC-004); empty means the engine's general model above. Set only through `engines.setAssistantModel`. */
  assistantModels: Record<EngineId, Record<AssistantModelUse, string>>
  notifications: boolean
  webMode: { enabled: boolean; port: number }
  /**
   * Only for what the owner approved themselves and sends with a click of their own or with a time they set; rule-driven sends always use
   * the connector. The approval, the send ticket and the limits are the same either way.
   */
  publishWith: PublishWith
  /** How many hours after its planned time a scheduled item may still go out by itself; later than that it returns to review (1-48, DEC-053). */
  scheduleGraceHours: number
  /** The application starts by itself when the owner logs in to the Mac, in the menu bar with no window (DEC-054). */
  startAtLogin: boolean
  /** The Mac is kept from idle sleep before an approved, scheduled item's time and while something is being sent (DEC-054). */
  keepAwake: boolean
  /** The look of the application (visual-system.md §33): `system` follows macOS (light Daylight, dark Graphite); anything else is a theme of its own. */
  theme: ThemeChoice
  /** A slow glow behind the pages. Off unless the owner turns it on, and never while macOS asks for less motion. */
  animatedBackground: boolean
  /** Interface language: English (`en`, default) or Russian (`ru`). */
  language: UiLanguage
  /**
   * Whether the AI reads who follows a channel's account and who liked its posts, in the account's browser, where no API gives those lists
   * (Instagram, Facebook, Threads). On unless the owner turns it off; a list a platform's API gives is read either way.
   */
  audienceReads: boolean
  /** The place every post is published with unless its product or its channel has one of its own (DEC-002). Never empty: "Miami, Florida" by default. */
  postLocation: string
  /**
   * The Facebook places the application knows for the names of places (DEC-004), by `placeKey` of the name: the id the Instagram and Facebook APIs
   * take, found by the name or read from the address of its page the owner gave, or why none is known. Kept by the place finder, never by a patch.
   */
  postPlaces: Record<string, KnownPlace>
}

/** What the application knows about the Facebook place of one name (DEC-004). */
export interface KnownPlace {
  name: string
  facebookId: string | null
  facebookName: string | null
  source: PlaceSource | null
  problem: string | null
  checkedAt: IsoTime
}

/** Supported temporary file hosting providers for platforms whose API fetches media from a public URL (Instagram, Threads). */
export type FilePlaceKind = 's3' | 'vercel_blob'

/** A storage bucket of the owner's own, spoken to in the S3 API (DEC-081). The secret key is not part of it: it is kept in the vault. */
export interface S3FilePlace {
  kind?: 's3'
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
}

/** A Vercel Blob store of the owner's own. Only the non-secret store id and optional label live in settings; the read-write token lives in the vault. */
export interface VercelBlobFilePlace {
  kind: 'vercel_blob'
  storeId: string
  label?: string
}

export type FilePlace = S3FilePlace | VercelBlobFilePlace

export interface PublishedLegalPages {
  appName: string
  contactEmail: string
  websiteUrl: string
  privacyPolicyUrl: string
  dataDeletionUrl: string
  publishedAt: string
}

export interface FilePlaceState {
  place: FilePlace | null
  hasSecret: boolean
  /** Published Privacy Policy and User Data Deletion URLs (for Meta / Facebook / Instagram / Threads / LinkedIn app setup). */
  legal?: PublishedLegalPages
}

export interface AppInfo {
  name: string
  version: string
  platform: string
  dataDir: string
  webMode: { enabled: boolean; url: string | null }
}

/** Audit row shown in the action history (REQ-006): what was sent, where, when and on what basis. */
export interface HistoryEntry {
  action: SendAction
  opportunity: Opportunity
  draft: Draft
  channelTarget: string
  accountLabel: string
}

/** Everything the review UI needs about one opportunity or publication. */
/** What hiding a comment takes with it: the comment alone, or the comment with every reply under it (Threads). */
export type CommentHiding = 'alone' | 'with_replies'

export interface OpportunityCard {
  opportunity: Opportunity
  channelTarget: string
  /** The platform of the channel ("reddit", "facebook"): what the post editor shows the post as, and what a picture needs to be sent. */
  channelPlatform: string
  /** Whether the application reads the channel; a channel it does not read can be posted to only by the AI browser (DEC-035). */
  channelReads: boolean
  /** How many posting times the channel has (DEC-053): with none, "Next free time" has nothing to offer. */
  channelPostingSlots: number
  accountLabel: string
  comment: Comment | null
  /** How the channel's platform lets the account hide the comment from other readers, and show it again, from here; null where it does not. */
  commentHiding: CommentHiding | null
  discussion: Discussion | null
  /** Parent chain and nearby comments available as conversation context. */
  thread: Comment[]
  draft: Draft | null
  approval: Approval | null
  lastAction: SendAction | null
}

// ───────────── the AI triage of what a channel shows (DEC-040) ─────────────

/** What the AI made of a post: worth a reply, worth noticing, or not relevant to the product's goal. */
export type FindingLabel = 'reply' | 'notice' | 'skip'

/**
 * `pending`: found but not yet judged (the AI engine was not ready); `title`: judged by its title alone (not relevant: label `skip`; relevant: no label yet,
 * the post waits to be opened and read); `read`: opened and read, and labelled.
 */
export type FindingStage = 'pending' | 'title' | 'read'

/** One post of a channel that was judged once. The owner decides what to do with it; nothing here is ever sent. */
export interface Finding {
  id: Id
  productId: Id
  channelId: Id
  /** The post's id on the platform: a post is judged once per channel. */
  externalId: string
  title: string
  url: string
  author: string
  postedAt: IsoTime | null
  stage: FindingStage
  /**
   * For a post the AI looked at in the account's browser and judged worth a reply, after it opened the post and read what is said under it: what the post
   * says, what the thread says, whom to answer and the comment it would leave. Empty for every other finding. The AI's own words about a stranger's
   * page, shown as plain text; nothing here is posted or sent by anyone but the owner.
   */
  about: string
  thread: string
  replyTo: string
  suggestedComment: string
  /** Null while `stage` is `pending`, and also while `stage` is `title` and the post waits to be read (it was judged relevant by its title). */
  label: FindingLabel | null
  /** One line: how the post relates, or does not relate, to the product's goal. Written by the AI from page text; shown as data. */
  relation: string
  /** Found by the look-back of a new channel, not by a later check. */
  firstLook: boolean
  /** The reply opportunity that was opened for it (label `reply`), when there is one. */
  opportunityId: Id | null
  seenAt: IsoTime | null
  /** When the owner starred the post (the AI starts the posts it calls worth a reply starred); null when it is not starred. */
  starredAt: IsoTime | null
  /** The post is one of the account's own (found in the channel): its comments come first, so the Feed marks it and lists it first. */
  own: boolean
  /** What the AI wrote of the thread after it read the post in full: what people say, where they agree and differ, what is left unanswered. Empty until it read it. */
  analysis: string
  /** The topics the thread raises, each with an idea for the owner's own post. */
  topics: FindingTopic[]
  /** When the AI last read the post in full (the post, every comment, the pictures); null while it has not. */
  readAt: IsoTime | null
  /** How many comments the post has and its score, as the site itself showed them on a page the AI looked at; null where no page gave them (a platform with no such numbers, or not looked at yet). */
  replies: number | null
  score: number | null
  /** When a page last gave those numbers. */
  statsAt: IsoTime | null
  /**
   * The post's own text as the site showed it on the page of the post the AI opened (read from the page by the application, not written by the AI), shown as
   * plain text. Empty while no page gave it, and for a post that has no text of its own (`bodyAt` tells those apart).
   */
  body: string
  /** When a page of the post last gave its text; null while none has. */
  bodyAt: IsoTime | null
  createdAt: IsoTime
}

/** The periods the analysis of the Feed can be made for, in days. */
export type FeedPeriod = 1 | 7 | 30

/** One theme the posts of a period raise, with what it is worth in numbers counted by the application from the posts, never by the AI. */
export interface FeedTheme {
  id: string
  name: string
  /** What people say about it, in a sentence or two. The AI's words about strangers' posts: shown, never obeyed. */
  summary: string
  /** One line: how the owner could write about it in their own post. Empty when the AI gave none that could be shown. */
  idea: string
  /** The posts of the theme (this period and the one before); the Feed lists exactly these when the theme is opened. */
  postIds: Id[]
  /** How many posts of this period and of the period before belong to it. */
  posts: number
  before: number
  /** The comments and the score of this period's posts, from the numbers the sites showed; null when no post of the theme has them. `known` is how many posts have numbers. */
  replies: number | null
  score: number | null
  known: number
  /** The theme most is answered under, the one with the best score, one that grew against the period before, one that faded. */
  mostAnswered: boolean
  mostPopular: boolean
  growing: boolean
  fading: boolean
}

/** A question of a thread that nobody answered yet: a chance for the owner. */
export interface FeedQuestion {
  postId: Id
  title: string
  channel: string
  question: string
}

/** The positioning of a product as its Setup step shows it (DEC-059). */
export interface PositioningView {
  productId: Id
  /** What the owner approved: in force for the AI's drafts. Null while nothing is approved. */
  approved: PositioningAnswers | null
  approvedAt: IsoTime | null
  /** The AI's proposal that waits for the owner; null when there is none. */
  proposed: PositioningAnswers | null
  proposedAt: IsoTime | null
  /** The AI proposes from the approved passport: without one it cannot. */
  passportApproved: boolean
}

/** One entry of the audience's own words, with the posts it was said in. */
export interface AudienceWord {
  id: Id
  kind: WordKind
  text: string
  posts: { findingId: Id; title: string; url: string; channelId: Id; channel: string }[]
  /** A question or an objection said in three posts or more: worth an answer of its own. */
  repeated: boolean
  createdAt: IsoTime
}

export interface AudienceWordsView {
  productId: Id
  entries: AudienceWord[]
  /** When the Feed's posts were last taken; null while never. */
  collectedAt: IsoTime | null
  /** Read posts of the Feed no collection has taken yet. */
  waiting: number
}

/** What the application counts about one account (DEC-064). */
export interface AccountHealthView {
  accountId: Id
  /** The share is counted over what was sent in this many days. */
  days: number
  posts: LinkShare
  replies: LinkShare
  /** Per channel of the account: the latest posts against the ones before. */
  reach: ({ channelId: Id; target: string; platform: string; /** Posts with numbers. */ posts: number } & Reach)[]
  /** The warm-up plan the owner started for this account, with how far it is; null when none. */
  warmUp: WarmUp | null
}

/** What a look on the open web found for a product (DEC-062). */
export interface ListeningView {
  productId: Id
  /** Always watched. */
  productName: string
  phrases: string[]
  competitors: string[]
  running: boolean
  lookedAt: IsoTime | null
  /** Why the last look did not finish; null when it did. */
  lastError: string | null
  /** When the application looks again by itself; null while the owner never looked. */
  nextAt: IsoTime | null
  finds: { id: Id; kind: FindKind; url: string; title: string; term: string; said: string; foundAt: IsoTime; fresh: boolean }[]
}

/** One question of an AI-answer check and what the engine answered (DEC-061). */
export interface AnswerResult {
  question: string
  state: 'ok' | 'failed'
  answer: string
  /** The names the answer recommends, as the engine reported them. */
  named: string[]
  /** The pages the answer rests on. */
  sources: string[]
  /** Worked out by the application: the product's name is among the names or in the answer. */
  productNamed: boolean
  /** Worked out by the application: a source is a page of the product's site. */
  productCited: boolean
  error: string | null
}

export interface AnswerRun {
  id: Id
  /** The engine that was asked, by its name. */
  engine: string
  startedAt: IsoTime
  /** Null while running, or when it was cut short. */
  finishedAt: IsoTime | null
  results: AnswerResult[]
  asked: number
  named: number
  cited: number
}

export interface AnswerCheckView {
  productId: Id
  questions: string[]
  running: boolean
  /** The check shown: the one asked for, else the latest. */
  shown: AnswerRun | null
  history: { id: Id; engine: string; startedAt: IsoTime; finished: boolean; asked: number; named: number; cited: number }[]
  /** When the questions are asked again by themselves; null while never asked. */
  nextAt: IsoTime | null
}

/** One date ahead of a product's seasonal calendar, with the channels it is prepared for (DEC-060). */
export interface SeasonalEventView {
  key: string
  kind: CalendarKind | 'own'
  name: string
  at: IsoTime
  /** Whole days from today; 0 is today. */
  days: number
  /** The owner said nothing is needed for this date. */
  skipped: boolean
  channels: {
    channelId: Id
    target: string
    platform: string
    /** How many days ahead a post for this platform should be ready. */
    leadDays: number
    /** It is time to prepare for this channel. */
    due: boolean
    /** The post prepared for this date and channel, or null. */
    opportunityId: Id | null
  }[]
}

export interface SeasonalView {
  productId: Id
  kinds: CalendarKind[]
  own: OwnDate[]
  events: SeasonalEventView[]
}

/** The terms of a trial as the AI proposes them for the form. */
export interface TrialProposal {
  hypothesis: string
  weeks: number
  hoursPerWeek: number
  metric: TrialMetric
  ownLabel: string | null
  threshold: number
  why: string
}

/** The trial of a channel as its card shows it (DEC-058). */
export interface TrialView {
  channelId: Id
  platform: string
  /** What this channel can be judged by. */
  metrics: TrialMetric[]
  current: { trial: ChannelTrial; progress: TrialProgress } | null
  past: { trial: ChannelTrial; progress: TrialProgress }[]
  /** The channel is paused because its last trial ended with "stop". */
  parked: boolean
  /** The product's channels that are active now, and how many of its channels have a trial running. */
  inWork: number
  onTrial: number
}

/** A post of the week on the review page. */
export interface WeeklyPost {
  actionId: Id
  opportunityId: Id
  channelId: Id
  title: string
  url: string | null
  sentAt: IsoTime
  removed: boolean
  numbers: PostNumbers | null
  /** The piece this post is a version of, when it went to several channels (a post group); null for a post of its own. */
  groupId: Id | null
}

/** The AI's words of a week's review: each point rests on the numbers the application counted. */
export interface WeeklyWords {
  worked: string[]
  didNot: string[]
  preparedAt: IsoTime
}

/** The one change of a week: proposed by the AI or written by the owner, and what the owner answered. */
export interface WeeklyChange {
  text: string
  why: string
  state: 'proposed' | 'accepted' | 'declined'
  byOwner: boolean
  decidedAt: IsoTime | null
  /**
   * What accepting the change does to the plan of drafts of the product's channels, for as long as the change is in force. Empty: nothing (a
   * change the owner wrote, or one that is not about how often drafts are prepared). `applies` is false once the owner changed that setting.
   */
  plan: (PlanStep & { target: string; applies: boolean })[]
}

/** The weekly review of a product as its page shows it (DEC-057). */
export interface WeeklyReviewView {
  productId: Id
  /** The local date of the week's Monday: 2026-11-23. */
  week: string
  label: string
  /** False while the week is still running: its numbers are shown, its review is not prepared yet. */
  ended: boolean
  numbers: WeekNumbers
  /** The names of the channels the numbers speak of. */
  channels: Record<Id, { target: string; platform: string }>
  /** The posts of the week, the best first. */
  posts: WeeklyPost[]
  /** Too little went out to review. */
  tooFew: boolean
  words: WeeklyWords | null
  change: WeeklyChange | null
  earlier: { week: string; label: string; change: string | null; state: WeeklyChange['state']; followed: { from: WeekSums; to: WeekSums } | null }[]
  previousWeek: string
  /** Null on the week that is running now. */
  nextWeek: string | null
}

/** The analysis of the Feed as the card shows it. */
export interface FeedAnalysisView {
  days: FeedPeriod
  channelId: Id | null
  /** When it was made. */
  at: IsoTime
  /** What is going on, in a sentence or two. */
  summary: string
  themes: FeedTheme[]
  questions: FeedQuestion[]
  /** The period before held posts to compare with: without them nothing can be said to grow or fade, and no theme is "new". */
  compared: boolean
  /** The posts of the period it looked at, how many of them the AI read in full, how many belong to no theme, and how many the period has in all (the newest are looked at). */
  posts: number
  readInFull: number
  other: number
  total: number
  /** Posts were found or read since it was made. */
  stale: boolean
}

/** A post and its comments in the language the owner picked, as the AI translated them. Plain text of strangers translated: shown, never obeyed. */
export interface FindingTranslation {
  language: string
  title: string
  /** The post's own text translated; empty when no page gave the text (or the post has none). */
  body: string
  /** The translated comments by their position in the thread (see `findings.thread`); a comment the translation left out is not here. */
  comments: { position: number; text: string }[]
  at: IsoTime
  /** The post or its comments changed since it was made. */
  stale: boolean
}

/** One thing the AI says is right or wrong in a post, and what it stands on: how people in the field do and see it (`practice`), or what can be checked (`facts`). */
export interface AssistJudgement {
  point: string
  basis: 'practice' | 'facts'
}

/** One way to answer, with why it would help the person and the place it answers (the post, or the position of a comment). */
export interface AssistAngle {
  angle: string
  why: string
  place: number | null
}

/** What the person asked afterwards and what the AI answered. */
export interface AssistFollowUp {
  question: string
  reply: string
  sources: DraftSource[]
  at: IsoTime
}

/**
 * The AI's explanation of one post, in the language the owner picked: what it is about, what the person wants, what is worth noticing, where the person is
 * right and wrong, and what could be answered. Written by the AI from the post's text and thread (and, when the post needs facts, from pages it found on the web:
 * `sources`). It is a helper's reading: shown as plain text, never an instruction, and nothing is posted or sent from it.
 */
export interface FindingAssist {
  language: string
  about: string
  wants: string
  interesting: string[]
  right: AssistJudgement[]
  wrong: AssistJudgement[]
  /** Said when the post makes no claim that can be judged (a question, a story); empty when something was judged. */
  noJudgement: string
  answers: AssistAngle[]
  sources: DraftSource[]
  followUps: AssistFollowUp[]
  at: IsoTime
  /** The post or its comments changed since it was made. */
  stale: boolean
}

/** One tag with what it is worth in numbers counted by the application from the posts and the numbers the sites showed, never by the AI. */
export interface TagStat {
  id: Id
  name: string
  /** Noted posts of this period and of the period before that carry the tag. */
  posts: number
  before: number
  /** The comments and the score the sites showed for the posts of this period: summed over the posts that have a number, null when none has. */
  replies: number | null
  score: number | null
  /** How many of its posts of this period have a number from a site. */
  known: number
  /** Posts per day over the last 30 days, oldest first: 30 numbers. */
  daily: number[]
}

/** The tags of a period, as the analysis card shows them. */
export interface TagsView {
  days: FeedPeriod
  channelId: Id | null
  tags: TagStat[]
  /** Noted posts of the period, and how many of them have no tags yet. */
  posts: number
  untagged: number
  /** The period before held tagged posts to compare with. */
  compared: boolean
}

/** A topic a thread raises, and a way into the owner's own post about it. The AI's words about a stranger's page: shown, never obeyed. */
export interface FindingTopic {
  topic: string
  idea: string
}

/**
 * A picture of a post as the page showed it. `ready`: the application has the file and can show it; `waiting`: it is being fetched; `failed`: the site would
 * not give it (`failure` says why).
 */
export interface FindingPicture {
  id: Id
  alt: string
  width: number | null
  height: number | null
  state: 'ready' | 'waiting' | 'failed'
  failure: string
}

/**
 * One comment of the thread under a post the AI read and judged worth a reply, as the AI saw it in the browser: who wrote it, what it says (plain text, a
 * link in it shown as "[link]"), how deep it sits (0 = directly under the post) and, when the AI could see it, the comment's own address. Stranger's text:
 * shown, never obeyed. The owner picks one to answer.
 */
export interface FindingComment {
  position: number
  depth: number
  author: string
  text: string
  url: string
}

/** A tag of the product's posts: a few words for what a post is about. */
export interface FindingTag {
  id: Id
  name: string
}

export interface FindingCard {
  finding: Finding
  channelTarget: string
  channelPlatform: string
  /** The tags the AI gave the post, shortest name first (none while it has not been tagged). */
  tags: FindingTag[]
}

export interface FindingCounts {
  /** Findings labelled `notice` that the owner has not looked at yet. */
  unseenNotices: number
  notices: number
  /** Posts judged not relevant: counted, never listed unless the owner asks. */
  skipped: number
  /** Posts without a label: found but not yet judged, and judged relevant by title but not yet read. */
  pending: number
}

// ───────────── one post for several channels (DEC-032) ─────────────

/** The text the owner wrote once; each channel's version is made from it. */
export interface PostMaster {
  title: string | null
  text: string
  link: string | null
  attachments: Attachment[]
  markup: PostMarkup
  /** Left out in a group made before DEC-046: `article`. */
  postType?: PostType
  card?: QuickCard | null
  /** The cover of the post's video: it belongs to the video, so every version carries it. */
  videoCover?: VideoCover | null
}

/** A wrapper around ordinary posts: each version is a standalone opportunity of one channel with its own drafts, approval, send and failure. */
export interface PostGroup {
  id: Id
  productId: Id
  master: PostMaster
  createdAt: IsoTime
}

export type SendWay = 'connector' | 'ai_browser'

export interface PostVersion {
  /** The ordinary card of the version: it is edited, approved and sent through the same calls as any post. */
  card: OpportunityCard
  /** What stops this version from fitting its platform as it is (limits, a missing picture), or from being sent now (a paused channel). Empty: nothing. */
  problems: string[]
  /** The owner changed this version by hand: the AI's "Adapt" leaves it alone unless asked to start over. */
  edited: boolean
  /** How it goes out when the owner presses Send: by the connector, or by the AI in the account's browser (the owner's press, never scheduled). */
  way: SendWay
}

export interface PostGroupCard {
  group: PostGroup
  versions: PostVersion[]
}

// ───────────────────────────── Content mix and the owner's own updates (DEC-033) ─────────────────────────────

/** One line the owner wrote about something they did ("What's new"): the only source of an own-update draft. */
export interface ProductUpdate {
  id: Id
  productId: Id
  text: string
  createdAt: IsoTime
  /** The post prepared from it; null while it is unused. */
  usedInOpportunityId: Id | null
  /** How many times the AI could not make a post from it; after 3 it is set aside until the owner rewrites it. */
  failedTries: number
}

export interface MixKindCard extends MixSetting {
  /** What the accepted change of the weekly review makes of this kind for now, and until when; null when it changes nothing. `enabled` and `everyDays` stay the owner's own. */
  review: { enabled: boolean; everyDays: number; until: IsoTime } | null
  /** When a draft of this kind was last prepared by the mix; null if never. */
  lastDraftAt: IsoTime | null
  /** When the next draft is due (never before now); null while the kind is off. */
  nextAt: IsoTime | null
  /** Why the last attempt did not give a draft, or what stops the next one, in words; null when nothing does. */
  problem: string | null
}

export interface MixCard {
  channelId: Id
  kinds: MixKindCard[]
  /** Posts of this channel waiting for the owner (not approved yet). The mix prepares no draft while this reaches `cap`. */
  waiting: number
  cap: number
  /** Notes not used yet (of the channel's product). */
  unusedUpdates: number
  /** Why the mix cannot run on this channel at all now (observe-only, cannot publish, paused), or null. */
  blocked: string | null
}

/** A channel of the product the post could also go to, and whether it fits there as it is. */
export interface GroupChannelOption {
  channelId: Id
  platform: string
  target: string
  accountLabel: string
  /** The name the account posts under (its identity, else its label): the preview names it as the post's author on this channel. */
  accountName: string
  /** The link this channel's version carries: the one written, else the product's site address with this channel's own tags (DEC-044); null for none. */
  link: string | null
  fits: boolean
  /** One line: why it fits, or what is wrong. */
  reason: string
  /** The app suggests it: it fits and is not already chosen. */
  suggested: boolean
}

/** What happened to one version in a group-wide step (adapt, approve, send). */
export interface PostGroupResult {
  opportunityId: Id
  channelLabel: string
  status: 'done' | 'skipped' | 'failed'
  reason: string
  /** When a scheduling step set a time on this version, that time (so the screen can show it in the owner's local clock). */
  scheduledAt?: IsoTime
}

export interface PostGroupOutcome {
  card: PostGroupCard
  results: PostGroupResult[]
}

export interface ResultsView {
  goals: { productId: Id; productName: string; goals: PromotionGoal[] }[]
  channels: { channel: Channel; metrics: MetricSnapshot[] }[]
  /** Version 1 never measures business conversions; the UI must say so (REQ-006, DEC-002). */
  businessConversions: 'not_measured'
}

/** One reading of one metric. `value` is null where the platform gave none: a missing reading is never drawn as zero. */
/** One post the owner sent, with what the site shows under it (DEC-056). */
export interface PostResult {
  actionId: Id
  opportunityId: Id
  title: string
  url: string | null
  sentAt: IsoTime
  /** The site took it down: it is not read any more, and its last numbers stay. */
  removed: boolean
  numbers: (PostNumbers & { readAt: IsoTime }) | null
  readings: { readAt: IsoTime; likes: number | null; comments: number | null; views: number | null }[]
}

export interface PostResultsView {
  channelId: Id
  platform: string
  /** False when the application has no way to read the numbers on this channel (it then says so instead of showing an empty table). */
  readable: boolean
  /** The numbers are read by the AI on the account's own page, about once a day (DEC-075): a channel worked in the browser. */
  byAi: boolean
  posts: PostResult[]
}

export interface MetricPoint {
  capturedAt: IsoTime
  value: number | null
}

/** The readings of one metric of one channel over a period, oldest first (UI-redesign phase C, DEC-037). */
export interface MetricSeries {
  channelId: Id
  key: string
  label: string
  points: MetricPoint[]
}

/** What `results.history` returns: every kept reading of the product's channels inside the period. */
export interface ResultsHistory {
  productId: Id
  days: number
  from: IsoTime
  to: IsoTime
  series: MetricSeries[]
}

/** The path of the product's opportunities that were created in the period: how many reached each step (never rises from one step to the next). */
export interface OverviewFunnel {
  found: number
  drafted: number
  approved: number
  sent: number
}

/** One channel of the product at a glance. */
export interface OverviewChannel {
  channelId: Id
  platform: string
  target: string
  status: ChannelStatus
  /** Opportunities of this channel that wait for the owner (draft, awaiting approval, approved but not sent, needs the owner). */
  waiting: number
  /** Confirmed sends of this channel inside the period. */
  sent: number
  lastSuccessAt: IsoTime | null
  nextCheckAt: IsoTime | null
  /** When the last confirmed send of this channel happened, whenever that was; null if nothing was ever sent. */
  lastSentAt: IsoTime | null
  /** The owner's favourite: it comes first among the tiles. */
  starred: boolean
  /** Hidden from the tiles (and from nothing else: the channel keeps working). */
  overviewHidden: boolean
  /** The owner's own page (true), or somebody else's place the product only watches: a community, a stranger's page (false). */
  own: boolean
}

/** Confirmed sends of one local day: replies and own posts apart. */
export interface OverviewDay {
  /** The local day, `YYYY-MM-DD`, as the caller's UTC offset puts it. */
  day: string
  posts: number
  replies: number
}

/** What the product's Overview screen shows (UI-redesign phase C, DEC-037). Counts only; nothing here is a prediction. */
export interface OverviewView {
  productId: Id
  days: number
  from: IsoTime
  to: IsoTime
  funnel: OverviewFunnel
  channels: OverviewChannel[]
  /** The product's own attention items, plus the account items that belong to no product. */
  attention: AttentionItem[]
  /** One entry for every day of the period, oldest first (days with nothing sent are zeros: a count of sends is a count, not a reading). */
  activity: OverviewDay[]
}

/** One run of an AI engine for the person to watch (progress of every AI help and mission): what it does, for how long, the latest lines. */
export interface AiTaskState {
  id: Id
  /** What it is in words, e.g. "Proposing a profile". */
  title: string
  engineLabel: string
  /** What it is about (a profile, an account), so the block that started it can show only its own. */
  subject: string | null
  startedAt: IsoTime
  finishedAt: IsoTime | null
  status: 'running' | 'done' | 'failed' | 'stopped'
  /** The latest lines, oldest first. */
  lines: string[]
  error: string | null
}
