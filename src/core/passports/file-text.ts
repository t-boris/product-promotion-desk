// Reading the text of an open file, shared by the documents and the project folders of a product.

import { readSync } from 'node:fs'

/** The first `length` bytes of an open file as UTF-8 text; less when the file ends earlier. */
export function readUtf8(fd: number, length: number): string {
  const buffer = Buffer.alloc(length)
  let offset = 0
  while (offset < length) {
    const read = readSync(fd, buffer, offset, length - offset, offset)
    if (read === 0) break
    offset += read
  }
  return buffer.subarray(0, offset).toString('utf8')
}
