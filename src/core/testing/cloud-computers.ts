// Computers for the tests of the cloud copy: each has its own data folder, its own vault (this Mac's) and its own core, and all of them
// talk to one FakeCloud. A computer can be restarted the way the application starts (the restore before the core opens the database).

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Core, CoreDeps } from '../core'
import { deskOf, startDesk } from '../cloud'
import type { DeskService } from '../cloud/desk'
import type { RestoreOutcome } from '../cloud/restore'
import { createCloudSetup, restoreBeforeStart, type CloudSetup, type DeskOptions } from '../cloud/setup'
import type { FakeCloud } from './fake-cloud'
import { seedProduct } from '../pipeline/scheduler-seed'
import { MemorySecretStore, makeTestCore, type FakeClock } from './fakes'

export const EMAIL = 'owner@example.com'
export const PASSWORD = 'correct horse battery staple'

export class Computer {
  core!: Core
  desk!: DeskService
  setup!: CloudSetup
  relaunches = 0

  constructor(
    readonly cloud: FakeCloud,
    readonly clock: FakeClock,
    readonly name: string,
    readonly options: { extra?: Partial<CoreDeps>; desk?: Partial<DeskOptions> } = {},
    readonly dir: string = mkdtempSync(join(tmpdir(), 'ppd-cloud-')),
    readonly secrets: MemorySecretStore = new MemorySecretStore()
  ) {
    this.boot()
  }

  private makeSetup(): CloudSetup {
    return createCloudSetup({
      dataDir: this.dir,
      config: this.cloud.config,
      fetch: this.cloud.fetch,
      secrets: this.secrets,
      computerName: this.name,
      host: { relaunch: () => void (this.relaunches += 1) },
      clock: this.clock,
      options: { handoverStepMs: 1, handoverBoundMs: 20, quitBudgetMs: 4_000, ...this.options.desk },
      timers: null
    })
  }

  private boot(): void {
    this.setup = this.makeSetup()
    this.core = makeTestCore({ dbPath: join(this.dir, 'ppd.sqlite'), dataDir: this.dir, secrets: this.secrets, clock: this.clock, cloud: this.setup, ...this.options.extra }).core
    this.desk = deskOf(this.core) as DeskService
  }

  /** Quits and starts again as the application does: a waiting download is opened before the core, then the desk starts. */
  async restart(): Promise<RestoreOutcome> {
    await this.core.shutdown()
    const outcome = await restoreBeforeStart(this.makeSetup(), this.clock)
    this.boot()
    for (const line of outcome.lines) this.core.log[line.level]('cloud', line.message)
    await startDesk(this.core)
    return outcome
  }

  /** Gives this computer work of its own (a product): only a computer with work makes the first copy in the cloud. */
  withWork(name = 'Vivaa'): this {
    seedProduct(this.core, { name })
    return this
  }

  /** Writes a file inside the data folder. */
  file(rel: string, content: string | Buffer): string {
    const path = join(this.dir, ...rel.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
    return path
  }

  logs(): string[] {
    return (this.core.db.prepare('SELECT message FROM log_events ORDER BY id').all() as { message: string }[]).map((row) => row.message)
  }
}
