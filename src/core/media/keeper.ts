// Putting a checked file into the library folder and its row into the database, so that the two always agree: one copy of each content per
// product, the bytes that were checked, and nothing left behind by an add that failed.

import { access, copyFile, readFile, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import { isVideoMime, type Id, type MediaItem } from '../../shared/types'
import type { Core } from '../core'
import { EXTENSION_BY_MIME, validateAttachments } from '../pipeline/attachments'
import { sha256OfFile } from '../pipeline/util'
import { imageSize } from './image-size'
import { inFolder } from './plain-file'
import type { MediaStore, NewMedia } from './store'
import { videoSize } from './video-size'

/** A picture of more pixels than this is refused: a small file can unpack into gigabytes of memory when it is shown. */
const MAX_PIXELS = 80_000_000

/** What the library writes down about a file besides the file itself. */
export type MediaAbout = Pick<NewMedia, 'productId' | 'name' | 'origin' | 'description'>

/** A file that was validated and hashed where it is, and the extension it is kept with. */
export interface CheckedFile {
  mime: string
  sha256: string
  extension: string
}

/** A file in its place in the library folder; `size` is null when its header does not say. */
type FileInPlace = Pick<NewMedia, 'file' | 'mime' | 'sha256' | 'bytes'> & { size: { width: number; height: number } | null }

/** The size of a picture; one with more pixels than the application keeps is refused. */
function pictureSize(bytes: Buffer, mime: string): FileInPlace['size'] {
  const size = imageSize(bytes, mime)
  if (size && size.width * size.height > MAX_PIXELS) {
    throw new ApiError('invalid_attachment', `The picture is ${size.width} × ${size.height} pixels; the most this application keeps is ${MAX_PIXELS / 1_000_000} million pixels.`)
  }
  return size
}

export class MediaKeeper {
  constructor(
    private readonly core: Core,
    private readonly store: MediaStore
  ) {}

  /**
   * A video or a recording kept in the library: the file was validated and hashed where it is; it is copied once, and the copy is hashed again, so what is kept is exactly the bytes that
   * were checked (a file that changes while it is being copied is refused, and nothing of it stays). The same video added again is the one the library has.
   */
  async keepLarge(path: string, checked: CheckedFile, about: MediaAbout): Promise<MediaItem> {
    const first = this.store.byHash(about.productId, checked.sha256)
    if (first) return this.measured(await this.withItsFile(first, path))
    const id = this.store.newId()
    const file = `${id}${checked.extension}`
    const target = join(this.store.folder(), file)
    try {
      await copyFile(path, target)
      if ((await sha256OfFile(target)) !== checked.sha256) throw new ApiError('invalid_attachment', `"${about.name}" changed while it was being added. Add it again.`)
      const raced = this.store.byHash(about.productId, checked.sha256)
      if (raced) {
        await rm(target, { force: true })
        return raced
      }
      const isVideo = isVideoMime(checked.mime)
      // Its size as it is shown (a phone video filmed upright is upright) is read from the copy's header; a header that does not say leaves it unknown.
      const size = isVideo ? await videoSize(target, checked.mime) : null
      const bytes = (await stat(target)).size
      return this.record(id, isVideo ? 'video' : 'recording', { file, mime: checked.mime, sha256: checked.sha256, bytes, size }, about)
    } catch (error) {
      await rm(target, { force: true })
      throw error
    }
  }

  /** Validates the incoming file as it is now and keeps it as a picture of the library (or returns the same picture that is there already). */
  async keepPicture(incoming: string, about: MediaAbout, how: 'move' | 'copy'): Promise<MediaItem> {
    const [checked] = await validateAttachments([{ name: about.name, path: incoming, mime: '', sha256: '' }])
    const first = this.store.byHash(about.productId, checked.sha256)
    if (first) return this.withItsFile(first, incoming)
    const id = this.store.newId()
    const file = `${id}${EXTENSION_BY_MIME[checked.mime]}`
    const target = join(this.store.folder(), file)
    if (how === 'move') await rename(incoming, target)
    else await copyFile(incoming, target)
    try {
      const bytes = await readFile(target)
      const size = pictureSize(bytes, checked.mime)
      // The same picture may have been added by another paste while this file was being put in place (the library holds one of each, by
      // content): the check and the insert follow each other with nothing awaited between them, so the second one finds the first and keeps that.
      const raced = this.store.byHash(about.productId, checked.sha256)
      if (raced) {
        await rm(target, { force: true })
        return raced
      }
      return this.record(id, 'picture', { file, mime: checked.mime, sha256: checked.sha256, bytes: bytes.length, size }, about)
    } catch (error) {
      // Whatever went wrong, no file of this attempt stays in the library folder.
      await rm(target, { force: true })
      throw error
    }
  }

  /** The row of a file that is in its place, said in the log and to the screens. Nothing is awaited here: see the check before it in `keepPicture`. */
  private record(id: Id, kind: 'picture' | 'video' | 'recording', inPlace: FileInPlace, about: MediaAbout): MediaItem {
    const { size, ...held } = inPlace
    const item = this.store.insert(id, { ...about, ...held, width: size?.width ?? null, height: size?.height ?? null })
    this.core.log.info('pipeline', `A ${kind} was added to the library (${about.origin}): ${about.name}.`)
    this.core.events.changed('media')
    return item
  }

  /**
   * A picture the library knows already. If its file went missing (something outside the application removed it), the bytes that came
   * in now are put back, so pasting the picture again repairs it instead of returning a picture that cannot be shown or sent.
   */
  private async withItsFile(item: MediaItem, incoming: string): Promise<MediaItem> {
    try {
      await access(item.path)
    } catch {
      await copyFile(incoming, item.path)
      this.core.log.info('pipeline', `The file of a picture of the library was missing and has been put back: ${item.name}.`)
    }
    return item
  }

  /** The item with its size, read from its header when the library has none yet (a video kept by 0.128.0 and added again). */
  private async measured(item: MediaItem): Promise<MediaItem> {
    if (!isVideoMime(item.mime) || (item.width !== null && item.height !== null) || !inFolder(this.store.folder(), item.path)) return item
    const size = await videoSize(item.path, item.mime)
    if (!size) return item
    this.store.setSize(item.id, size.width, size.height)
    // The screens that show the library learn the size at once (the slot and the preview frame the video by it).
    this.core.events.changed('media')
    return this.store.get(item.id) ?? item
  }

  /**
   * The videos whose size the library does not know (kept by 0.128.0 and earlier) are measured from their headers at each start; one whose header
   * does not say stays unknown and is looked at again next time (a header is read in a few small reads, so that costs nothing).
   */
  async measureVideos(): Promise<number> {
    let measured = 0
    for (const item of this.store.videosWithoutSize()) {
      // Only a file of the library folder is read, as when a video is played.
      if (!inFolder(this.store.folder(), item.path)) continue
      const size = await videoSize(item.path, item.mime)
      if (!size) continue
      this.store.setSize(item.id, size.width, size.height)
      measured += 1
    }
    if (measured > 0) {
      this.core.log.info('pipeline', `The size of ${measured} video${measured === 1 ? '' : 's'} of the library was read.`)
      this.core.events.changed('media')
    }
    return measured
  }
}
