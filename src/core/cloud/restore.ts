// Bringing the work to this computer. Two steps:
//  1. stage: download the manifest, the files this computer does not have (into their places, each written to a temporary name and
//     renamed when its sha256 is right), the database and the secrets copy (into cloud/incoming/). This runs while the application is up
//     (with progress, after "Move the work here" or "Take over now"), and again at the next start for anything left.
//  2. apply, at the start, before the core opens the database: this computer's own settings are read from its database, the downloaded one
//     takes its place (stale -wal/-shm removed first), and the copy is fixed for this computer: paths that pointed into the other
//     computer's data folder, this computer's own settings, the accounts that work in a browser (their sign-ins stay on the other computer),
//     and the secrets written into this Mac's vault.

import Database from 'better-sqlite3'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import type { CloudProgress } from '../../shared/cloud'
import { openDatabase, type Db } from '../db/database'
import type { SecretStore } from '../ports'
import { CloudError, type CloudClient } from './client'
import { eachLimited, hashFile, placeOf } from './files'
import { LEFT_BEHIND_FOLDER, type CloudFolder, type ComputerIdentity, type PendingRestore } from './local'
import { openSecrets, secretsKey, thisMacOnly, travellingFingerprint, writeTravelling } from './secrets-copy'
import { MANIFEST_FORMAT, type Manifest } from './snapshot'
import { CLOUD_WORDS, SIGN_IN_HERE_SIGNAL, downloadFailed, newerCopy, ownDatabaseKept, pathsRewritten, restoreFailed, restoredLine, secretsCopied, signInAgain } from './words'

export { SIGN_IN_HERE_SIGNAL }

export const DATABASE_FILE = 'ppd.sqlite'

/** Settings of `app` that belong to the computer, not to the work: kept from this computer's own database, or the defaults on a new one. */
export const PER_COMPUTER_APP_SETTINGS = ['startAtLogin', 'keepAwake', 'webMode', 'engineId'] as const
/** Whole settings that belong to the computer (the pause of automation, the record of the last shutdown). */
const isPerComputerKey = (key: string): boolean => key === 'automation.paused' || key.startsWith('lifecycle.')

export interface StageDeps {
  client: CloudClient
  folder: CloudFolder
  /** The newest migration this application knows: a copy made by a newer one is refused before anything is downloaded. */
  latestSchema: number
  concurrency: number
  signal?: AbortSignal
  progress?: (progress: CloudProgress) => void
}

export interface LogLine {
  level: 'info' | 'warn' | 'error'
  message: string
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function parseManifest(bytes: Buffer): Manifest {
  let manifest: Manifest
  try {
    manifest = JSON.parse(bytes.toString('utf8')) as Manifest
  } catch {
    throw new CloudError('failed', CLOUD_WORDS.brokenCopy)
  }
  const ok =
    manifest &&
    typeof manifest.format === 'number' &&
    typeof manifest.schemaVersion === 'number' &&
    typeof manifest.dataDir === 'string' &&
    typeof manifest.computerId === 'string' &&
    manifest.snapshot &&
    typeof manifest.snapshot.key === 'string' &&
    typeof manifest.snapshot.sha256 === 'string' &&
    manifest.files &&
    typeof manifest.files === 'object'
  if (!ok) throw new CloudError('failed', CLOUD_WORDS.brokenCopy)
  return manifest
}

const stopIfAsked = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new CloudError('aborted', CLOUD_WORDS.offline)
}

/** Downloads one object to `path` through a temporary name, refusing it unless its sha256 is the expected one. */
async function fetchChecked(deps: StageDeps, url: string, path: string, sha256: string, onBytes: (bytes: number) => void): Promise<void> {
  mkdirSync(dirname(path), { recursive: true })
  const part = `${path}.cloud-part`
  try {
    const got = await deps.client.download(url, part, deps.signal, onBytes)
    if (got.sha256 !== sha256) throw new CloudError('failed', CLOUD_WORDS.brokenCopy)
    renameSync(part, path)
  } finally {
    rmSync(part, { force: true })
  }
}

