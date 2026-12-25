// One save of the work to the cloud (the holder only): a consistent copy of the database (SQLite's online backup), gzipped; every file of
// the work not yet in the cloud, once under its sha256; the secrets, encrypted, when they changed; and a manifest that names all of it. The
// desk records the manifest afterwards (desk_save), so a save that stops half way leaves the last recorded one as it was.

import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import type { CloudProgress } from '../../shared/cloud'
import type { Db } from '../db/database'
import type { SecretStore } from '../ports'
import { CloudError, type CloudClient } from './client'
import { eachLimited, hashFile, inventory, type WorkFile } from './files'
import type { CloudFolder, ComputerIdentity } from './local'
import { readTravelling, sealSecrets, secretsKey, travellingFingerprint } from './secrets-copy'
import { TransferProgress } from './transfer-progress'
import { CLOUD_WORDS } from './words'

export const MANIFEST_FORMAT = 1

export interface Manifest {
  format: number
  appVersion: string
  /** The newest migration of the database: a computer whose application does not know it cannot open the copy. */
  schemaVersion: number
  createdAt: string
  computerId: string
  computerName: string
  /** The data folder of the computer that saved it: a path in the database that starts with it is moved to the folder of the one restoring it. */
  dataDir: string
  snapshot: { key: string; sha256: string; size: number; databaseBytes: number }
  /** The newest copy of the secrets at the time of this save (made at this save or an earlier one); null when none was ever made. */
  vault: { key: string } | null
  files: Record<string, { sha256: string; size: number }>
}

export interface SaveDeps {
  db: Db
  folder: CloudFolder
  client: CloudClient
  identity: ComputerIdentity
  appVersion: string
  secrets: SecretStore
  now: () => Date
  concurrency: number
  signal?: AbortSignal
  progress?: (progress: CloudProgress) => void
  /** The sha256 of the files known to be in the cloud; null until the folder was listed once in this run of the application. */
  knownFiles: Set<string> | null
  /** The last copy of the secrets, and the fingerprint of the vault it was made from. */
  vaultCopy: { key: string; fingerprint: string } | null
}

export interface Uploaded {
  manifestKey: string
  manifest: Manifest
  newFiles: number
  newBytes: number
  vaultCopy: { key: string; fingerprint: string } | null
  /** The secrets changed but no key to encrypt them is kept on this Mac (signed in before, or the vault refused). */
  secretsSkipped: boolean
  knownFiles: Set<string>
}

export const snapshotKeys = (generation: number, computerId: string): { database: string; manifest: string; vault: string } => ({
  database: `snapshots/${generation}-${computerId}.sqlite.gz`,
  manifest: `snapshots/${generation}-${computerId}.json`,
  vault: `vault/${generation}-${computerId}.bin`
})

export const schemaVersionOf = (db: Db): number => (db.prepare('SELECT COALESCE(MAX(id), 0) AS v FROM schema_migrations').get() as { v: number }).v

const stopIfAsked = (signal?: AbortSignal): void => {
  if (signal?.aborted) throw new CloudError('aborted', CLOUD_WORDS.offline)
}

/** Signs and puts files, each under `files/<sha256>`, `concurrency` at a time; addresses are signed in groups just before use (they last 15 minutes). */
async function uploadFiles(deps: SaveDeps, files: WorkFile[], onFile: (file: WorkFile) => void): Promise<void> {
  const GROUP = 50
  for (let i = 0; i < files.length; i += GROUP) {
    stopIfAsked(deps.signal)
    const group = files.slice(i, i + GROUP)
    const urls = await deps.client.sign('PUT', group.map((file) => `files/${file.sha256}`))
    const byFile = new Map(group.map((file, n) => [file, urls[n] as string]))
    await eachLimited(
      group,
      deps.concurrency,
      async (file) => {
        // A file that changed since it was hashed would be stored under the wrong name: it waits for the next save.
        if ((await hashFile(file.path).catch(() => '')) !== file.sha256) return
        await deps.client.put(byFile.get(file) as string, { path: file.path }, deps.signal)
        onFile(file)
      },
      deps.signal
    )
  }
}

/** The database: a consistent copy while the application goes on, then gzipped into `gz`. */
async function packDatabase(db: Db, work: string, gz: string): Promise<Omit<Manifest['snapshot'], 'key'>> {
  const raw = join(work, 'ppd.sqlite')
  await db.backup(raw)
  const databaseBytes = statSync(raw).size
  await pipeline(createReadStream(raw), createGzip({ level: 6 }), createWriteStream(gz))
  return { sha256: await hashFile(gz), size: statSync(gz).size, databaseBytes }
}

/** The files the cloud does not have yet, each content once. */
function missingFrom(known: Set<string>, files: WorkFile[]): WorkFile[] {
  const missing = new Map<string, WorkFile>()
  for (const file of files) if (!known.has(file.sha256) && !missing.has(file.sha256)) missing.set(file.sha256, file)
  return [...missing.values()]
}

const bytesOf = (files: WorkFile[]): number => files.reduce((sum, file) => sum + file.size, 0)

interface FilesInCloud {
  /** Every file of the work that is in the cloud now. */
  stored: WorkFile[]
  /** Those of them this save put there. */
  added: WorkFile[]
  known: Set<string>
}

/** The files: only those the cloud does not have (one listing per run of the application, then remembered). */
async function saveFiles(deps: SaveDeps, databaseSize: number, progress: TransferProgress): Promise<FilesInCloud> {
  const files = await inventory(deps.folder)
  const known = deps.knownFiles ?? new Set((await deps.client.list('files/')).map((item) => item.key.slice('files/'.length)))
  const toUpload = missingFrom(known, files)
  progress.step('files', { totalFiles: toUpload.length, totalBytes: bytesOf(toUpload) + databaseSize })
  await uploadFiles(deps, toUpload, (file) => {
    known.add(file.sha256)
    progress.add({ files: 1, bytes: file.size })
  })
  const inCloud = (file: WorkFile): boolean => known.has(file.sha256)
  return { stored: files.filter(inCloud), added: toUpload.filter(inCloud), known }
}

