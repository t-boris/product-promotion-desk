// The files of the work that travel with the cloud copy: the picture library and its videos (media/), the pictures read from posts
// (post-pictures/) and the profiles' pictures (profiles/). Never: the sign-ins to sites (chrome-profiles/, Partitions/), the speech models
// (downloaded again), diagnostics, shrunk copies, temporary work, a file still being added (media/incoming-*) or the AI's work folder
// (media/work/) or the work on AI videos (media/reels/: what was captured on a site stays on the computer it was captured on). Each file is hashed once per size and change time, and kept in the cloud once under its sha256.

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { isAbsolute, join, normalize, sep } from 'node:path'
import type { CloudFolder } from './local'

export const UPLOADED_FOLDERS = ['media', 'post-pictures', 'profiles'] as const

export interface WorkFile {
  /** The path inside the data folder, with "/" between parts (the manifest's key). */
  rel: string
  path: string
  size: number
  sha256: string
}

/** An empty part, a step out of the folder, or a hidden file or folder. */
const isUnsafePart = (part: string): boolean => part === '' || part === '.' || part === '..' || part.startsWith('.')

/** A file that is still being written. */
const isUnfinished = (rel: string): boolean => rel.endsWith('.cloud-part') || rel.endsWith('.tmp')

/** What stays on this computer inside media/: the AI's work folder, the work on AI videos, and a file still being added. */
function staysInMedia(parts: string[]): boolean {
  const name = parts[1]
  return name === 'work' || name === 'reels' || (parts.length === 2 && Boolean(name?.startsWith('incoming-')))
}

/** Whether a path inside the data folder travels with the cloud copy. */
export function travels(rel: string): boolean {
  const parts = rel.split('/')
  const top = parts[0]
  if (!UPLOADED_FOLDERS.includes(top as (typeof UPLOADED_FOLDERS)[number]) || parts.length < 2) return false
  if (parts.some(isUnsafePart) || isUnfinished(rel)) return false
  return !(top === 'media' && staysInMedia(parts))
}

/** The absolute path of a manifest's key, or null when the key would leave the data folder or is not a file that travels. */
export function placeOf(dataDir: string, rel: string): string | null {
  if (isAbsolute(rel) || rel.includes('\\') || !travels(rel)) return null
  const path = normalize(join(dataDir, ...rel.split('/')))
  return path.startsWith(normalize(dataDir) + sep) ? path : null
}

export async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

interface FoundFile {
  rel: string
  path: string
  size: number
  mtimeMs: number
}

/** Every file of the data folder that travels, with its size and change time (no file is read). */
async function travelling(dataDir: string): Promise<FoundFile[]> {
  const found: FoundFile[] = []
  const walk = async (rel: string): Promise<void> => {
    let entries: string[]
    try {
      entries = await readdir(join(dataDir, ...rel.split('/')))
    } catch {
      return
    }
    for (const name of entries.sort()) {
      const childRel = `${rel}/${name}`
      const path = join(dataDir, ...childRel.split('/'))
      let info
      try {
        info = await lstat(path)
      } catch {
        continue
      }
      if (info.isDirectory()) {
        if (travels(`${childRel}/x`)) await walk(childRel)
        continue
      }
      if (info.isFile() && travels(childRel)) found.push({ rel: childRel, path, size: info.size, mtimeMs: info.mtimeMs })
    }
  }
  for (const top of UPLOADED_FOLDERS) await walk(top)
  return found
}

/** A short fingerprint of the files that travel (their names, sizes and change times): a file added, changed or removed changes it. */
export async function filesSignature(dataDir: string): Promise<string> {
  const hash = createHash('sha256')
  for (const file of await travelling(dataDir)) hash.update(`${file.rel}\0${file.size}\0${file.mtimeMs}\n`)
  return hash.digest('hex')
}

/** Every file that travels, hashed (from the cache when its size and change time are the ones hashed before). */
export async function inventory(folder: CloudFolder): Promise<WorkFile[]> {
  const cache = folder.hashes()
  const found: WorkFile[] = []
  const seen = new Set<string>()
  for (const file of await travelling(folder.dataDir)) {
    seen.add(file.rel)
    const known = cache[file.rel]
    let sha256 = known && known.size === file.size && known.mtimeMs === file.mtimeMs ? known.sha256 : null
    if (!sha256) {
      try {
        sha256 = await hashFile(file.path)
      } catch {
        continue
      }
      cache[file.rel] = { size: file.size, mtimeMs: file.mtimeMs, sha256 }
    }
    found.push({ rel: file.rel, path: file.path, size: file.size, sha256 })
  }
  for (const rel of Object.keys(cache)) if (!seen.has(rel)) delete cache[rel]
  folder.saveHashes()
  return found
}

/** Runs `work` for every item, at most `limit` at a time; the first failure stops the rest and is thrown. */
export async function eachLimited<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>, signal?: AbortSignal): Promise<void> {
  let next = 0
  let failed: unknown = null
  const lane = async (): Promise<void> => {
    while (failed === null && next < items.length) {
      if (signal?.aborted) return
      const item = items[next++] as T
      try {
        await work(item)
      } catch (error) {
        failed ??= error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane))
  if (failed !== null) throw failed
}
