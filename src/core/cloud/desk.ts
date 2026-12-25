// One active computer (the owner's decision of 2026-12-12). The work lives in this computer's SQLite as before; the cloud holds a copy and
// a record of which computer holds the work (the desk). Only the holder acts on the outside world and saves. The holder looks at the cloud
// every 15 minutes (and saves then when something changed): no other computer makes periodic calls, because the database of the cloud
// wakes on each one. A computer that asked for the work looks every 20 seconds while it waits.
//
// Roles (shared/cloud.ts): off → (sign in) → holder or elsewhere; elsewhere → (Move the work here) → waiting → (let go) → taking →
// (downloaded, the application starts again) → holder; elsewhere → (Take over now) → taking; holder → (a request seen, or Leave this
// computer) → elsewhere; holder → (another computer took it over) → lost.

import { noteProblem } from '../../shared/problems'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import type { CloudHandover, CloudProgress, CloudView, DeskRole } from '../../shared/cloud'
import type { Core } from '../core'
import { getAutomation } from '../pipeline/lifecycle'
import type { DeskCopies, DeskGate } from '../services'
import { CloudError, type Desk } from './client'
import { filesSignature } from './files'
import { LEFT_BEHIND_FOLDER, type CloudLocalState } from './local'
import { stageRestore } from './restore'
import { CLOUD_SECRETS_KEY, deriveSecretsKey, newSalt, travellingFingerprint } from './secrets-copy'
import { LATEST_SCHEMA, type CloudSetup } from './setup'
import { pruneSnapshots, uploadSnapshot } from './snapshot'
import {
  CLOUD_WORDS,
  askedFor,
  checkFailed,
  cloudRefused,
  downloadFailed,
  handedOver,
  lostLine,
  requestSeen,
  saveFailed,
  savedLine,
  signedInElsewhere,
  tookOver
} from './words'

const SOURCE = 'cloud'
/** Progress is told to the screens at most this often. */
const PROGRESS_EVERY_MS = 250

const stamp = (date: Date): string => date.toISOString().replace(/\..*$/, '').replace(/:/g, '-')
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** A refusal of the cloud as the API says it: a wrong password is the owner's input, the rest a failure, both in the cloud's words. */
export function asApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof CloudError) return new ApiError(error.code === 'refused' ? 'invalid_input' : 'failed', error.message)
  return new ApiError('failed', reasonOf(error))
}

export class DeskService implements DeskGate {
  private handover: CloudHandover | null = null
  private progress: CloudProgress | null = null
  private problem: string | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private running: AbortController | null = null
  private timer: unknown = null
  /** The database's changes at the last save (its own log lines left out); -1 until this run saved once. */
  private baseline = -1
  /** Rows the desk's own log lines wrote: they are not a change of the work. */
  private ownWrites = 0
  /** The sha256 of the files known to be in the cloud (listed once per run of the application). */
  private knownFiles: Set<string> | null = null
  /** The fingerprint of the files that travel at the last save; null until this run saved once. */
  private filesAt: string | null = null
  private quitting = false
  private lastProgressMs = 0

  constructor(
    private readonly core: Core,
    private readonly setup: CloudSetup
  ) {}

  // ───────────────────────────── the gates ─────────────────────────────

  role(): DeskRole {
    const state = this.setup.folder.state()
    return state.email === null || state.role === null ? 'off' : state.role
  }

  isActiveComputer(): boolean {
    const role = this.role()
    return role === 'off' || role === 'holder'
  }

  acceptsNewWork(): boolean {
    return this.isActiveComputer() && this.handover === null
  }

