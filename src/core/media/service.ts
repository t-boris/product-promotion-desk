// The picture library of a product (DEC-030): pictures come from a file dialog, the clipboard, a drop or the AI's image tool, are checked
// like any attachment, and live in the data folder as files that never change. A draft that uses a picture is bound to its bytes by the
// approval hash, so a picture is only ever added, never edited; removing one is refused while a draft carries it.

import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { ApiError } from '../../shared/api'
import { FILE_PURPOSES, isAudioMime, isVideoMime, type FilePurpose, type Id, type MediaItem, type MediaOrigin, type MediaShape } from '../../shared/types'
import type { Core } from '../core'
import { found, requireText } from '../channels/errors'
import { EXTENSION_BY_MIME, ATTACHMENT_MAX_BYTES, mimeOfPath, sniffMime, validateAttachments } from '../pipeline/attachments'
import { sha256OfFile } from '../pipeline/util'
import { audioKind } from './audio'
import { imageEngine, isShape, mediaPrompt, withMadeImage } from './make'
import { MediaKeeper, type MediaAbout } from './keeper'
import { pictureSaverOf } from './save-picture'
import { MediaStore } from './store'
import { VIDEO_PIECE, VideoPieces } from './video-pieces'

export { VIDEO_PIECE } from './video-pieces'

const MAX_NAME = 120
const MAX_DESCRIPTION = 600
const THUMB_DEFAULT = 240
const THUMB_MIN = 48
/** The most pixels (longest side) of a copy for the screen: the viewer that shows a picture large asks for this much. */
const THUMB_MAX = 2048
/** Without Electron's image support the whole file is shown when it is this small. */
const WHOLE_FILE_THUMB_MAX = 1_500_000
const ORPHAN_DAYS = 30

const cleanName = (name: string, fallback: string): string => {
  // eslint-disable-next-line no-control-regex
  const base = basename(name.replace(/[\u0000-\u001f\u007f]+/g, ' ')).trim()
  return (base || fallback).slice(0, MAX_NAME)
}

const cleanDescription = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, MAX_DESCRIPTION) : '')

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** The longest side of a copy for the screen, within what one may be. */
const thumbSide = (asked: unknown): number =>
  Math.min(THUMB_MAX, Math.max(THUMB_MIN, Math.round(typeof asked === 'number' && Number.isFinite(asked) ? asked : THUMB_DEFAULT)))

/** The refusal of a build that cannot open the file dialog; it names the way to add the file that does work. */
const noDialog = (only: 'video' | undefined): ApiError =>
  new ApiError(
    'no_picker',
    only === 'video'
      ? 'This version cannot open a file dialog here. Drop the video from the Finder.'
      : 'This version cannot open a file dialog here. Paste the picture (Command-V) or drop it on the editor.'
  )

export class MediaService {
  readonly store: MediaStore

  private readonly keeper: MediaKeeper
  private readonly pieces: VideoPieces

  constructor(private readonly core: Core) {
    this.store = new MediaStore(core.db, core.dataDir, () => core.clock.now().toISOString())
    this.keeper = new MediaKeeper(core, this.store)
    this.pieces = new VideoPieces(() => this.store.folder())
  }

  async status(args: { checkEngine?: boolean }): Promise<{ canPick: boolean; canReveal: boolean; canMake: boolean | null; makeReason: string | null }> {
    const tools = this.core.mediaTools
    const base = { canPick: tools !== null, canReveal: tools !== null }
    if (!args?.checkEngine) return { ...base, canMake: null, makeReason: null }
    try {
      await imageEngine(this.core)
      return { ...base, canMake: true, makeReason: null }
    } catch (error) {
      return { ...base, canMake: false, makeReason: messageOf(error) }
    }
  }

  list(args: { productId: Id }): MediaItem[] {
    return this.store.list(this.product(args.productId))
  }

  /** The system's file dialog for a purpose (a source's file, image or folder, a picture): only the paths the owner chose; nothing is read or copied here. */
  async choose(args: { purpose: FilePurpose }): Promise<string[]> {
    if (!FILE_PURPOSES.includes(args?.purpose)) throw new ApiError('invalid_input', 'Say what the file is for.')
    const tools = this.core.mediaTools
    if (!tools) throw new ApiError('no_picker', 'This version cannot open a file dialog here. Type the path instead.')
    return tools.choose(args.purpose)
  }

