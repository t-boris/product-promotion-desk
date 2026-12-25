// Accounts: one persistent browser identity per account, shareable by several channels and products (REQ-002).
// Passwords are typed by the person on the site's own page; nothing here reads, requests or stores credentials.

// This file keeps the library of accounts itself; the browser of an account, its sign-in and the switch to the platform's API have files of their own.

import { ApiError } from '../../shared/api'
import { isPersonalHumanAccount, withDefaultPersonalMix } from '../../shared/personal-account'
import type { Account, AccountAccess, AccountRole, BrowserChoice, BrowserLoginCheck, BrowserState, PageReport, Product } from '../../shared/types'
import type { Core } from '../core'
import type { LoginState } from '../ports'
import { apiKeyKey, passwordKey } from '../vault'
import { switchAccess } from './account-access'
import { AccountBrowser } from './account-browser'
import { AccountLogin } from './account-login'
import { accountOf } from './account-lookup'
import { assertAccessOffered, assertKnownPlatform, knownMailbox, parseKind, parseLabel, profileFor, signInThrough } from './account-rules'
import { canForget } from './browser-abilities'
import { found, requireText } from './errors'
import { MAILBOX_BROWSER_ID_PREFIX, parseEmail } from './mailboxes'
import { presetFor } from './presets'
import { parseRole, sameRoleName } from './roles'
import type { ChannelsStore } from './store'

