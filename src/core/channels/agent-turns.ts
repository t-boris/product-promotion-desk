// Whose turn it is on an account: the owner's action comes first, reading waits (see agent-runs.ts for the rule and where it came from).

import { ApiError } from '../../shared/api'
import type { Account, MissionKind } from '../../shared/types'
import type { Core } from '../core'
import type { Live, LiveRuns } from './agent-live'
import { MISSIONS, gaveWayWords, onlyLooks } from './agent-missions'

/** How long a mission that acts waits for the looks it stopped to let go of the browser (their engine ended, their window closed) before it starts. */
const GIVE_WAY_WAIT_MS = 60_000
/** How long a send waits for another mission that acts on its account to end; past it the send is not made, and the post says what kept the account. */
const QUEUE_WAIT_MS = 15 * 60_000
/** How often a mission that waits for its account looks again, besides being woken when a run there ends: the bound is noticed by this. */
const RECHECK_MS = 500

/** A mission that acts waiting in its account's line: compared by identity, and named by its kind when the wait runs out behind it. */
interface Place {
  kind: MissionKind
}

export class AccountTurns {
  /** The missions that act and wait for their account, first come first served; while one waits, no look starts there. */
  private readonly lines = new Map<string, Place[]>()

  constructor(
    private readonly core: Core,
    private readonly runs: LiveRuns
  ) {}

  /** Whether a mission that acts waits in the account's line. */
  private queued(accountId: string): boolean {
    return (this.lines.get(accountId)?.length ?? 0) > 0
  }

  /**
   * A mission the owner pressed needs the account free of another mission that acts, and of one waiting its turn; the looks running there give way
   * when it claims the account (`claim`). Synchronous on purpose: the caller claims the account in the same turn, with nothing awaited in between.
   */
  assertNoActing(account: Account): void {
    if (this.runs.acting(account.id) || this.queued(account.id)) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
  }

  /**
   * A look needs the account free of a mission that acts, and of one waiting for it: the owner's action comes first. The owner's own looks may run beside
   * each other (the owner has several channels on one account, and looking at them one after another took the best part of an hour). A look the schedule
   * started runs alone, and not in the few minutes after a mission that acts ended there: two looks of one account at once ran two account checks at once,
   * and a look stopped for a send would otherwise start again the moment the send ended. Such a look is refused, not made to wait: it would hold one of the
   * scheduler's places for the whole look of another, and the refusal costs nothing, since the schedule tries the channel again in a few minutes.
   * The least time between two openings of a page is shared by all the looks of the account (`rhythmOf`). Synchronous: the caller claims its place in the same turn.
   */
  assertRoomToLook(account: Account, scheduled: boolean): void {
    if (this.runs.acting(account.id) || this.queued(account.id)) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
    if (!scheduled) return
    if (this.runs.working(account.id)) throw new ApiError('agent_running', `The AI is already working on ${account.label}.`)
    if (this.runs.resting(account.id))
      throw new ApiError('agent_running', `The AI has just worked on ${account.label}: its channels are looked at again in a few minutes.`)
  }

  /**
   * Claims the account for a mission that acts. The looks running there are stopped through the owner's Stop path and waited for, up to a minute, so
   * that their engines and windows are gone before this one starts. A send that finds another mission that acts (or one already waiting) waits its turn,
   * first come first served, up to a quarter of an hour; past that it is refused in words that name what kept the account. `waiting` is told when the
   * wait begins and when it ends, so the post can say it is waiting. The owner's own presses (`queue` false) are refused at once instead, as before.
   */
  async claim(account: Account, live: Live, how: { queue: boolean; waiting?: (on: boolean) => void }): Promise<void> {
    if (!how.queue) this.assertNoActing(account)
    const place: Place = { kind: live.run.kind }
    this.lines.set(account.id, [...(this.lines.get(account.id) ?? []), place])
    const deadline = this.core.clock.now().getTime() + QUEUE_WAIT_MS
    const tellWaiting = how.waiting ?? ((): void => undefined)
    let told = false
    try {
      for (;;) {
        const busyWith = this.keptBy(account.id, place)
        if (!busyWith) {
          if (await this.take(account, live)) return
          continue
        }
        if (!told) {
          told = true
          tellWaiting(true)
        }
        if (this.core.clock.now().getTime() >= deadline) {
          throw new ApiError('agent_running', `The AI was still busy with ${MISSIONS[busyWith].busyWith} on ${account.label} after 15 minutes of waiting.`)
        }
        await this.runs.pause(account.id, RECHECK_MS)
      }
    } finally {
      this.leaveLine(account.id, place)
      if (told) tellWaiting(false)
    }
  }

  /** The kind of mission that keeps the account from the one waiting at `place`: the one that acts there, else the first in line; null when it is its turn. */
  private keptBy(accountId: string, place: Place): MissionKind | null {
    const acting = this.runs.acting(accountId)
    if (acting) return acting.run.kind
    const first = this.lines.get(accountId)?.[0]
    return first && first !== place ? first.kind : null
  }

  /** Has the looks on the account give way and takes it; false when a mission that acts started there meanwhile. */
  private async take(account: Account, live: Live): Promise<boolean> {
    await this.giveWay(account, live.run.kind)
    // The looks are gone and nothing that acts started meanwhile (a waiting mission keeps others off): the account is this mission's.
    if (this.runs.acting(account.id)) return false
    this.runs.keepMission(live)
    return true
  }

  private leaveLine(accountId: string, place: Place): void {
    const rest = (this.lines.get(accountId) ?? []).filter((other) => other !== place)
    if (rest.length > 0) this.lines.set(accountId, rest)
    else this.lines.delete(accountId)
    this.runs.wake(accountId)
  }

  /**
   * Stops the looks running on the account so that a mission that acts can start: through the same path as the owner's Stop, with words that say why,
   * in the run and in the log. Each look then ends as `busy`, nobody's failure. Waits up to a minute for them to let go of the browser; a look that has
   * not by then is left to end on its own, and the mission goes on (its engine was told to stop, and its window is the look's own).
   */
  private async giveWay(account: Account, forKind: MissionKind): Promise<void> {
    const running = this.runs.of(account.id).filter((live) => live.run.status === 'running' && onlyLooks(live.run.kind))
    for (const look of running) {
      const words = gaveWayWords(look.run.kind === 'watch' ? this.channelName(look.run.channelId) : null, forKind)
      look.gaveWay = true
      this.runs.halt(look, words)
      this.core.log.info('accounts', words, look.run.channelId)
    }
    const lingering = this.runs.of(account.id).filter((live) => !live.done && onlyLooks(live.run.kind))
    if (lingering.length === 0) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<'late'>((resolve) => {
      timer = setTimeout(() => resolve('late'), GIVE_WAY_WAIT_MS)
      timer.unref?.()
    })
    const ended = await Promise.race([Promise.all(lingering.map((live) => live.over)).then(() => 'ended' as const), late])
    clearTimeout(timer)
    if (ended === 'late') this.core.log.warn('accounts', `A look stopped on ${account.label} had not ended after a minute; the owner's task goes on.`)
  }

  /** The channel's name as the owner knows it, for words about a look of it; a channel removed meanwhile is "a channel". */
  private channelName(channelId: string | undefined): string {
    if (!channelId) return 'a channel'
    try {
      return this.core.repos.channel(channelId).target
    } catch {
      return 'a channel'
    }
  }
}