/** Downloads everything the restore needs; what is already here and right is not downloaded again. Marks the restore staged. */
export async function stageRestore(deps: StageDeps, pending: PendingRestore): Promise<{ manifest: Manifest; downloaded: number }> {
  const { client, folder } = deps
  const [manifestUrl] = await client.sign('GET', [pending.manifestKey])
  const manifest = parseManifest(await client.bytes(manifestUrl as string, deps.signal))
  if (manifest.format > MANIFEST_FORMAT || manifest.schemaVersion > deps.latestSchema) throw new CloudError('refused', newerCopy(manifest.appVersion))

  const incoming = folder.incoming()
  mkdirSync(incoming, { recursive: true })
  const cache = folder.hashes()
  const wanted: Array<{ rel: string; path: string; sha256: string; size: number }> = []
  for (const [rel, file] of Object.entries(manifest.files)) {
    const path = placeOf(folder.dataDir, rel)
    if (!path || typeof file?.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256)) continue
    if (existsSync(path)) {
      const info = statSync(path)
      const known = cache[rel]
      const sha = known && known.size === info.size && known.mtimeMs === info.mtimeMs ? known.sha256 : await hashFile(path).catch(() => '')
      if (sha === file.sha256) continue
    }
    wanted.push({ rel, path, sha256: file.sha256, size: Number(file.size) || 0 })
  }

  const progress: CloudProgress = {
    kind: 'download',
    step: 'files',
    doneBytes: 0,
    totalBytes: wanted.reduce((sum, file) => sum + file.size, 0) + manifest.snapshot.size,
    doneFiles: 0,
    totalFiles: wanted.length
  }
  const tell = (): void => deps.progress?.({ ...progress })
  tell()
  const onBytes = (bytes: number): void => {
    progress.doneBytes += bytes
    tell()
  }
  const GROUP = 50
  for (let i = 0; i < wanted.length; i += GROUP) {
    stopIfAsked(deps.signal)
    const group = wanted.slice(i, i + GROUP)
    const urls = await client.sign('GET', group.map((file) => `files/${file.sha256}`))
    const urlOf = new Map(group.map((file, n) => [file.rel, urls[n] as string]))
    await eachLimited(
      group,
      deps.concurrency,
      async (file) => {
        await fetchChecked(deps, urlOf.get(file.rel) as string, file.path, file.sha256, onBytes)
        const info = statSync(file.path)
        cache[file.rel] = { size: info.size, mtimeMs: info.mtimeMs, sha256: file.sha256 }
        progress.doneFiles += 1
        tell()
      },
      deps.signal
    )
  }
  folder.saveHashes()

  progress.step = 'database'
  tell()
  const gz = join(incoming, `${DATABASE_FILE}.gz`)
  const [databaseUrl] = await client.sign('GET', [manifest.snapshot.key])
  await fetchChecked(deps, databaseUrl as string, gz, manifest.snapshot.sha256, onBytes)
  const unpacked = join(incoming, `${DATABASE_FILE}.part`)
  await pipeline(createReadStream(gz), createGunzip(), createWriteStream(unpacked))
  renameSync(unpacked, join(incoming, DATABASE_FILE))
  rmSync(gz, { force: true })

  progress.step = 'secrets'
  tell()
  rmSync(join(incoming, 'vault.bin'), { force: true })
  if (manifest.vault) {
    const [vaultUrl] = await client.sign('GET', [manifest.vault.key])
    writeFileSync(join(incoming, 'vault.bin'), await client.bytes(vaultUrl as string, deps.signal), { mode: 0o600 })
  }
  writeFileSync(join(incoming, 'manifest.json'), JSON.stringify(manifest))
  folder.writePendingRestore({ ...pending, staged: true, downloaded: wanted.length })
  progress.step = 'finishing'
  tell()
  return { manifest, downloaded: wanted.length }
}

/** This computer's own settings, read from its database before the downloaded one takes its place; null when it has none. */
function readOwnSettings(path: string): Record<string, string> | null {
  if (!existsSync(path)) return null
  let db: Database.Database | null = null
  try {
    db = new Database(path, { fileMustExist: true })
    const rows = db.prepare("SELECT key, value FROM settings WHERE key = 'app' OR key = 'automation.paused' OR key LIKE 'lifecycle.%'").all() as { key: string; value: string }[]
    return Object.fromEntries(rows.map((row) => [row.key, row.value]))
  } catch {
    return null
  } finally {
    db?.close()
  }
}

const quoted = (name: string): string => `"${name.replace(/"/g, '""')}"`

/**
 * Every text in the database that names a file in the other computer's data folder is made to name the same file in this one: the drafts'
 * attachments and video covers, what a platform holds to publish, the profiles' pictures, and anything else that kept a full path. A path
 * outside the data folder (the owner's own files a product source points at) is left as it is.
 */
