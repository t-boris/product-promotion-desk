// The account check before every mission in an account's browser (DEC-105): what the application keeps of it per channel, and the check itself as the
// missions call it. Who a channel posts as is kept per CHANNEL, in its own table: the account's identity, which approvals are bound to, is never
// written here, so an approval made before a check still passes the gate as it did.

import type { ChannelAccountView, ChannelIdentity, ChannelPlace, IdentityHow, PlaceHow, SeenIdentity } from '../../shared/channel-account'
import type { Account, Channel } from '../../shared/types'
import type { Core } from '../core'
import { AiError, type AgentTask } from '../ports'
import {
  ACCOUNT_CHECK_TRUSTED_MS,
  addressIsProfile,
  describeIdentity,
  expectedIdentity,
  isSignInAddress,
  placeAddress,
  runAccountCheck,
  samePlace,
  type AccountCheckSetup,
  type AccountCheckVerdict
} from '../browser-agent/account-check'
import { onlyWatched, ownPlace } from '../pipeline/own-place'
import { found } from './errors'
import type { SignInService } from './sign-in'
import { webPlaces } from './web-places'

interface IdentityRow {
  name: string | null
  profile_url: string | null
  how: string | null
  set_at: string | null
  place_name: string | null
  rejected_name: string | null
  rejected_url: string | null
  checked_at: string | null
  check_passed: number | null
  check_result: string | null
  seen_name: string | null
  seen_url: string | null
}

/** What a mission gives the check: the account, the channel, the platform's hosts, the mission's own page, its lines, and one look of the AI. */
export interface AccountCheckInput {
  account: Account
  channelId: string
  hosts: string[]
  task: Pick<AgentTask, 'withAgentControl'>
  say: (line: string) => void
  look: (setup: AccountCheckSetup, prompt: string) => Promise<void>
  /** The owner asked for a check now ("Check the account now"): a pass of the last half hour is not taken on trust. */
  fresh?: boolean
  /** The owner's Stop of the run: nothing more is done once it fires, not even between two looks. */
  signal?: AbortSignal
}

/** A pass whose identity has no words of its own; also the run's summary of a check the owner asked for. */
export const CHECK_PASSED = 'The browser acts as the profile this channel posts as.'
const passedAs = (seen: SeenIdentity): string => `The browser acts as "${describeIdentity(seen)}", the profile this channel posts as.`
/** What the card of a page that is only watched says instead of the check's rows, and what the owner's "Check the account now" is refused with there. */
export const ONLY_WATCHED = 'This page is only watched: nothing is posted here, so there is no profile to check.'
const keptAs = (seen: SeenIdentity): string => `The browser acts as "${describeIdentity(seen)}": kept as the profile this channel posts as.`

/** What a check was made with, as its record needs it. */
interface CheckRun {
  accountId: string
  /** The session's identity count from before the check. */
  epoch: number
  hosts: string[]
  log: (line: string) => void
}

export class AccountCheckService {
  /** The checks that passed, by channel: trusted for half an hour, while the account's session moved by no sign-in, sign-out or switch page (DEC-038). */
  private readonly passes = new Map<string, { accountId: string; at: number; epoch: number }>()

  constructor(
    private readonly core: Core,
    private readonly signIn: Pick<SignInService, 'checkRefusal' | 'forCheck'>
  ) {}

  // ───────────────────────── what is kept ─────────────────────────

  private row(channelId: string): IdentityRow | null {
    return (this.core.db.prepare('SELECT * FROM channel_identities WHERE channel_id = ?').get(channelId) as IdentityRow | undefined) ?? null
  }

  /** Writes some columns of the channel's row, making the row when there is none. */
  private write(channelId: string, values: Partial<IdentityRow>): void {
    const columns = Object.keys(values) as (keyof IdentityRow)[]
    if (columns.length === 0) return
    this.core.db.prepare('INSERT OR IGNORE INTO channel_identities (channel_id) VALUES (?)').run(channelId)
    this.core.db.prepare(`UPDATE channel_identities SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE channel_id = ?`).run(...columns.map((column) => values[column] ?? null), channelId)
  }

  /** The other addresses of the channel's place, in the order they were learned. */
  places(channelId: string): ChannelPlace[] {
    const rows = this.core.db.prepare('SELECT address, how, learned_at FROM channel_places WHERE channel_id = ? ORDER BY learned_at, address').all(channelId) as { address: string; how: PlaceHow; learned_at: string }[]
    return rows.map((row) => ({ address: row.address, how: row.how, learnedAt: row.learned_at }))
  }

  /**
   * The other addresses of the place a mission goes to, when that is the channel's own address: a post to the channel. A reply goes to a thread, and a
   * thread is no place of the channel, so it gets none.
   */
  placesFor(channelId: string, destination: string): string[] {
    const channel = this.core.repos.channel(channelId)
    return samePlace(destination, channel.url) ? this.places(channelId).map((place) => place.address) : []
  }

