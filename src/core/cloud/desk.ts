// One active computer (the owner's decision of 2026-12-12). The work lives in this computer's SQLite as before; the cloud holds a copy and
// a record of which computer holds the work (the desk). Only the holder acts on the outside world and saves. The holder looks at the cloud
// every 15 minutes (and saves then when something changed): no other computer makes periodic calls, because the database of the cloud
// wakes on each one. A computer that asked for the work looks every 20 seconds while it waits.
//
// Roles (shared/cloud.ts): off → (sign in) → holder or elsewhere; elsewhere → (Move the work here) → waiting → (let go) → taking →
// (downloaded, the application starts again) → holder; elsewhere → (Take over now) → taking; holder → (a request seen, or Leave this
// computer) → elsewhere; holder → (another computer took it over) → lost.
//
// The parts: desk-run.ts (what they share: the queue of steps, the role, the timer), desk-holder.ts (looks, saves and hands over),
// desk-sign-in.ts, desk-move.ts (the work comes to this computer). This file is the desk as the rest of the application sees it.

import { rmSync } from 'node:fs'
import { ApiError } from '../../shared/api'
import type { CloudView, DeskRole } from '../../shared/cloud'
import type { Core } from '../core'
import type { DeskCopies, DeskGate } from '../services'
import { DeskHolder } from './desk-holder'
import { DeskMove } from './desk-move'
import { DeskRun } from './desk-run'
import { DeskSignIn } from './desk-sign-in'
import type { CloudSetup } from './setup'
import { CLOUD_WORDS } from './words'

export { asApiError } from './desk-sign-in'

/** The owner's presses that depend on the role. */
export type DeskPress = 'save' | 'leave' | 'move' | 'take' | 'refresh'

/** What the screens are told of a lost work while it is not lost. */
const NOT_LOST: Pick<CloudView, 'lostAt' | 'lostSavedAt' | 'leftBehind'> = { lostAt: null, lostSavedAt: null, leftBehind: null }

export class DeskService implements DeskGate {
  private readonly run: DeskRun
  private readonly holder: DeskHolder
  private readonly account: DeskSignIn
  private readonly move: DeskMove

  constructor(
    private readonly core: Core,
    private readonly setup: CloudSetup
  ) {
    this.run = new DeskRun(core, setup, { holder: () => this.tick(), waiting: () => this.poll() })
    this.holder = new DeskHolder(this.run)
    this.account = new DeskSignIn(this.run, this.holder)
    this.move = new DeskMove(this.run, this.holder)
  }

  // ───────────────────────────── the gates ─────────────────────────────

  role(): DeskRole {
    return this.run.role()
  }

  isActiveComputer(): boolean {
    const role = this.role()
    return role === 'off' || role === 'holder'
  }

  acceptsNewWork(): boolean {
    return this.isActiveComputer() && this.run.handover === null
  }

  /** What a cleanup of a campaign needs to reach the copies in the cloud and the owner's other computers (REQ-030). */
  readonly copies: DeskCopies = {
    role: () => { const role = this.role(); return role === 'off' ? 'off' : role === 'holder' ? 'holder' : 'away' },
    computer: () => ({ id: this.setup.identity.id, name: this.setup.identity.name }),
    replace: () =>
      this.run.exclusive(async () => {
        // The new copy first: there is never a moment without one. A copy the last save left behind on this disk goes as well.
        if (!(await this.holder.save({ force: true })) || this.role() !== 'holder') return false
        const current = this.run.state().snapshotKey?.replace(/\.json$/, '.')
        if (!current) return false
        try {
          const { client, folder } = this.setup
          const older = (await client.list('snapshots/')).map((item) => item.key).filter((key) => !key.startsWith(current))
          if (older.length > 0) for (const url of await client.sign('DELETE', older)) await client.remove(url)
          rmSync(folder.work(), { recursive: true, force: true })
          return true
        } catch {
          return false
        }
      }),
    note: async (name) => {
      const key = `notes/${name}.json`
      if (!(await this.setup.client.list('notes/')).some((item) => item.key === key)) return null
      const [url] = await this.setup.client.sign('GET', [key])
      return JSON.parse((await this.setup.client.bytes(url as string)).toString('utf8')) as unknown
    },
    leaveNote: async (name, value) => {
      const [url] = await this.setup.client.sign('PUT', [`notes/${name}.json`])
      await this.setup.client.put(url as string, Buffer.from(JSON.stringify(value)))
    }
  }

  // ───────────────────────────── what the screens see ─────────────────────────────

  view(): CloudView {
    const state = this.run.state()
    const role = this.role()
    const { handover, progress, problem } = this.run
    return {
      available: true,
      signedIn: state.email !== null,
      email: state.email,
      role,
      active: this.isActiveComputer(),
      computerName: this.setup.identity.name,
      holderName: role === 'holder' || role === 'off' ? null : state.holderName,
      savedAt: state.savedAt,
      checkedAt: state.checkedAt,
      request: role === 'holder' ? state.request : null,
      handover: handover ? { ...handover } : null,
      progress: progress ? { ...progress } : null,
      sessionEnded: state.email !== null && state.sessionEnded,
      secretsNotOpened: state.secretsNotOpened,
      askedAt: role === 'waiting' ? state.requestedAt : null,
      ...(role === 'lost' ? { lostAt: state.lostAt, lostSavedAt: state.lostSavedAt, leftBehind: state.leftBehind } : NOT_LOST),
      problem
    }
  }

  /** Resolves when no step of the desk is running (tests, and the quit). */
  idle(): Promise<void> {
    return this.run.settled().then(() => undefined)
  }

