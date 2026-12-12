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

/** Uploads everything of one save under the names of `generation` (the one it becomes when the desk records it). */
export async function uploadSnapshot(deps: SaveDeps, generation: number): Promise<Uploaded> {
  const work = deps.folder.work()
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  const keys = snapshotKeys(generation, deps.identity.id)
  const progress: CloudProgress = { kind: 'save', step: 'database', doneBytes: 0, totalBytes: 0, doneFiles: 0, totalFiles: 0 }
  const tell = (): void => deps.progress?.({ ...progress })
  tell()

  // The database: a consistent copy while the application goes on, then gzipped.
  const raw = join(work, 'ppd.sqlite')
  const gz = join(work, 'ppd.sqlite.gz')
  await deps.db.backup(raw)
  const databaseBytes = statSync(raw).size
  await pipeline(createReadStream(raw), createGzip({ level: 6 }), createWriteStream(gz))
  const snapshot = { key: keys.database, sha256: await hashFile(gz), size: statSync(gz).size, databaseBytes }
  stopIfAsked(deps.signal)

  // The files: only those the cloud does not have (one listing per run of the application, then remembered).
  const files = await inventory(deps.folder)
  let known = deps.knownFiles
  if (!known) known = new Set((await deps.client.list('files/')).map((item) => item.key.slice('files/'.length)))
  const missing = new Map<string, WorkFile>()
  for (const file of files) if (!known.has(file.sha256) && !missing.has(file.sha256)) missing.set(file.sha256, file)
  const toUpload = [...missing.values()]
  progress.step = 'files'
  progress.totalFiles = toUpload.length
  progress.totalBytes = toUpload.reduce((sum, file) => sum + file.size, 0) + snapshot.size
  tell()
  const knownNow = known
  await uploadFiles(deps, toUpload, (file) => {
    knownNow.add(file.sha256)
    progress.doneFiles += 1
    progress.doneBytes += file.size
    tell()
  })
  const newBytes = toUpload.filter((file) => knownNow.has(file.sha256)).reduce((sum, file) => sum + file.size, 0)
  const newFiles = toUpload.filter((file) => knownNow.has(file.sha256)).length

  // The secrets: a new copy only when they changed since the last one.
  progress.step = 'secrets'
  tell()
  let vaultCopy = deps.vaultCopy
  let secretsSkipped = false
  const fingerprint = travellingFingerprint(deps.secrets)
  if (!vaultCopy || vaultCopy.fingerprint !== fingerprint) {
    const key = await secretsKey(deps.secrets)
    if (key) {
      const { entries } = await readTravelling(deps.secrets)
      const [url] = await deps.client.sign('PUT', [keys.vault])
      await deps.client.put(url as string, sealSecrets(key, entries), deps.signal)
      vaultCopy = { key: keys.vault, fingerprint }
    } else {
      secretsSkipped = true
    }
  }
  stopIfAsked(deps.signal)

  // The database, then the manifest that names everything.
  progress.step = 'finishing'
  tell()
  const manifest: Manifest = {
    format: MANIFEST_FORMAT,
    appVersion: deps.appVersion,
    schemaVersion: schemaVersionOf(deps.db),
    createdAt: deps.now().toISOString(),
    computerId: deps.identity.id,
    computerName: deps.identity.name,
    dataDir: deps.folder.dataDir,
    snapshot,
    vault: vaultCopy ? { key: vaultCopy.key } : null,
    files: Object.fromEntries(files.filter((file) => knownNow.has(file.sha256)).map((file) => [file.rel, { sha256: file.sha256, size: file.size }]))
  }
  const [databaseUrl, manifestUrl] = await deps.client.sign('PUT', [keys.database, keys.manifest])
  await deps.client.put(databaseUrl as string, { path: gz }, deps.signal)
  progress.doneBytes += snapshot.size
  tell()
  await deps.client.put(manifestUrl as string, Buffer.from(JSON.stringify(manifest)), deps.signal)
  rmSync(work, { recursive: true, force: true })
  return { manifestKey: keys.manifest, manifest, newFiles, newBytes, vaultCopy, secretsSkipped, knownFiles: knownNow }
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
