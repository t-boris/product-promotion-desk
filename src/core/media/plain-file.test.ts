// Opening a file of the library (`plain-file.ts`): only a plain file, inside the library's folder.

import { execFileSync } from 'node:child_process'
import type * as Fs from 'node:fs/promises'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inFolder, openPlainFile } from './plain-file'

/** Whether each file the opener opened was closed, in the order they were opened. */
const closed: boolean[] = []
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof Fs>()
  const open = async (...args: Parameters<typeof real.open>) => {
    const handle = await real.open(...args)
    const close = handle.close.bind(handle)
    const at = closed.push(false) - 1
    handle.close = async () => {
      closed[at] = true
      return close()
    }
    return handle
  }
  return { ...real, open }
})

describe('a file of the library folder', () => {
  it('is a file of the folder itself: not the folder, a folder below it (it may be a link to anywhere) or a path that leads out', () => {
    expect(inFolder('/d/media', '/d/media/a.mp4')).toBe(true)
    expect(inFolder('/d/media', '/d/media/..a.mp4')).toBe(true)
    expect(inFolder('/d/media', '/d/media/sub/a.mp4')).toBe(false)
    expect(inFolder('/d/media', '/d/media')).toBe(false)
    expect(inFolder('/d/media', '/d/media/..')).toBe(false)
    expect(inFolder('/d/media', '/d/media/../secret.mp4')).toBe(false)
    expect(inFolder('/d/media', '/d/media-old/a.mp4')).toBe(false)
    expect(inFolder('/d/media', '/elsewhere/a.mp4')).toBe(false)
  })
})

describe('opening a file of the library', () => {
  let folder = ''
  afterEach(async () => {
    if (folder) await rm(folder, { recursive: true, force: true })
    folder = ''
  })

  it('opens a plain file, and refuses a folder, a pipe and a link in its place', async () => {
    folder = await mkdtemp(join(tmpdir(), 'ppd-plain-file-'))
    const real = join(folder, 'real.mp4')
    await writeFile(real, 'video')
    const file = await openPlainFile(real)
    expect((await file.readFile()).toString()).toBe('video')
    await file.close()

    const dir = join(folder, 'dir.mp4')
    await mkdir(dir)
    closed.length = 0
    await expect(openPlainFile(dir)).rejects.toThrow()
    // What it opened and refused, it closed.
    expect(closed).toEqual([true])
    const pipe = join(folder, 'pipe.mp4')
    execFileSync('mkfifo', [pipe])
    // Opened without waiting: a pipe nobody writes to does not hold the open (the test would time out).
    await expect(openPlainFile(pipe)).rejects.toThrow()
    const link = join(folder, 'link.mp4')
    await symlink(real, link)
    await expect(openPlainFile(link)).rejects.toThrow()
  })
})
