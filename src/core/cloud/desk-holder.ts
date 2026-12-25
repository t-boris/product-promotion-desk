// The computer that holds the work: it looks at the desk, saves the work to the cloud, hands it over to a computer that asked for it, and
// stops when another computer took it. Every step here runs inside the desk's queue (DeskRun.exclusive), except the save on quit.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getAutomation } from '../pipeline/lifecycle'
import { CloudError, type Desk } from './client'
import type { WorkMark } from './desk-changes'
import { isCloudError, reasonOf, type DeskRun } from './desk-run'
import { LEFT_BEHIND_FOLDER, type CloudLocalState } from './local'
import { pruneSnapshots, uploadSnapshot, type Uploaded } from './snapshot'
import { CLOUD_WORDS, checkFailed, cloudRefused, handedOver, lostLine, requestSeen, saveFailed, savedLine } from './words'

const stamp = (date: Date): string => date.toISOString().replace(/\..*$/, '').replace(/:/g, '-')

export class DeskHolder {
  /** The sha256 of the files known to be in the cloud (listed once per run of the application). */
  private knownFiles: Set<string> | null = null

  constructor(private readonly run: DeskRun) {}

  // ───────────────────────────── the look ─────────────────────────────

  async check(): Promise<void> {
    const { run } = this
    if (run.role() !== 'holder' || run.state().sessionEnded) return
    const { client, identity } = run.setup
    try {
      let desk = await client.rpc('desk_check', { computer_id: identity.id })
      // No desk at all: the cloud was emptied. The work here is the one; it is claimed again.
      if (!desk) desk = await client.rpc('desk_claim', { computer_id: identity.id, computer_name: identity.name, force: false })
      run.problem = null
      await this.see(desk)
    } catch (error) {
      run.fail(error, checkFailed)
    } finally {
      run.emit()
    }
  }

  /** What a look at the desk found: still ours (with a request to hand over, perhaps), or another computer took it. */
  private async see(desk: Desk | null): Promise<void> {
    const { run } = this
    const me = run.setup.identity
    if (!desk || desk.holderId !== me.id) {
      await this.becomeLost(desk)
      return
    }
    const asked = desk.requestId !== null && desk.requestId !== me.id
    run.update({
      checkedAt: run.nowIso(),
      generation: desk.generation,
      savedAt: desk.savedAt ?? run.state().savedAt,
      request: asked ? this.requestOf(desk) : null
    })
    // A request seen while quitting is seen again at the next start.
    if (asked && !run.handover && !run.quitting) await this.handOver(desk.requestName)
  }

  private requestOf(desk: Desk): CloudLocalState['request'] {
    return { computerName: desk.requestName ?? '', at: desk.requestedAt ?? this.run.nowIso() }
  }

  // ───────────────────────────── the save ─────────────────────────────

  /** This computer holds the work from now on, and its copy in the cloud is not made yet. */
  beginHolding(line: string): void {
    const { run } = this
    run.changes.forget()
    run.note('info', line)
    run.arm()
    // The first save uploads everything (a few hundred MB): it runs after this step, with progress.
    void run.exclusive(() => this.save({ force: true }))
  }

  /** After a sign-out: what was known of the copy in the cloud no longer holds. */
  forgetSaved(): void {
    this.knownFiles = null
    this.run.changes.forget()
  }

  /** Saves the work (the holder only). True when it was saved or nothing had changed; false when it could not be. */
  async save(options: { force: boolean; signal?: AbortSignal }): Promise<boolean> {
    const { run } = this
    if (run.role() !== 'holder') return false
    if (run.state().sessionEnded) {
      run.problem = CLOUD_WORDS.sessionEnded
      return false
    }
    if (!options.force && !(await run.changes.dirty())) return true
    const controller = new AbortController()
    run.running = controller
    const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal
    const startedMs = Date.now()
    const mark = await run.changes.mark()
    const before = run.state()
    try {
      const uploaded = await this.upload(before, signal)
      const desk = await this.record(uploaded.manifestKey, before.generation)
      this.remember(uploaded, desk, mark)
      this.noteSaved(uploaded, Date.now() - startedMs)
      await this.prune(uploaded)
      run.running = null
      run.progress = null
      await this.see(desk)
      return true
    } catch (error) {
      await this.saveRefused(error)
      return false
    } finally {
      if (run.running === controller) run.running = null
      run.progress = null
      run.emit()
    }
  }

  private async upload(before: CloudLocalState, signal: AbortSignal): Promise<Uploaded> {
    const { core, setup } = this.run
    const uploaded = await uploadSnapshot(
      {
        db: core.db,
        folder: setup.folder,
        client: setup.client,
        identity: setup.identity,
        appVersion: core.appVersion,
        secrets: setup.secrets,
        now: () => core.clock.now(),
        concurrency: setup.options.concurrency,
        signal,
        progress: (progress) => this.run.setProgress(progress),
        knownFiles: this.knownFiles,
        vaultCopy: before.vaultCopy
      },
      before.generation + 1
    )
    this.knownFiles = uploaded.knownFiles
    return uploaded
  }