export function rewritePaths(db: Db, oldDir: string, newDir: string): number {
  if (oldDir === newDir || oldDir === '') return 0
  const forms = new Map<string, string>([[`${oldDir}/`, `${newDir}/`]])
  const escaped = JSON.stringify(oldDir).slice(1, -1)
  if (escaped !== oldDir) forms.set(`${escaped}/`, `${JSON.stringify(newDir).slice(1, -1)}/`)
  forms.set(JSON.stringify(oldDir), JSON.stringify(newDir))
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string; sql: string | null }[]
  const virtual = tables.filter((table) => /^\s*CREATE\s+VIRTUAL\s+TABLE/i.test(table.sql ?? '')).map((table) => table.name)
  let places = 0
  for (const { name } of tables) {
    if (name === 'schema_migrations' || virtual.some((v) => name === v || name.startsWith(`${v}_`))) continue
    const columns = (db.prepare(`PRAGMA table_info(${quoted(name)})`).all() as { name: string }[]).map((column) => column.name)
    for (const column of columns) {
      const c = quoted(column)
      for (const [from, to] of forms) {
        places += db.prepare(`UPDATE ${quoted(name)} SET ${c} = replace(${c}, ?, ?) WHERE typeof(${c}) = 'text' AND instr(${c}, ?) > 0`).run(from, to, from).changes
      }
      places += db.prepare(`UPDATE ${quoted(name)} SET ${c} = ? WHERE typeof(${c}) = 'text' AND ${c} = ?`).run(newDir, oldDir).changes
    }
  }
  return places
}

export interface FixUp {
  oldDir: string
  newDir: string
  /** This computer's own settings from before the swap; null on a computer that had no database. */
  own: Record<string, string> | null
  /** The copy was saved by another computer: the accounts' browser sign-ins are not here. */
  fromAnotherComputer: boolean
}

