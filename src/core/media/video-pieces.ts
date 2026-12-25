// Reading a video of the library in pieces, for the screen to play it: a few reads at a time, and only from the plain file the library keeps.

import type { FileHandle } from 'node:fs/promises'
import { ApiError } from '../../shared/api'
import type { MediaItem } from '../../shared/types'
import { createLimiter } from './limiter'
import { inFolder, openPlainFile } from './plain-file'

/** The most bytes of a video one `media.read` returns: the screen builds the video from pieces of this size. */
export const VIDEO_PIECE = 4 * 1024 * 1024
/** How many pieces are read at once, and how many more may wait: a screen reads one piece after another, so more is not a screen playing a video. */
const READS_AT_ONCE = 4
const READS_WAITING = 8

export class VideoPieces {
  constructor(private readonly folder: () => string) {}

  /** A flood of reads waits its turn instead of holding many pieces in memory at once, and beyond a few waiting it is refused in words. */
  private readonly oneOfFewReads = createLimiter(READS_AT_ONCE, READS_WAITING, () => new ApiError('invalid_state', 'Too many pieces of videos are asked for at once. Press play again in a moment.'))

  read(item: MediaItem, offset: number, wanted: number): Promise<{ base64: string; total: number }> {
    return this.oneOfFewReads(() => this.readPiece(item, offset, wanted))
  }

  /** A piece of the video's file: only the plain file the library keeps in its folder (`openPlainFile`). */
  private async readPiece(item: MediaItem, offset: number, wanted: number): Promise<{ base64: string; total: number }> {
    const gone = new ApiError('not_found', `The file of "${item.name}" is not in the library folder any more.`)
    if (!inFolder(this.folder(), item.path)) throw gone
    let file: FileHandle
    try {
      file = await openPlainFile(item.path)
    } catch {
      throw gone
    }
    try {
      const { size: total } = await file.stat()
      if (offset > total) throw new ApiError('invalid_input', 'The video ends before that point.')
      const piece = Buffer.alloc(Math.min(wanted, VIDEO_PIECE, total - offset))
      const { bytesRead } = await file.read(piece, 0, piece.length, offset)
      return { base64: piece.subarray(0, bytesRead).toString('base64'), total }
    } finally {
      await file.close().catch(() => undefined)
    }
  }
}