  /** Keeps an address as another address of the channel's place. Never a sign-in page, never an address off the site, never the channel's own address. */
  private learnPlace(channel: Channel, address: string, how: PlaceHow, hosts: string[]): void {
    const place = placeAddress(address)
    if (place === null || samePlace(place, channel.url) || isSignInAddress(place)) return
    const host = new URL(place).hostname
    if (!hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))) return
    this.core.db.prepare('INSERT OR IGNORE INTO channel_places (channel_id, address, how, learned_at) VALUES (?, ?, ?, ?)').run(channel.id, place, how, this.core.clock.now().toISOString())
  }

  /** The hosts of the channel's site: where the check opens pages, presses and erases. */
  hostsOf(channel: Channel): string[] {
    return webPlaces(channel).hosts
  }

  /**
   * Why the owner's "Check the account now" cannot run for the channel, in a plain sentence; null when it can. An account connected only through its key
   * has no browser the application works in, an address that is no web page has no page to open, and on somebody else's page that is only watched
   * nobody acts, so there is no profile to check (live 2026-12-05: such a check could only end in "could not tell").
   */
  cannotCheckNow(channel: Channel, account: Account): string | null {
    if (onlyWatched(this.core, channel)) return ONLY_WATCHED
    if (account.access === 'api') return `${account.label} is connected through its key, not through a browser, so there is no browser to check.`
    if (this.hostsOf(channel).length === 0) return `The address of ${channel.target} is not a web page, so there is no page to check.`
    return null
  }

  /** Who the channel posts as now: told by its address (only on the owner's own place) or its account's login, else kept from a check. */
  expected(channel: Channel, account: Account): ChannelIdentity | null {
    const row = this.row(channel.id)
    const login = account.identity ?? (account.loginName && !account.loginName.includes('@') ? account.loginName : null)
    const kept = row && (row.how === 'first_check' || row.how === 'owner') && (row.name || row.profile_url) ? { name: row.name, profileUrl: row.profile_url, how: row.how as 'first_check' | 'owner' } : null
    return expectedIdentity({
      platform: channel.platform,
      // The one rule of whose place a channel is, asked here so the pure function stays free of the database.
      own: ownPlace(this.core, channel),
      url: channel.url,
      target: channel.target,
      accountIdentity: addressIsProfile(channel.platform) ? null : login,
      places: this.places(channel.id).map((place) => place.address),
      placeName: row?.place_name ?? null,
      kept
    })
  }

  /** What the channel page shows: the other addresses, who it posts as, and the last check. */
  view(channelId: unknown): ChannelAccountView {
    const channel = found(() => this.core.repos.channel(String(channelId)), 'The channel')
    const account = found(() => this.core.repos.account(channel.accountId), 'The account')
    const row = this.row(channel.id)
    const expected = this.expected(channel, account)
    return {
      places: this.places(channel.id),
      postsAs: expected ? { label: describeIdentity(expected), profileUrl: expected.profileUrl, how: expected.how } : null,
      canReject: expected !== null && expected.how !== 'target',
      onlyWatched: onlyWatched(this.core, channel),
      cannotCheck: this.cannotCheckNow(channel, account),
      lastCheck:
        row?.checked_at && row.check_result
          ? { at: row.checked_at, passed: row.check_passed === 1, result: row.check_result, seenName: row.seen_name, seenUrl: row.seen_url }
          : null
    }
  }

  /**
   * "Not this one": the owner says the channel does not post as the identity a check kept. It is forgotten and remembered as the one it is not; the next
   * check keeps whoever else the browser acts as, or stops and asks the owner to switch once in the account's browser.
   */
  notThisOne(channelId: unknown): ChannelAccountView {
    const channel = found(() => this.core.repos.channel(String(channelId)), 'The channel')
    const row = this.row(channel.id)
    if (row && (row.how === 'first_check' || row.how === 'owner') && (row.name || row.profile_url)) {
      this.write(channel.id, { rejected_name: row.name, rejected_url: row.profile_url, name: null, profile_url: null, how: null, set_at: null })
      this.passes.delete(channel.id)
      this.core.log.info('accounts', `The owner said ${channel.target} does not post as "${describeIdentity({ name: row.name, profileUrl: row.profile_url })}": the next account check looks again.`, channel.id)
      this.core.events.changed('channels')
    }
    return this.view(channel.id)
  }

  /**
   * The channel's address was corrected to another profile: everything a check kept was learned at the old address (the other addresses of that
   * place, the name its page showed, who the browser acted as there, a pass of the last half hour), so none of it says anything about the new one.
   */
  forgetChannel(channelId: string): void {
    this.core.db.prepare('DELETE FROM channel_places WHERE channel_id = ?').run(channelId)
    this.core.db.prepare('DELETE FROM channel_identities WHERE channel_id = ?').run(channelId)
    this.passes.delete(channelId)
  }

  // ───────────────────────── the check ─────────────────────────

  private trusted(channelId: string, accountId: string, epoch: number): boolean {
    const pass = this.passes.get(channelId)
    return pass !== undefined && pass.accountId === accountId && pass.epoch === epoch && this.core.clock.now().getTime() - pass.at < ACCOUNT_CHECK_TRUSTED_MS
  }

  /** The site's data was erased in the account's browser: no check of any channel of the account is trusted any more. */
  private forgetPasses(accountId: string): void {
    for (const [channelId, pass] of this.passes) if (pass.accountId === accountId) this.passes.delete(channelId)
  }

  /**
   * The check before a mission. Throws what the mission's own handling knows (the owner's Stop, the owner taking the browser); anything it can name is in
   * the verdict. The mission starts on the page the check left: the channel's own.
   */
  async check(input: AccountCheckInput): Promise<AccountCheckVerdict> {
    const { account, hosts } = input
    const channel = this.core.repos.channel(input.channelId)
    const session = this.core.browser.session(account)
    // Counted from before the check: a sign-in page the owner uses while it works makes the next mission check again.
    const epoch = session.identityEpoch()
    const row = this.row(channel.id)
    const rejected: SeenIdentity | null = row && (row.rejected_name || row.rejected_url) ? { name: row.rejected_name, profileUrl: row.rejected_url } : null
    const log = (line: string): void => this.core.log.info('accounts', `Account check of ${channel.target} (${account.label}): ${line}`, channel.id)
    const verdict = await runAccountCheck({
      task: input.task,
      platform: channel.platform,
      address: channel.url,
      own: ownPlace(this.core, channel),
      hosts,
      expected: () => this.expected(channel, account),
      rejected,
      accountIdentity: account.identity,
      trusted: !input.fresh && this.trusted(channel.id, account.id, epoch),
      learnPlace: (address, how) => this.learnPlace(channel, address, how, hosts),
      notePlaceName: (name) => this.write(channel.id, { place_name: name }),
      canSignIn: () => this.signIn.checkRefusal(account),
      signIn: () => this.signIn.forCheck(this.core.repos.account(account.id)),
      clearSite: async () => {
        const clear = this.core.browser.clearSiteData
        if (!clear) throw new Error('this browser cannot erase the data of one site')
        await clear.call(this.core.browser, account, hosts)
        this.forgetPasses(account.id)
      },
      look: input.look,
      ...(input.signal ? { signal: input.signal } : {}),
      sleep: this.core.sleep,
      say: input.say,
      log
    })
    // A run stopped while its check worked (the owner's Stop, or a look that gave way to the owner's post) keeps nothing: only a check that was let
    // finish is trusted for the next half hour, and a look stopped part of the way may not have seen what it says it saw.
    if (input.signal?.aborted) throw new AiError('cancelled', 'The account check was stopped.')
    this.record(channel, verdict, { accountId: account.id, epoch, hosts, log })
    return verdict
  }

  /** Keeps how the check ended: the channel shows it, and a pass is trusted for half an hour. A skipped check changes nothing that is kept. */
  private record(channel: Channel, verdict: AccountCheckVerdict, { accountId, epoch, hosts, log }: CheckRun): void {
    const now = this.core.clock.now()
    if (!verdict.passed) {
      this.passes.delete(channel.id)
      this.write(channel.id, { checked_at: now.toISOString(), check_passed: 0, check_result: verdict.message, seen_name: verdict.seen?.name ?? null, seen_url: verdict.seen?.profileUrl ?? null })
      log(`stopped. ${verdict.message}`)
      this.core.events.changed('channels')
      return
    }
    // A pass taken on trust is not a check: the half hour still counts from the check that was made, so trust never slides on from look to look.
    if (!verdict.skipped) this.passes.set(channel.id, { accountId, at: now.getTime(), epoch })
    if (verdict.skipped || !verdict.seen) {
      log('passed less than half an hour ago; the channel was opened and nothing asked to sign in.')
      return
    }
    const seen = verdict.seen
    let result = verdict.expected ? passedAs(seen) : CHECK_PASSED
    if (!verdict.expected) {
      // Nothing told who the channel posts as: the identity of this first good check is kept, and the one the owner refused is forgotten with it.
      const how: IdentityHow = 'first_check'
      this.write(channel.id, { name: seen.name, profile_url: seen.profileUrl, how, set_at: now.toISOString(), rejected_name: null, rejected_url: null })
      result = keptAs(seen)
    } else if (verdict.expected.how === 'target' && addressIsProfile(channel.platform) && seen.profileUrl) {
      // The profile link the check saw for the channel's own identity, at another address than the channel's: the same place, for the post mission.
      this.learnPlace(channel, seen.profileUrl, 'seen', hosts)
    }
    this.write(channel.id, { checked_at: now.toISOString(), check_passed: 1, check_result: result, seen_name: seen.name, seen_url: seen.profileUrl })
    log(`passed. ${result}`)
    this.core.events.changed('channels')
  }
}
