// Whether the work changed since the last save. The desk's own log lines are rows of the same database; they are counted apart, so a line
// about a save is not a change that needs the next one.

import type { Core } from '../core'
import { filesSignature } from './files'
import { CLOUD_SECRETS_KEY, travellingFingerprint } from './secrets-copy'
import type { CloudSetup } from './setup'

/** The work as it was at one moment: the count of the database's changes and the fingerprint of the files that travel. */
export interface WorkMark {
  changes: number
  files: string
}

export class WorkChanges {
  /** The database's changes at the last save (its own log lines left out); -1 until this run saved once. */
  private baseline = -1
  /** Rows the desk's own log lines wrote: they are not a change of the work. */
  private ownWrites = 0
  /** The fingerprint of the files that travel at the last save; null until this run saved once. */
  private filesAt: string | null = null

  constructor(
    private readonly core: Core,
    private readonly setup: CloudSetup
  ) {}

  /** Something changed since the last save: the database, a file that travels, or the secrets that travel. */
  async dirty(): Promise<boolean> {
    if (this.baseline < 0 || this.ofTheWork() !== this.baseline) return true
    const { secrets, folder } = this.setup
    if (secrets.has(CLOUD_SECRETS_KEY) && folder.state().vaultCopy?.fingerprint !== travellingFingerprint(secrets)) return true
    return this.filesAt !== (await filesSignature(this.core.dataDir))
  }

  /** The work as it is now, taken before a save: what changes while the save runs needs the next one. */
  async mark(): Promise<WorkMark> {
    const changes = this.ofTheWork()
    return { changes, files: await filesSignature(this.core.dataDir) }
  }

  saved(mark: WorkMark): void {
    this.baseline = mark.changes
    this.filesAt = mark.files
  }

  /** The database is the one last saved (or just downloaded): only what changes from now on needs the next save. */
  async startFromSaved(): Promise<void> {
    this.baseline = this.ofTheWork()
    this.filesAt = await filesSignature(this.core.dataDir)
  }

  /** The next save is needed whatever changed. */
  forget(): void {
    this.baseline = -1
  }

  /** Runs a write of the desk itself (a line in the log) without counting it as a change of the work. */
  withoutCounting(write: () => void): void {
    const before = this.count()
    write()
    this.ownWrites += this.count() - before
  }

  private ofTheWork(): number {
    return this.count() - this.ownWrites
  }

  private count(): number {
    try {
      return (this.core.db.prepare('SELECT total_changes() AS n').get() as { n: number }).n
    } catch {
      return 0
    }
  }
}
