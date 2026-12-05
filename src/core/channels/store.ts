// Persistence for accounts and channels. Rows are mapped by the shared mappers in ../repos.

import type { Account, AccountAccess, Profile, ProfileKind, AccountRole, Mailbox, MailboxImapStatus, ProfileFields, ProfileGender, ProfileStatus, AccountStatus, Capability, Channel, ChannelMode, ChannelPlan, ChannelSettings, ChannelStatus } from '../../shared/types'
import { newId, toJson, type Db } from '../db/database'
import type { Clock } from '../ports'
import { mapMailbox, type Repos } from '../repos'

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

export class ChannelsStore {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly repos: Repos
  ) {}

  // ───────────── accounts ─────────────

  insertAccount(productId: string | null, platform: string, label: string, role: AccountRole | null = null, email: string | null = null, mailboxId: string | null = null, profileId: string | null = null, viaAccountId: string | null = null, access: AccountAccess = 'browser', kind: string | null = null): Account {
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

  listMailboxes(hasPassword: (id: string) => boolean = () => false, hasWebPassword: (id: string) => boolean = () => false): Mailbox[] {
    return (this.db.prepare('SELECT * FROM mailboxes ORDER BY created_at, rowid').all() as Record<string, unknown>[]).map((row) =>
      mapMailbox(row, hasPassword(row.id as string), hasWebPassword(row.id as string))
    )
  }

  insertMailbox(address: string, hasPassword: (id: string) => boolean = () => false, hasWebPassword: (id: string) => boolean = () => false): Mailbox {
    const id = newId()
    this.db.prepare("INSERT INTO mailboxes (id, address, kind, created_at) VALUES (?, ?, 'existing', ?)").run(id, address, this.clock.now().toISOString())
    return this.listMailboxes(hasPassword, hasWebPassword).find((m) => m.id === id) as Mailbox
  }

  updateMailboxImap(
    id: string,
    patch: { host: string | null; port: number; secure: boolean; user: string | null; webmailUrl: string | null; status: MailboxImapStatus; error: string | null }
  ): void {
    this.db
      .prepare('UPDATE mailboxes SET imap_host = ?, imap_port = ?, imap_secure = ?, imap_user = ?, webmail_url = ?, imap_status = ?, imap_error = ? WHERE id = ?')
      .run(patch.host, patch.port, patch.secure ? 1 : 0, patch.user, patch.webmailUrl, patch.status, patch.error, id)
  }

  setMailboxImapStatus(id: string, status: MailboxImapStatus, error: string | null, syncedAt?: string): void {
    if (syncedAt !== undefined) {
      this.db.prepare('UPDATE mailboxes SET imap_status = ?, imap_error = ?, last_synced_at = ? WHERE id = ?').run(status, error, syncedAt, id)
    } else {
      this.db.prepare('UPDATE mailboxes SET imap_status = ?, imap_error = ? WHERE id = ?').run(status, error, id)
    }
  }

  /** The addresses already given to accounts stay; only the link to the base mailbox is cut. */
  deleteMailbox(id: string): void {
    this.db.prepare('UPDATE accounts SET mailbox_id = NULL WHERE mailbox_id = ?').run(id)
    this.db.prepare('DELETE FROM mail_messages WHERE mailbox_id = ?').run(id)
    this.db.prepare('DELETE FROM mailboxes WHERE id = ?').run(id)
  }

  // ───────────── mail messages (header-only index, REQ-013, DEC-100) ─────────────

  latestMailboxUid(mailboxId: string): number | null {
    const row = this.db.prepare('SELECT MAX(uid) AS uid FROM mail_messages WHERE mailbox_id = ?').get(mailboxId) as { uid: number | null } | undefined
    return typeof row?.uid === 'number' ? row.uid : null
  }

  upsertMailMessage(msg: {
    mailboxId: string
    uid: number
    messageId: string | null
    fromAddress: string
    toAddress: string
    subject: string
    preview: string
    receivedAt: string
    unread: boolean
    fetchedAt: string
  }): boolean {
    const info = this.db
      .prepare(
        `INSERT INTO mail_messages (id, mailbox_id, uid, message_id, from_address, to_address, subject, preview, received_at, unread, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (mailbox_id, uid) DO NOTHING`
      )
      .run(newId(), msg.mailboxId, msg.uid, msg.messageId, msg.fromAddress, msg.toAddress, msg.subject, msg.preview, msg.receivedAt, msg.unread ? 1 : 0, msg.fetchedAt)
    return info.changes === 1
  }

  listMailMessages(filter: { mailboxId?: string; unreadOnly?: boolean; limit: number }): StoredMailRow[] {
    const where: string[] = []
    const params: (string | number)[] = []
    if (filter.mailboxId) {
      where.push('mailbox_id = ?')
      params.push(filter.mailboxId)
    }
    if (filter.unreadOnly) where.push('unread = 1')
    const sql = `SELECT * FROM mail_messages${where.length > 0 ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY received_at DESC, uid DESC LIMIT ?`
    return (this.db.prepare(sql).all(...params, filter.limit) as Record<string, unknown>[]).map(mapMailRow)
  }

  getMailMessage(id: string): StoredMailRow | null {
    const row = this.db.prepare('SELECT * FROM mail_messages WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? mapMailRow(row) : null
  }

  setMailUnread(id: string, unread: boolean): StoredMailRow | null {
    const info = this.db.prepare('UPDATE mail_messages SET unread = ? WHERE id = ?').run(unread ? 1 : 0, id)
    if (info.changes === 0) return null
    return this.getMailMessage(id)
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

  // ───────────── profiles (DEC-019) ─────────────

  private readProfile(row: Record<string, unknown>): { profile: Profile; pictureFile: string | null; coverFile: string | null } {
    const pictureFile = (row.picture_file as string | null) ?? null
    const coverFile = (row.cover_file as string | null) ?? null
    const json = <T>(text: unknown, fallback: T): T => {
      try {
        return JSON.parse(String(text || '')) as T
      } catch {
        return fallback
      }
    }
    return {
      pictureFile,
      coverFile,
      profile: {
        id: String(row.id),
        kind: row.kind === 'business' ? 'business' : 'personal',
        label: String(row.label),
        productId: (row.product_id as string | null) ?? null,
        role: row.role_name ? { name: String(row.role_name), voice: String(row.role_voice ?? '') } : null,
        platforms: json<string[]>(row.platforms_json, []),
        purpose: String(row.purpose),
        strategy: String(row.strategy),
        firstName: String(row.first_name),
        lastName: String(row.last_name),
        displayName: String(row.display_name),
        username: String(row.username),
        birthDate: String(row.birth_date),
        gender: row.gender as ProfileGender,
        place: String(row.place),
        about: String(row.about),
        website: String(row.website),
        pictureIdea: String(row.picture_idea),
        coverIdea: String(row.cover_idea ?? ''),
        reasons: json<Profile['reasons']>(row.reasons_json, {}),
        hasPicture: pictureFile !== null,
        hasCover: coverFile !== null,
        status: row.status as ProfileStatus,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at)
      }
    }
  }

  /** A profile and the names of its picture and cover files, or null when there is none with this id. */
  profile(id: string): { profile: Profile; pictureFile: string | null; coverFile: string | null } | null {
    const row = this.db.prepare('SELECT * FROM profiles WHERE id = ?').get(id) as Record<string, unknown> | undefined
    return row ? this.readProfile(row) : null
  }

  listProfiles(): Profile[] {
    return (this.db.prepare('SELECT * FROM profiles ORDER BY created_at').all() as Record<string, unknown>[]).map((row) => this.readProfile(row).profile)
  }

  /** A new, empty profile: the owner names it; the person or brand identity is proposed afterwards. */
  insertProfile(data: { kind: ProfileKind; label: string; productId: string | null; platforms: string[]; purpose: string }): Profile {
    const id = newId()
    const now = this.clock.now().toISOString()
    this.db
      .prepare("INSERT INTO profiles (id, kind, label, product_id, platforms_json, purpose, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'proposed', ?, ?)")
      .run(id, data.kind, data.label, data.productId, JSON.stringify(data.platforms), data.purpose, now, now)
    return (this.profile(id) as { profile: Profile }).profile
  }

  saveProfile(
    id: string,
    data: {
      kind: ProfileKind
      label: string
      productId: string | null
      role: AccountRole | null
      platforms: string[]
      purpose: string
      strategy: string
      fields: ProfileFields
      reasons: Profile['reasons']
      status: ProfileStatus
      pictureFile: string | null
      coverFile?: string | null
    }
  ): Profile {
    const f = data.fields
    const coverFile = data.coverFile === undefined ? (this.profile(id)?.coverFile ?? null) : data.coverFile
    this.db
      .prepare(
        `UPDATE profiles SET kind = ?, label = ?, product_id = ?, role_name = ?, role_voice = ?, platforms_json = ?, purpose = ?, strategy = ?, first_name = ?, last_name = ?, display_name = ?, username = ?,
           birth_date = ?, gender = ?, place = ?, about = ?, website = ?, picture_idea = ?, cover_idea = ?, reasons_json = ?, picture_file = ?, cover_file = ?, status = ?, updated_at = ? WHERE id = ?`
      )
      .run(
        data.kind,
        data.label,
        data.productId,
        data.role?.name ?? null,
        data.role?.voice ?? null,
        JSON.stringify(data.platforms),
        data.purpose,
        data.strategy,
        f.firstName,
        f.lastName,
        f.displayName,
        f.username,
        f.birthDate,
        f.gender,
        f.place,
        f.about,
        f.website,
        f.pictureIdea,
        f.coverIdea ?? '',
        JSON.stringify(data.reasons),
        data.pictureFile,
        coverFile,
        data.status,
        this.clock.now().toISOString(),
        id
      )
    return (this.profile(id) as { profile: Profile }).profile
  }

  deleteProfile(id: string): void {
    this.db.prepare('DELETE FROM profiles WHERE id = ?').run(id)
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
    const sets: string[] = []
    const values: unknown[] = []
    const add = (column: string, value: unknown): void => {
      sets.push(`${column} = ?`)
      values.push(value)
    }
    if (patch.connectorId !== undefined) add('connector_id', patch.connectorId)
    if (patch.url !== undefined) add('url', patch.url)
    if (patch.mode !== undefined) add('mode', patch.mode)
    if (patch.settings !== undefined) add('settings_json', toJson(patch.settings))
    if (patch.capabilities !== undefined) add('capabilities_json', toJson(patch.capabilities))
    if (patch.status !== undefined) add('status', patch.status)
    if (patch.statusDetail !== undefined) add('status_detail', patch.statusDetail.slice(0, 500))
    if (patch.plan !== undefined) add('plan_json', patch.plan === null ? null : toJson(patch.plan))
    if (patch.reads !== undefined) add('reads', patch.reads ? 1 : 0)
    if (patch.target !== undefined) add('target', patch.target)
    if (patch.name !== undefined) add('name', patch.name)
    if (patch.starredAt !== undefined) add('starred_at', patch.starredAt)
    if (patch.overviewHidden !== undefined) add('overview_hidden', patch.overviewHidden ? 1 : 0)
    if (patch.nextCheckAt !== undefined) add('next_check_at', patch.nextCheckAt)
    if (sets.length > 0) this.db.prepare(`UPDATE channels SET ${sets.join(', ')} WHERE id = ?`).run(...values, id)
    return this.repos.channel(id)
  }

  /**
   * Puts a channel on another account or address (`ChannelService.setAccount`, `useAccountAddress`). Only the channel's row changes: its discussions,
   * drafts, sends and plan are tied to its id and stay. `baselineDoneAt: null` makes the next read a first look again.
   */
  relocateChannel(
    id: string,
    place: {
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
  ): Channel {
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

export interface StoredMailRow {
  id: string
  mailboxId: string
  uid: number
  messageId: string | null
  fromAddress: string
  toAddress: string
  subject: string
  preview: string
  receivedAt: string
  unread: boolean
  fetchedAt: string
}

function mapMailRow(r: Record<string, unknown>): StoredMailRow {
  return {
    id: r.id as string,
    mailboxId: r.mailbox_id as string,
    uid: Number(r.uid),
    messageId: (r.message_id as string | null) ?? null,
    fromAddress: String(r.from_address ?? ''),
    toAddress: String(r.to_address ?? ''),
    subject: String(r.subject ?? ''),
    preview: String(r.preview ?? ''),
    receivedAt: String(r.received_at ?? ''),
    unread: Boolean(r.unread),
    fetchedAt: String(r.fetched_at ?? '')
  }
}