  /** What a cleanup of a campaign needs to reach the copies in the cloud and the owner's other computers (REQ-030). */
  readonly copies: DeskCopies = {
    role: () => { const role = this.role(); return role === 'off' ? 'off' : role === 'holder' ? 'holder' : 'away' },
    computer: () => ({ id: this.setup.identity.id, name: this.setup.identity.name }),
    replace: () =>
      this.exclusive(async () => {
        // The new copy first: there is never a moment without one. A copy the last save left behind on this disk goes as well.
        if (!(await this.saveInner({ force: true })) || this.role() !== 'holder') return false
        const current = this.state().snapshotKey?.replace(/\.json$/, '.')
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
    const state = this.setup.folder.state()
    const role = this.role()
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
      handover: this.handover ? { ...this.handover } : null,
      progress: this.progress ? { ...this.progress } : null,
      sessionEnded: state.email !== null && state.sessionEnded,
      secretsNotOpened: state.secretsNotOpened,
      askedAt: role === 'waiting' ? state.requestedAt : null,
      lostAt: role === 'lost' ? state.lostAt : null,
      lostSavedAt: role === 'lost' ? state.lostSavedAt : null,
      leftBehind: role === 'lost' ? state.leftBehind : null,
      problem: this.problem
    }
  }

  /** Resolves when no step of the desk is running (tests, and the quit). */
  idle(): Promise<void> {
    return this.queue.then(() => undefined)
  }

  private emit(): void {
    this.lastProgressMs = Date.now()
    this.core.events.changed('cloud')
  }

  private setProgress(progress: CloudProgress): void {
    this.progress = progress
    if (Date.now() - this.lastProgressMs >= PROGRESS_EVERY_MS) this.emit()
  }

  private state(): CloudLocalState {
    return this.setup.folder.state()
  }

  private update(patch: Partial<CloudLocalState>): void {
    this.setup.folder.update(patch)
  }

  private nowIso(): string {
    return this.core.clock.now().toISOString()
  }

  /** Whether this computer has work of its own: a product (everything else hangs on one). */
  private hasWork(): boolean {
    return this.core.db.prepare('SELECT 1 FROM products LIMIT 1').get() !== undefined
  }

  private changes(): number {
    try {
      return (this.core.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n
    } catch {
      return 0
    }
  }

  /** A line in the application's log. Its own rows are counted, so a line about a save is not a change that needs the next one. */
  private note(level: 'info' | 'warn' | 'error', message: string): void {
    const before = this.changes()
    try {
      this.core.log[level](SOURCE, message)
    } catch (error) {
      // The database may be closing at quit: the line goes to the console.
      noteProblem(SOURCE, `${message} (not in the log)`, error)
    }
    this.ownWrites += this.changes() - before
  }

  /** Something changed since the last save: the database, a file that travels, or the secrets that travel. */
  async dirty(): Promise<boolean> {
    if (this.baseline < 0 || this.changes() - this.ownWrites !== this.baseline) return true
    if (this.setup.secrets.has(CLOUD_SECRETS_KEY) && this.state().vaultCopy?.fingerprint !== travellingFingerprint(this.setup.secrets)) return true
    return this.filesAt !== (await filesSignature(this.core.dataDir))
  }

  /** Anything running that a hand-over waits for: a send, the AI, a check of a channel. */
  private busy(): boolean {
    const sending = this.core.services.sending?.awaited().sending ?? false
    const ai = this.core.aiActivity.list().some((run) => run.status === 'running')
    const cycles = getAutomation(this.core).state().activeRuns > 0
    return sending || ai || cycles
  }

  private fail(error: unknown, wrap: (reason: string) => string): void {
    if (error instanceof CloudError && error.code === 'aborted') return
    if (error instanceof CloudError && error.code === 'session_ended') {
      if (!this.state().sessionEnded) {
        this.update({ sessionEnded: true })
        this.note('warn', CLOUD_WORDS.sessionEndedLog)
      }
      this.problem = error.message
      return
    }
    this.problem = reasonOf(error)
    this.note('error', wrap(this.problem))
  }

  /** One step at a time: a press waits for the step before it. */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  // ───────────────────────────── timers ─────────────────────────────

  private disarm(): void {
    if (this.timer !== null) this.setup.timers?.clearTimeout(this.timer)
    this.timer = null
  }

  /** The next periodic step for the role: the holder's look every 15 minutes, the waiting computer's every 20 seconds, nothing otherwise. */
  private arm(): void {
    this.disarm()
    const timers = this.setup.timers
    if (!timers || this.quitting) return
    const role = this.role()
    if (role === 'holder') this.timer = timers.setTimeout(() => void this.tick().finally(() => this.arm()), this.setup.options.checkEveryMs)
    else if (role === 'waiting') this.timer = timers.setTimeout(() => void this.poll().finally(() => this.arm()), this.setup.options.pollEveryMs)
  }

  // ───────────────────────────── start and quit ─────────────────────────────

  /**
   * After the core is up and before automation starts: the holder looks at the cloud once (a computer taken over while it was off learns it
   * here, before it acts), bounded so a missing network does not hold back the start. A download that was interrupted goes on.
   */
  async start(): Promise<void> {
    const role = this.role()
    const known = this.state()
    // The database is the one last saved (or just downloaded): only what changes from now on needs the next save.
    if (role === 'holder' && !known.pendingSave && known.syncedGeneration !== null && known.syncedGeneration === known.generation) {
      this.baseline = this.changes() - this.ownWrites
      this.filesAt = await filesSignature(this.core.dataDir)
    }
    if (role === 'holder' && !known.sessionEnded) {
      const look = this.exclusive(() => this.checkInner())
      const timers = this.setup.timers
      if (timers) await Promise.race([look, new Promise<void>((resolve) => timers.setTimeout(resolve, this.setup.options.startCheckMs))])
      else await look
      if (this.state().pendingSave) void this.exclusive(() => this.saveInner({ force: true }))
    } else if (role === 'taking') {
      void this.exclusive(() => this.finishTaking())
    }
    // A computer that was off cleans its own copies of campaigns cleaned elsewhere as soon as it starts, whoever holds the work now.
    void this.core.services.outreach?.cleanUp().catch(() => undefined)
    this.arm()
  }

  /** The shutdown hook: what runs is stopped, and the holder saves what changed within the budget; otherwise the next start saves. */
  async onQuit(): Promise<void> {
    this.quitting = true
    this.disarm()
    this.running?.abort()
    const budget = this.setup.options.quitBudgetMs
    const pending: Array<ReturnType<typeof setTimeout>> = []
    const delay = (ms: number): Promise<false> => new Promise((resolve) => void pending.push(setTimeout(() => resolve(false), ms)))
    try {
      const settled = await Promise.race([this.queue.then(() => true as const), delay(Math.round(budget / 4))])
      if (this.role() !== 'holder' || this.state().sessionEnded || !(await this.dirty())) return
      if (!settled) {
        this.update({ pendingSave: true })
        this.note('warn', CLOUD_WORDS.quitUnsaved)
        return
      }
      const controller = new AbortController()
      const saved = await Promise.race([this.saveInner({ force: false, signal: controller.signal }), delay(budget)])
      if (!saved) {
        controller.abort()
        this.update({ pendingSave: true })
        this.note('warn', CLOUD_WORDS.quitUnsaved)
      }
    } finally {
      for (const timer of pending) clearTimeout(timer)
    }
  }

  // ───────────────────────────── the holder ─────────────────────────────

  /** The holder's periodic step: save when something changed (desk_save is then the look), otherwise only look. */
  tick(): Promise<void> {
    return this.exclusive(async () => {
      if (this.role() !== 'holder' || this.state().sessionEnded) return
      if (await this.dirty()) await this.saveInner({ force: false })
      else await this.checkInner()
    })
  }

  private async checkInner(): Promise<void> {
    if (this.role() !== 'holder' || this.state().sessionEnded) return
    try {
      let desk = await this.setup.client.rpc('desk_check', { computer_id: this.setup.identity.id })
      // No desk at all: the cloud was emptied. The work here is the one; it is claimed again.
      if (!desk) desk = await this.setup.client.rpc('desk_claim', { computer_id: this.setup.identity.id, computer_name: this.setup.identity.name, force: false })
      this.problem = null
      await this.seeDesk(desk)
    } catch (error) {
      this.fail(error, checkFailed)
    } finally {
      this.emit()
    }
  }

  /** What a look at the desk found: still ours (with a request to hand over, perhaps), or another computer took it. */
  private async seeDesk(desk: Desk | null): Promise<void> {
    if (!desk || desk.holderId !== this.setup.identity.id) {
      await this.becomeLost(desk)
      return
    }
    const asked = desk.requestId !== null && desk.requestId !== this.setup.identity.id
    this.update({
      checkedAt: this.nowIso(),
      generation: desk.generation,
      savedAt: desk.savedAt ?? this.state().savedAt,
      request: asked ? { computerName: desk.requestName ?? '', at: desk.requestedAt ?? this.nowIso() } : null
    })
    // A request seen while quitting is seen again at the next start.
    if (asked && !this.handover && !this.quitting) await this.handOverInner(desk.requestName)
  }

  /** Saves the work (the holder only). True when it was saved or nothing had changed; false when it could not be. */
  private async saveInner(options: { force: boolean; signal?: AbortSignal }): Promise<boolean> {
    if (this.role() !== 'holder') return false
    if (this.state().sessionEnded) {
      this.problem = CLOUD_WORDS.sessionEnded
      return false
    }
    if (!options.force && !(await this.dirty())) return true
    const controller = new AbortController()
    this.running = controller
    const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
    const startedMs = Date.now()
    const changesAt = this.changes() - this.ownWrites
    const filesAt = await filesSignature(this.core.dataDir)
    const before = this.state()
    const { client, identity } = this.setup
    try {
      const uploaded = await uploadSnapshot(
        {
          db: this.core.db,
          folder: this.setup.folder,
          client,
          identity,
          appVersion: this.core.appVersion,
          secrets: this.setup.secrets,
          now: () => this.core.clock.now(),
          concurrency: this.setup.options.concurrency,
          signal,
          progress: (progress) => this.setProgress(progress),
          knownFiles: this.knownFiles,
          vaultCopy: before.vaultCopy
        },
        before.generation + 1
      )
      this.knownFiles = uploaded.knownFiles
      let desk: Desk | null
      try {
        desk = await client.rpc('desk_save', { computer_id: identity.id, base: before.generation, key: uploaded.manifestKey })
      } catch (error) {
        if (!(error instanceof CloudError) || error.code !== 'stale') throw error
        // An earlier save reached the cloud without its answer reaching here: if the desk is still ours, the base was only behind.
        const now = await client.rpc('desk_state', {})
        if (!now || now.holderId !== identity.id) throw new CloudError('not_holder', CLOUD_WORDS.notHolder)
        desk = await client.rpc('desk_save', { computer_id: identity.id, base: now.generation, key: uploaded.manifestKey })
      }
      if (!desk) throw new CloudError('failed', cloudRefused(200))
      this.baseline = changesAt
      this.filesAt = filesAt
      this.update({
        generation: desk.generation,
        syncedGeneration: desk.generation,
        snapshotKey: uploaded.manifestKey,
        savedAt: desk.savedAt ?? this.nowIso(),
        vaultCopy: uploaded.vaultCopy,
        pendingSave: false
      })
      this.problem = null
      this.note('info', savedLine(uploaded.manifest.snapshot.databaseBytes, uploaded.newFiles, uploaded.newBytes, Date.now() - startedMs))
      if (uploaded.secretsSkipped) this.note('warn', CLOUD_WORDS.secretsNotCopied)
      try {
        await pruneSnapshots(client, this.setup.options.keepSnapshots, uploaded.vaultCopy?.key ?? null)
      } catch (error) {
        // The next save prunes.
        this.note('warn', `Old copies in the cloud were not removed; the next save tries again: ${error instanceof Error ? error.message : String(error)}`)
      }
      this.running = null
      this.progress = null
      await this.seeDesk(desk)
      return true
    } catch (error) {
      if (error instanceof CloudError && error.code === 'not_holder') {
        await this.becomeLost(await client.rpc('desk_state', {}).catch(() => null))
        return false
      }
      this.fail(error, saveFailed)
      return false
    } finally {
      if (this.running === controller) this.running = null
      this.progress = null
      this.emit()
    }
  }

  /** Stops new work, waits (bounded) for what runs, saves and lets go. `to` is the computer that asked; null for "Leave this computer". */
  private async handOverInner(to: string | null): Promise<boolean> {
    if (this.role() !== 'holder') return false
    this.handover = { to, phase: 'finishing' }
    this.note('info', to ? requestSeen(to) : CLOUD_WORDS.leaving)
    this.emit()
    try {
      const { handoverBoundMs, handoverStepMs } = this.setup.options
      for (let waited = 0; this.busy() && waited < handoverBoundMs; waited += handoverStepMs) await this.core.sleep(handoverStepMs)
      if (this.busy()) this.note('warn', CLOUD_WORDS.stillBusy)
      this.handover = { to, phase: 'saving' }
      this.emit()
      const saved = await this.saveInner({ force: false })
      if (!saved || this.role() !== 'holder') return false
      this.handover = { to, phase: 'releasing' }
      this.emit()
      await this.setup.client.rpc('desk_release', { computer_id: this.setup.identity.id })
      this.update({ role: 'elsewhere', holderName: to, request: null, checkedAt: this.nowIso() })
      this.note('info', to ? handedOver(to) : CLOUD_WORDS.letGo)
      this.disarm()
      return true
    } catch (error) {
      this.fail(error, saveFailed)
      return false
    } finally {
      this.handover = null
      this.emit()
    }
  }

  /** Another computer took the work: nothing more is done here, and this computer's own copy is kept aside as a file, never merged. */
  private async becomeLost(desk: Desk | null): Promise<void> {
    this.running?.abort()
    let leftBehind: string | null = null
    try {
      const folder = join(this.core.dataDir, LEFT_BEHIND_FOLDER, stamp(this.core.clock.now()))
      mkdirSync(folder, { recursive: true })
      // A consistent copy of the open database: moving the open file away would leave the application writing into it, and the next start
      // with an empty database (and without this computer's own settings).
      await this.core.db.backup(join(folder, 'ppd.sqlite'))
      leftBehind = folder
    } catch (error) {
      // The database itself stays where it is; only the copy aside is missing.
      this.note('error', `The copy of this computer's data could not be put aside: ${error instanceof Error ? error.message : String(error)}`)
    }
    const state = this.state()
    this.update({
      role: 'lost',
      holderName: desk?.holderName ?? null,
      leftBehind,
      // This computer's own last save, before the desk's time (the other computer's) takes its place below.
      lostAt: this.nowIso(),
      lostSavedAt: state.savedAt,
      request: null,
      generation: desk?.generation ?? state.generation,
      savedAt: desk?.savedAt ?? state.savedAt,
      checkedAt: this.nowIso()
    })
    this.note('warn', lostLine(desk?.holderName ?? CLOUD_WORDS.anotherComputer, leftBehind ?? this.core.dataDir))
    this.disarm()
    this.emit()
  }

  // ───────────────────────────── signing in and out ─────────────────────────────

  createAccount(email: string, password: string): Promise<void> {
    return this.exclusive(() => this.enterInner('sign-up', email, password))
  }

  signIn(email: string, password: string): Promise<void> {
    return this.exclusive(() => this.enterInner('sign-in', email, password))
  }

  private async enterInner(kind: 'sign-up' | 'sign-in', rawEmail: string, password: string): Promise<void> {
    const email = String(rawEmail ?? '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('invalid_input', CLOUD_WORDS.badEmail)
    if (typeof password !== 'string' || password.length < 8) throw new ApiError('invalid_input', CLOUD_WORDS.passwordShort)
    const before = this.state()
    const again = before.email !== null
    if (again && !before.sessionEnded) throw new ApiError('invalid_state', CLOUD_WORDS.alreadySignedIn)
    try {
      await this.setup.account.enter(kind, email, password)
    } catch (error) {
      throw asApiError(error)
    }
    try {
      // The key of the secrets copy: from the password and the desk's salt (chosen once, by the first computer).
      const salted = await this.setup.client.rpc('desk_vault_salt', { salt: newSalt() })
      if (!salted?.vaultSalt) throw new CloudError('failed', cloudRefused(200))
      const key = await deriveSecretsKey(password, salted.vaultSalt)
      await this.setup.secrets.set(CLOUD_SECRETS_KEY, key.toString('base64')).catch(() => {
        throw new CloudError('failed', CLOUD_WORDS.vaultUnavailable)
      })
      await this.decide(await this.setup.client.rpc('desk_state', {}), email, before)
      this.problem = null
    } catch (error) {
      // A first sign-in that could not be finished leaves nothing behind: this computer goes on working on its own.
      if (!again) await this.setup.account.signOut()
      throw asApiError(error)
    } finally {
      this.emit()
    }
  }

  /** After a sign-in: this computer holds the work, or another one does, or nobody does with a saved copy (it comes here only when asked). */
  private async decide(desk: Desk | null, email: string, before: CloudLocalState): Promise<void> {
    const me = this.setup.identity
    const wasHolder = before.email !== null && before.role === 'holder'
    const known = (d: Desk): Partial<CloudLocalState> => ({ generation: d.generation, savedAt: d.savedAt, snapshotKey: d.snapshotKey, checkedAt: this.nowIso() })
    if (desk?.holderId && desk.holderId !== me.id) {
      if (wasHolder) {
        this.update({ email, sessionEnded: false })
        await this.becomeLost(desk)
        return
      }
      this.update({ email, role: 'elsewhere', holderName: desk.holderName, sessionEnded: false, ...known(desk) })
      this.note('info', signedInElsewhere(desk.holderName ?? CLOUD_WORDS.anotherComputer))
      return
    }
    if (desk && !desk.holderId && desk.snapshotKey) {
      if (wasHolder && desk.generation !== before.generation) {
        // Another computer saved after this one's last save and let go: this computer's work is not the newest one.
        this.update({ email, sessionEnded: false })
        await this.becomeLost(desk)
        return
      }
      if (!wasHolder) {
        // Saved and let go: the copy in the cloud may be newer than this computer's; it comes here by "Move the work here".
        this.update({ email, role: 'elsewhere', holderName: null, sessionEnded: false, ...known(desk) })
        this.note('info', CLOUD_WORDS.nobodyHolds)
        return
      }
    }
    // No copy in the cloud yet: the first one is made only from a computer with work. An empty computer (a fresh install signing in to
    // reach its work) would otherwise become the copy, and the computer with the work would then download nothing.
    if (!desk?.holderId && !desk?.snapshotKey && !wasHolder && !this.hasWork()) throw new CloudError('failed', CLOUD_WORDS.noCopyYet)
    const claimed = await this.setup.client.rpc('desk_claim', { computer_id: me.id, computer_name: me.name, force: false })
    if (!claimed || claimed.holderId !== me.id) {
      this.update({ email, role: 'elsewhere', holderName: claimed?.holderName ?? null, sessionEnded: false, ...(claimed ? known(claimed) : {}) })
      this.note('info', claimed?.holderName ? signedInElsewhere(claimed.holderName) : CLOUD_WORDS.nobodyHolds)
      return
    }
    this.update({ email, role: 'holder', holderName: null, sessionEnded: false, leftBehind: null, request: null, ...known(claimed) })
    this.baseline = -1
    this.note('info', CLOUD_WORDS.switchedOn)
    this.arm()
    // The first save uploads everything (a few hundred MB): it runs after this step, with progress.
    void this.exclusive(() => this.saveInner({ force: true }))
  }

  signOut(): Promise<void> {
    return this.exclusive(async () => {
      if (this.state().email === null) return
      // The holder saves and lets go first, so another computer can take the work without "Take over now".
      if (this.role() === 'holder' && !this.state().sessionEnded) await this.handOverInner(null)
      await this.setup.account.signOut()
      // From now on the work on this computer is its own again: a later download keeps it aside instead of replacing it unseen.
      this.update({ email: null, role: null, holderName: null, request: null, requestedAt: null, sessionEnded: false, secretsNotOpened: false, pendingSave: false, vaultCopy: null, syncedGeneration: null })
      this.knownFiles = null
      this.baseline = -1
      this.problem = null
      this.disarm()
      this.note('info', CLOUD_WORDS.signedOut)
      this.emit()
    })
  }

  // ───────────────────────────── the owner's presses ─────────────────────────────

  /** Refuses at once a press that does not fit the role (the API checks before it starts the step in the background). */
  assertCan(press: 'save' | 'leave' | 'move' | 'take' | 'refresh'): void {
    const role = this.role()
    if (role === 'off') throw new ApiError('invalid_state', CLOUD_WORDS.notSignedIn)
    if ((press === 'save' || press === 'leave') && role !== 'holder') throw new ApiError('invalid_state', CLOUD_WORDS.notTheHolder)
    if ((press === 'move' || press === 'take') && role === 'holder') throw new ApiError('invalid_state', CLOUD_WORDS.holdsTheWork)
  }

  saveNow(): Promise<boolean> {
    return this.exclusive(async () => {
      this.assertCan('save')
      return this.saveInner({ force: true })
    })
  }

  leave(): Promise<boolean> {
    return this.exclusive(async () => {
      this.assertCan('leave')
      return this.handOverInner(null)
    })
  }

  /** "Move the work here": asks the holder, then waits for it to let go; a desk nobody holds is claimed at once. */
  moveHere(): Promise<void> {
    return this.exclusive(async () => {
      this.assertCan('move')
      const role = this.role()
      if (role === 'taking') return this.finishTaking()
      if (role === 'waiting') return this.pollInner()
      const me = this.setup.identity
      try {
        const desk = await this.setup.client.rpc('desk_request', { computer_id: me.id, computer_name: me.name })
        if (!desk?.holderId || desk.holderId === me.id) return await this.claimAndTake(false)
        this.update({ role: 'waiting', holderName: desk.holderName, requestedAt: this.nowIso(), generation: desk.generation, savedAt: desk.savedAt, checkedAt: this.nowIso() })
        this.note('info', askedFor(desk.holderName ?? CLOUD_WORDS.anotherComputer))
        this.problem = null
        this.arm()
      } catch (error) {
        this.fail(error, checkFailed)
      } finally {
        this.emit()
      }
    })
  }

  /** The waiting computer's look: the holder let go → claim and download. */
  poll(): Promise<void> {
    return this.exclusive(() => this.pollInner())
  }

  private async pollInner(): Promise<void> {
    if (this.role() !== 'waiting') return
    try {
      const desk = await this.setup.client.rpc('desk_state', {})
      this.update({ checkedAt: this.nowIso() })
      this.problem = null
      const me = this.setup.identity
      if (!desk?.holderId || desk.holderId === me.id) await this.claimAndTake(false)
      else {
        this.update({ holderName: desk.holderName, savedAt: desk.savedAt, generation: desk.generation })
        // A third computer took the work over meanwhile and cleared the request: it is asked again.
        if (desk.requestId !== me.id) await this.setup.client.rpc('desk_request', { computer_id: me.id, computer_name: me.name })
      }
    } catch (error) {
      this.fail(error, checkFailed)
    } finally {
      this.emit()
    }
  }

  /** "Take over now": the desk is taken from the holder (which stops at its next look); its changes after its last save are not merged. */
  takeOver(): Promise<void> {
    return this.exclusive(async () => {
      this.assertCan('take')
      if (this.role() === 'taking') return this.finishTaking()
      try {
        await this.claimAndTake(true)
      } catch (error) {
        this.fail(error, checkFailed)
      } finally {
        this.emit()
      }
    })
  }

  private async claimAndTake(force: boolean): Promise<void> {
    const me = this.setup.identity
    const before = this.state()
    const desk = await this.setup.client.rpc('desk_claim', { computer_id: me.id, computer_name: me.name, force })
    if (!desk || desk.holderId !== me.id) {
      this.update({ holderName: desk?.holderName ?? null, savedAt: desk?.savedAt ?? before.savedAt, checkedAt: this.nowIso() })
      return
    }
    if (force && before.holderName) this.note('warn', tookOver(before.holderName))
    const common: Partial<CloudLocalState> = { generation: desk.generation, savedAt: desk.savedAt, holderName: null, request: null, requestedAt: null, checkedAt: this.nowIso(), leftBehind: null }
    if (!desk.snapshotKey) {
      // Nothing was ever saved: the work on this computer is the one.
      this.update({ ...common, role: 'holder' })
      this.baseline = -1
      this.note('info', CLOUD_WORDS.holdsNoCopy)
      this.arm()
      void this.exclusive(() => this.saveInner({ force: true }))
      return
    }
    this.update({ ...common, role: 'taking', snapshotKey: desk.snapshotKey })
    this.setup.folder.writePendingRestore({ manifestKey: desk.snapshotKey, generation: desk.generation, staged: false })
    this.note('info', CLOUD_WORDS.takingHere)
    this.disarm()
    await this.finishTaking()
  }

  /** Downloads what the restore needs (with progress), then starts the application again: the database is opened at the next start. */
  private async finishTaking(): Promise<void> {
    const pending = this.setup.folder.pendingRestore()
    if (!pending) {
      this.update({ role: 'elsewhere' })
      return
    }
    const controller = new AbortController()
    this.running = controller
    try {
      if (!pending.staged) {
        await stageRestore(
          { client: this.setup.client, folder: this.setup.folder, latestSchema: LATEST_SCHEMA, concurrency: this.setup.options.concurrency, signal: controller.signal, progress: (progress) => this.setProgress(progress) },
          pending
        )
      }
      this.problem = null
      this.note('info', CLOUD_WORDS.downloaded)
      this.setup.host.relaunch()
    } catch (error) {
      this.fail(error, downloadFailed)
    } finally {
      if (this.running === controller) this.running = null
      this.progress = null
      this.emit()
    }
  }

  /** One look at the desk for a screen of a computer that does not hold the work (no periodic traffic there). The holder makes its check. */
  refresh(): Promise<void> {
    return this.exclusive(async () => {
      const role = this.role()
      if (role === 'off') return
      if (role === 'holder') return this.checkInner()
      try {
        const desk = await this.setup.client.rpc('desk_state', {})
        this.update({ holderName: desk?.holderId === this.setup.identity.id ? null : (desk?.holderName ?? null), savedAt: desk?.savedAt ?? null, generation: desk?.generation ?? 0, checkedAt: this.nowIso() })
        this.problem = null
      } catch (error) {
        this.fail(error, checkFailed)
      } finally {
        this.emit()
      }
    })
  }
}
