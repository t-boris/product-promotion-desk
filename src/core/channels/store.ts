// Persistence for accounts and channels. Rows are mapped by the shared mappers in ../repos. Mailboxes and profiles have stores of their own, which are
// reached through this one.

import type { Account, AccountAccess, Profile, AccountRole, Mailbox, MailboxImapStatus, AccountStatus, Capability, Channel, ChannelMode, ChannelPlan, ChannelSettings, ChannelStatus } from '../../shared/types'
import { newId, toJson, type Db } from '../db/database'
import type { Clock } from '../ports'
import type { Repos } from '../repos'
import { MailboxStore, type MailboxImapSettings, type MailFilter, type NewMailMessage, type StoredMailRow } from './mailbox-store'
import { ProfileStore, type NewProfile, type ProfileData, type StoredProfile } from './profile-store'

export type { StoredMailRow } from './mailbox-store'

/** An account to be written down: what it is and how it is worked. Null is what is not known or not used. */
export interface NewAccount {
  productId: string | null
  platform: string
  label: string
  role: AccountRole | null
  email: string | null
  mailboxId: string | null
  profileId: string | null
  viaAccountId: string | null
  access: AccountAccess
  kind: string | null
}

export interface NewChannel {
  productId: string
  accountId: string
  platform: string
  connectorId: string
  target: string
  name?: string | null
  url: string
  settings: ChannelSettings
  capabilities: Capability[]
  statusDetail: string
}

export interface ChannelPatch {
  connectorId?: string
  url?: string
  mode?: ChannelMode
  settings?: ChannelSettings
  capabilities?: Capability[]
  status?: ChannelStatus
  statusDetail?: string
  plan?: ChannelPlan | null
  reads?: boolean
  target?: string
  name?: string | null
  /** When the owner starred the channel; null takes the star off. */
  starredAt?: string | null
  overviewHidden?: boolean
  /** Only the settings change moves it (a shorter interval): the scheduler and the monitor own it otherwise. */
  nextCheckAt?: string
}

/** The account and address a channel is put on. */
export interface ChannelPlace {
  accountId: string
  connectorId: string
  target: string
  url: string
  capabilities: Capability[]
  status: ChannelStatus
  statusDetail: string
  baselineDoneAt?: null
  inboxBaselineDoneAt?: null
  /** Forgets what the scheduler noted about the channel's old account (a problem it would resume the channel after). */
  forgetSchedule?: true
}

type PatchValues = Required<ChannelPatch>

const asIs = (value: unknown): unknown => value
const asFlag = (value: boolean): number => (value ? 1 : 0)

/** The column each field of a patch is kept in, and how its value is written there. */
const CHANNEL_COLUMNS: { [K in keyof PatchValues]: { column: string; stored: (value: PatchValues[K]) => unknown } } = {
  connectorId: { column: 'connector_id', stored: asIs },
  url: { column: 'url', stored: asIs },
  mode: { column: 'mode', stored: asIs },
  settings: { column: 'settings_json', stored: toJson },
  capabilities: { column: 'capabilities_json', stored: toJson },
  status: { column: 'status', stored: asIs },
  statusDetail: { column: 'status_detail', stored: (detail) => detail.slice(0, 500) },
  plan: { column: 'plan_json', stored: (plan) => (plan === null ? null : toJson(plan)) },
  reads: { column: 'reads', stored: asFlag },
  target: { column: 'target', stored: asIs },
  name: { column: 'name', stored: asIs },
  starredAt: { column: 'starred_at', stored: asIs },
  overviewHidden: { column: 'overview_hidden', stored: asFlag },
  nextCheckAt: { column: 'next_check_at', stored: asIs }
}

/** The change of one column, or nothing when the patch leaves the field out. */
function columnChange<K extends keyof ChannelPatch>(patch: ChannelPatch, field: K): { column: string; value: unknown }[] {
  const value = patch[field]
  if (value === undefined) return []
  const kept: { column: string; stored: (value: PatchValues[K]) => unknown } = CHANNEL_COLUMNS[field]
  return [{ column: kept.column, value: kept.stored(value as PatchValues[K]) }]
}

