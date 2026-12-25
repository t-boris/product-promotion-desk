// Assessing a channel: what its account can do there, seen through the account's own browser session or key (REQ-002).

import { ApiError } from '../../shared/api'
import type { Capability, Channel } from '../../shared/types'
import type { Core } from '../core'
import type { Connector, ConnectorContext } from '../ports'
import type { RunResult } from '../runs'
import type { AccountsService } from './accounts'
import { blockedCapabilities, find, normalizeAssessment, summarize, withInboxVerdict } from './capabilities'
import { requireChannel, saveChannel } from './channel-records'
import { browserError } from './errors'
import { modeAfterAssessment } from './mode-rules'
import { channelReads } from './reads'
import type { ChannelPatch, ChannelsStore } from './store'

const NEEDS_YOU_DEFAULT = 'The account needs you: sign in or complete the check in the account browser.'

interface AssessRun extends RunResult {
  channelId: string
}

/** Where a channel that can be read stands after its assessment: one that waited for the person goes on, and one in setup waits for its activation. */
function statusAfterReading(channel: Channel, reads: boolean): Pick<ChannelPatch, 'status' | 'statusDetail'> {
  const patch: Pick<ChannelPatch, 'status' | 'statusDetail'> = {}
  if (channel.status === 'needs_user') {
    // The reason it needed the person is gone; monitoring resumes if it had started, else it awaits activation. The answer just given
    // decides, not the stored one: a channel that is read now has no baseline yet and awaits activation, a channel that is not read never will.
    patch.status = channel.baselineDoneAt || !reads ? 'active' : 'setup'
    // A channel the app only looks at in the browser says nothing about itself (DEC-042, DEC-045).
    patch.statusDetail = ''
  }
  if ((patch.status ?? channel.status) === 'setup') patch.statusDetail = 'Assessed. Review the settings, then activate the channel when ready.'
  return patch
}

export class ChannelAssessment {
  private readonly assessing = new Set<string>()

  constructor(
    private readonly core: Core,
    private readonly store: ChannelsStore,
    private readonly accounts: AccountsService
  ) {}

  /** Whether the channel is being assessed now. */
  isAssessing(channelId: string): boolean {
    return this.assessing.has(channelId)
  }

  /**
   * Looks at the channel through the account's own browser session and records what is possible. It reads only:
   * no test message is ever published (REQ-002), so sending abilities cannot come out 'verified' here.
   */
  async assess(channelId: unknown): Promise<Channel> {
    const channel = requireChannel(this.core, channelId)
    if (this.assessing.has(channel.id)) throw new ApiError('busy', `${channel.target} is already being assessed.`)
    this.assessing.add(channel.id)
    try {
      const { connector, ctx } = this.core.connectorContext(channel.id)
      await this.core.runs.track<AssessRun>('assess', { channelId: channel.id, productId: channel.productId }, () => this.runAssessment(connector, ctx), { rethrow: true })
    } catch (error) {
      throw browserError(error, { code: 'assess_failed', message: (reason) => `The assessment of ${channel.target} failed: ${reason}` })
    } finally {
      this.assessing.delete(channel.id)
    }
    return this.core.repos.channel(channel.id)
  }

  private async runAssessment(connector: Connector, ctx: ConnectorContext): Promise<AssessRun> {
    const { channel } = ctx
    const at = this.core.clock.now().toISOString()
    const assessed = await connector.assess(ctx)
    const capabilities = withInboxVerdict(normalizeAssessment(channel.capabilities, assessed, at), typeof connector.readInbox === 'function', at)
    const reading = find(capabilities, 'read_posts')

    // Without the ability to even read, the cause is the account (not signed in, a check to solve).
    if (reading?.status === 'needs_user') return this.waitForOwner(connector, ctx, reading.detail || NEEDS_YOU_DEFAULT, at)
    return this.recordAssessed(channel, capabilities)
  }

  /** The channel cannot be read until the owner does something: everything on it waits, and the account says what is wrong. */
  private async waitForOwner(connector: Connector, ctx: ConnectorContext, detail: string, at: string): Promise<AssessRun> {
    const { channel } = ctx
    await this.classifyLogin(connector, ctx)
    const blocked = blockedCapabilities(channel.capabilities, detail, at)
    saveChannel(this.core, this.store, channel, { capabilities: blocked, ...(channel.status === 'paused' ? {} : { status: 'needs_user', statusDetail: detail }) })
    this.core.log.warn('channels', `Assessment of ${channel.target} needs you: ${detail}`, channel.id)
    return { channelId: channel.id, status: 'suspended', summary: `Needs you: ${detail}` }
  }

  private recordAssessed(channel: Channel, capabilities: Capability[]): AssessRun {
    // What the connector can read may have changed since the channel was connected (a site profile was added): the channel is told again.
    // Asked with what was just seen: a connector may decide from it (Reddit's refused post list makes the community one the AI watches, DEC-045).
    const reads = channelReads(this.core, { ...channel, capabilities })
    const patch: ChannelPatch = { capabilities, reads, ...statusAfterReading(channel, reads) }
    const fallback = modeAfterAssessment({ mode: channel.mode, capabilities })
    if (fallback.reason) {
      patch.mode = fallback.mode
      this.core.log.warn('channels', `${channel.target} was switched to drafting only. ${fallback.reason}`, channel.id)
    }
    saveChannel(this.core, this.store, channel, patch)
    const summary = `Assessed ${channel.target}: ${summarize(capabilities)}.${fallback.reason ? ` Switched to drafting only: ${fallback.reason}` : ''}`
    this.core.log.info('channels', summary, channel.id)
    return { channelId: channel.id, status: 'ok', summary }
  }

  /** Best effort: tells a missing sign-in from a CAPTCHA and updates the account, which feeds the attention list. */
  private async classifyLogin(connector: Connector, ctx: ConnectorContext): Promise<void> {
    try {
      const state = await connector.checkLogin(ctx)
      this.accounts.applyLogin(ctx.account, state)
    } catch (error) {
      this.core.log.warn('channels', `Could not tell why ${ctx.channel.target} needs you: ${error instanceof Error ? error.message : String(error)}`, ctx.channel.id)
    }
  }
}
