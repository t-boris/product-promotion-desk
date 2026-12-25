// Whether an account is signed in, and as whom: the checks that look, and what is recorded of what they saw.

import { ApiError } from '../../shared/api'
import type { Account, BrowserLoginCheck, Channel } from '../../shared/types'
import { DEFAULT_CHANNEL_SETTINGS } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type Connector, type ConnectorContext, type LoginState } from '../ports'
import { accountOf, connectorOf } from './account-lookup'
import { blankCapabilities } from './capabilities'
import { browserError } from './errors'
import { loginCheckNote, loginOutcome, type LoginOutcome } from './login'
import { connectorForPlatform } from './platforms'
import { addressOnPlatform, presetFor } from './presets'
import type { ChannelsStore } from './store'

const ACCOUNT_CHANGED_DETAIL = 'The signed-in account changed; review before sending'

/** What the check of an account's browser says to the owner. */
function browserLoginDetail(state: LoginState, outcome: LoginOutcome): string {
  if (state.captcha || !state.loggedIn) return outcome.detail
  return outcome.identity ? `Signed in in browser as ${outcome.identity}.` : 'Signed in in browser.'
}

/** Whether somebody else is signed in than who was expected; not when either of them is not known. */
const isAnotherIdentity = (expected: string | null, seen: string | null): boolean => Boolean(expected && seen && expected !== seen)

