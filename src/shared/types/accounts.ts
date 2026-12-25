// Accounts (REQ-002): the login, its role, its secrets in the vault, its browser and its health.

import type { LinkShare, Reach, WarmUp } from '../account-health'
import type { Id, IsoTime } from './basics'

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

/** The result of "Sign in with saved password" (DEC-014). */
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
