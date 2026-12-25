// The material of a session of the Studio (DEC-103): what the owner gave the AI to work from. Pictures, videos and recordings are files of the
// library (added here as anywhere else: checked and copied, the original untouched); a note is the owner's own text; a document is a text file
// whose text is read once and kept. Removing an item never removes a file from the library.
//
// What happens to a file here:
//  - a video or a recording is queued for transcription on the computer (it waits for the speech model when that is not downloaded yet);
//  - the window takes frames of a video and hands them over as pictures (the core has no decoder): they are kept in the library and tied to
//    the video, so the same video in another session has them already;
//  - nothing is sent anywhere until the owner asks the AI: then the texts go as data, each capped, and the pictures and frames are shown.

import { basename } from 'node:path'
import { ApiError } from '../../shared/api'
import {
  FRAMES_PER_VIDEO,
  MATERIALS_PER_SESSION,
  MATERIAL_KINDS,
  MAX_NOTE_TEXT,
  type MaterialForPost,
  type MaterialFrame,
  type MaterialKind,
  type StudioMaterial,
  type MaterialRefusal
} from '../../shared/studio'
import { clockOf } from '../../shared/transcripts'
import { isAudioMime, isVideoMime, type Id, type MediaItem } from '../../shared/types'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'
import { mayBeAudio } from '../media/audio'
import type { MediaService } from '../media/service'
import { assertReadableFile, classifyDocument, readDocumentText } from '../passports/documents'
import { mimeOfPath } from '../pipeline/attachments'
import { MATERIAL_LIMITS } from '../pipeline/post-material'
import { allot, materialExcerpt, materialForPrompt, textOfMaterial, type MaterialForPrompt } from './session-material-prompt'

type Row = Record<string, unknown>

const NOT_TAKEN = 'This kind of file is not read here. Pictures (PNG, JPEG, GIF, WebP), videos (MP4, MOV, M4V, WebM), recordings (MP3, M4A, WAV, AAC, AIFF, OGG, Opus) and text files (TXT, MD, HTML, JSON, CSV) are. Paste the text of a PDF or a Word file as a note.'

const cleanText = (value: unknown): string =>
  typeof value === 'string'
    ? value
        .replace(/\r\n?/g, '\n')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]+/g, ' ')
        .trim()
    : ''

/** Every frame must say its moment of the video, and no two the same one. */
function requireOwnMoments(frames: readonly { atMs: number }[]): void {
  const seen = new Set<number>()
  for (const frame of frames) {
    if (typeof frame?.atMs !== 'number' || !Number.isSafeInteger(frame.atMs) || frame.atMs < 0 || seen.has(frame.atMs)) throw new ApiError('invalid_input', 'Each frame says its own moment of the video.')
    seen.add(frame.atMs)
  }
}

export class StudioMaterials {
  constructor(private readonly core: Core) {}

  private get media(): MediaService {
    const media = this.core.services.media
    if (!media) throw new ApiError('unavailable', 'The library is not available.')
    return media
  }

  private session(rawId: unknown): { id: Id; productId: Id } {
    const row = this.core.db.prepare('SELECT id, product_id FROM studio_sessions WHERE id = ?').get(requireText(rawId, 'The session')) as { id: string; product_id: string } | undefined
    if (!row) throw new ApiError('not_found', 'That session is not kept any more.')
    return { id: row.id, productId: row.product_id }
  }

