// The page and window a mission works in: made when it starts, closed when it ends, and in one case left open for the site to finish sending.

import type { Account } from '../../shared/types'
import type { Core } from '../core'
import type { AgentTask } from '../ports'
import type { Live } from './agent-live'

export class MissionPages {
  /** The page of a publication the site was still sending when its wait ended (`leaveOpen`), by account: at most one, closed by the next mission that acts. */
  private readonly leftOpen = new Map<string, AgentTask>()

  constructor(private readonly core: Core) {}

  /** Gives the mission its own page and window, without taking focus: the owner watches the AI work in it. `owner` names who holds the page. */
  async open(account: Account, live: Live, owner: string, title?: string): Promise<AgentTask> {
    const task = this.core.browser.session(account).task(owner)
    live.task = task
    await task.show(title, false)
    return task
  }

  /**
   * Leaves the mission's page and window as they are, shown to the owner, because the site is still sending in it. The page stays the session's
   * task, so nothing leaks: it is closed by the next mission that acts on the account, when the account's browser is let go of, or by the owner.
   */
  leaveOpen(account: Account, live: Live): void {
    const task = live.task
    if (!task) return
    live.task = null
    this.leftOpen.set(account.id, task)
    void task.show('still sending the post: left open so it can finish').catch(() => undefined)
  }

  /** Closes the page an earlier publication of the account was left to finish in: the next mission that acts has the account to itself. */
  async closeLeftOpen(accountId: string): Promise<void> {
    const left = this.leftOpen.get(accountId)
    if (!left) return
    this.leftOpen.delete(accountId)
    await left.close().catch(() => undefined)
  }
}

/** The page of a mission that has begun its work. */
export function taskOf(live: Live): AgentTask {
  if (!live.task) throw new Error('The mission has no page.')
  return live.task
}