  /** Something changed since the last save: the database, a file that travels, or the secrets that travel. */
  dirty(): Promise<boolean> {
    return this.run.changes.dirty()
  }

  // ───────────────────────────── start and quit ─────────────────────────────

  /**
   * After the core is up and before automation starts: the holder looks at the cloud once (a computer taken over while it was off learns it
   * here, before it acts), bounded so a missing network does not hold back the start. A download that was interrupted goes on.
   */
  async start(): Promise<void> {
    const role = this.role()
    const known = this.run.state()
    if (role === 'holder' && !known.pendingSave && known.syncedGeneration !== null && known.syncedGeneration === known.generation) {
      await this.run.changes.startFromSaved()
    }
    if (role === 'holder' && !known.sessionEnded) await this.firstLook()
    else if (role === 'taking') void this.run.exclusive(() => this.move.finishTaking())
    // A computer that was off cleans its own copies of campaigns cleaned elsewhere as soon as it starts, whoever holds the work now.
    void this.core.services.outreach?.cleanUp().catch(() => undefined)
    this.run.arm()
  }

  /** The holder's look at start, bounded; a save the last quit did not finish follows it. */
  private async firstLook(): Promise<void> {
    const look = this.run.exclusive(() => this.holder.check())
    const { timers, options } = this.setup
    if (timers) await Promise.race([look, new Promise<void>((resolve) => timers.setTimeout(resolve, options.startCheckMs))])
    else await look
    if (this.run.state().pendingSave) void this.run.exclusive(() => this.holder.save({ force: true }))
  }

  /** The shutdown hook: what runs is stopped, and the holder saves what changed within the budget; otherwise the next start saves. */
  async onQuit(): Promise<void> {
    this.run.quitting = true
    this.run.disarm()
    this.run.running?.abort()
    const budget = this.setup.options.quitBudgetMs
    const pending: Array<ReturnType<typeof setTimeout>> = []
    const delay = (ms: number): Promise<false> => new Promise((resolve) => void pending.push(setTimeout(() => resolve(false), ms)))
    try {
      const settled = await Promise.race([this.run.settled().then(() => true as const), delay(Math.round(budget / 4))])
      if (this.role() !== 'holder' || this.run.state().sessionEnded || !(await this.dirty())) return
      if (!settled) {
        this.run.update({ pendingSave: true })
        this.run.note('warn', CLOUD_WORDS.quitUnsaved)
        return
      }
      const controller = new AbortController()
      const saved = await Promise.race([this.holder.save({ force: false, signal: controller.signal }), delay(budget)])
      if (!saved) {
        controller.abort()
        this.run.update({ pendingSave: true })
        this.run.note('warn', CLOUD_WORDS.quitUnsaved)
      }
    } finally {
      for (const timer of pending) clearTimeout(timer)
    }
  }

  // ───────────────────────────── the periodic steps ─────────────────────────────

  /** The holder's periodic step: save when something changed (desk_save is then the look), otherwise only look. */
  tick(): Promise<void> {
    return this.run.exclusive(async () => {
      if (this.role() !== 'holder' || this.run.state().sessionEnded) return
      if (await this.dirty()) await this.holder.save({ force: false })
      else await this.holder.check()
    })
  }

  /** The waiting computer's look: the holder let go → claim and download. */
  poll(): Promise<void> {
    return this.run.exclusive(() => this.move.poll())
  }

  // ───────────────────────────── signing in and out ─────────────────────────────

  createAccount(email: string, password: string): Promise<void> {
    return this.run.exclusive(() => this.account.enter('sign-up', email, password))
  }

  signIn(email: string, password: string): Promise<void> {
    return this.run.exclusive(() => this.account.enter('sign-in', email, password))
  }

  signOut(): Promise<void> {
    return this.run.exclusive(() => this.account.signOut())
  }

  // ───────────────────────────── the owner's presses ─────────────────────────────

  /** Refuses at once a press that does not fit the role (the API checks before it starts the step in the background). */
  assertCan(press: DeskPress): void {
    const role = this.role()
    if (role === 'off') throw new ApiError('invalid_state', CLOUD_WORDS.notSignedIn)
    if ((press === 'save' || press === 'leave') && role !== 'holder') throw new ApiError('invalid_state', CLOUD_WORDS.notTheHolder)
    if ((press === 'move' || press === 'take') && role === 'holder') throw new ApiError('invalid_state', CLOUD_WORDS.holdsTheWork)
  }

  saveNow(): Promise<boolean> {
    return this.run.exclusive(async () => {
      this.assertCan('save')
      return this.holder.save({ force: true })
    })
  }

  leave(): Promise<boolean> {
    return this.run.exclusive(async () => {
      this.assertCan('leave')
      return this.holder.handOver(null)
    })
  }

  /** "Move the work here": asks the holder, then waits for it to let go; a desk nobody holds is claimed at once. */
  moveHere(): Promise<void> {
    return this.run.exclusive(async () => {
      this.assertCan('move')
      return this.move.ask()
    })
  }

  /** "Take over now": the desk is taken from the holder (which stops at its next look); its changes after its last save are not merged. */
  takeOver(): Promise<void> {
    return this.run.exclusive(async () => {
      this.assertCan('take')
      return this.move.takeOver()
    })
  }

  /** One look at the desk for a screen of a computer that does not hold the work (no periodic traffic there). The holder makes its check. */
  refresh(): Promise<void> {
    return this.run.exclusive(async () => {
      const role = this.role()
      if (role === 'off') return
      return role === 'holder' ? this.holder.check() : this.move.look()
    })
  }
}
