// Migration 338: the material of a session of the Studio, the transcripts of recordings and the frames of videos. Nothing kept before changes:
// a session and its angles made under 337 stay as they were, and an angle now can name the material it uses.

import Database from 'better-sqlite3'
import { describe, expect, it } from 'vitest'
import { migrate, newId } from './database'
import { MIGRATIONS } from './migrations'

const NOW = '2026-12-04T00:00:00.000Z'

/** A database as the workbench left it: every migration before 338, with a product, a session with one angle, and two files of the library. */
function olderDatabase() {
  const db = new Database(':memory:')
  db.pragma('foreign_keys = ON')
  db.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)')
  for (const m of MIGRATIONS.filter((x) => x.id < 338)) {
    db.exec(m.sql)
    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, 'then')
  }
  const product = newId()
  db.prepare('INSERT INTO products (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run(product, 'P', NOW, NOW)
  const session = newId()
  db.prepare('INSERT INTO studio_sessions (id, product_id, idea_id, title, created_at, updated_at) VALUES (?, ?, NULL, ?, ?, ?)').run(session, product, 'A session', NOW, NOW)
  const turn = newId()
  db.prepare("INSERT INTO studio_turns (id, session_id, role, text, position, created_at) VALUES (?, ?, 'ai', 'A reply', 1, ?)").run(turn, session, NOW)
  const angle = newId()
  db.prepare("INSERT INTO studio_angles (id, session_id, turn_id, title, hook, sketch, format, scores_json, created_at) VALUES (?, ?, ?, 'An angle', 'A hook', 'A sketch', 'text', '{}', ?)").run(angle, session, turn, NOW)
  const file = (name: string, mime: string): string => {
    const id = newId()
    db.prepare("INSERT INTO media (id, product_id, name, file, mime, sha256, bytes, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, 10, 'picked', ?)").run(id, product, name, `${id}.bin`, mime, id, NOW)
    return id
  }
  return { db, product, session, angle, video: file('yacht.mp4', 'video/mp4'), frame: file('frame.jpg', 'image/jpeg') }
}

const material = (db: Database.Database, session: string, kind: string, mediaId: string | null, position: number): string => {
  const id = newId()
  db.prepare('INSERT INTO studio_materials (id, session_id, kind, media_id, position, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, session, kind, mediaId, position, NOW)
  return id
}
const count = (db: Database.Database, table: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n

describe('migration 338: the material of a session', () => {
  it('adds the three tables, keeps the session and its angle, and an angle now can name what it uses', () => {
    const { db, session, angle, video, frame } = olderDatabase()
    migrate(db)
    migrate(db)
    expect(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations WHERE id = 338').get()).toEqual({ n: 1 })
    expect(db.prepare('SELECT title, uses_json FROM studio_angles WHERE id = ?').get(angle)).toEqual({ title: 'An angle', uses_json: '[]' })

    const item = material(db, session, 'video', video, 1)
    expect(db.prepare('SELECT title, note_text FROM studio_materials WHERE id = ?').get(item)).toEqual({ title: '', note_text: '' })
    // A file is in a session once; notes have no file and may be many.
    expect(() => material(db, session, 'video', video, 2)).toThrow()
    material(db, session, 'note', null, 2)
    material(db, session, 'note', null, 3)

    db.prepare("INSERT INTO media_transcripts (media_id, state, created_at) VALUES (?, 'waiting', ?)").run(video, NOW)
    expect(db.prepare('SELECT language_requested, progress, language, text, edited, segments_json, error, model, duration_ms, finished_at FROM media_transcripts').get()).toEqual({
      language_requested: 'auto',
      progress: 0,
      language: null,
      text: '',
      edited: 0,
      segments_json: '[]',
      error: null,
      model: null,
      duration_ms: null,
      finished_at: null
    })
    // A recording has one transcript.
    expect(() => db.prepare("INSERT INTO media_transcripts (media_id, state, created_at) VALUES (?, 'waiting', ?)").run(video, NOW)).toThrow()
    db.prepare('INSERT INTO media_frames (media_id, at_ms, frame_media_id) VALUES (?, 4200, ?)').run(video, frame)
    expect(() => db.prepare('INSERT INTO media_frames (media_id, at_ms, frame_media_id) VALUES (?, 4200, ?)').run(video, frame)).toThrow()
  })

  it('removes the material with its session, and everything of a file with the file; the file outlives its session', () => {
    const { db, session, video, frame } = olderDatabase()
    migrate(db)
    material(db, session, 'video', video, 1)
    material(db, session, 'note', null, 2)
    db.prepare("INSERT INTO media_transcripts (media_id, state, created_at) VALUES (?, 'done', ?)").run(video, NOW)
    db.prepare('INSERT INTO media_frames (media_id, at_ms, frame_media_id) VALUES (?, 0, ?)').run(video, frame)

    db.prepare('DELETE FROM studio_sessions WHERE id = ?').run(session)
    expect(count(db, 'studio_materials')).toBe(0)
    expect(count(db, 'media')).toBe(2)
    expect(count(db, 'media_transcripts')).toBe(1)

    db.prepare('DELETE FROM media WHERE id = ?').run(frame)
    expect(count(db, 'media_frames')).toBe(0)
    db.prepare('DELETE FROM media WHERE id = ?').run(video)
    expect(count(db, 'media_transcripts')).toBe(0)
  })
})