  private row(rawId: unknown): Row {
    const row = this.core.db.prepare('SELECT * FROM studio_materials WHERE id = ?').get(requireText(rawId, 'The item')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That item is not in the material any more.')
    return row
  }

  // ───────────── reading ─────────────

  private framesOf(mediaId: Id): MaterialFrame[] {
    return (this.core.db.prepare('SELECT at_ms, frame_media_id FROM media_frames WHERE media_id = ? ORDER BY at_ms').all(mediaId) as { at_ms: number; frame_media_id: string }[]).map((r) => ({ atMs: r.at_ms, mediaId: r.frame_media_id }))
  }

  private map(row: Row): StudioMaterial {
    const kind: MaterialKind = MATERIAL_KINDS.find((known) => known === row.kind) ?? 'note'
    const item = typeof row.media_id === 'string' ? this.media.store.get(row.media_id) : null
    const recorded = kind === 'video' || kind === 'audio'
    return {
      id: row.id as string,
      sessionId: row.session_id as string,
      kind,
      title: item?.name ?? (row.title as string),
      text: row.note_text as string,
      position: row.position as number,
      createdAt: row.created_at as string,
      media: item ? { id: item.id, name: item.name, mime: item.mime, bytes: item.bytes, width: item.width, height: item.height } : null,
      transcript: recorded && item ? (this.core.services.transcription?.get(item.id) ?? null) : null,
      frames: kind === 'video' && item ? this.framesOf(item.id) : [],
      given: null
    }
  }

  /** The material of a session, in the order it was added; each item says when the AI is given only a part of its text. */
  list(args: { sessionId: Id }): StudioMaterial[] {
    const session = this.session(args?.sessionId)
    const items = (this.core.db.prepare('SELECT * FROM studio_materials WHERE session_id = ? ORDER BY position, rowid').all(session.id) as Row[]).map((row) => this.map(row))
    const { cut } = allot(items)
    return items.map((item) => ({ ...item, given: cut.get(item.id) ?? null }))
  }

  private get(id: Id): StudioMaterial {
    const row = this.row(id)
    return this.list({ sessionId: row.session_id as string }).find((item) => item.id === id) as StudioMaterial
  }

  // ───────────── adding ─────────────

  private room(sessionId: Id): number {
    return MATERIALS_PER_SESSION - (this.core.db.prepare('SELECT COUNT(*) AS n FROM studio_materials WHERE session_id = ?').get(sessionId) as { n: number }).n
  }

  private insert(sessionId: Id, kind: MaterialKind, mediaId: Id | null, title: string, text: string): Id {
    const id = newId()
    const position = (this.core.db.prepare('SELECT COALESCE(MAX(position), 0) AS n FROM studio_materials WHERE session_id = ?').get(sessionId) as { n: number }).n + 1
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare('INSERT INTO studio_materials (id, session_id, kind, media_id, title, note_text, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, sessionId, kind, mediaId, title, text, position, now)
    this.core.db.prepare('UPDATE studio_sessions SET updated_at = ? WHERE id = ?').run(now, sessionId)
    return id
  }

  /** A file of the library as an item of the session: the one that is there already when the session has this file. */
  private keep(sessionId: Id, item: MediaItem): Id {
    const existing = this.core.db.prepare('SELECT id FROM studio_materials WHERE session_id = ? AND media_id = ?').get(sessionId, item.id) as { id: string } | undefined
    if (existing) return existing.id
    const kind: MaterialKind = isVideoMime(item.mime) ? 'video' : isAudioMime(item.mime) ? 'audio' : 'picture'
    const id = this.insert(sessionId, kind, item.id, item.name, '')
    if (kind !== 'picture') this.queue(item.id)
    return id
  }

  /** Asks for the transcript of a video or a recording; where this computer cannot transcribe, nothing is queued and the screen says why. */
  private queue(mediaId: Id): void {
    const transcription = this.core.services.transcription
    if (!transcription?.state().available) return
    try {
      transcription.request({ mediaId })
    } catch (error) {
      this.core.log.warn('studio', `A recording was not queued for transcription: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /**
   * Files the owner chose or dropped. Each is taken by its kind: a picture, a video or a recording goes to the library, a text file is read. What
   * is not taken is named with the reason; the rest is added all the same.
   */
  async addFiles(args: { sessionId: Id; paths: string[] }): Promise<{ added: StudioMaterial[]; refused: MaterialRefusal[] }> {
    const session = this.session(args?.sessionId)
    const paths = Array.isArray(args.paths) ? args.paths.filter((path): path is string => typeof path === 'string' && path !== '') : []
    if (paths.length === 0) throw new ApiError('invalid_input', 'Choose a file.')
    const ids: Id[] = []
    const refused: MaterialRefusal[] = []
    for (const path of paths) {
      const name = basename(path).slice(0, 120) || 'file'
      if (this.room(session.id) <= 0) {
        refused.push({ name, why: `A session holds at most ${MATERIALS_PER_SESSION} items of material.` })
        continue
      }
      try {
        if (mimeOfPath(path) !== undefined || mayBeAudio(path)) {
          ids.push(this.keep(session.id, await this.media.addFile(path, { productId: session.productId, name, origin: 'picked', description: '' }, true)))
        } else if (classifyDocument(path) === 'text') {
          assertReadableFile(path)
          const read = readDocumentText(path)
          if (!read || read.text.trim() === '') throw new ApiError('invalid_input', 'No text could be read from it.')
          ids.push(this.insert(session.id, 'document', null, name, read.text.trim().slice(0, MATERIAL_LIMITS.textPerFile)))
        } else {
          refused.push({ name, why: NOT_TAKEN })
        }
      } catch (error) {
        refused.push({ name, why: error instanceof Error ? error.message : String(error) })
      }
    }
    if (ids.length > 0) this.core.events.changed('studio')
    const all = this.list({ sessionId: session.id })
    return { added: [...new Set(ids)].flatMap((id) => all.filter((item) => item.id === id)), refused }
  }

  /** A picture pasted or dropped as bytes. */
  async addPicture(args: { sessionId: Id; name: string; base64: string; origin?: 'pasted' | 'dropped' }): Promise<StudioMaterial> {
    const session = this.session(args?.sessionId)
    if (this.room(session.id) <= 0) throw new ApiError('invalid_input', `A session holds at most ${MATERIALS_PER_SESSION} items of material.`)
    const item = await this.media.add({ productId: session.productId, name: args.name, base64: args.base64, origin: args.origin === 'dropped' ? 'dropped' : 'pasted' })
    const id = this.keep(session.id, item)
    this.core.events.changed('studio')
    return this.get(id)
  }

  private noteText(raw: unknown): string {
    const text = cleanText(raw)
    if (text === '') throw new ApiError('invalid_input', 'Write the note first.')
    if (text.length > MAX_NOTE_TEXT) throw new ApiError('invalid_input', `A note holds at most ${MAX_NOTE_TEXT} characters; this one has ${text.length}. Shorten it, or split it into two.`)
    return text
  }

  addNote(args: { sessionId: Id; text: string }): StudioMaterial {
    const session = this.session(args?.sessionId)
    const text = this.noteText(args.text)
    if (this.room(session.id) <= 0) throw new ApiError('invalid_input', `A session holds at most ${MATERIALS_PER_SESSION} items of material.`)
    const id = this.insert(session.id, 'note', null, '', text)
    this.core.events.changed('studio')
    return this.get(id)
  }

  editNote(args: { id: Id; text: string }): StudioMaterial {
    const row = this.row(args?.id)
    if (row.kind !== 'note') throw new ApiError('invalid_input', 'Only a note can be rewritten here.')
    this.core.db.prepare('UPDATE studio_materials SET note_text = ? WHERE id = ?').run(this.noteText(args.text), row.id as string)
    this.core.events.changed('studio')
    return this.get(row.id as string)
  }

  /** Takes an item out of the session. A file stays in the library, with its transcript and its frames. */
  remove(args: { id: Id }): void {
    const row = this.row(args?.id)
    this.core.db.prepare('DELETE FROM studio_materials WHERE id = ?').run(row.id as string)
    this.core.events.changed('studio')
  }

  /**
   * The frames the window took of a video, as JPEG pictures: kept in the library and tied to the video. A video that has frames keeps them (the
   * same video is looked at once).
   */
  async setFrames(args: { id: Id; frames: { atMs: number; base64: string }[] }): Promise<StudioMaterial> {
    const row = this.row(args?.id)
    const mediaId = row.media_id as string | null
    if (row.kind !== 'video' || !mediaId) throw new ApiError('invalid_input', 'Frames are taken of a video only.')
    const video = this.media.item(mediaId, 'The video')
    if (this.framesOf(video.id).length > 0) return this.get(row.id as string)
    const frames = Array.isArray(args.frames) ? args.frames : []
    if (frames.length === 0 || frames.length > FRAMES_PER_VIDEO) throw new ApiError('invalid_input', `Between one and ${FRAMES_PER_VIDEO} frames are taken of a video.`)
    requireOwnMoments(frames)
    for (const frame of frames) {
      const picture = await this.media.add({ productId: video.productId, name: `${video.name} at ${clockOf(frame.atMs).replace(/:/g, '-')}.jpg`, base64: frame.base64, origin: 'frame' })
      this.core.db.prepare('INSERT OR IGNORE INTO media_frames (media_id, at_ms, frame_media_id) VALUES (?, ?, ?)').run(video.id, frame.atMs, picture.id)
    }
    this.core.events.changed('studio')
    return this.get(row.id as string)
  }

  // ───────────── what the AI and the post form are given ─────────────

  /** The material as one call of the AI reads it: the texts, capped, and the pictures and frames to show. */
  forPrompt(sessionId: Id): MaterialForPrompt {
    return materialForPrompt(this.list({ sessionId }), (mediaId) => this.media.store.get(mediaId)?.path ?? null)
  }

  /** The text of the material a writer of the post form is given; '' when the session is gone or has none. */
  excerpt(sessionId: unknown, productId: Id): string {
    if (typeof sessionId !== 'string' || sessionId === '') return ''
    const row = this.core.db.prepare('SELECT product_id FROM studio_sessions WHERE id = ?').get(sessionId) as { product_id: string } | undefined
    // The material of one product never reaches a post of another.
    if (!row || row.product_id !== productId) return ''
    return materialExcerpt(this.list({ sessionId }))
  }

  /** What "Make the post" offers the post form: the session's pictures and videos, and the one to start with. */
  forPost(args: { sessionId: Id }): MaterialForPost {
    const session = this.session(args?.sessionId)
    const items = this.list({ sessionId: session.id })
    const attachable = items.filter((item) => (item.kind === 'picture' || item.kind === 'video') && item.media !== null)
    const chosen = this.core.db.prepare('SELECT a.uses_json FROM studio_sessions s JOIN studio_angles a ON a.id = s.chosen_angle_id WHERE s.id = ?').get(session.id) as { uses_json: string } | undefined
    let used: StudioMaterial | undefined
    try {
      const uses = JSON.parse(chosen?.uses_json ?? '[]') as { materialId?: unknown }[]
      for (const use of Array.isArray(uses) ? uses : []) {
        used = attachable.find((item) => item.id === use?.materialId)
        if (used) break
      }
    } catch {
      used = undefined
    }
    const first = used ?? attachable.find((item) => item.kind === 'video') ?? attachable[0]
    return {
      media: attachable.map((item) => ({ mediaId: (item.media as { id: Id }).id, name: item.title, mime: (item.media as { mime: string }).mime })),
      preselect: first?.media?.id ?? null,
      hasText: items.some((item) => textOfMaterial(item) !== '')
    }
  }
}
