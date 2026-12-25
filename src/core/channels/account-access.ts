// Switching an account between working in a web browser and working through the platform's official API. Everything that could refuse the switch is looked
// at before anything is changed.

import { ApiError } from '../../shared/api'
import type { Account, AccountAccess, Channel } from '../../shared/types'
import type { Core } from '../core'
import type { Connector } from '../ports'
import { accountOf } from './account-lookup'
import { signInThrough } from './account-rules'
import { hasOpenUserWindow } from './browser-abilities'
import { blankCapabilities } from './capabilities'
import { BROWSER_BUSY } from './errors'
import { connectorForPlatform } from './platforms'
import { addressOnPlatform, handleOf, presetFor } from './presets'
import { refreshReads } from './reads'
import type { ChannelsStore } from './store'

/** A channel as it is after the switch: worked by the other connector, under the address and the name that one uses. */
interface Rebinding {
  channel: Channel
  connectorId: string
  url: string
  target: string
}

/** Where the switch leads: the way of working, and the connector that works the account's platform that way. */
interface SwitchTarget {
  platform: string
  access: AccountAccess
  connector: Connector
}

const modeName = (access: AccountAccess): string => (access === 'api' ? 'API' : 'browser')

/**
 * Switches an account between working in a web browser and working through the platform's official API.
 * Saved browser cookies, saved password, and saved API key all stay intact so switching back works cleanly.
 * Connected channels whose addresses match the target connector are re-bound and reset to `setup` for re-assessment;
 * if any channel has an incompatible address (for example, a Pinterest profile URL when switching to Pinterest API,
 * which requires a board URL) or an in-flight send, the switch refuses cleanly before modifying anything.
 */
export async function switchAccess(core: Core, store: ChannelsStore, args: { accountId: string; access: AccountAccess; viaAccountId?: string | null }): Promise<Account> {
  const account = accountOf(core, args.accountId)
  const { access } = args
  if (access !== 'browser' && access !== 'api') {
    throw new ApiError('invalid_input', 'An account works in its browser or through the platform\'s API.')
  }
  if (access === account.access) return account

  const connector = connectorForAccess(core, account.platform, access)
  if (core.services.agent?.working(account.id)) {
    throw new ApiError('agent_running', `The AI is working on ${account.label}. Switch its connection mode when it is done.`)
  }
  // The two ways are the only ones: an account that is not going to the browser is leaving it.
  const leavesBrowser = access === 'api'
  if (leavesBrowser) assertBrowserCanBeLeft(core, store, account)
  const via = access === 'browser' ? loginAfterSwitch(core, account, args.viaAccountId) : null
  // Validate EVERY connected channel before changing anything so a refusal leaves no half-migrated state.
  const rebindings = store.channelsOfAccount(account.id).map((channel) => rebindingOf(store, channel, { platform: account.platform, access, connector }))

  // Persist account mode change + channel re-bindings.
  store.setAccountAccess(account.id, access, via, null)
  const updated = store.setLogin(account.id, 'login_required', null, null)
  for (const rebinding of rebindings) rebind(core, store, rebinding, access)
  if (leavesBrowser) await releaseBrowser(core, account)

  core.log.info('accounts', switchedLine(account, access, rebindings.length))
  core.events.changed('accounts', 'channels', 'attention')
  return updated
}

function connectorForAccess(core: Core, platform: string, access: AccountAccess): Connector {
  const connector = connectorForPlatform(core.connectors, platform, access)
  if (connector) return connector
  throw new ApiError(
    'invalid_input',
    access === 'api' ? `The app has no API connection for "${platform}": this account works in its browser.` : `The app has no browser connection for "${platform}".`
  )
}

/** An account leaves its browser only when nobody uses it: not the owner, and no other account that signs in through this one. */
function assertBrowserCanBeLeft(core: Core, store: ChannelsStore, account: Account): void {
  if (core.browser.session(account).control().holder === 'user') {
    throw new ApiError('browser_busy', `${BROWSER_BUSY} Close or release the browser before switching to API.`)
  }
  if (hasOpenUserWindow(core.browser, account)) {
    throw new ApiError('browser_busy', 'A browser window of this account is open. Close it, then switch to API.')
  }
  const dependents = store.accountsSigningInVia(account.id)
  if (dependents.length > 0) {
    throw new ApiError(
      'in_use',
      `${dependents.map((a) => a.label).join(', ')} ${dependents.length === 1 ? 'signs' : 'sign'} in through ${account.label}. Switch ${dependents.length === 1 ? 'that account' : 'those accounts'} to API or choose another login first.`
    )
  }
}

