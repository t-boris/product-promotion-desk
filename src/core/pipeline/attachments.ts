// Attachment validation (REQ-003: pictures and videos only, as far as the application can verify them). The file must exist, be a
// real picture or video of an allowed type and stay under the size cap of its kind. The content hash is computed here and never taken
// from the caller, so an approval bound to it really covers the bytes that will be uploaded. The hash is read in pieces, so a video of
// hundreds of megabytes is never held in memory (the digest is the same as for a whole read).

import { open, stat } from 'node:fs/promises'
import { basename, extname, isAbsolute } from 'node:path'
import { ApiError } from '../../shared/api'
import { isVideoMime, type Attachment } from '../../shared/types'
import { WEBM_HEAD_BYTES, webmSoundOnly } from '../media/video-size'
import { errorMessage, sha256OfFile } from './util'

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024
export const ATTACHMENT_MAX_COUNT = 10
/** The most a video of a post may be. The platforms' own limits are judged apart (`VIDEO_RULES`). */
export const VIDEO_MAX_BYTES = 512 * 1024 * 1024
/** The most a file of this kind may be: a picture ten megabytes, a video 512. */
export const attachmentLimit = (mime: string): number => (isVideoMime(mime) ? VIDEO_MAX_BYTES : ATTACHMENT_MAX_BYTES)

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm'
}

/** The kind a file's name says it is (a picture or a video the application takes), before its first bytes are read; undefined for any other file. */
export const mimeOfPath = (path: string): string | undefined => MIME_BY_EXTENSION[extname(path).toLowerCase()]

/** The boxes a QuickTime file may begin with when it has no `ftyp` (older cameras and editors). */
const QUICKTIME_FIRST_BOXES = ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot']

const startsWith = (head: Buffer, ...bytes: number[]): boolean => bytes.every((byte, index) => head[index] === byte)
const textAt = (head: Buffer, from: number, to: number): string => head.subarray(from, to).toString('latin1')

/** How the first bytes of each kind of file look. */
const LOOKS_BY_MIME: Record<string, (head: Buffer) => boolean> = {
  'image/png': (head) => head.length >= 8 && startsWith(head, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
  'image/jpeg': (head) => head.length >= 3 && startsWith(head, 0xff, 0xd8, 0xff),
  'image/gif': (head) => head.length >= 6 && ['GIF87a', 'GIF89a'].includes(textAt(head, 0, 6)),
  'image/webp': (head) => head.length >= 12 && textAt(head, 0, 4) === 'RIFF' && textAt(head, 8, 12) === 'WEBP',
  // An MPEG-4 file begins with a box whose type is `ftyp`, after four bytes of its size.
  'video/mp4': (head) => head.length >= 12 && textAt(head, 4, 8) === 'ftyp',
  'video/quicktime': (head) => head.length >= 12 && QUICKTIME_FIRST_BOXES.includes(textAt(head, 4, 8)),
  // The EBML header of Matroska, whose document type says `webm` (a `.mkv` says `matroska`, and is not taken).
  'video/webm': (head) => head.length >= 16 && startsWith(head, 0x1a, 0x45, 0xdf, 0xa3) && head.toString('latin1').includes('webm')
}

const looksLike = (mime: string, head: Buffer): boolean => LOOKS_BY_MIME[mime]?.(head) ?? false

/** The type of an image by its first bytes, or null when they are not one of the supported images. */
export function sniffMime(head: Buffer): string | null {
  for (const mime of ['image/png', 'image/jpeg', 'image/gif', 'image/webp']) if (looksLike(mime, head)) return mime
  return null
}

export const EXTENSION_BY_MIME: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm'
}

const HEAD_BYTES = 64

async function readHead(path: string, bytes = HEAD_BYTES): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function invalid(name: string, why: string): ApiError {
  return new ApiError('invalid_attachment', `Attachment "${name}": ${why}`)
}

/** The size of the file at a path; throws when nothing can be read there. */
async function sizeOfFile(name: string, path: string): Promise<number> {
  try {
    const info = await stat(path)
    if (!info.isFile()) throw invalid(name, 'the path is not a file.')
    return info.size
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw invalid(name, `the file cannot be read (${errorMessage(error)}).`)
  }
}

const megabytes = (bytes: number): number => Math.round(bytes / 1024 / 1024)

/** The kind of the file by its name, when the application takes that kind and a file of that size. */
function acceptedMime(name: string, path: string, size: number): string {
  if (size === 0) throw invalid(name, 'the file is empty.')
  const mime = mimeOfPath(path)
  // A file of a kind that is not taken is said so whatever its size.
  if (!mime) {
    if (size > ATTACHMENT_MAX_BYTES) throw invalid(name, `the file is larger than ${megabytes(ATTACHMENT_MAX_BYTES)} MB.`)
    throw invalid(name, 'only PNG, JPEG, GIF and WebP pictures and MP4, MOV, M4V and WebM videos are supported.')
  }
  const limit = attachmentLimit(mime)
  if (size > limit) throw invalid(name, `the ${isVideoMime(mime) ? 'video' : 'file'} is larger than ${megabytes(limit)} MB.`)
  return mime
}

/** Reads the first bytes of the file: they must be those of the kind its name says. */
async function requireContent(name: string, path: string, mime: string): Promise<void> {
  if (!looksLike(mime, await readHead(path))) throw invalid(name, `the content is not a valid ${mime} ${isVideoMime(mime) ? 'video' : 'image'}.`)
  // A WebM file with sound and no picture is a recording, and a post never carries one.
  if (mime === 'video/webm' && webmSoundOnly(await readHead(path, WEBM_HEAD_BYTES))) throw invalid(name, 'the file holds sound and no picture; a post carries pictures and videos only.')
}

async function validateAttachment(item: Attachment): Promise<Attachment> {
  const name = (item.name || basename(item.path || '')).trim() || 'attachment'
  if (!item.path || !isAbsolute(item.path)) throw invalid(name, 'give the absolute path of the file.')
  const mime = acceptedMime(name, item.path, await sizeOfFile(name, item.path))
  if (item.mime && item.mime !== mime) throw invalid(name, `declared type ${item.mime} does not match a ${mime} file.`)
  await requireContent(name, item.path, mime)
  return { name, path: item.path, mime, sha256: await sha256OfFile(item.path) }
}

/** Validates the attachments and returns them with server-computed mime type and sha256. */
export async function validateAttachments(input: Attachment[] | undefined): Promise<Attachment[]> {
  const list = input ?? []
  if (list.length > ATTACHMENT_MAX_COUNT) throw new ApiError('invalid_attachment', `At most ${ATTACHMENT_MAX_COUNT} attachments are allowed.`)
  const result: Attachment[] = []
  for (const item of list) result.push(await validateAttachment(item))
  return result
}

/**
 * Re-reads the files before sending: an approval is bound to the bytes seen at approval time, so a file that
 * changed or vanished since then must send the item back to review. Returns a reason, or null when all match.
 */
export async function attachmentProblem(attachments: Attachment[]): Promise<string | null> {
  for (const a of attachments) {
    try {
      if ((await sha256OfFile(a.path)) !== a.sha256) return `Attachment "${a.name}" changed on disk after the draft was saved.`
    } catch {
      return `Attachment "${a.name}" can no longer be read from ${a.path}.`
    }
  }
  return null
}