/** The secrets: a new copy only when they changed since the last one. */
async function saveSecrets(deps: SaveDeps, vaultKey: string): Promise<Pick<Uploaded, 'vaultCopy' | 'secretsSkipped'>> {
  const { vaultCopy } = deps
  const fingerprint = travellingFingerprint(deps.secrets)
  if (vaultCopy && vaultCopy.fingerprint === fingerprint) return { vaultCopy, secretsSkipped: false }
  const key = await secretsKey(deps.secrets)
  if (!key) return { vaultCopy, secretsSkipped: true }
  const { entries } = await readTravelling(deps.secrets)
  const [url] = await deps.client.sign('PUT', [vaultKey])
  await deps.client.put(url as string, sealSecrets(key, entries), deps.signal)
  return { vaultCopy: { key: vaultKey, fingerprint }, secretsSkipped: false }
}

/** The manifest that names everything of one save. */
function manifestOf(deps: SaveDeps, parts: { snapshot: Manifest['snapshot']; vaultCopy: Uploaded['vaultCopy']; files: WorkFile[] }): Manifest {
  return {
    format: MANIFEST_FORMAT,
    appVersion: deps.appVersion,
    schemaVersion: schemaVersionOf(deps.db),
    createdAt: deps.now().toISOString(),
    computerId: deps.identity.id,
    computerName: deps.identity.name,
    dataDir: deps.folder.dataDir,
    snapshot: parts.snapshot,
    vault: parts.vaultCopy ? { key: parts.vaultCopy.key } : null,
    files: Object.fromEntries(parts.files.map((file) => [file.rel, { sha256: file.sha256, size: file.size }]))
  }
}

/** Uploads everything of one save under the names of `generation` (the one it becomes when the desk records it). */
export async function uploadSnapshot(deps: SaveDeps, generation: number): Promise<Uploaded> {
  const work = deps.folder.work()
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  const keys = snapshotKeys(generation, deps.identity.id)
  const progress = new TransferProgress({ kind: 'save', step: 'database', doneBytes: 0, totalBytes: 0, doneFiles: 0, totalFiles: 0 }, deps.progress)
  progress.tell()

  const gz = join(work, 'ppd.sqlite.gz')
  const snapshot = { key: keys.database, ...(await packDatabase(deps.db, work, gz)) }
  stopIfAsked(deps.signal)

  const { stored, added, known } = await saveFiles(deps, snapshot.size, progress)

  progress.step('secrets')
  const { vaultCopy, secretsSkipped } = await saveSecrets(deps, keys.vault)
  stopIfAsked(deps.signal)

  // The database, then the manifest that names everything.
  progress.step('finishing')
  const manifest = manifestOf(deps, { snapshot, vaultCopy, files: stored })
  const [databaseUrl, manifestUrl] = await deps.client.sign('PUT', [keys.database, keys.manifest])
  await deps.client.put(databaseUrl as string, { path: gz }, deps.signal)
  progress.add({ bytes: snapshot.size })
  await deps.client.put(manifestUrl as string, Buffer.from(JSON.stringify(manifest)), deps.signal)
  rmSync(work, { recursive: true, force: true })
  return { manifestKey: keys.manifest, manifest, newFiles: added.length, newBytes: bytesOf(added), vaultCopy, secretsSkipped, knownFiles: known }
}

const SNAPSHOT_NAME = /^snapshots\/(\d+)-[A-Za-z0-9-]+\.(?:sqlite\.gz|json)$/
const VAULT_NAME = /^vault\/(\d+)-[A-Za-z0-9-]+\.bin$/

/**
 * Keeps the snapshots of the newest `keep` generations and deletes older ones. A copy of the secrets is made only when they changed, so a
 * kept manifest may name an older copy: every copy from the oldest kept generation on is kept, and the newest one before it.
 * The files of the work are never deleted here: any kept manifest may name them.
 */
export async function pruneSnapshots(client: CloudClient, keep: number, currentVaultKey: string | null): Promise<number> {
  const snapshots = await client.list('snapshots/')
  const generationOf = (key: string, pattern: RegExp): number | null => {
    const match = pattern.exec(key)
    return match ? Number(match[1]) : null
  }
  const generations = [...new Set(snapshots.map((item) => generationOf(item.key, SNAPSHOT_NAME)).filter((g): g is number => g !== null))].sort((a, b) => b - a)
  if (generations.length <= keep) return 0
  const kept = new Set(generations.slice(0, keep))
  const oldestKept = Math.min(...kept)
  const doomed = snapshots.filter((item) => {
    const generation = generationOf(item.key, SNAPSHOT_NAME)
    return generation !== null && !kept.has(generation)
  })
  const vaults = (await client.list('vault/'))
    .map((item) => ({ key: item.key, generation: generationOf(item.key, VAULT_NAME) }))
    .filter((item): item is { key: string; generation: number } => item.generation !== null)
  const before = vaults.filter((item) => item.generation < oldestKept).sort((a, b) => b.generation - a.generation)[0]?.key ?? null
  for (const item of vaults) if (item.generation < oldestKept && item.key !== before && item.key !== currentVaultKey) doomed.push({ key: item.key, size: 0 })
  if (doomed.length === 0) return 0
  const urls = await client.sign('DELETE', doomed.map((item) => item.key))
  for (const url of urls) await client.remove(url)
  return doomed.length
}
