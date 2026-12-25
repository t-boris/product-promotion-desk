// Joining a community with an account (DEC-029): what it needs, what the AI is asked to do, and whether it worked, which the application reads itself.

import { ApiError } from '../../shared/api'
import type { Account, AgentRun, Channel } from '../../shared/types'
import type { Mission } from '../browser-agent/mission'
import type { Connector, Membership } from '../ports'
import type { MissionDesk, MissionWork } from './agent-engine'
import type { Live } from './agent-live'
import type { ChannelService } from './channel-service'
import { browserError, found } from './errors'
import { presetFor } from './presets'

/** How long the application waits before it reads the membership a second time. */
const JOIN_RECHECK_MS = 2500
const JOIN_TIMED_OUT = 'The AI did not finish in ten minutes and was stopped. Its window is closed: open the browser to continue yourself.'
const NEEDS_YOU_FIRST = (target: string): string =>
  `The last check of ${target} says Membership needs you first (a private community needs an invitation; a sign-in or a check has to be done by a person). Look at Membership in the table, then assess the channel again.`
const PRIVATE_COMMUNITY = (target: string): string => `${target} is private: joining needs an invitation or approval, and the AI does not ask for it. Do it yourself in the account's browser.`

export type JoinBrief = NonNullable<Mission['join']>

/** What the account is in the community, or, in words, why it could not be read. */
type MembershipRead = Membership | string

const isMember = (state: MembershipRead | null): boolean => state !== null && typeof state !== 'string' && state.member === true

/** Refuses a join that the last assessment already shows to be done, or not possible. */
function refuseByAssessment(account: Account, channel: Channel): void {
  const known = channel.capabilities.find((c) => c.key === 'membership')
  if (!known) return
  if (known.status === 'verified') throw new ApiError('already_member', `${account.label} has already joined ${channel.target}.`)
  if (known.status === 'restricted') throw new ApiError('cannot_join', known.detail)
  // Membership "needs you" in the last assessment (a private community, or a sign-in or a check first): the button would only be refused later
  if (known.status === 'needs_user' && known.checkedAt !== null) throw new ApiError('cannot_join', NEEDS_YOU_FIRST(channel.target))
}

/** Refuses a join that the community, read just now, shows to be done, or not possible. */
function refuseByMembership(account: Account, channel: Channel, state: Membership): void {
  if (state.banned) throw new ApiError('cannot_join', `${account.label} is banned from ${channel.target}.`)
  if (state.member === true) throw new ApiError('already_member', `${account.label} has already joined ${channel.target}.`)
  if (state.access === 'private') throw new ApiError('cannot_join', PRIVATE_COMMUNITY(channel.target))
}

/** How a join that did not make the account a member ends, and what the owner is told: the AI's report first, then what the application could read. */
function notJoined(account: Account, reported: Live['reported'], state: MembershipRead | null, timedOut: boolean): { status: AgentRun['status']; words: string } {
  const says = (fallback: string): string => (reported?.reason ? `The AI says: ${reported.reason}` : fallback)
  if (reported?.status === 'needs_owner') return { status: 'needs_owner', words: says('The AI needs you.') }
  if (reported?.status === 'failed') return { status: 'failed', words: says('The AI could not join.') }
  if (typeof state === 'string') {
    return { status: 'needs_owner', words: `The AI has finished, but the application could not check whether ${account.label} joined (${state}). Assess the channel to see.` }
  }
  if (timedOut) return { status: 'needs_owner', words: JOIN_TIMED_OUT }
  const why = reported ? 'The AI says it is done, but Reddit does not show this account as a member yet.' : 'The AI stopped without joining.'
  return { status: 'needs_owner', words: `${why} Join in the account's browser, then assess the channel again.` }
}

export class JoinMissions {
  constructor(
    private readonly desk: MissionDesk,
    /** Reads the channel again once the account has joined, so every row of the table is current (DEC-029). */
    private readonly channels: Pick<ChannelService, 'assess'>
  ) {}

  /**
   * What joining a community needs (DEC-029): a channel of this account on a platform that can say whether the account joined (so the
   * application, not the AI, decides whether it worked), an account that is signed in, an engine that can work the browser,
   * and a channel the account has not joined. `canStart` goes only by what the last assessment stored; `start` reads the
   * community once more, in the function it gets back, and refuses a banned account and a private community there.
   */
  async prerequisites(account: Account, channelId: string | undefined): Promise<{ engine: MissionWork['engine']; mission: () => Promise<Mission> }> {
    if (!channelId) throw new ApiError('invalid_input', 'Say which channel to join.')
    const channel = found(() => this.desk.core.repos.channel(channelId), 'The channel')
    if (channel.accountId !== account.id) throw new ApiError('invalid_input', 'This channel belongs to another account.')
    const connector = this.desk.core.connectors.get(channel.connectorId)
    if (!connector?.membership) {
      throw new ApiError('not_supported', `${connector?.label ?? channel.platform} cannot tell whether an account has joined, so the AI is not asked to join there. Join in the account's browser yourself.`)
    }
    if (account.status !== 'ready') throw new ApiError('not_ready', `${account.label} is not signed in. Sign in first, then join.`)
    refuseByAssessment(account, channel)
    const engine = await this.desk.engine.ready(account, 'act')
    return { engine, mission: () => this.mission(account, channel, connector) }
  }

