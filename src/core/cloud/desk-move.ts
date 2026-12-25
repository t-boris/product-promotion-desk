// Bringing the work to this computer from another one: asking the holder and waiting for it to let go ("Move the work here"), or taking the
// desk from it ("Take over now"); then the download, after which the application starts again. Every step runs inside the desk's queue.

import type { Desk } from './client'
import type { DeskHolder } from './desk-holder'
import type { DeskRun } from './desk-run'
import type { CloudLocalState } from './local'
import { stageRestore } from './restore'
import { LATEST_SCHEMA } from './setup'
import { CLOUD_WORDS, askedFor, checkFailed, downloadFailed, tookOver } from './words'

export class DeskMove {
  constructor(
    private readonly run: DeskRun,
    private readonly holder: DeskHolder
  ) {}

  /** Asks the holder, then waits for it to let go; a desk nobody holds is claimed at once. */
  async ask(): Promise<void> {
    const { run } = this
    const role = run.role()
    if (role === 'taking') return this.finishTaking()
    if (role === 'waiting') return this.poll()
    const me = run.setup.identity
    try {
      const desk = await run.setup.client.rpc('desk_request', { computer_id: me.id, computer_name: me.name })
      if (!desk?.holderId || desk.holderId === me.id) return await this.claimAndTake(false)
      run.update({ role: 'waiting', holderName: desk.holderName, requestedAt: run.nowIso(), generation: desk.generation, savedAt: desk.savedAt, checkedAt: run.nowIso() })
      run.note('info', askedFor(desk.holderName ?? CLOUD_WORDS.anotherComputer))
      run.problem = null
      run.arm()
    } catch (error) {
      run.fail(error, checkFailed)
    } finally {
      run.emit()
    }
  }

  /** The waiting computer's look: the holder let go → claim and download. */
  async poll(): Promise<void> {
    const { run } = this
    if (run.role() !== 'waiting') return
    const { client, identity: me } = run.setup
    try {
      const desk = await client.rpc('desk_state', {})
      run.update({ checkedAt: run.nowIso() })
      run.problem = null
      if (!desk?.holderId || desk.holderId === me.id) await this.claimAndTake(false)
      else {
        run.update({ holderName: desk.holderName, savedAt: desk.savedAt, generation: desk.generation })
        // A third computer took the work over meanwhile and cleared the request: it is asked again.
        if (desk.requestId !== me.id) await client.rpc('desk_request', { computer_id: me.id, computer_name: me.name })
      }
    } catch (error) {
      run.fail(error, checkFailed)
    } finally {
      run.emit()
    }
  }

  /** The desk is taken from the holder (which stops at its next look); its changes after its last save are not merged. */
  async takeOver(): Promise<void> {
    const { run } = this
    if (run.role() === 'taking') return this.finishTaking()
    try {
      await this.claimAndTake(true)
    } catch (error) {
      run.fail(error, checkFailed)
    } finally {
      run.emit()
    }
  }

  /** One look at the desk for a screen of a computer that does not hold the work. */
  async look(): Promise<void> {
    const { run } = this
    try {
      this.noteDesk(await run.setup.client.rpc('desk_state', {}))
      run.problem = null
    } catch (error) {
      run.fail(error, checkFailed)
    } finally {
      run.emit()
    }
  }

  private noteDesk(desk: Desk | null): void {
    const { run } = this
    const holderName = desk?.holderId === run.setup.identity.id ? null : (desk?.holderName ?? null)
    run.update({ holderName, savedAt: desk?.savedAt ?? null, generation: desk?.generation ?? 0, checkedAt: run.nowIso() })
  }

  private async claimAndTake(force: boolean): Promise<void> {
    const { run } = this
    const me = run.setup.identity
    const before = run.state()
    const desk = await run.setup.client.rpc('desk_claim', { computer_id: me.id, computer_name: me.name, force })
    if (!desk || desk.holderId !== me.id) {
      run.update({ holderName: desk?.holderName ?? null, savedAt: desk?.savedAt ?? before.savedAt, checkedAt: run.nowIso() })
      return
    }
    if (force && before.holderName) run.note('warn', tookOver(before.holderName))
    const common: Partial<CloudLocalState> = { generation: desk.generation, savedAt: desk.savedAt, holderName: null, request: null, requestedAt: null, checkedAt: run.nowIso(), leftBehind: null }
    if (!desk.snapshotKey) {
      // Nothing was ever saved: the work on this computer is the one.
      run.update({ ...common, role: 'holder' })
      this.holder.beginHolding(CLOUD_WORDS.holdsNoCopy)
      return
    }
    run.update({ ...common, role: 'taking', snapshotKey: desk.snapshotKey })
    run.setup.folder.writePendingRestore({ manifestKey: desk.snapshotKey, generation: desk.generation, staged: false })
    run.note('info', CLOUD_WORDS.takingHere)
    run.disarm()
    await this.finishTaking()
  }

  /** Downloads what the restore needs (with progress), then starts the application again: the database is opened at the next start. */
  async finishTaking(): Promise<void> {
    const { run } = this
    const { client, folder, host, options } = run.setup
    const pending = folder.pendingRestore()
    if (!pending) {
      run.update({ role: 'elsewhere' })
      return
    }
    const controller = new AbortController()
    run.running = controller
    try {
      if (!pending.staged) {
        await stageRestore(
          { client, folder, latestSchema: LATEST_SCHEMA, concurrency: options.concurrency, signal: controller.signal, progress: (progress) => run.setProgress(progress) },
          pending
        )
      }
      run.problem = null
      run.note('info', CLOUD_WORDS.downloaded)
      host.relaunch()
    } catch (error) {
      run.fail(error, downloadFailed)
    } finally {
      if (run.running === controller) run.running = null
      run.progress = null
      run.emit()
    }
  }
}
