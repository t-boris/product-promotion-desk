// What an AI video starts from: nothing, an idea, a session of the studio or a post. How much of its material there is now, and what of it goes into the
// script.

import { ApiError } from '../../shared/api'
import type { ReelOrigin } from '../../shared/reel'
import type { Id } from '../../shared/types'
import { oneLine } from '../assist/kit'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { TITLE_MAX } from './prompts'
import type { ReelDoc } from './store'

export interface AskedOrigin {
  kind: ReelOrigin['kind']
  originId?: Id
  title?: string
}

/** The origin the owner named, checked: an idea or a session has to be there still and to belong to the product. */
export function startingPoint(core: Core, productId: Id, asked: AskedOrigin): ReelOrigin {
  const title = oneLine(asked.title ?? '', TITLE_MAX)
  if (asked.kind === 'none') return { kind: asked.kind, id: null, title, materials: 0 }
  if (asked.kind === 'post') return { kind: asked.kind, id: originId(asked), title, materials: 0 }
  if (asked.kind !== 'idea' && asked.kind !== 'session') throw new ApiError('invalid_input', 'Say where the video starts from.')
  const table = asked.kind === 'idea' ? 'studio_ideas' : 'studio_sessions'
  const row = core.db.prepare(`SELECT title, product_id FROM ${table} WHERE id = ?`).get(asked.originId ?? '') as { title: string; product_id: string } | undefined
  if (!row || row.product_id !== productId) throw new ApiError('not_found', 'What the video was to be made from is not kept any more.')
  return { kind: asked.kind, id: originId(asked), title: oneLine(row.title, TITLE_MAX), materials: 0 }
}

const originId = (asked: AskedOrigin): Id => requireText(asked.originId, 'What the video starts from')

/** The session whose material belongs to the video: the one it starts from, or the last one of its idea. */
function sessionOf(core: Core, origin: ReelOrigin): Id | null {
  if (origin.id === null) return null
  if (origin.kind === 'session') return core.db.prepare('SELECT 1 FROM studio_sessions WHERE id = ?').get(origin.id) ? origin.id : null
  if (origin.kind !== 'idea') return null
  return (core.db.prepare('SELECT id FROM studio_sessions WHERE idea_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 1').get(origin.id) as { id: string } | undefined)?.id ?? null
}

/** How much of the session's material there is now: it may have grown since the video was started. */
export function materialsOf(core: Core, origin: ReelOrigin): number {
  const sessionId = sessionOf(core, origin)
  return sessionId ? (core.db.prepare('SELECT COUNT(*) AS n FROM studio_materials WHERE session_id = ?').get(sessionId) as { n: number }).n : 0
}

// ───────────── the words for the script ─────────────

interface Session {
  idea_id: string | null
  title: string
  chosen_angle_id: string | null
}

const sessionRow = (core: Core, id: Id, productId: Id): Session | undefined =>
  core.db.prepare('SELECT idea_id, title, chosen_angle_id FROM studio_sessions WHERE id = ? AND product_id = ?').get(id, productId) as Session | undefined

/** What the video is about: the idea, or the topic of a session that has none. */
function subjectLines(core: Core, origin: ReelOrigin, session: Session | undefined, productId: Id): string[] {
  const ideaId = origin.kind === 'idea' ? origin.id : (session?.idea_id ?? null)
  const idea = ideaId ? (core.db.prepare('SELECT title, detail FROM studio_ideas WHERE id = ? AND product_id = ?').get(ideaId, productId) as { title: string; detail: string } | undefined) : undefined
  if (idea) return [`Idea: ${idea.title}`, idea.detail]
  return session ? [`Topic: ${session.title}`] : []
}

function angleLines(core: Core, angleId: Id | null | undefined): string[] {
  if (!angleId) return []
  const angle = core.db.prepare('SELECT title, hook, sketch, audience FROM studio_angles WHERE id = ?').get(angleId) as { title: string; hook: string; sketch: string; audience: string } | undefined
  return angle ? [`The angle the owner chose: ${angle.title}`, `First line: ${angle.hook}`, `How it goes: ${angle.sketch}`, `For whom: ${angle.audience}`] : []
}

/** The idea, its chosen angle and the text of the session's material; '' when the owner does not use them. */
export function originText(core: Core, doc: ReelDoc, productId: Id): string {
  if (!doc.useOrigin || (doc.origin.kind !== 'idea' && doc.origin.kind !== 'session')) return ''
  const sessionId = sessionOf(core, doc.origin)
  const session = sessionId ? sessionRow(core, sessionId, productId) : undefined
  const lines = [...subjectLines(core, doc.origin, session, productId), ...angleLines(core, session?.chosen_angle_id)]
  // Only the texts of the material: its pictures may show real people, and nobody said yet whether they agreed.
  const material = sessionId ? core.services.studioMaterials?.excerpt(sessionId, productId) : ''
  if (material) lines.push('The material of the session:', material)
  return lines.filter(Boolean).join('\n')
}
