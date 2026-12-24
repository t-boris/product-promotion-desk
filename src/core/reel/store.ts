// The work on an AI video as it is kept: one row per video, everything the stages hold as one JSON document, and the files (screenshots, the
// recording, drawn pictures, made scenes, spoken words) in media/reels/<id> on this computer. The document is always read, changed and written in one
// step without waiting for anything in between, so two jobs of the same video never overwrite each other.

import { createHash } from 'node:crypto'
import { renameSync, rmSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/api'
import type { FrameMove, Reel, ReelListItem, ReelOrigin, ReelShape, ReelTake } from '../../shared/reel'
import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { newId } from '../db/database'
import { MEDIA_FOLDER } from '../media/store'

export const REELS_FOLDER = 'reels'

/** A made version of a scene with its file, and what it was made from: it is used again only while that is unchanged. */
export interface StoredTake extends ReelTake {
  file: string
  /** The moving picture as the video service returned it; null for a scene of the site's material. */
  raw: string | null
  rawSeconds: number
  hash: string
  /** The site's material that is seen in it: it goes away with that material. */
  shotStep: number | null
  fromRecording: boolean
  /** For a scene of the site's material made again: how it is shown, kept with the visual when the owner chooses this version. */
  look: SiteLook | null
  /** The shape its file was cut to; versions made before 1.14.1 do not say. */
  shape?: ReelShape
}

export interface SiteLook {
  move: FrameMove
  focus: { x: number; y: number }
  shotStep: number | null
  from: number | null
  to: number | null
}

/** A scene that was ordered at the video service and not collected yet: it is paid for, so it is collected and never ordered twice. */
export interface VideoOrder {
  id: string
  service: string
  hash: string
  seconds: number
  remark: string
}

export interface StoredVoice {
  hash: string
  /** The words as the service spoke them, without the silence around them. */
  file: string
  seconds: number
}

/** What the window is not told. */
export interface ReelPrivate {
  /** The files of the screenshots by step, of the recording and of the visuals by id. */
  shots: Record<string, string>
  recording: string | null
  pictures: Record<Id, string>
  /** The scenes a visual was planned for: a scene that is shown as site material and then animated again gets its visuals back. */
  planned: Record<Id, Id[]>
  /** The scenes the visuals were planned from. */
  planHash: string | null
  /** One sentence about the look of all the drawn pictures, so that they belong together. */
  style: string
  approval: { hash: string; at: string } | null
  takes: Record<Id, Omit<StoredTake, keyof ReelTake>>
  orders: Record<Id, VideoOrder>
  voices: Record<Id, StoredVoice>
  /** The versions of the scenes and the words that are in the finished video. */
  assembled: string | null
  /** The language before the one the script is being written anew in: it comes back when that fails or is stopped. */
  languageBefore?: string
}

export type ReelDoc = Omit<Reel, 'id' | 'productId' | 'approval' | 'createdAt' | 'updatedAt'> & { own: ReelPrivate }

export interface StoredReel {
  id: Id
  productId: Id
  createdAt: string
  updatedAt: string
  doc: ReelDoc
}

interface Row {
  id: string
  product_id: string
  origin_kind: string
  origin_id: string | null
  media_id: string | null
  doc: string
  created_at: string
  updated_at: string
}

export const hashOf = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24)

export const emptyPrivate = (): ReelPrivate => ({ shots: {}, recording: null, pictures: {}, planned: {}, planHash: null, style: '', approval: null, takes: {}, orders: {}, voices: {}, assembled: null })

/** Everything the owner approves: the words, the pictures and the frame. Any change of it asks for the approval again. */
export function approvalHash(doc: ReelDoc): string {
  return hashOf([
    doc.shape,
    doc.language,
    doc.voice,
    (doc.script?.scenes ?? []).map((s) => [s.id, s.kind, s.seconds, s.title, s.shown, s.happens, s.words]),
    doc.visuals.filter((v) => v.sceneIds.length > 0).map((v) => [v.id, [...v.sceneIds].sort(), v.source, v.picture, v.approvedAt !== null, v.shotStep, v.move, v.focus, v.from, v.to]),
    doc.own.recording
  ])
}

/** The name of a site without "www.", or null when the address is not one. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/** Whether something is being done for the video now. */
export const busy = (doc: ReelDoc): boolean =>
  doc.scriptWork !== null || (doc.visit !== null && ['running', 'sign_in', 'permission'].includes(doc.visit.state)) || doc.visuals.some((v) => v.state === 'drawing' || v.state === 'queued') || doc.making?.state === 'running' || doc.redo?.state === 'making'

export class ReelStore {
  constructor(private readonly core: Core) {}

  folder(id: Id): string {
    return join(this.core.dataDir, MEDIA_FOLDER, REELS_FOLDER, id)
  }

  async ensureFolder(id: Id): Promise<string> {
    const folder = this.folder(id)
    await mkdir(folder, { recursive: true })
    return folder
  }

  /** The path of a file of the video; only a plain name is ever taken. */
  path(id: Id, file: string): string {
    if (!/^[\w][\w.-]*$/.test(file)) throw new ApiError('not_found', 'That file is not kept any more.')
    return join(this.folder(id), file)
  }

