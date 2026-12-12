// What the cloud copy keeps on this computer, in the folder `cloud/` of the data folder: who this computer is, what it last knew of the desk,
// the hashes of its files, and a download waiting to be opened. Nothing of it is ever uploaded, and a restore never replaces it: it is this
// computer's own. The session with the cloud and the key of the secrets are not here: they are in this Mac's vault.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CLOUD_FOLDER = 'cloud'
/** Where this computer's own copy of its work is kept when another computer took the work over. Never deleted by the application. */
export const LEFT_BEHIND_FOLDER = 'left-behind'

export interface ComputerIdentity {
  /** Random, made once on this computer. */
  id: string
  /** The computer's name as the owner knows it (macOS ComputerName), read again at every start. */
  name: string
}

/** The role this computer last had; null while it is not signed in (the role is then "off"). */
export type StoredRole = 'holder' | 'elsewhere' | 'waiting' | 'taking' | 'lost'

export interface CloudLocalState {
  /** The address the owner signed in with on this computer; null when signed out. */
  email: string | null
  role: StoredRole | null
  /** The desk's generation as this computer last knew it (the base of its next save while it holds the work). */
  generation: number
  /** The generation this computer's database was saved as or restored from; null when it never was (its data is its own). */
  syncedGeneration: number | null
  savedAt: string | null
  checkedAt: string | null
  holderName: string | null
  /** The manifest of the last snapshot this computer knows of. */
  snapshotKey: string | null
  /** The last copy of the secrets in the cloud, and the fingerprint of the vault it was made from. */
  vaultCopy: { key: string; fingerprint: string } | null
  /** The last save before quitting did not finish: the next start saves. */
  pendingSave: boolean
  sessionEnded: boolean
  secretsNotOpened: boolean
  leftBehind: string | null
  /** When this computer found that another one had taken the work over, and its own last save before that (the screen of "lost" says both). */
  lostAt: string | null
  lostSavedAt: string | null
  request: { computerName: string; at: string } | null
  requestedAt: string | null
}

export const EMPTY_STATE: CloudLocalState = {
  email: null,
  role: null,
  generation: 0,
  syncedGeneration: null,
  savedAt: null,
  checkedAt: null,
  holderName: null,
  snapshotKey: null,
  vaultCopy: null,
  pendingSave: false,
  sessionEnded: false,
  secretsNotOpened: false,
  leftBehind: null,
  lostAt: null,
  lostSavedAt: null,
  request: null,
  requestedAt: null
}

/** A file of the data folder as it was last hashed. */
export interface HashedFile {
  size: number
  mtimeMs: number
  sha256: string
}

/** A download waiting to be opened at the next start, before the database is. */
export interface PendingRestore {
  manifestKey: string
  generation: number
  /** Everything is downloaded into `incoming/`; only the swap is left. */
  staged: boolean
  /** How many files the download fetched (the others were here already). */
  downloaded?: number
  /** The database was swapped in; the fixes of this computer's own state may still be left (they are safe to repeat). */
  swapped?: boolean
  /** This computer's own settings, read from its database before the swap (null when it had none). */
  own?: Record<string, string> | null
}

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return null
  }
}

function writeJson(path: string, value: unknown): void {
  const temp = `${path}.tmp`
  writeFileSync(temp, JSON.stringify(value), { mode: 0o600 })
  renameSync(temp, path)
}

export class CloudFolder {
  readonly root: string
  private cached: CloudLocalState | null = null
  private hashCache: Record<string, HashedFile> | null = null

  constructor(readonly dataDir: string) {
    this.root = join(dataDir, CLOUD_FOLDER)
  }

  private ensure(): void {
    mkdirSync(this.root, { recursive: true })
  }

  /** This computer's id (made once) and its name (the system's, kept up to date). */
  identity(systemName: string): ComputerIdentity {
    this.ensure()
    const path = join(this.root, 'computer.json')
    const stored = readJson<Partial<ComputerIdentity>>(path)
    const id = typeof stored?.id === 'string' && stored.id.length > 0 ? stored.id : randomUUID()
    const name = systemName.trim() || (typeof stored?.name === 'string' ? stored.name : '') || 'Mac'
    if (stored?.id !== id || stored?.name !== name) writeJson(path, { id, name })
    return { id, name }
  }

  state(): CloudLocalState {
    if (!this.cached) this.cached = { ...EMPTY_STATE, ...(readJson<Partial<CloudLocalState>>(join(this.root, 'state.json')) ?? {}) }
    return { ...this.cached }
  }

  update(patch: Partial<CloudLocalState>): CloudLocalState {
    this.ensure()
    const next = { ...this.state(), ...patch }
    writeJson(join(this.root, 'state.json'), next)
    this.cached = next
    return { ...next }
  }

  hashes(): Record<string, HashedFile> {
    this.hashCache ??= readJson<Record<string, HashedFile>>(join(this.root, 'hashes.json')) ?? {}
    return this.hashCache
  }

  saveHashes(): void {
    this.ensure()
    writeJson(join(this.root, 'hashes.json'), this.hashes())
  }

  pendingRestore(): PendingRestore | null {
    const pending = readJson<PendingRestore>(join(this.root, 'restore.json'))
    return pending && typeof pending.manifestKey === 'string' ? pending : null
  }

  writePendingRestore(pending: PendingRestore): void {
    this.ensure()
    writeJson(join(this.root, 'restore.json'), pending)
  }

  clearPendingRestore(): void {
    rmSync(join(this.root, 'restore.json'), { force: true })
    rmSync(this.incoming(), { recursive: true, force: true })
  }

  /** Where a download is put together before it is opened. */
  incoming(): string {
    return join(this.root, 'incoming')
  }

  /** Where a save puts the copy of the database it uploads. */
  work(): string {
    return join(this.root, 'work')
  }
}