export class AccountsService {
  /** Called when a check finds an account signed out, so a saved password can sign it in again (DEC-014). */
  onSignedOut: ((account: Account) => void) | null = null
  private readonly browser: AccountBrowser
  private readonly login: AccountLogin

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore
  ) {
    this.browser = new AccountBrowser(core, store)
    this.login = new AccountLogin(core, store, (account) => this.onSignedOut?.(account))
    core.browser.onUserWindowChange = (accountId, change) => this.userWindowChanged(accountId, change)
    core.browser.onPageNote = (accountId, note) => this.browser.pageNote(accountId, note)
  }

  /** Every account: they are one library, shared by all products (DEC-015). */
  list(): Account[] {
    return this.core.repos.listAccounts()
  }

  account(id: unknown): Account {
    return accountOf(this.core, id)
  }

  /** An account has its own login and browser session and is not tied to a product (DEC-015); `productId` only records what it was made for. */
  create(args: { productId?: string; platform: string; label: string; role?: AccountRole | null; email?: string | null; mailboxId?: string | null; profileId?: string | null; signsInVia?: string | null; access?: AccountAccess; kind?: string | null }): Account {
    const product = this.productOf(args.productId)
    const platform = requireText(args.platform, 'The platform').toLowerCase()
    const label = parseLabel(args.label)
    assertKnownPlatform(this.core, platform)
    const role = parseRole(args.role)
    const email = args.email ? parseEmail(args.email) : null
    const mailboxId = email && args.mailboxId ? knownMailbox(this.store, args.mailboxId) : null
    const profileId = args.profileId ? profileFor(this.store, args.profileId, platform, null) : null
    const access: AccountAccess = args.access === 'api' ? 'api' : 'browser'
    // An account worked through the platform's API signs in nowhere: it has a key, and no other account to sign in through (Threads, DEC-080).
    const via = access === 'api' ? null : signInThrough(this.core, platform, args.signsInVia, profileId)
    assertAccessOffered(this.core, platform, args.access)
    const kind = parseKind(this.core, platform, access, args.kind)
    const account = this.store.insertAccount({ productId: product?.id ?? null, platform, label, role, email, mailboxId, profileId, viaAccountId: via, access, kind })
    this.core.log.info('accounts', this.createdLine(account, product, role))
    this.core.events.changed('accounts', 'attention')
    return account
  }

  private productOf(id: string | null | undefined): Product | null {
    if (id === undefined || id === null) return null
    const productId = requireText(id, 'The product')
    return found(() => this.core.repos.product(productId), 'The product')
  }

  private createdLine(account: Account, product: Product | null, role: AccountRole | null): string {
    const { label, platform, email, signsInVia: via } = account
    return `Account created${product ? ` for "${product.name}"` : ''}: ${label} (${platform})${role ? `, role "${role.name}"` : ''}${email ? `, e-mail ${email}` : ''}${via ? `, signs in through ${this.account(via).label}` : ''}. Sign in through the account browser.`
  }

  /** Enables the default non-promotional personal-post rhythm on channels of a newly-personal account when not yet configured. */
  private ensurePersonalMixOnChannels(account: Account): boolean {
    const profileKind = account.profileId ? (this.store.profile(account.profileId)?.profile.kind ?? null) : null
    if (!isPersonalHumanAccount(account, profileKind)) return false
    let updatedAny = false
    for (const ch of this.store.channelsOfAccount(account.id)) {
      const nextMix = withDefaultPersonalMix(ch.settings.mix, account, profileKind)
      if (nextMix.length === ch.settings.mix.length) continue
      this.store.updateChannel(ch.id, { settings: { ...ch.settings, mix: nextMix } })
      updatedAny = true
    }
    return updatedAny
  }

  /** Says what kind of account this is on its platform (DEC-074), or takes the answer back (null). It changes the steps shown for the account, nothing else. */
  setKind(args: { accountId: string; kind: string | null }): Account {
    const account = this.account(args.accountId)
    const kind = parseKind(this.core, account.platform, account.access, args.kind)
    if (kind === account.kind) return account
    const updated = this.store.setAccountKind(account.id, kind)
    const mixAdded = this.ensurePersonalMixOnChannels(updated)
    this.core.log.info('accounts', `${account.label}: kind of account ${kind ?? 'not said'}.`)
    this.core.events.changed(...(mixAdded ? (['accounts', 'channels'] as const) : (['accounts'] as const)))
    return updated
  }

  /** Changes the name of an account (the one the owner reads in lists and headers); the same rules as when it is made. */
  rename(args: { accountId: string; label: string }): Account {
    const account = this.account(args.accountId)
    const label = parseLabel(args.label)
    if (label === account.label) return account
    const updated = this.store.renameAccount(account.id, label)
    this.core.log.info('accounts', `Account ${account.label} renamed to ${label}.`)
    this.core.events.changed('accounts', 'attention')
    return updated
  }

  /** Changes the account this one signs in through (DEC-027). */
  setSignInVia(args: { accountId: string; viaAccountId: string }): Account {
    const account = this.account(args.accountId)
    if (!presetFor(account.platform)?.signsInWith) throw new ApiError('invalid_input', `${account.label} has its own credentials; it does not sign in through another account.`)
    const via = signInThrough(this.core, account.platform, args.viaAccountId, account.profileId)
    if (via === account.signsInVia) return account
    // A sign-in that is running has already taken the password of the account it was started with.
    if (this.core.services.agent?.working(account.id)) throw new ApiError('agent_running', `The AI is working on ${account.label}. Change the account it signs in through when it is done.`)
    const updated = this.store.setAccountVia(account.id, via)
    this.core.log.info('accounts', `${account.label} now signs in through ${via ? this.account(via).label : 'no account'}.`)
    this.core.events.changed('accounts', 'attention')
    return updated
  }

  /** Puts a login into a profile (the person it is), or takes it out (null). */
  setProfile(args: { accountId: string; profileId: string | null }): Account {
    const account = this.account(args.accountId)
    const profileId = args.profileId ? profileFor(this.store, args.profileId, account.platform, account.id) : null
    if (profileId === account.profileId) return account
    const updated = this.store.setAccountProfile(account.id, profileId)
    const mixAdded = this.ensurePersonalMixOnChannels(updated)
    this.core.log.info('accounts', profileId ? `${account.label} now belongs to the profile "${this.store.profile(profileId)?.profile.label}".` : `${account.label} no longer belongs to a profile.`)
    this.core.events.changed(...(mixAdded ? (['accounts', 'channels'] as const) : (['accounts'] as const)))
    return updated
  }

  /** Sets, changes or clears (null) the e-mail address of an account (DEC-015). */
  setEmail(args: { accountId: string; email: string | null; mailboxId?: string | null }): Account {
    const account = this.account(args.accountId)
    const email = args.email === null || args.email === undefined || String(args.email).trim() === '' ? null : parseEmail(args.email)
    const mailboxId = email && args.mailboxId ? knownMailbox(this.store, args.mailboxId) : null
    if (email === account.email && mailboxId === account.mailboxId) return account
    const updated = this.store.setEmail(account.id, email, mailboxId)
    this.core.log.info('accounts', email ? `E-mail of ${account.label} set to ${email}.` : `E-mail of ${account.label} cleared.`)
    this.core.events.changed('accounts')
    return updated
  }

  /** Sets, changes or removes (null) the role of a login (DEC-010). The role belongs to the account, whichever product uses it. */
  setRole(args: { accountId: string; role: AccountRole | null }): Account {
    const account = this.account(args.accountId)
    if (account.profileId) throw new ApiError('role_from_profile', `${account.label} speaks as its profile does. Change the role in the profile.`)
    const role = parseRole(args.role)
    if (role) this.assertRoleFree(account, role)
    if (role?.name === account.role?.name && role?.voice === account.role?.voice) return account
    const updated = this.store.setRole(account.id, role)
    this.core.log.info('accounts', role ? `Role of ${account.label} set to "${role.name}".` : `Role of ${account.label} removed.`)
    this.core.events.changed('accounts')
    return updated
  }

  /** Two logins of one product on one platform may not play the same role: checked for every product that already uses this account. */
  private assertRoleFree(account: Account, role: AccountRole): void {
    for (const productId of new Set(this.store.channelsOfAccount(account.id).map((c) => c.productId))) {
      const clash = this.roleClash(productId, account.platform, account.id, role.name)
      if (clash) throw new ApiError('role_exists', `${clash.label}, another login of the same product on the same platform, already has the role "${clash.role?.name}". Give this login a different role name.`)
    }
  }

  /**
   * Another login that already plays `name` for this product on this platform, if there is one (compared without regard to
   * case). A product's logins are the accounts its channels use; the same role name may exist for different products.
   */
  /** `exceptChannelId`: a channel that is moving to `exceptAccountId` no longer counts for the login it leaves. */
  roleClash(productId: string, platform: string, exceptAccountId: string, name: string, exceptChannelId?: string): Account | undefined {
    const used = new Set(this.core.repos.listChannels().filter((c) => c.productId === productId && c.platform === platform && c.id !== exceptChannelId).map((c) => c.accountId))
    return this.core.repos.listAccounts().find((a) => a.id !== exceptAccountId && used.has(a.id) && a.role !== null && sameRoleName(a.role.name, name))
  }

  async remove(id: unknown): Promise<void> {
    const account = this.account(id)
    const dependents = this.store.accountsSigningInVia(account.id)
    if (dependents.length > 0) {
      throw new ApiError('in_use', `${dependents.map((a) => a.label).join(', ')} ${dependents.length === 1 ? 'signs' : 'sign'} in through ${account.label}. Remove ${dependents.length === 1 ? 'that account' : 'those accounts'} first.`)
    }
    const channels = this.store.channelsOfAccount(account.id)
    if (channels.length > 0) {
      const names = channels.map((c) => c.target).join(', ')
      throw new ApiError('in_use', `${account.label} is used by ${channels.length} channel${channels.length === 1 ? '' : 's'} (${names}). Remove them first.`)
    }
    if (canForget(this.core.browser)) {
      try {
        await this.core.browser.forgetAccount(account)
      } catch (error) {
        // Leaving the account in place lets the person retry; silently keeping their cookies on disk would not.
        throw new ApiError('session_wipe_failed', `Could not erase the stored sign-in of ${account.label}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    this.store.deleteAccount(account.id)
    // The password goes with the account: a removed account leaves nothing in the vault.
    this.core.secrets.delete(passwordKey(account.id))
    this.core.secrets.delete(apiKeyKey(account.id))
    this.core.log.info('accounts', `Account removed: ${account.label}. Its stored browser session was erased.`)
    this.core.events.changed('accounts', 'attention')
  }

  /** Between working in a web browser and working through the platform's official API (account-access.ts). */
  setAccess(args: { accountId: string; access: AccountAccess; viaAccountId?: string | null }): Promise<Account> {
    return switchAccess(this.core, this.store, args)
  }

  // ───────────── the browser of an account (account-browser.ts) ─────────────

  setBrowser(args: { accountId: string; browser: BrowserChoice }): Promise<Account> {
    return this.browser.setBrowser(args)
  }

  resetBrowserSession(accountId: unknown): Promise<Account> {
    return this.browser.resetBrowserSession(accountId)
  }

  postSignInUrl(account: Account, explicitUrl?: string): string {
    return this.browser.postSignInUrl(account, explicitUrl)
  }

  signInTarget(account: Account): { url: string; hosts: string[] } {
    return this.browser.signInTarget(account)
  }

  signUpTarget(account: Account): { url: string; hosts: string[] } {
    return this.browser.signUpTarget(account)
  }

  openBrowser(args: { accountId: string; url?: string }): Promise<{ tabId: string }> {
    return this.browser.openBrowser(args)
  }

  openAddress(args: { url: string; accountId?: string; channelId?: string }): Promise<{ tabId: string }> {
    return this.browser.openAddress(args)
  }

  browseChannels(args: { accountId: string; address?: string }): Promise<{ tabId: string }> {
    return this.browser.browseChannels(args)
  }

  currentPage(accountId: unknown): Promise<{ url: string; title: string; trimmed: boolean } | null> {
    return this.browser.currentPage(accountId)
  }

  takeControl(accountId: unknown): void {
    this.browser.takeControl(accountId)
  }

  releaseControl(accountId: unknown): void {
    this.browser.releaseControl(accountId)
  }

  browserState(accountId: unknown): BrowserState {
    return this.browser.browserState(accountId)
  }

  pageReport(accountId: unknown): Promise<PageReport | null> {
    return this.browser.pageReport(accountId)
  }

  showBrowser(accountId: unknown): { shown: boolean } {
    return this.browser.showBrowser(accountId)
  }

  /** The owner's first window opened or their last one closed: the screen follows, and a closed last window means the owner is done on the site. */
  private userWindowChanged(accountId: string, change: 'opened' | 'closed'): void {
    this.core.events.changed('accounts')
    if (change === 'closed' && !accountId.startsWith(MAILBOX_BROWSER_ID_PREFIX)) void this.login.checkAfterWindow(accountId)
  }

  // ───────────── the sign-in of an account (account-login.ts) ─────────────

  checkBrowserLogin(accountId: unknown): Promise<BrowserLoginCheck> {
    return this.login.checkBrowserLogin(accountId)
  }

  checkLogin(accountId: unknown, options: { signInAgain?: boolean } = {}): Promise<Account> {
    return this.login.checkLogin(accountId, options)
  }

  applyLogin(account: Account, seen: LoginState, options: { signInAgain?: boolean } = {}): Account {
    return this.login.applyLogin(account, seen, options)
  }
}
