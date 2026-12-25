// The pictures of the posts the AI read, as they are kept: the addresses the page showed, the file once it is fetched, or why there is none. The fetching
// itself is in finding-pictures.ts.

import type { FindingPicture, Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { WATCH_IMAGES_MAX, type WatchPicture } from '../browser-agent/watch'
import type { Core } from '../core'
import { newId, type Db } from '../db/database'

export class FindingImages {
  constructor(private readonly core: Core) {}

  private get db(): Db {
    return this.core.db
  }

  /** The pictures of a post, as the page showed them, waiting to be fetched. An address kept already is not added again; at most `WATCH_IMAGES_MAX` in all. */
  save(findingId: Id, images: WatchPicture[], now: string): void {
    if (images.length === 0) return
    const have = this.db.prepare('SELECT source_url AS url FROM finding_images WHERE finding_id = ? ORDER BY position').all(findingId) as { url: string }[]
    const known = new Set(have.map((row) => row.url))
    let position = have.length
    const insert = this.db.prepare('INSERT INTO finding_images (id, finding_id, position, source_url, alt, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    for (const image of images) {
      if (position >= WATCH_IMAGES_MAX) break
      if (known.has(image.url)) continue
      known.add(image.url)
      insert.run(newId(), findingId, position++, image.url, image.alt, now)
    }
  }

  /** The pictures of a post in the order the page showed them: what the owner sees of each (the file itself is asked for apart). */
  of(findingId: Id): FindingPicture[] {
    const rows = this.db.prepare('SELECT id, alt, file, width, height, failure FROM finding_images WHERE finding_id = ? ORDER BY position').all(findingId) as Record<string, unknown>[]
    return rows.map((row) => ({
      id: row.id as string,
      alt: row.alt as string,
      width: (row.width as number | null) ?? null,
      height: (row.height as number | null) ?? null,
      state: row.file ? 'ready' : row.failure ? 'failed' : 'waiting',
      failure: row.failure as string
    }))
  }

  /** The stored file of one picture and its place among the pictures of its post (0 for the first), or null while it has no file (or the picture is not there). */
  file(id: Id): { file: string; mime: string; position: number } | null {
    const row = this.db.prepare('SELECT file, mime, position FROM finding_images WHERE id = ?').get(id) as { file: string | null; mime: string | null; position: number } | undefined
    return row && row.file && row.mime ? { file: row.file, mime: row.mime, position: row.position } : null
  }

  /** The pictures that wait to be fetched (no file, no failure), the oldest first. */
  waiting(limit: number): { id: Id; url: string }[] {
    return this.db.prepare(`SELECT id, source_url AS url FROM finding_images WHERE file IS NULL AND failure = '' ORDER BY created_at, position LIMIT ?`).all(limit) as { id: Id; url: string }[]
  }

  /** The application has the file of a picture. */
  setFile(id: Id, picture: { file: string; mime: string; bytes: number; width: number | null; height: number | null }): void {
    this.db.prepare('UPDATE finding_images SET file = ?, mime = ?, bytes = ?, width = ?, height = ?, failure = ? WHERE id = ?').run(picture.file, picture.mime, picture.bytes, picture.width, picture.height, '', id)
  }

  /** The site would not give a picture, or what came was not one: the reason, in words for the owner. */
  fail(id: Id, failure: string): void {
    this.db.prepare('UPDATE finding_images SET failure = ? WHERE id = ?').run(oneLine(failure, 200) || 'The picture could not be fetched.', id)
  }
}