/** The account to sign in through once the account works in its browser (DEC-027): the one the owner chose, else an obvious one; null when there is none. */
function loginAfterSwitch(core: Core, account: Account, chosen: string | null | undefined): string | null {
  const needs = presetFor(account.platform)?.signsInWith
  if (!needs) return null
  if (chosen !== undefined && chosen !== null && chosen !== '') return signInThrough(core, account.platform, chosen, account.profileId)
  return obviousLogin(core, account, needs)
}

/** The obvious login on the required platform (preferring the same profile, browser or API with companion browser). */
function obviousLogin(core: Core, account: Account, platform: string): string | null {
  const eligible = core.repos.listAccounts().filter((a) => a.platform === platform && (!account.profileId || !a.profileId || a.profileId === account.profileId))
  const sameProfile = account.profileId ? eligible.find((a) => a.profileId === account.profileId) : undefined
  if (sameProfile) return sameProfile.id
  if (eligible.length === 1) return eligible[0]!.id
  const onlyBrowser = eligible.filter((a) => a.access === 'browser')
  return onlyBrowser.length === 1 ? onlyBrowser[0]!.id : null
}

/** What the channel becomes in the other mode; refused when it has an unfinished send or its address is not one the other connector works with. */
function rebindingOf(store: ChannelsStore, channel: Channel, to: SwitchTarget): Rebinding {
  if (store.unresolvedSends(channel.id) > 0) {
    throw new ApiError('in_use', `Channel ${channel.target} has an unfinished send. Wait until it finishes before switching connection mode.`)
  }
  if (!to.connector.matches(channel.url)) throw cannotSwitch(channel, to.access, `.${expectedAddress(to)}`)
  const { target, url } = normalizedFor(channel, to)
  const preset = presetFor(to.platform)
  if (!target || !url || (preset && !addressOnPlatform(preset, url))) throw cannotSwitch(channel, to.access, '.')
  return { channel, connectorId: to.connector.id, url, target: (preset && handleOf(preset, url)) || target }
}

/** The address of the channel as the other connector writes it; its refusal becomes the refusal of the switch. */
function normalizedFor(channel: Channel, to: SwitchTarget): { target: string; url: string } {
  try {
    return to.connector.normalizeTarget(channel.url)
  } catch (error) {
    throw cannotSwitch(channel, to.access, ` (${error instanceof Error ? error.message : 'incompatible address'}).`)
  }
}

/** `why` ends the first sentence of the refusal, with its full stop. */
const cannotSwitch = (channel: Channel, access: AccountAccess, why: string): ApiError =>
  new ApiError('in_use', `Channel ${channel.target} cannot be used in ${modeName(access)} mode${why} Remove that channel first, then switch.`)

/** What an address must be for the other connector, when it says so. */
function expectedAddress({ connector, access }: SwitchTarget): string {
  const guide = connector.channelGuide?.()
  return guide ? ` ${access === 'api' ? 'API' : 'Browser'} mode expects ${guide.hint.charAt(0).toLowerCase()}${guide.hint.slice(1)}` : ''
}

function rebind(core: Core, store: ChannelsStore, { channel, connectorId, url, target }: Rebinding, access: AccountAccess): void {
  const rebound = store.updateChannel(channel.id, {
    connectorId,
    url,
    target,
    capabilities: blankCapabilities(),
    ...(channel.status === 'paused' ? {} : { status: 'setup' }),
    statusDetail: `Switched to ${modeName(access)} mode. Assess the channel to refresh what this account can do here.`
  })
  refreshReads(core, store, rebound)
}

async function releaseBrowser(core: Core, account: Account): Promise<void> {
  try {
    await core.browser.releaseAccount?.(account)
  } catch (error) {
    core.log.warn('accounts', `The browser of ${account.label} did not release cleanly after switching to API: ${error instanceof Error ? error.message : String(error)}`)
  }
}

function switchedLine(account: Account, access: AccountAccess, channels: number): string {
  const updated = channels > 0 ? ` (${channels} channel${channels === 1 ? '' : 's'} updated for re-assessment)` : ''
  return `${account.label} switched from ${account.access === 'api' ? 'API' : 'web browser'} to ${access === 'api' ? 'Platform API' : 'web browser'}${updated}. Saved credentials and browser cookies were kept.`
}
