// The size of a video in pixels, as it is shown, read from the file's header (no video library): an MP4, MOV or M4V file says it in the video
// track's header (`moov/trak/tkhd`, turned by its matrix for a phone video filmed upright), a WebM file in its track's `Video` element. Null
// when the header does not say; the video is kept all the same, and its shape is then not known.

import type { FileHandle } from 'node:fs/promises'
import { openPlainFile } from './plain-file'

export interface VideoSize {
  width: number
  height: number
}

/** The largest `moov` box read into memory; a real one is a few megabytes at most (its sample tables), so a bigger one is not a header to trust. */
const MAX_MOOV = 64 * 1024 * 1024
/** How much of a WebM file is read: its tracks are described before the first cluster of frames. */
const WEBM_HEAD = 1024 * 1024
/**
 * The most boxes looked at on one level. A real file has a handful at the top (ftyp, free, mdat, moov) and inside each box; a file made of
 * millions of tiny boxes is not a video's header, and is not read through.
 */
const MAX_BOXES = 1024
/** How deep the elements of a WebM header are followed: Segment, Tracks, TrackEntry, Video lie four deep. */
const MAX_EBML_DEPTH = 8

const fixed16 = (b: Buffer, at: number): number => b.readUInt32BE(at) / 65536
const sane = (width: number, height: number): VideoSize | null => {
  const w = Math.round(width)
  const h = Math.round(height)
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 && w <= 100_000 && h <= 100_000 ? { width: w, height: h } : null
}

interface Box {
  type: string
  /** Its body: `[from, to)` of the buffer. */
  from: number
  to: number
}