  /**
   * The file dialog: pictures and videos, or only a video (`only: 'video'`, the video of a quick post). Every file the owner chose is added, the others are
   * named in one refusal.
   */
  async pick(args: { productId: Id; only?: 'video' }): Promise<MediaItem[]> {
    const productId = this.product(args.productId)
    if (args.only !== undefined && args.only !== 'video') throw new ApiError('invalid_input', 'The file dialog lists pictures and videos, or only videos.')
    const tools = this.core.mediaTools
    if (!tools) throw noDialog(args.only)
    const chosen = args.only === 'video' ? await tools.choose('video') : await tools.pick()
    const added: MediaItem[] = []
    const refused: string[] = []
    for (const path of chosen) {
      try {
        added.push(await this.addPicked(productId, path, args.only))
      } catch (error) {
        refused.push(error instanceof ApiError ? error.message : `${basename(path)}: ${messageOf(error)}`)
      }
    }
    if (added.length === 0 && refused.length > 0) throw new ApiError('invalid_attachment', refused.join(' '))
    return added
  }

  /** One file the dialog returned. The dialog of videos lists only videos, but what it returns is checked here too: a picture is never copied in as "the video". */
  private async addPicked(productId: Id, path: string, only: 'video' | undefined): Promise<MediaItem> {
    if (only === 'video' && !isVideoMime(mimeOfPath(path) ?? '')) throw new ApiError('invalid_attachment', `${basename(path)}: only a video (MP4, MOV, M4V or WebM) can be chosen here.`)
    return this.addFile(productId, path, cleanName(path, 'picture'), 'picked', '')
  }

  /** A picture from bytes (the clipboard, a drop): the file is written, checked and kept, or refused with nothing left behind. */
  async add(args: { productId: Id; name: string; base64: string; origin: Exclude<MediaOrigin, 'generated'>; description?: string }): Promise<MediaItem> {
    const productId = this.product(args.productId)
    if (typeof args.base64 !== 'string' || args.base64 === '') throw new ApiError('invalid_attachment', 'The picture is empty.')
    if (args.base64.length > Math.ceil((ATTACHMENT_MAX_BYTES * 4) / 3) + 8) throw new ApiError('invalid_attachment', `The picture is larger than ${Math.round(ATTACHMENT_MAX_BYTES / 1024 / 1024)} MB.`)
    if (args.origin !== 'pasted' && args.origin !== 'dropped' && args.origin !== 'picked' && args.origin !== 'card' && args.origin !== 'frame') throw new ApiError('invalid_input', 'Say where the picture came from.')
    const bytes = Buffer.from(args.base64, 'base64')
    const mime = sniffMime(bytes.subarray(0, 16))
    if (!mime) throw new ApiError('invalid_attachment', 'This is not a PNG, JPEG, GIF or WebP picture.')
    const folder = this.store.folder()
    await mkdir(folder, { recursive: true })
    const incoming = join(folder, `incoming-${this.store.newId()}${EXTENSION_BY_MIME[mime]}`)
    await writeFile(incoming, bytes)
    try {
      const about = { productId, name: cleanName(args.name, 'pasted picture'), origin: args.origin, description: cleanDescription(args.description) }
      return await this.keeper.keepPicture(incoming, about, 'move')
    } finally {
      await rm(incoming, { force: true })
    }
  }

  /** A picture or a video from a file on this computer (a dropped file, the file dialog): copied into the library, the original is not touched. */
  async addPath(args: { productId: Id; path: string; origin: 'picked' | 'dropped' }): Promise<MediaItem> {
    const productId = this.product(args.productId)
    if (typeof args.path !== 'string' || args.path === '') throw new ApiError('invalid_attachment', 'Choose a file.')
    if (args.origin !== 'picked' && args.origin !== 'dropped') throw new ApiError('invalid_input', 'Say where the file came from.')
    return this.addFile(productId, args.path, cleanName(args.path, 'file'), args.origin, '')
  }