  /** The live check before the AI is asked to join, and the brief it gets. Throws when joining is not possible or not something a button does. */
  private async mission(account: Account, channel: Channel, connector: Connector): Promise<Mission> {
    refuseByMembership(account, channel, await this.membershipBefore(account, channel, connector))
    const platform = presetFor(account.platform)?.label ?? connector.label ?? account.platform
    const join = { channelId: channel.id, community: channel.target.replace(/^\/?r\//i, ''), destination: channel.url, platform, accountLabel: account.label }
    return { goal: `Join ${channel.target} on ${platform} with ${account.label}.`, facts: [], startUrl: channel.url, hosts: this.desk.accounts.signInTarget(account).hosts, values: {}, join }
  }

  /** What the account is in the community before the join; a community that cannot be read is refused in words. */
  private async membershipBefore(account: Account, channel: Channel, connector: Connector): Promise<Membership> {
    try {
      return await connector.membership!(this.desk.core.connectorContext(channel.id).ctx)
    } catch (error) {
      throw browserError(error, { code: 'read_failed', message: (reason) => `Could not check whether ${account.label} has joined ${channel.target}: ${reason}` })
    }
  }

  /**
   * The engine of a join mission has ended. The AI's word counts for nothing here: when the join was pressed (or the AI says it is done)
   * the application reads from Reddit whether the account is a member now, once more after a short wait when the AI says it is done (the
   * page of the community is not instant). Only that read makes the run done, and the channel is then assessed again so that every row of
   * its table is current. When the AI stopped for a person (a sign-in, a request to join, a gate) before anything was pressed, nothing is
   * read: the page where the person continues is not loaded over. What the AI said is shown to the owner as the AI's, the log keeps a
   * fixed phrase and the status.
   */
  async conclude({ account, live }: MissionWork, join: JoinBrief, pressed: boolean, timedOut = false): Promise<void> {
    const { core, runs } = this.desk
    const reported = live.reported
    const saysDone = reported?.status === 'done'
    const state = pressed || saysDone ? await this.readMembership(join.channelId, saysDone) : null
    if (live.run.status !== 'running') return
    if (isMember(state)) {
      core.log.info('accounts', `The AI joined ${join.community} with ${account.label}.`)
      runs.finish(live, 'done', `Joined ${join.community}. The channel is being assessed again.`)
      await this.assessAfterJoin(join.channelId)
      return
    }
    if (reported) core.log.info('accounts', `The AI stopped on ${account.label} (it reported "${reported.status}").`)
    const { status, words } = notJoined(account, reported, state, timedOut)
    runs.finish(live, status, words)
  }

  /** The AI ran out of time: a join that was pressed may have worked before that, so what the account is now is for the application to read. */
  async concludeLate(work: MissionWork, join: JoinBrief, pressed: boolean): Promise<void> {
    try {
      await this.conclude(work, join, pressed, true)
    } catch {
      this.desk.runs.finish(work.live, 'needs_owner', JOIN_TIMED_OUT)
    }
  }

  /** Reads what the account is in the community; with `again`, once more after a short wait when it is not a member yet. */
  private async readMembership(channelId: string, again: boolean): Promise<MembershipRead> {
    const state = await this.tryMembership(channelId)
    if (!again || typeof state === 'string' || isMember(state)) return state
    await this.desk.core.sleep(JOIN_RECHECK_MS)
    return this.tryMembership(channelId)
  }

  /** What the account is now, or the reason it could not be read (in the connector's own safe words). */
  private async tryMembership(channelId: string): Promise<MembershipRead> {
    try {
      return await this.membershipOf(channelId)
    } catch (error) {
      return error instanceof Error ? error.message.slice(0, 160) : 'unknown error'
    }
  }

  private async membershipOf(channelId: string): Promise<Membership> {
    const { connector, ctx } = this.desk.core.connectorContext(channelId)
    if (!connector.membership) throw new ApiError('not_supported', 'This platform cannot tell whether an account has joined.')
    return connector.membership(ctx)
  }

  /** Best effort: the join is done whether or not the assessment that follows it works (the owner can press Assess again). */
  private async assessAfterJoin(channelId: string): Promise<void> {
    try {
      await this.channels.assess(channelId)
    } catch (error) {
      this.desk.core.log.warn('accounts', `The community was joined, but the channel could not be assessed again: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}