/** The boxes inside `[start, end)` of `b`, one at a time (at most `MAX_BOXES`); a box that claims more than there is ends them. */
function* boxes(b: Buffer, start: number, end: number): Generator<Box> {
  let at = start
  for (let seen = 0; seen < MAX_BOXES && at + 8 <= end; seen += 1) {
    let size = b.readUInt32BE(at)
    const type = b.toString('latin1', at + 4, at + 8)
    let header = 8
    if (size === 1) {
      if (at + 16 > end) break
      size = Number(b.readBigUInt64BE(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header || at + size > end) return
    yield { type, from: at + header, to: at + size }
    at += size
  }
}

/** The first box of `type` inside `[start, end)`. */
function firstBox(b: Buffer, start: number, end: number, type: string): Box | undefined {
  for (const box of boxes(b, start, end)) if (box.type === type) return box
  return undefined
}

/** The shown size of a track from its `tkhd` body: the width and height (16.16), swapped when the matrix turns the picture a quarter. */
function trackSize(b: Buffer, from: number, to: number): VideoSize | null {
  const version = b[from]
  const matrix = from + (version === 1 ? 52 : 40)
  if (matrix + 44 > to) return null
  const a = b.readInt32BE(matrix)
  const d = b.readInt32BE(matrix + 16)
  const turned = a === 0 && d === 0
  const width = fixed16(b, matrix + 36)
  const height = fixed16(b, matrix + 40)
  return turned ? sane(height, width) : sane(width, height)
}

/** What a track says it is played by ('vide', 'soun'…), or null when it does not say. */
function trackHandler(b: Buffer, trak: Box): string | null {
  const mdia = firstBox(b, trak.from, trak.to, 'mdia')
  const hdlr = mdia ? firstBox(b, mdia.from, mdia.to, 'hdlr') : undefined
  return hdlr && hdlr.from + 12 <= hdlr.to ? b.toString('latin1', hdlr.from + 8, hdlr.from + 12) : null
}

/** The shown size of the first video track of a `moov` box's body (`b` is the whole box or more; `[from, to)` its body). */
export function moovVideoSize(b: Buffer, from = 8, to = b.length): VideoSize | null {
  let fallback: VideoSize | null = null
  for (const trak of boxes(b, from, Math.min(to, b.length))) {
    if (trak.type !== 'trak') continue
    const tkhd = firstBox(b, trak.from, trak.to, 'tkhd')
    const size = tkhd ? trackSize(b, tkhd.from, tkhd.to) : null
    if (!size) continue
    const handler = trackHandler(b, trak)
    if (handler === 'vide') return size
    // A track that says no handler but has a picture size is a video's (a sound track has none); one that names another handler is not.
    if (handler === null) fallback ??= size
  }
  return fallback
}

/** An EBML variable-length number at `at`: its length, its value with the length marker (an element id) and without it (a size). */
function vint(b: Buffer, at: number): { length: number; marked: number; value: number; unknown: boolean } | null {
  const first = b[at]
  if (first === undefined || first === 0) return null
  let length = 1
  while ((first & (0x80 >> (length - 1))) === 0) length += 1
  if (at + length > b.length) return null
  let marked = first
  let value = first & (0xff >> length)
  // Every value bit set means "size unknown" (a live-written segment).
  let unknown = value === 0xff >> length
  for (let i = 1; i < length; i += 1) {
    marked = marked * 256 + b[at + i]
    value = value * 256 + b[at + i]
    if (b[at + i] !== 0xff) unknown = false
  }
  return { length, marked, value, unknown }
}

const SEGMENT = 0x18538067
const TRACKS = 0x1654ae6b
const TRACK_ENTRY = 0xae
const VIDEO = 0xe0
const PIXEL_WIDTH = 0xb0
const PIXEL_HEIGHT = 0xba
const DISPLAY_WIDTH = 0x54b0
const DISPLAY_HEIGHT = 0x54ba
const DISPLAY_UNIT = 0x54b2
const CLUSTER = 0x1f43b675
const CONTAINERS = new Set([SEGMENT, TRACKS, TRACK_ENTRY])

const uint = (b: Buffer, from: number, to: number): number => {
  let value = 0
  for (let i = from; i < to; i += 1) value = value * 256 + b[i]
  return value
}

interface EbmlElement {
  id: number
  /** Its body: `[from, to)` of the buffer, cut where what was read ends. */
  from: number
  to: number
  /** The size it says it has. */
  size: number
}

/**
 * The elements inside `[start, end)` of `b`, one at a time (at most `MAX_BOXES`). They end at one that cannot be read, at the first cluster of
 * frames (the tracks are described before it), and after one whose size is not known: that one runs to the end of what was read.
 */
function* elements(b: Buffer, start: number, end: number): Generator<EbmlElement> {
  let at = start
  for (let seen = 0; seen < MAX_BOXES && at < end; seen += 1) {
    const id = vint(b, at)
    const size = id ? vint(b, at + id.length) : null
    if (!id || !size || id.marked === CLUSTER) return
    const from = at + id.length + size.length
    yield { id: id.marked, from, to: size.unknown ? end : Math.min(from + size.value, end), size: size.value }
    if (size.unknown) return
    at = from + size.value
  }
}

/** The numbers a `Video` element holds, by the id of each; they end at one that cannot be read or runs past the element. */
function videoFields(b: Buffer, from: number, to: number): Map<number, number> {
  const fields = new Map<number, number>()
  let at = from
  while (at < to) {
    const id = vint(b, at)
    const size = id ? vint(b, at + id.length) : null
    if (!id || !size || size.unknown) break
    const body = at + id.length + size.length
    if (body + size.value > to) break
    // A number is at most eight bytes; anything longer is not a size.
    if (size.value <= 8) fields.set(id.marked, uint(b, body, body + size.value))
    at = body + size.value
  }
  return fields
}

/** The size a `Video` element gives: the display size when it is given in pixels, else the coded one. */
function shownSize(fields: Map<number, number>): VideoSize | null {
  const width = fields.get(DISPLAY_WIDTH)
  const height = fields.get(DISPLAY_HEIGHT)
  const inPixels = (fields.get(DISPLAY_UNIT) ?? 0) === 0
  const shown = inPixels && width !== undefined && height !== undefined ? sane(width, height) : null
  return shown ?? sane(fields.get(PIXEL_WIDTH) ?? 0, fields.get(PIXEL_HEIGHT) ?? 0)
}

/** The size of the first video track of a WebM (Matroska) file from its first bytes: the display size when it is given in pixels, else the coded one. */
export function webmVideoSize(b: Buffer): VideoSize | null {
  const walk = (from: number, to: number, depth: number): VideoSize | null => {
    if (depth > MAX_EBML_DEPTH) return null
    for (const element of elements(b, from, to)) {
      if (element.id === VIDEO) return shownSize(videoFields(b, element.from, element.to))
      const found = CONTAINERS.has(element.id) ? walk(element.from, element.to, depth + 1) : null
      if (found) return found
    }
    return null
  }
  return walk(0, b.length, 0)
}

const TRACK_TYPE = 0x83
const TRACK_TYPE_VIDEO = 1

/**
 * Whether a WebM file holds sound and no picture, told from its first bytes: its tracks are listed there, each with its type. False when the
 * tracks cannot be read (the file is then taken for what its name says, a video).
 */
export function webmSoundOnly(b: Buffer): boolean {
  const types: number[] = []
  const walk = (from: number, to: number, depth: number): void => {
    if (depth > MAX_EBML_DEPTH) return
    for (const element of elements(b, from, to)) {
      if (CONTAINERS.has(element.id)) walk(element.from, element.to, depth + 1)
      else if (element.id === TRACK_TYPE && element.size <= 8) types.push(uint(b, element.from, element.to))
      else if (element.id === VIDEO) types.push(TRACK_TYPE_VIDEO)
    }
  }
  walk(0, b.length, 0)
  return types.length > 0 && !types.includes(TRACK_TYPE_VIDEO)
}

/** The first bytes of a WebM file in which its tracks are listed. */
export const WEBM_HEAD_BYTES = WEBM_HEAD

async function webmFileSize(file: FileHandle, total: number): Promise<VideoSize | null> {
  const head = Buffer.alloc(Math.min(WEBM_HEAD, total))
  await file.read(head, 0, head.length, 0)
  return webmVideoSize(head)
}

/** The type and the whole size of the top box whose first bytes are in `header`; `left` is what the file holds from there on. */
function topBox(header: Buffer, bytesRead: number, left: number): { type: string; size: number } {
  const said = header.readUInt32BE(0)
  const type = header.toString('latin1', 4, 8)
  if (said === 1 && bytesRead >= 16) return { type, size: Number(header.readBigUInt64BE(8)) }
  return { type, size: said === 0 ? left : said }
}

async function moovFileSize(file: FileHandle, total: number): Promise<VideoSize | null> {
  const header = Buffer.alloc(16)
  let at = 0
  for (let seen = 0; seen < MAX_BOXES && at + 8 <= total; seen += 1) {
    const { bytesRead } = await file.read(header, 0, 16, at)
    if (bytesRead < 8) return null
    const { type, size } = topBox(header, bytesRead, total - at)
    if (size < 8 || at + size > total) return null
    if (type === 'moov') {
      if (size > MAX_MOOV) return null
      const moov = Buffer.alloc(size)
      await file.read(moov, 0, size, at)
      return moovVideoSize(moov, header.readUInt32BE(0) === 1 ? 16 : 8, size)
    }
    at += size
  }
  return null
}

/**
 * The shown size of a video file, read from its header only: the `moov` box of an MP4/MOV/M4V file is found among the top boxes wherever it is
 * (a file not prepared for streaming has it at the end), the first megabyte of a WebM file is read. Null when it cannot be told.
 */
export async function videoSize(path: string, mime: string): Promise<VideoSize | null> {
  let file: FileHandle
  try {
    file = await openPlainFile(path)
  } catch {
    return null
  }
  try {
    const { size: total } = await file.stat()
    return mime === 'video/webm' ? await webmFileSize(file, total) : await moovFileSize(file, total)
  } catch {
    // A header that cannot be read never stops a video from being kept: its size is only not known.
    return null
  } finally {
    // Closing a file that was only read cannot lose anything, and its failure must not hide the size that was read.
    await file.close().catch(() => undefined)
  }
}
