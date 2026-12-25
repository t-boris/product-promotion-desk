// Recordings in the library (Studio, DEC-103): an audio file is kept for what is said in it, which is transcribed on the computer. It is never a
// part of a post (posts carry pictures and videos only), so it is checked here, apart from the attachments of a post, and no list of files to
// attach shows it. The file keeps its own extension: the system's converter tells the kind of some files by it.

import { open, stat } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { ApiError } from '../../shared/api'
import { WEBM_HEAD_BYTES, webmSoundOnly } from './video-size'

/** The most a recording may be: the same as a video. */
export const AUDIO_MAX_BYTES = 512 * 1024 * 1024

const AUDIO_MIME_BY_EXTENSION: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.aiff': 'audio/aiff',
  '.aif': 'audio/aiff',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.weba': 'audio/webm',
  // A WebM file is a recording only when it holds sound and no picture; with a picture it is a video, as before.
  '.webm': 'audio/webm'
}

/** The extensions of recordings, without the dot (the file dialog lists them). */
export const AUDIO_EXTENSIONS: readonly string[] = ['mp3', 'm4a', 'wav', 'aac', 'aiff', 'aif', 'ogg', 'opus', 'weba']

const ascii = (head: Buffer, from: number, to: number): string => head.subarray(from, to).toString('latin1')

/** The four bytes every WebM (Matroska) file begins with. */
const EBML_MAGIC = 0x1a45dfa3

/** How the first bytes of each type of recording begin. */
const LOOKS_LIKE: Record<string, (head: Buffer) => boolean> = {
  // An ID3 tag, or the first frame's sync bits.
  'audio/mpeg': (head) => head.length >= 3 && (ascii(head, 0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)),
  'audio/mp4': (head) => head.length >= 12 && ascii(head, 4, 8) === 'ftyp',
  'audio/wav': (head) => head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WAVE',
  // An ADTS frame: twelve sync bits, then the layer bits, which are zero.
  'audio/aac': (head) => head.length >= 2 && head[0] === 0xff && (head[1] & 0xf6) === 0xf0,
  'audio/aiff': (head) => head.length >= 12 && ascii(head, 0, 4) === 'FORM' && ['AIFF', 'AIFC'].includes(ascii(head, 8, 12)),
  'audio/ogg': (head) => head.length >= 4 && ascii(head, 0, 4) === 'OggS',
  'audio/webm': (head) => head.length >= 4 && head.readUInt32BE(0) === EBML_MAGIC && webmSoundOnly(head)
}

const looksLikeAudio = (mime: string, head: Buffer): boolean => LOOKS_LIKE[mime]?.(head) ?? false

async function headOf(path: string, bytes: number): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** Whether the name says the file may be a recording (a `.webm` may be one, or a video). */
export const mayBeAudio = (path: string): boolean => AUDIO_MIME_BY_EXTENSION[extname(path).toLowerCase()] !== undefined

/**
 * The kind of a recording at `path`: its type and the extension it is kept with. Null for a `.webm` that holds a picture (it is a video, and is
 * checked as one) and for a file whose name is not a recording's. A file named as a recording that is not one, an empty one and one too large
 * are refused in words.
 */
export async function audioKind(path: string): Promise<{ mime: string; extension: string } | null> {
  const extension = extname(path).toLowerCase()
  const mime = AUDIO_MIME_BY_EXTENSION[extension]
  if (!mime) return null
  const name = basename(path)
  let size: number
  try {
    const info = await stat(path)
    if (!info.isFile()) throw new Error('not a file')
    size = info.size
  } catch {
    throw new ApiError('invalid_attachment', `"${name}" cannot be read.`)
  }
  if (size === 0) throw new ApiError('invalid_attachment', `"${name}" is empty.`)
  const head = await headOf(path, mime === 'audio/webm' ? WEBM_HEAD_BYTES : 64)
  if (!looksLikeAudio(mime, head)) {
    if (extension === '.webm') return null
    throw new ApiError('invalid_attachment', `"${name}" is not a recording this application reads (MP3, M4A, WAV, AAC, AIFF, OGG, Opus or WebM audio).`)
  }
  if (size > AUDIO_MAX_BYTES) throw new ApiError('invalid_attachment', `"${name}" is larger than ${Math.round(AUDIO_MAX_BYTES / 1024 / 1024)} MB.`)
  return { mime, extension }
}
