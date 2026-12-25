// "Check the account now" on a channel's page: the account check a mission begins with (DEC-105), alone.

import { ApiError } from '../../shared/api'
import type { Channel } from '../../shared/types'
import { CHECK_PASSED, type AccountCheckService } from './account-checks'
import { howItEnded, type MissionDesk, type MissionWork } from './agent-engine'
import type { Live } from './agent-live'
import { BROWSER_BUSY, found } from './errors'

const CHECK_STOPPED = 'You stopped the account check. Nothing more was done in the account\'s browser.'

export class OwnersAccountCheck {
  constructor(
    private readonly desk: MissionDesk,
    private readonly checks?: AccountCheckService
  ) {}

  /**
   * The account check alone, on the owner's press of "Check the account now" on the channel's page (DEC-105): the step a mission begins with, in a window
   * of its own as a mission's, and no mission after it: nothing is published. A pass of the last half hour is not taken on trust, since the owner asked
   * for a check now. It acts on the account (it may sign in, switch the profile or erase the site's data), so it runs alone on the account, as every
   * mission that acts does; the browser is left as the check left it. Resolves when the check is over; how it went is the channel's last check and the
   * run's summary. Stopped like any run: from the AI activity panel while the AI reads the page, or with the account's Stop.
   */
  async run(channelId: unknown): Promise<void> {
    const { core, runs } = this.desk
    const checks = this.checks
    if (!checks) throw new ApiError('not_supported', 'The account check is not available in this build.')
    const channel = found(() => core.repos.channel(String(channelId)), 'The channel')
    const account = this.desk.accounts.account(channel.accountId)
    const refusal = checks.cannotCheckNow(channel, account)
    if (refusal) throw new ApiError('not_supported', refusal)
    const engine = await this.desk.engine.ready(account, 'act')
    const live = runs.begin(account.id, 'check', channel.id)
    // The engine check above awaited: another start may have taken the account meanwhile. The looks running there give way to the owner's check.
    await this.desk.turns.claim(account, live, { queue: false })
    if (await this.checkChannel({ account, live, engine }, channel, checks)) return
    // A check that ended without a verdict (stopped, the browser taken, an error) leaves the channel's last check as it was: the log keeps why, and the
    // press is answered in words. A verdict is logged by the check itself.
    core.log.info('accounts', `The account check of ${channel.target} on ${account.label} ended without a verdict: ${live.run.summary}`, channel.id)
    throw new ApiError(live.run.status === 'stopped' ? 'cancelled' : 'check_failed', live.run.summary)
  }

  /** Works the check in a window of its own and ends its run; whether it came to a verdict. */
  private async checkChannel(work: MissionWork, channel: Channel, checks: AccountCheckService): Promise<boolean> {
    const { engine, pages, runs } = this.desk
    const { account, live } = work
    const hosts = checks.hostsOf(channel)
    engine.announce(work, hosts[0])
    let kept = false
    try {
      await pages.open(account, live, 'agent-check', `the AI is checking the account of ${channel.target}`)
      const verdict = await engine.checkAccount(work, { channelId: channel.id, hosts, fresh: true })
      kept = verdict !== null
      if (verdict && live.run.status === 'running') {
        if (verdict.passed) runs.finish(live, 'done', checks.view(channel.id).lastCheck?.result ?? CHECK_PASSED)
        else runs.finish(live, 'needs_owner', verdict.message)
      }
    } catch (caught) {
      this.endWithoutVerdict(live, caught)
    } finally {
      live.end()
    }
    return kept
  }

  private endWithoutVerdict(live: Live, caught: unknown): void {
    if (live.run.status !== 'running') return
    const { runs } = this.desk
    const { ended, reason } = howItEnded(caught)
    if (ended === 'stopped') runs.finish(live, 'stopped', CHECK_STOPPED)
    else if (ended === 'busy') runs.finish(live, 'needs_owner', BROWSER_BUSY)
    else runs.finish(live, 'failed', `The account check stopped because of an error: ${reason}`)
  }
}