export class ChannelsStore {
  private readonly mail: MailboxStore
  private readonly profiles: ProfileStore

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly repos: Repos
  ) {
    this.mail = new MailboxStore(db, clock)
    this.profiles = new ProfileStore(db, clock)
  }

  // ───────────── accounts ─────────────

  insertAccount(account: NewAccount): Account {
    const { productId, platform, label, role, email, mailboxId, profileId, viaAccountId, access, kind } = account
    const id = newId()
    // The prefix makes the browser session persistent: cookies survive restarts.
    const partition = `persist:ppd-account-${id}`
    this.db
      .prepare(
        "INSERT INTO accounts (id, product_id, platform, label, identity, partition, status, created_at, role_name, role_voice, email, mailbox_id, profile_id, via_account_id, access, kind) VALUES (?, ?, ?, ?, NULL, ?, 'login_required', ?, ?, ?, ?, ?, ?, ?, ?, ?)"
      )
      .run(id, productId, platform, label, partition, this.clock.now().toISOString(), role?.name ?? null, role?.voice ?? null, email, mailboxId, profileId, viaAccountId, access, kind)
    return this.repos.account(id)
  }

  setAccountKind(id: string, kind: string | null): Account {
    this.db.prepare('UPDATE accounts SET kind = ? WHERE id = ?').run(kind, id)
    return this.repos.account(id)
  }

  renameAccount(id: string, label: string): Account {
    this.db.prepare('UPDATE accounts SET label = ? WHERE id = ?').run(label, id)
    return this.repos.account(id)
  }

  setAccountBrowser(id: string, browser: 'internal' | 'chrome'): Account {
    this.db.prepare('UPDATE accounts SET browser = ? WHERE id = ?').run(browser, id)
    return this.repos.account(id)
  }

  setAccountAccess(id: string, access: AccountAccess, viaAccountId: string | null, kind: string | null): Account {
    // The place a key named belongs to the key's way of working: after a change the account holds no place until its next check says one.
    this.db.prepare('UPDATE accounts SET access = ?, via_account_id = ?, kind = ?, identity_id = NULL, identity_url = NULL WHERE id = ?').run(access, viaAccountId, kind, id)
    return this.repos.account(id)
  }

  setAccountVia(id: string, viaAccountId: string | null): Account {
    this.db.prepare('UPDATE accounts SET via_account_id = ? WHERE id = ?').run(viaAccountId, id)
    return this.repos.account(id)
  }

  /** The accounts that sign in through this one. */
  accountsSigningInVia(id: string): Account[] {
    return this.repos.listAccounts().filter((a) => a.signsInVia === id)
  }

  /** Sets, changes or (null) removes the role of a login. */
  setRole(id: string, role: AccountRole | null): Account {
    this.db.prepare('UPDATE accounts SET role_name = ?, role_voice = ? WHERE id = ?').run(role?.name ?? null, role?.voice ?? null, id)
    return this.repos.account(id)
  }

  setEmail(id: string, email: string | null, mailboxId: string | null): Account {
    this.db.prepare('UPDATE accounts SET email = ?, mailbox_id = ? WHERE id = ?').run(email, mailboxId, id)
    return this.repos.account(id)
  }

  /** The name the account signs in with; not a secret (the password is only in the vault). */
  setLoginName(id: string, loginName: string | null): Account {
    this.db.prepare('UPDATE accounts SET login_name = ? WHERE id = ?').run(loginName, id)
    return this.repos.account(id)
  }

  /** When a sign-in with the saved password was last tried, or null. Limits automatic sign-ins to one per hour. */
  lastLoginAttempt(id: string): string | null {
    const row = this.db.prepare('SELECT last_login_attempt_at AS v FROM accounts WHERE id = ?').get(id) as { v: string | null } | undefined
    return row?.v ?? null
  }

  markLoginAttempt(id: string, at: string): void {
    this.db.prepare('UPDATE accounts SET last_login_attempt_at = ? WHERE id = ?').run(at, id)
  }

  // ───────────── mailboxes and their messages ─────────────

  listMailboxes(hasPassword?: (id: string) => boolean, hasWebPassword?: (id: string) => boolean): Mailbox[] {
    return this.mail.listMailboxes(hasPassword, hasWebPassword)
  }

  insertMailbox(address: string, hasPassword?: (id: string) => boolean, hasWebPassword?: (id: string) => boolean): Mailbox {
    return this.mail.insertMailbox(address, hasPassword, hasWebPassword)
  }

  updateMailboxImap(id: string, patch: MailboxImapSettings): void {
    this.mail.updateMailboxImap(id, patch)
  }

  setMailboxImapStatus(id: string, status: MailboxImapStatus, error: string | null, syncedAt?: string): void {
    this.mail.setMailboxImapStatus(id, status, error, syncedAt)
  }

  deleteMailbox(id: string): void {
    this.mail.deleteMailbox(id)
  }

  latestMailboxUid(mailboxId: string): number | null {
    return this.mail.latestMailboxUid(mailboxId)
  }

  upsertMailMessage(msg: NewMailMessage): boolean {
    return this.mail.upsertMailMessage(msg)
  }

  listMailMessages(filter: MailFilter): StoredMailRow[] {
    return this.mail.listMailMessages(filter)
  }

  getMailMessage(id: string): StoredMailRow | null {
    return this.mail.getMailMessage(id)
  }

  setMailUnread(id: string, unread: boolean): StoredMailRow | null {
    return this.mail.setMailUnread(id, unread)
  }

  // ───────────── profiles (DEC-019) ─────────────

  /** A profile and the names of its picture and cover files, or null when there is none with this id. */
  profile(id: string): StoredProfile | null {
    return this.profiles.profile(id)
  }

  listProfiles(): Profile[] {
    return this.profiles.listProfiles()
  }

  insertProfile(data: NewProfile): Profile {
    return this.profiles.insertProfile(data)
  }

  saveProfile(id: string, data: ProfileData): Profile {
    return this.profiles.saveProfile(id, data)
  }

  deleteProfile(id: string): void {
    this.profiles.deleteProfile(id)
  }

  /** The logins that belong to a profile: at most one per platform. */
  accountsOfProfile(profileId: string): Account[] {
    return this.repos.listAccounts().filter((a) => a.profileId === profileId)
  }

  setAccountProfile(accountId: string, profileId: string | null): Account {
    this.db.prepare('UPDATE accounts SET profile_id = ? WHERE id = ?').run(profileId, accountId)
    return this.repos.account(accountId)
  }

  deleteAccount(id: string): void {
    this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
  }

  /**
   * Records the outcome of a login check. A logout clears `identity` (nobody is signed in) but keeps `last_identity`:
   * the account that is expected to be signed in, so a later sign-in as somebody else is still noticed.
   * `check`: when provided, stores when the check ran and what was seen; `null` clears them (e.g. after switching browser).
   */
  setLogin(id: string, status: AccountStatus, identity: string | null, check?: { checkedAt: string; signal: string } | null): Account {
    if (check === null) {
      this.db
        .prepare('UPDATE accounts SET status = ?, identity = ?, last_identity = COALESCE(?, last_identity), last_checked_at = NULL, last_check_signal = NULL WHERE id = ?')
        .run(status, identity, identity, id)
    } else if (check !== undefined) {
      this.db
        .prepare('UPDATE accounts SET status = ?, identity = ?, last_identity = COALESCE(?, last_identity), last_checked_at = ?, last_check_signal = ? WHERE id = ?')
        .run(status, identity, identity, check.checkedAt, check.signal.slice(0, 300), id)
    } else {
      this.db.prepare('UPDATE accounts SET status = ?, identity = ?, last_identity = COALESCE(?, last_identity) WHERE id = ?').run(status, identity, identity, id)
    }
    return this.repos.account(id)
  }

  /**
   * Records the place the account's key names (`LoginState.identityId` / `identityUrl`). Kept across a refused key, like `last_identity`: it is the
   * place the account is expected to hold.
   */
  setIdentityPlace(id: string, identityId: string | null, identityUrl: string | null): void {
    this.db.prepare('UPDATE accounts SET identity_id = ?, identity_url = ? WHERE id = ?').run(identityId, identityUrl, id)
  }

  /** The number and address of the place the account's key names, when a check has said them. */
  identityPlace(id: string): { id: string; url: string | null } | null {
    const row = this.db.prepare('SELECT identity_id AS id, identity_url AS url FROM accounts WHERE id = ?').get(id) as { id: string | null; url: string | null } | undefined
    return row?.id ? { id: row.id, url: row.url } : null
  }

  /** Another account of the platform that holds the place with this number, or null. */
  accountHolding(platform: string, identityId: string, exceptAccountId: string): Account | null {
    const row = this.db.prepare('SELECT id FROM accounts WHERE platform = ? AND identity_id = ? AND id <> ? ORDER BY created_at LIMIT 1').get(platform, identityId, exceptAccountId) as { id: string } | undefined
    return row ? this.repos.account(row.id) : null
  }

  /** The identity most recently seen signed in (kept across logouts), or null if none was ever confirmed. */
  lastIdentity(id: string): string | null {
    const row = this.db.prepare('SELECT last_identity AS v FROM accounts WHERE id = ?').get(id) as { v: string | null } | undefined
    return row?.v ?? null
  }

  channelsOfAccount(accountId: string): Channel[] {
    return this.repos.listChannels().filter((c) => c.accountId === accountId)
  }

  // ───────────── channels ─────────────

  findDuplicate(productId: string, accountId: string, target: string): Channel | null {
    return this.repos.listChannels().find((c) => c.productId === productId && c.accountId === accountId && c.target === target) ?? null
  }

  /** Another channel of the product at this address, whatever account it works through, or null. */
  findByAddress(productId: string, url: string, exceptChannelId: string): Channel | null {
    return this.repos.listChannels().find((c) => c.productId === productId && c.id !== exceptChannelId && c.url === url) ?? null
  }

  /** How the last account check of the channel ended and whose profile link it saw (DEC-105), or null when none was made. */
  lastAccountCheck(channelId: string): { passed: boolean; seenUrl: string | null } | null {
    const row = this.db.prepare('SELECT check_passed AS passed, seen_url AS url FROM channel_identities WHERE channel_id = ? AND checked_at IS NOT NULL').get(channelId) as { passed: number | null; url: string | null } | undefined
    return row ? { passed: row.passed === 1, seenUrl: row.url } : null
  }

  insertChannel(input: NewChannel): Channel {
    const id = newId()
    this.db
      .prepare(
        `INSERT INTO channels (id, product_id, account_id, platform, connector_id, target, name, url, mode, settings_json, capabilities_json, status, status_detail, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'observe', ?, ?, 'setup', ?, ?)`
      )
      .run(id, input.productId, input.accountId, input.platform, input.connectorId, input.target, input.name ?? null, input.url, toJson(input.settings), toJson(input.capabilities), input.statusDetail, this.clock.now().toISOString())
    return this.repos.channel(id)
  }

  updateChannel(id: string, patch: ChannelPatch): Channel {
    const changes = (Object.keys(CHANNEL_COLUMNS) as (keyof ChannelPatch)[]).flatMap((field) => columnChange(patch, field))
    if (changes.length > 0) {
      const sets = changes.map(({ column }) => `${column} = ?`).join(', ')
      this.db.prepare(`UPDATE channels SET ${sets} WHERE id = ?`).run(...changes.map(({ value }) => value), id)
    }
    return this.repos.channel(id)
  }

  /**
   * Puts a channel on another account or address (`ChannelService.setAccount`, `useAccountAddress`). Only the channel's row changes: its discussions,
   * drafts, sends and plan are tied to its id and stay. `baselineDoneAt: null` makes the next read a first look again.
   */
  relocateChannel(id: string, place: ChannelPlace): Channel {
    const resets = `${place.baselineDoneAt === null ? ', baseline_done_at = NULL' : ''}${place.inboxBaselineDoneAt === null ? ', inbox_baseline_done_at = NULL' : ''}`
    this.db.transaction(() => {
      this.db
        .prepare(`UPDATE channels SET account_id = ?, connector_id = ?, target = ?, url = ?, capabilities_json = ?, status = ?, status_detail = ?${resets} WHERE id = ?`)
        .run(place.accountId, place.connectorId, place.target, place.url, toJson(place.capabilities), place.status, place.statusDetail.slice(0, 500), id)
      if (place.forgetSchedule) this.db.prepare('DELETE FROM scheduler_state WHERE channel_id = ?').run(id)
    })()
    return this.repos.channel(id)
  }

  /** Whether a run of the channel (a read, an assessment) is working now: it works with the channel's account and address as they were. */
  hasRunningRun(channelId: string): boolean {
    return this.db.prepare("SELECT 1 FROM runs WHERE channel_id = ? AND status = 'running' LIMIT 1").get(channelId) !== undefined
  }

  /** How many posts of the channel the platform holds to publish at their time (DEC-077): the account that handed them over is the only one that reaches them. */
  postsHeldByPlatform(channelId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM platform_schedules WHERE channel_id = ?').get(channelId) as { n: number }).n
  }

  deleteChannel(id: string): void {
    this.db.prepare('DELETE FROM channels WHERE id = ?').run(id)
  }

  /** When the latest send of the channel was attempted, whatever its result, or null if it never sent: the account's hourly and daily limits count it. */
  latestSendAt(channelId: string): string | null {
    const row = this.db
      .prepare('SELECT MAX(a.attempted_at) AS at FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id WHERE o.channel_id = ?')
      .get(channelId) as { at: string | null }
    return row.at
  }

  /** Sends whose result is not known: removing the channel would erase the only record of a possibly published message. */
  unresolvedSends(channelId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM send_actions a JOIN opportunities o ON o.id = a.opportunity_id
         WHERE o.channel_id = ? AND a.state IN ('sending', 'unknown')`
      )
      .get(channelId) as { n: number }
    return row.n
  }
}