/** Makes the downloaded database this computer's. Safe to repeat (a start that stopped half way runs it again). */
export function fixUpRestored(db: Db, fix: FixUp): { places: number; accounts: number } {
  return db.transaction(() => {
    const places = rewritePaths(db, fix.oldDir, fix.newDir)

    const read = (key: string): string | null => (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null
    const write = (key: string, value: string): void => void db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
    const parse = (text: string | null | undefined): Record<string, unknown> => {
      try {
        const value = JSON.parse(text ?? '') as unknown
        return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
      } catch {
        return {}
      }
    }
    const app = parse(read('app'))
    const ownApp = fix.own?.app !== undefined ? parse(fix.own.app) : null
    for (const key of PER_COMPUTER_APP_SETTINGS) {
      if (ownApp && Object.hasOwn(ownApp, key)) app[key] = ownApp[key]
      else delete app[key]
    }
    write('app', JSON.stringify(app))
    // The pause of automation and the record of the last shutdown are this computer's: its own values, or none (the defaults) on a computer
    // that had no database. Nothing of the other computer's pause or last shutdown applies here.
    const restoredOwn = (db.prepare("SELECT key FROM settings WHERE key = 'automation.paused' OR key LIKE 'lifecycle.%'").all() as { key: string }[]).map((row) => row.key)
    for (const key of restoredOwn) db.prepare('DELETE FROM settings WHERE key = ?').run(key)
    for (const [key, value] of Object.entries(fix.own ?? {})) if (isPerComputerKey(key)) write(key, value)

    // The sign-ins to sites stay on the other computer; the identity is kept, so what was approved for it stays approved.
    const accounts = fix.fromAnotherComputer
      ? db.prepare("UPDATE accounts SET status = 'login_required', last_check_signal = ? WHERE access = 'browser' AND status <> 'suspended'").run(SIGN_IN_HERE_SIGNAL).changes
      : 0
    return { places, accounts }
  })()
}

export interface ApplyDeps {
  folder: CloudFolder
  secrets: SecretStore
  identity: ComputerIdentity
  latestSchema: number
  /** Needed only when the download did not finish before the restart. */
  client: CloudClient | null
  now: () => Date
}

export interface RestoreOutcome {
  /** The downloaded work is this computer's now. */
  applied: boolean
  /** What happened, for the log (written once the core is up). */
  lines: LogLine[]
}

const stamp = (date: Date): string => date.toISOString().replace(/\..*$/, '').replace(/:/g, '-')

/**
 * The start-up step, before the core opens the database: opens a download that is waiting. Never throws: a download that cannot finish
 * leaves this computer "taking" (the application then offers to try again), and the database is only replaced by a complete one.
 */
export async function applyPendingRestore(deps: ApplyDeps): Promise<RestoreOutcome> {
  const { folder } = deps
  let pending = folder.pendingRestore()
  if (!pending) return { applied: false, lines: [] }
  const lines: LogLine[] = []
  if (!pending.staged) {
    if (!deps.client) return { applied: false, lines }
    try {
      await stageRestore({ client: deps.client, folder, latestSchema: deps.latestSchema, concurrency: 3 }, pending)
      pending = folder.pendingRestore() as PendingRestore
    } catch (error) {
      lines.push({ level: 'error', message: downloadFailed(errorText(error)) })
      return { applied: false, lines }
    }
  }

  const dataDir = folder.dataDir
  const incoming = folder.incoming()
  let manifest: Manifest
  try {
    manifest = parseManifest(readFileSync(join(incoming, 'manifest.json')))
  } catch (error) {
    folder.writePendingRestore({ ...pending, staged: false })
    lines.push({ level: 'error', message: restoreFailed(errorText(error)) })
    return { applied: false, lines }
  }

  const dbPath = join(dataDir, DATABASE_FILE)
  try {
    if (!pending.swapped) {
      const own = readOwnSettings(dbPath)
      pending = { ...pending, own }
      folder.writePendingRestore(pending)
      // A database this computer never saved to the cloud nor got from it is its own work: it is kept, never replaced unseen.
      if (existsSync(dbPath) && folder.state().syncedGeneration === null) {
        const aside = join(dataDir, LEFT_BEHIND_FOLDER, `${stamp(deps.now())}-before-cloud`)
        mkdirSync(aside, { recursive: true })
        for (const suffix of ['', '-wal', '-shm']) if (existsSync(dbPath + suffix)) renameSync(dbPath + suffix, join(aside, DATABASE_FILE + suffix))
        lines.push({ level: 'info', message: ownDatabaseKept(aside) })
      }
      // The old write-ahead log belongs to the old database: opened with the new one it would damage it.
      rmSync(`${dbPath}-wal`, { force: true })
      rmSync(`${dbPath}-shm`, { force: true })
      renameSync(join(incoming, DATABASE_FILE), dbPath)
      pending = { ...pending, swapped: true }
      folder.writePendingRestore(pending)
    }

    const db = openDatabase(dbPath)
    let fixed: { places: number; accounts: number }
    try {
      fixed = fixUpRestored(db, { oldDir: manifest.dataDir, newDir: dataDir, own: pending.own ?? null, fromAnotherComputer: manifest.computerId !== deps.identity.id })
    } finally {
      db.close()
    }

    // The secrets: written into this Mac's vault when this Mac's key opens them.
    let secretsNotOpened = false
    let copied = 0
    // Whether this Mac's vault now holds exactly what the copy holds; when it had secrets of its own that the copy lacks, the copy in the
    // cloud is not this Mac's secrets and the next save makes a new one.
    let vaultIsTheCopy = false
    const vaultFile = join(incoming, 'vault.bin')
    if (existsSync(vaultFile)) {
      const key = await secretsKey(deps.secrets)
      try {
        if (!key) throw new Error('no key')
        const entries = openSecrets(key, readFileSync(vaultFile))
        copied = await writeTravelling(deps.secrets, entries)
        vaultIsTheCopy = deps.secrets.keys().every((name) => thisMacOnly(name) || Object.hasOwn(entries, name))
      } catch {
        secretsNotOpened = true
      }
    }

    folder.update({
      role: 'holder',
      generation: pending.generation,
      syncedGeneration: pending.generation,
      snapshotKey: pending.manifestKey,
      savedAt: manifest.createdAt,
      holderName: null,
      request: null,
      requestedAt: null,
      leftBehind: null,
      pendingSave: false,
      secretsNotOpened,
      // An unopened copy, or one with fewer secrets than this Mac has, is not this Mac's: the next save makes a copy of what this Mac has.
      vaultCopy: manifest.vault && vaultIsTheCopy ? { key: manifest.vault.key, fingerprint: travellingFingerprint(deps.secrets) } : null
    })
    folder.clearPendingRestore()

    lines.push({ level: 'info', message: restoredLine(manifest.computerName, manifest.snapshot.databaseBytes ?? 0, Object.keys(manifest.files).length, pending.downloaded ?? 0) })
    if (fixed.places > 0) lines.push({ level: 'info', message: pathsRewritten(fixed.places) })
    if (fixed.accounts > 0) lines.push({ level: 'info', message: signInAgain(fixed.accounts) })
    if (copied > 0) lines.push({ level: 'info', message: secretsCopied(copied) })
    if (secretsNotOpened) lines.push({ level: 'warn', message: CLOUD_WORDS.secretsNotOpened })
    return { applied: true, lines }
  } catch (error) {
    lines.push({ level: 'error', message: restoreFailed(errorText(error)) })
    return { applied: false, lines }
  }
}