  /**
   * A picture or a video from a file on this computer: copied into the library, the original is not touched. A recording (an audio file) is taken
   * only where `recordings` says so (the material of a session of the Studio): everywhere else a file is added to be attached to a post, and a
   * post never carries a recording.
   */
  async addFile(productId: Id, path: string, name: string, origin: MediaOrigin, description: string, recordings = false): Promise<MediaItem> {
    const folder = this.store.folder()
    await mkdir(folder, { recursive: true })
    const about: MediaAbout = { productId, name, origin, description }
    // A recording (an audio file) is kept for its speech and is never a part of a post: it is checked apart from what a post may carry.
    const audio = await audioKind(path)
    if (audio && !recordings) throw new ApiError('invalid_attachment', `"${name}" is a recording. A post carries pictures and videos only; a recording can be material of a session in the Studio.`)
    if (audio) return this.keeper.keepLarge(path, { ...audio, sha256: await sha256OfFile(path) }, about)
    const [checked] = await validateAttachments([{ name, path, mime: '', sha256: '' }])
    // A video is not read into memory, copied twice or measured in pixels: it is hashed in pieces and copied once.
    if (isVideoMime(checked.mime)) return this.keeper.keepLarge(path, { mime: checked.mime, sha256: checked.sha256, extension: EXTENSION_BY_MIME[checked.mime] }, about)
    const incoming = join(folder, `incoming-${this.store.newId()}${EXTENSION_BY_MIME[checked.mime]}`)
    await copyFile(path, incoming)
    try {
      return await this.keeper.keepPicture(incoming, about, 'copy')
    } finally {
      await rm(incoming, { force: true })
    }
  }

  /** An item of the library by its id, or null: a screen asks for an attachment's shape, and one that is gone is not an error there. */
  itemIfAny(args: { id: Id }): MediaItem | null {
    return typeof args?.id === 'string' && args.id !== '' ? this.store.get(args.id) : null
  }

  /** An item of the library by its id; `what` names it when it is not there ("The video was not found…" to a screen playing one). */
  item(id: unknown, what = 'The picture'): MediaItem {
    return found(() => {
      const item = this.store.get(requireText(id, what))
      if (!item) throw new Error('not found')
      return item
    }, what)
  }

  async thumb(args: { id: Id; side?: number }): Promise<{ dataUrl: string } | null> {
    const item = this.store.get(typeof args.id === 'string' ? args.id : '')
    if (!item) return null
    // A recording has nothing to show.
    if (isAudioMime(item.mime)) return null
    const side = thumbSide(args.side)
    try {
      if (isVideoMime(item.mime)) return await this.poster(item, side)
      if (this.core.mediaTools) return { dataUrl: await this.core.mediaTools.thumbnail(item.path, side) }
      if (item.bytes > WHOLE_FILE_THUMB_MAX) return null
      return { dataUrl: `data:${item.mime};base64,${(await readFile(item.path)).toString('base64')}` }
    } catch {
      return null
    }
  }

  /** A video is shown by a frame of it (the system makes one); where the system cannot, there is none and the screen draws a tile that says "Video". */
  private async poster(item: MediaItem, side: number): Promise<{ dataUrl: string } | null> {
    const poster = this.core.mediaTools?.poster ? await this.core.mediaTools.poster(item.path, item.mime, side) : null
    return poster ? { dataUrl: poster } : null
  }

