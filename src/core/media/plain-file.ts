// Opening a file of the library for reading. The library keeps plain files it copied itself; anything else in its place (a link, a pipe, a device)
// is not read, and a file outside its folder is not read either.

import { constants } from 'node:fs'
import { open, type FileHandle } from 'node:fs/promises'
import { relative, sep } from 'node:path'

/**
 * Opens `path` for reading, and only a plain file. A link put in its place is not followed; a pipe does not hold the open forever (it is opened
 * without waiting); and the file that was opened is the one checked, so nothing can be swapped in between a check and the open.
 */
export async function openPlainFile(path: string): Promise<FileHandle> {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!(await file.stat()).isFile()) throw new Error('Only a plain file is read.')
    return file
  } catch (error) {
    await file.close().catch(() => undefined)
    throw error
  }
}

/**
 * Whether `path` is a file of `folder` itself once `..` is resolved. The library keeps its files side by side in its folder, so a row whose file
 * name leads out of it, or into a folder below it (which may be a link to anywhere), is not read.
 */
export function inFolder(folder: string, path: string): boolean {
  const way = relative(folder, path)
  return way !== '' && way !== '..' && !way.includes(sep) && !way.includes('/')
}
