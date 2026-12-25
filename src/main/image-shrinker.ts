// Makes a smaller copy of a picture with Electron's own image support (no extra library). Used when a site refuses a profile picture for
// its size: the AI asks for "shrink_to_kb" and the application uploads this copy. The original is never changed.

import { randomUUID } from 'node:crypto'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { nativeImage, type NativeImage } from 'electron'
import type { ImageShrinker } from '../core/ports'

const QUALITIES = [88, 78, 68, 56, 44]
/** Each round makes the picture this much smaller on its sides. */
const SCALE_STEP = 0.8
const MAX_ROUNDS = 8
const MIN_SIDE = 160

/** The picture as a JPEG of the best quality that fits into `maxBytes`; null when none does. */
function jpegWithin(picture: NativeImage, maxBytes: number): Buffer | null {
  for (const quality of QUALITIES) {
    const bytes = picture.toJPEG(quality)
    if (bytes.length <= maxBytes) return bytes
  }
  return null
}

export class ElectronImageShrinker implements ImageShrinker {
  async shrink(source: string, maxBytes: number, outDir: string): Promise<string> {
    const original = nativeImage.createFromPath(source)
    if (original.isEmpty()) throw new Error('The picture could not be read.')
    const { width, height } = original.getSize()
    let scale = 1
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const side = Math.round(width * scale)
      if (round > 0 && Math.min(side, Math.round(height * scale)) < MIN_SIDE) break
      const current = scale === 1 ? original : original.resize({ width: side, quality: 'best' })
      const bytes = jpegWithin(current, maxBytes)
      if (bytes) {
        await mkdir(outDir, { recursive: true })
        const path = join(outDir, `picture-${Math.round(maxBytes / 1024)}kb.jpg`)
        await writeFile(path, bytes)
        return path
      }
      scale *= SCALE_STEP
    }
    throw new Error(`The picture cannot be made smaller than ${Math.round(maxBytes / 1024)} KB without becoming too small to be useful.`)
  }
}

/** A picture already this small in bytes and in pixels is shown to the AI as it is. */
const FIT_AS_IT_IS_BYTES = 1_500_000
const FIT_QUALITY = 85

/**
 * A copy of a picture for an AI engine to look at: its longer side at most `maxSide`, as a JPEG in `outDir`. A picture that is small enough
 * already, and one Electron's image support cannot read, is returned as it is (the engines read the library's formats themselves). The original
 * is never changed.
 */
export async function fitPictureForAi(source: string, maxSide: number, outDir: string): Promise<string> {
  const original = nativeImage.createFromPath(source)
  if (original.isEmpty()) return source
  const { width, height } = original.getSize()
  const longer = Math.max(width, height)
  if (longer <= maxSide && (await stat(source)).size <= FIT_AS_IT_IS_BYTES) return source
  const scale = Math.min(1, maxSide / longer)
  const fitted = scale < 1 ? original.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' }) : original
  await mkdir(outDir, { recursive: true })
  const path = join(outDir, `${randomUUID()}.jpg`)
  await writeFile(path, fitted.toJPEG(FIT_QUALITY))
  return path
}