  /**
   * A piece of a video of the library, for the screen to play it (the window shows nothing it is not given: the pieces become a Blob there). Only a video
   * is read this way, only by its id in the library, and at most `VIDEO_PIECE` bytes at a time.
   */
  async read(args: { id: Id; offset: number; length?: number }): Promise<{ base64: string; total: number }> {
    const item = this.item(args?.id, 'The video')
    if (!isVideoMime(item.mime)) throw new ApiError('invalid_input', 'Only a video is read in pieces; a picture is shown by its copy.')
    const offset = args.offset
    if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) throw new ApiError('invalid_input', 'Say where in the video to read from.')
    const wanted = args.length === undefined ? VIDEO_PIECE : args.length
    if (typeof wanted !== 'number' || !Number.isSafeInteger(wanted) || wanted < 1) throw new ApiError('invalid_input', 'Say how much of the video to read.')
    return this.pieces.read(item, offset, wanted)
  }

  /** Measures the videos whose size the library does not know, at each start; gives how many were measured. */
  measureVideos(): Promise<number> {
    return this.keeper.measureVideos()
  }

  describe(args: { id: Id; description: string }): MediaItem {
    const item = this.item(args.id)
    this.store.describe(item.id, cleanDescription(args.description))
    this.core.events.changed('media')
    return this.item(item.id)
  }

  /** Taking a picture out of the library never changes a draft: it is refused while a draft carries the picture. */
  async remove(args: { id: Id }): Promise<void> {
    const item = this.item(args.id)
    if (this.store.usedByDraft(item)) throw new ApiError('in_use', 'A draft uses this picture, so it stays in the library. Take it out of the draft first, or leave it.')
    if (this.store.usedByStudio(item)) throw new ApiError('in_use', 'A session of the Studio uses this file as material, so it stays in the library. Remove it from the material first, or leave it.')
    this.store.delete(item.id)
    await rm(item.path, { force: true })
    this.core.events.changed('media')
  }

  /** Saves the stored file of a picture of the library where the owner chooses (the Save dialog); null when the dialog was closed. */
  async save(args: { id: Id }): Promise<{ path: string } | null> {
    const item = this.item(args.id)
    return pictureSaverOf(this.core).saveFile(item.path, item.name, item.mime, isVideoMime(item.mime) ? 'video' : 'picture')
  }

  reveal(args: { id: Id }): void {
    const item = this.item(args.id)
    if (!this.core.mediaTools) throw new ApiError('no_picker', 'This version cannot open the file manager here.')
    this.core.mediaTools.reveal(item.path)
  }

  /** The AI makes a picture from the owner's description; every press makes a new picture, none replaces another. */
  async make(args: { productId: Id; description: string; shape: MediaShape }): Promise<MediaItem> {
    const productId = this.product(args.productId)
    const description = cleanDescription(args.description)
    if (!description) throw new ApiError('invalid_input', 'Describe the picture first: what it shows and how it looks.')
    if (!isShape(args.shape)) throw new ApiError('invalid_input', 'Choose a shape: square, wide or tall.')
    const item = await withMadeImage(
      this.core,
      { label: 'media.make', subject: productId, prompt: mediaPrompt(description, args.shape), folder: join(this.store.folder(), 'work') },
      (file, engineLabel) => this.addFile(productId, file, `${engineLabel} picture.png`, 'generated', description)
    )
    return item
  }

  /** Files of an add that never finished (a crash between the copy and the end): they are not pictures, and nothing refers to them. */
  private async clearStrayFiles(): Promise<void> {
    const folder = this.store.folder()
    let names: string[]
    try {
      names = await readdir(folder)
    } catch {
      return
    }
    const hourAgo = this.core.clock.now().getTime() - 60 * 60 * 1000
    for (const name of names.filter((n) => n.startsWith('incoming-'))) {
      try {
        if ((await stat(join(folder, name))).mtimeMs < hourAgo) await rm(join(folder, name), { force: true })
      } catch (error) {
        this.core.log.warn('media', `A file of an unfinished add was not removed: ${messageOf(error)}`)
      }
    }
  }

  /** Pictures nobody uses and nobody added lately go; a picture a draft carries never does. */
  async cleanOrphans(days = ORPHAN_DAYS): Promise<number> {
    const before = new Date(this.core.clock.now().getTime() - days * 24 * 60 * 60 * 1000).toISOString()
    let removed = 0
    for (const item of this.store.unusedOlderThan(before)) {
      this.store.delete(item.id)
      await rm(item.path, { force: true })
      removed += 1
    }
    await this.clearStrayFiles()
    return removed
  }

  private product(id: unknown): Id {
    const productId = requireText(id, 'The product')
    found(() => this.core.repos.product(productId), 'The product')
    return productId
  }
}

export const extensionOf = (path: string): string => extname(path).toLowerCase()