export class AccountLogin {
  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    /** Called when a check finds an account signed out. */
    private readonly onSignedOut: (account: Account) => void
  ) {}

  /**
   * The owner closed their last window of the account: the sign-in is checked once, so nobody has to press "Check sign-in". Only a look: a saved
   * password is not tried here, the owner may just have closed the window on purpose. Not while the AI works on the account: a mission that is
   * refused after the owner used a sign-in page reads the sign-in itself when it ends, and two checks of one account at once would only crowd it.
   */
  async checkAfterWindow(accountId: string): Promise<void> {
    try {
      const account = accountOf(this.core, accountId)
      // An API account's status is driven by its API credentials, not by closing a companion browser window.
      if (account.access === 'api') return
      const connector = connectorOf(this.core, account)
      if (!connector) return
      if (this.core.services.agent?.working(account.id)) return
      this.applyLogin(account, await connector.checkLogin(this.probeContext(account, connector)), { signInAgain: false })
    } catch (error) {
      // The account may have been removed with its window open, or the app may be busy with it: nothing to report.
      if (!(error instanceof ApiError) && !(error instanceof TakeoverError)) {
        this.core.log.warn('accounts', `Could not check the sign-in after the browser window was closed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  /** A connector context for an account-level check: a real channel of the account, else a placeholder for its sign-in page. */
  private probeContext(account: Account, connector: Connector): ConnectorContext {
    return this.contextOn(this.store.channelsOfAccount(account.id)[0] ?? this.placeholderChannel(account, connector), account)
  }

  private contextOn(channel: Channel, account: Account): ConnectorContext {
    return {
      channel,
      account,
      session: this.core.browser.session(account),
      // Only the verifier, exactly as core.connectorContext() hands it out: issuing tickets stays with the SendGate.
      tickets: { assertValid: (ticket, expect) => this.core.tickets.assertValid(ticket, expect) },
      clock: this.core.clock,
      ...this.core.apiAccess(account)
    }
  }

  private placeholderChannel(account: Account, connector: Connector): Channel {
    const url = presetFor(account.platform)?.loginUrl ?? connector.loginUrl()
    if (!url) {
      throw new ApiError('invalid_input', 'Connect a channel on this site first: the app needs to know which site to check the sign-in on.')
    }
    return {
      id: `probe:${account.id}`,
      productId: '',
      accountId: account.id,
      platform: account.platform,
      connectorId: connector.id,
      target: '',
      url,
      mode: 'observe',
      settings: structuredClone(DEFAULT_CHANNEL_SETTINGS),
      capabilities: blankCapabilities(),
      status: 'setup',
      statusDetail: '',
      baselineDoneAt: null,
      lookedBackAt: null,
      lastRunAt: null,
      lastSuccessAt: null,
      nextCheckAt: null,
      plan: null,
      reads: true,
      watchedInBrowser: false,
      createdAt: this.core.clock.now().toISOString()
    }
  }

  /**
   * Read-only browser sign-in check for an account's web browser session.
   * Used by API accounts that also maintain parallel browser access so checking the browser never alters API status or identity.
   */
  async checkBrowserLogin(accountId: unknown): Promise<BrowserLoginCheck> {
    const account = accountOf(this.core, accountId)
    const browserConnector = connectorForPlatform(this.core.connectors, account.platform, 'browser')
    if (!browserConnector) {
      throw new ApiError('no_connector', `No web browser connector is available for ${account.platform}.`)
    }
    const ctx = this.contextOn(this.channelForBrowserCheck(account, browserConnector), account)
    try {
      const state = await browserConnector.checkLogin(ctx)
      const outcome = loginOutcome(state)
      return { loggedIn: state.loggedIn && !state.captcha, identity: outcome.identity, captcha: state.captcha, detail: browserLoginDetail(state, outcome) }
    } catch (error) {
      const failure = browserError(error, { code: 'login_check_failed', message: (reason) => `Could not check browser sign-in: ${reason}` })
      if (failure.code !== 'browser_busy') this.core.log.warn('accounts', failure.message)
      throw failure
    }
  }

  /** An API account's channel may have an address only its API knows: its browser is checked on the sign-in page, when the platform has one. */
  private channelForBrowserCheck(account: Account, connector: Connector): Channel {
    const signInPage = presetFor(account.platform)?.loginUrl || connector.loginUrl()
    if (account.access === 'api' && signInPage) return this.placeholderChannel(account, connector)
    return this.store.channelsOfAccount(account.id)[0] ?? this.placeholderChannel(account, connector)
  }

  /** Checks whether the account is signed in and records status and confirmed identity. */
  /** `signInAgain: false`: a check that is part of something else (an AI mission) must not start the automatic sign-in on its own. */
  async checkLogin(accountId: unknown, options: { signInAgain?: boolean } = {}): Promise<Account> {
    const account = accountOf(this.core, accountId)
    const connector = connectorOf(this.core, account)
    if (!connector) throw new ApiError('no_connector', `No connector is available for ${account.platform}.`)
    const ctx = this.probeContext(account, connector)
    try {
      const state = await connector.checkLogin(ctx)
      const checked = this.applyLogin(account, state, options)
      // What the check saw, in its own words, whenever it did not end "signed in": a status that stays "sign-in needed" gives no other trace of why.
      if (checked.status !== 'ready') this.core.log.info('accounts', `Sign-in check of ${account.label}: ${checked.lastCheckSignal ?? loginOutcome(state).detail}`)
      return checked
    } catch (error) {
      const failure = browserError(error, { code: 'login_check_failed', message: (reason) => `Could not check the sign-in: ${reason}` })
      if (failure.code !== 'browser_busy') this.core.log.warn('accounts', failure.message)
      throw failure
    }
  }

  /**
   * Another person's account is signed in where the confirmed one used to be: everything this account does on the
   * person's behalf waits for a look. (Approvals bound to the old identity are invalidated separately, by the hash.)
   */
  private holdChannelsForReview(account: Account): void {
    for (const channel of this.store.channelsOfAccount(account.id)) {
      this.store.updateChannel(channel.id, { status: 'needs_user', statusDetail: ACCOUNT_CHANGED_DETAIL })
    }
  }

  /** Records a login state seen by any check; emits the changes that put the account on the attention list. */
  applyLogin(account: Account, seen: LoginState, options: { signInAgain?: boolean } = {}): Account {
    const { state, held } = this.oneAccountPerPlace(account, seen)
    const outcome = loginOutcome(state)
    const expected = this.expectedIdentity(account)
    const updated = this.store.setLogin(account.id, outcome.status, outcome.identity, {
      checkedAt: this.core.clock.now().toISOString(),
      signal: held ?? loginCheckNote(state, account.access)
    })
    const switched = isAnotherIdentity(expected, outcome.identity)
    if (switched) {
      this.core.log.warn('accounts', `${account.label} is now signed in as ${outcome.identity} (it was ${expected}).`)
      this.holdChannelsForReview(account)
    }
    if (account.status !== updated.status || account.identity !== updated.identity) {
      this.core.log.info('accounts', `${account.label}: ${held ?? outcome.detail}`)
    }
    if (switched) this.core.events.changed('channels')
    this.core.events.changed('accounts', 'attention')
    if (updated.status === 'login_required' && options.signInAgain !== false) this.onSignedOut(updated)
    return updated
  }

  /** The account that is expected to be signed in: the last one seen, which survives a logout in between. */
  private expectedIdentity(account: Account): string | null {
    return this.store.lastIdentity(account.id) ?? account.identity
  }

  /**
   * One place, one account: a key that names a Page or profile another account of the platform already holds does not make this account ready
   * (two accounts with one Page would post as it from two places, and the owner could not tell which channel is whose). The place a key names
   * is remembered for the next check and for the channels of the account.
   */
  private oneAccountPerPlace(account: Account, state: LoginState): { state: LoginState; held: string | null } {
    if (!state.loggedIn || !state.identityId) return { state, held: null }
    const holder = this.store.accountHolding(account.platform, state.identityId, account.id)
    if (holder) {
      // The platform took the key; it is this application that does not, so it says so in its own words. The key is no longer of the place the
      // account held before, so it holds none now.
      this.store.setIdentityPlace(account.id, null, null)
      const place = state.identity ? `“${state.identity}”` : 'a place'
      return {
        state: { loggedIn: false, identity: null, captcha: false, signal: `the key is of ${place}, which ${holder.label} already holds` },
        held: `Held by ${holder.label}: this key is of ${place}, which that account already holds. Save the key of another one here, or use ${holder.label}.`
      }
    }
    // The address comes from the platform; it is kept only when it is a page of the platform's own site.
    const preset = presetFor(account.platform)
    const url = state.identityUrl && /^https:\/\//i.test(state.identityUrl) && preset && addressOnPlatform(preset, state.identityUrl) ? state.identityUrl : null
    this.store.setIdentityPlace(account.id, state.identityId, url)
    return { state, held: null }
  }
}