  /** Records the uploaded copy on the desk as the newest one; `base` is the generation this computer last knew. */
  private async record(manifestKey: string, base: number): Promise<Desk> {
    const { client, identity } = this.run.setup
    let desk: Desk | null
    try {
      desk = await client.rpc('desk_save', { computer_id: identity.id, base, key: manifestKey })
    } catch (error) {
      if (!isCloudError(error, 'stale')) throw error
      // An earlier save reached the cloud without its answer reaching here: if the desk is still ours, the base was only behind.
      const now = await client.rpc('desk_state', {})
      if (!now || now.holderId !== identity.id) throw new CloudError('not_holder', CLOUD_WORDS.notHolder)
      desk = await client.rpc('desk_save', { computer_id: identity.id, base: now.generation, key: manifestKey })
    }
    if (!desk) throw new CloudError('failed', cloudRefused(200))
    return desk
  }

  private remember(uploaded: Uploaded, desk: Desk, mark: WorkMark): void {
    const { run } = this
    run.changes.saved(mark)
    run.update({
      generation: desk.generation,
      syncedGeneration: desk.generation,
      snapshotKey: uploaded.manifestKey,
      savedAt: desk.savedAt ?? run.nowIso(),
      vaultCopy: uploaded.vaultCopy,
      pendingSave: false
    })
    run.problem = null
  }

  private noteSaved(uploaded: Uploaded, tookMs: number): void {
    this.run.note('info', savedLine(uploaded.manifest.snapshot.databaseBytes, uploaded.newFiles, uploaded.newBytes, tookMs))
    if (uploaded.secretsSkipped) this.run.note('warn', CLOUD_WORDS.secretsNotCopied)
  }

  private async prune(uploaded: Uploaded): Promise<void> {
    const { client, options } = this.run.setup
    try {
      await pruneSnapshots(client, options.keepSnapshots, uploaded.vaultCopy?.key ?? null)
    } catch (error) {
      // The next save prunes.
      this.run.note('warn', `Old copies in the cloud were not removed; the next save tries again: ${reasonOf(error)}`)
    }
  }

  private async saveRefused(error: unknown): Promise<void> {
    if (isCloudError(error, 'not_holder')) await this.becomeLost(await this.run.setup.client.rpc('desk_state', {}).catch(() => null))
    else this.run.fail(error, saveFailed)
  }

  // ───────────────────────────── letting go ─────────────────────────────

  /** Anything running that a hand-over waits for: a send, the AI, a check of a channel. */
  private busy(): boolean {
    const { core } = this.run
    const sending = core.services.sending?.awaited().sending ?? false
    const ai = core.aiActivity.list().some((run) => run.status === 'running')
    const cycles = getAutomation(core).state().activeRuns > 0
    return sending || ai || cycles
  }

  /** Stops new work, waits (bounded) for what runs, saves and lets go. `to` is the computer that asked; null for "Leave this computer". */
  async handOver(to: string | null): Promise<boolean> {
    const { run } = this
    if (run.role() !== 'holder') return false
    run.handover = { to, phase: 'finishing' }
    run.note('info', to ? requestSeen(to) : CLOUD_WORDS.leaving)
    run.emit()
    try {
      const { handoverBoundMs, handoverStepMs } = run.setup.options
      for (let waited = 0; this.busy() && waited < handoverBoundMs; waited += handoverStepMs) await run.core.sleep(handoverStepMs)
      if (this.busy()) run.note('warn', CLOUD_WORDS.stillBusy)
      run.handover = { to, phase: 'saving' }
      run.emit()
      const saved = await this.save({ force: false })
      if (!saved || run.role() !== 'holder') return false
      run.handover = { to, phase: 'releasing' }
      run.emit()
      await run.setup.client.rpc('desk_release', { computer_id: run.setup.identity.id })
      run.update({ role: 'elsewhere', holderName: to, request: null, checkedAt: run.nowIso() })
      run.note('info', to ? handedOver(to) : CLOUD_WORDS.letGo)
      run.disarm()
      return true
    } catch (error) {
      run.fail(error, saveFailed)
      return false
    } finally {
      run.handover = null
      run.emit()
    }
  }

  /** Another computer took the work: nothing more is done here, and this computer's own copy is kept aside as a file, never merged. */
  async becomeLost(desk: Desk | null): Promise<void> {
    const { run } = this
    run.running?.abort()
    const leftBehind = await this.putAside()
    const state = run.state()
    const holderName = desk?.holderName ?? null
    run.update({
      role: 'lost',
      holderName,
      leftBehind,
      // This computer's own last save, before the desk's time (the other computer's) takes its place below.
      lostAt: run.nowIso(),
      lostSavedAt: state.savedAt,
      request: null,
      generation: desk?.generation ?? state.generation,
      savedAt: desk?.savedAt ?? state.savedAt,
      checkedAt: run.nowIso()
    })
    run.note('warn', lostLine(holderName ?? CLOUD_WORDS.anotherComputer, leftBehind ?? run.core.dataDir))
    run.disarm()
    run.emit()
  }

  /** Copies this computer's database aside and returns the folder; null when it could not be copied. */
  private async putAside(): Promise<string | null> {
    const { core } = this.run
    try {
      const folder = join(core.dataDir, LEFT_BEHIND_FOLDER, stamp(core.clock.now()))
      mkdirSync(folder, { recursive: true })
      // A consistent copy of the open database: moving the open file away would leave the application writing into it, and the next start
      // with an empty database (and without this computer's own settings).
      await core.db.backup(join(folder, 'ppd.sqlite'))
      return folder
    } catch (error) {
      // The database itself stays where it is; only the copy aside is missing.
      this.run.note('error', `The copy of this computer's data could not be put aside: ${reasonOf(error)}`)
      return null
    }
  }
}
