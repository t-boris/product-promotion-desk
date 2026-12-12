// The pieces of the cloud copy, made by the main process before the core: a download waiting to be opened is applied before the database
// is (restore.ts), and the same pieces then serve the desk at run time.

import type { CloudConfig } from '../../shared/cloud-config'
import { MIGRATIONS } from '../db/migrations'
import type { Clock, SecretStore } from '../ports'
import type { Timers } from '../pipeline/scheduler-timing'
import { CloudAccount } from './account'
import { CloudClient, NeonAuth, type CloudFetch } from './client'
import { CloudFolder, type ComputerIdentity } from './local'
import { applyPendingRestore, type RestoreOutcome } from './restore'

/** What the desk needs of the application around it. */
export interface CloudHost {
  /** Starts the application again: the download of a take-over is opened at the next start, before the database. */
  relaunch(): void
}

export interface DeskOptions {
  /** The holder's look at the cloud (and save when something changed). */
  checkEveryMs: number
  /** How often a computer that asked for the work looks whether it was let go of. */
  pollEveryMs: number
  /** How long a hand-over waits for a send in progress and the AI to finish. */
  handoverBoundMs: number
  handoverStepMs: number
  /** How long the save on quit may take (the whole shutdown has 15 seconds). */
  quitBudgetMs: number
  /** How long the holder's first look at start may hold back the start of automation. */
  startCheckMs: number
  keepSnapshots: number
  concurrency: number
}

export const DEFAULT_DESK_OPTIONS: DeskOptions = {
  checkEveryMs: 15 * 60_000,
  pollEveryMs: 20_000,
  handoverBoundMs: 10 * 60_000,
  handoverStepMs: 5_000,
  quitBudgetMs: 8_000,
  startCheckMs: 15_000,
  keepSnapshots: 10,
  concurrency: 3
}

export interface CloudSetup {
  folder: CloudFolder
  identity: ComputerIdentity
  account: CloudAccount
  client: CloudClient
  secrets: SecretStore
  host: CloudHost
  options: DeskOptions
  /** Timers of the desk's periodic steps; tests leave them out and drive the steps by hand. */
  timers: Timers | null
}

export interface CloudSetupInput {
  dataDir: string
  config: CloudConfig
  fetch: CloudFetch
  /** This Mac's vault: the session and the secrets key live there. */
  secrets: SecretStore
  computerName: string
  host: CloudHost
  clock: Clock
  options?: Partial<DeskOptions>
  timers?: Timers | null
}

export function createCloudSetup(input: CloudSetupInput): CloudSetup {
  const folder = new CloudFolder(input.dataDir)
  const account = new CloudAccount(new NeonAuth(input.config, input.fetch), input.secrets, () => input.clock.now().getTime())
  return {
    folder,
    identity: folder.identity(input.computerName),
    account,
    client: new CloudClient(input.config, input.fetch, account),
    secrets: input.secrets,
    host: input.host,
    options: { ...DEFAULT_DESK_OPTIONS, ...input.options },
    timers: input.timers ?? null
  }
}

/** The newest migration this application knows. */
export const LATEST_SCHEMA = Math.max(...MIGRATIONS.map((migration) => migration.id))

/** The start-up step of the main process, before the core opens the database: opens a download that waits. Never throws. */
export function restoreBeforeStart(setup: CloudSetup, clock: Clock): Promise<RestoreOutcome> {
  return applyPendingRestore({
    folder: setup.folder,
    secrets: setup.secrets,
    identity: setup.identity,
    latestSchema: LATEST_SCHEMA,
    client: setup.account.hasSession() ? setup.client : null,
    now: () => clock.now()
  })
}