  /** Moves a file made elsewhere on this computer into the video's folder and returns its name there. */
  take(id: Id, from: string, file: string): string {
    renameSync(from, this.path(id, file))
    return file
  }

  /** Deletes files of the video that nothing needs any more. */
  drop(id: Id, ...files: (string | null | undefined)[]): void {
    for (const file of files) if (file) rmSync(this.path(id, file), { force: true })
  }

  private map(row: Row): StoredReel {
    return { id: row.id, productId: row.product_id, createdAt: row.created_at, updatedAt: row.updated_at, doc: JSON.parse(row.doc) as ReelDoc }
  }

  get(rawId: unknown): StoredReel {
    const row = typeof rawId === 'string' ? (this.core.db.prepare('SELECT * FROM reels WHERE id = ?').get(rawId) as Row | undefined) : undefined
    if (!row) throw new ApiError('not_found', 'That video is not kept any more.')
    return this.map(row)
  }

  has(id: Id): boolean {
    return this.core.db.prepare('SELECT 1 FROM reels WHERE id = ?').get(id) !== undefined
  }

  all(): StoredReel[] {
    return (this.core.db.prepare('SELECT * FROM reels').all() as Row[]).map((row) => this.map(row))
  }

  ofOrigin(kind: string, originId: Id): StoredReel | null {
    const row = this.core.db.prepare('SELECT * FROM reels WHERE origin_kind = ? AND origin_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1').get(kind, originId) as Row | undefined
    return row ? this.map(row) : null
  }

  create(productId: Id, origin: ReelOrigin, language: string): StoredReel {
    const id = newId()
    const now = this.core.clock.now().toISOString()
    const doc: ReelDoc = {
      title: origin.title,
      stage: 'ask',
      origin,
      brief: '',
      useOrigin: origin.kind === 'idea' || origin.kind === 'session',
      shape: null,
      site: { on: false, url: '', plan: '' },
      language,
      voice: null,
      visit: null,
      script: null,
      scriptWork: null,
      scriptProblem: null,
      visuals: [],
      making: null,
      takes: [],
      current: {},
      redo: null,
      video: null,
      own: emptyPrivate()
    }
    this.core.db.prepare('INSERT INTO reels (id, product_id, origin_kind, origin_id, media_id, doc, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)').run(id, productId, origin.kind, origin.id, JSON.stringify(doc), now, now)
    this.core.events.changed('reels')
    return this.get(id)
  }

  /** Reads the video, lets `change` alter its document and writes it. `change` must not wait for anything; what it throws leaves the video as it was. */
  edit(id: Id, change: (doc: ReelDoc, reel: StoredReel) => void): StoredReel {
    const reel = this.get(id)
    change(reel.doc, reel)
    const now = this.core.clock.now().toISOString()
    this.core.db.prepare('UPDATE reels SET doc = ?, media_id = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(reel.doc), reel.doc.video && this.mediaKept(reel.doc.video.mediaId) ? reel.doc.video.mediaId : null, now, id)
    this.core.events.changed('reels')
    return { ...reel, updatedAt: now }
  }

  /** The same for a job that may outlive its video: a video deleted meanwhile is no error, there is just nothing to write. */
  editIfKept(id: Id, change: (doc: ReelDoc) => void): void {
    if (this.has(id)) this.edit(id, change)
  }

  private mediaKept(mediaId: Id): boolean {
    return this.core.db.prepare('SELECT 1 FROM media WHERE id = ?').get(mediaId) !== undefined
  }

  remove(id: Id): void {
    this.core.db.prepare('DELETE FROM reels WHERE id = ?').run(id)
    rmSync(this.folder(id), { recursive: true, force: true })
    this.core.events.changed('reels')
  }

  /** The video as the window sees it: without what is only kept, and with what is known only now. */
  view(reel: StoredReel): Reel {
    const { own, ...doc } = reel.doc
    const approved = own.approval
    return {
      ...doc,
      id: reel.id,
      productId: reel.productId,
      visuals: doc.visuals.filter((visual) => visual.sceneIds.length > 0),
      video: doc.video && this.mediaKept(doc.video.mediaId) ? doc.video : null,
      approval: approved === null ? { state: 'none', at: null } : { state: approved.hash === approvalHash(reel.doc) ? 'approved' : 'stale', at: approved.at },
      createdAt: reel.createdAt,
      updatedAt: reel.updatedAt
    }
  }

  list(productId: Id): ReelListItem[] {
    const rows = this.core.db.prepare('SELECT * FROM reels WHERE product_id = ? ORDER BY updated_at DESC, rowid DESC').all(productId) as Row[]
    return rows.map((row) => {
      const reel = this.map(row)
      const view = this.view(reel)
      return {
        id: reel.id,
        title: view.title,
        stage: view.stage,
        busy: busy(reel.doc),
        approved: view.visuals.filter((visual) => visual.approvedAt !== null).length,
        visuals: view.visuals.length,
        siteHost: view.site.on ? hostOf(view.site.url) : null,
        video: view.video ? { seconds: view.video.seconds, mediaId: view.video.mediaId } : null,
        updatedAt: reel.updatedAt
      }
    })
  }
}
