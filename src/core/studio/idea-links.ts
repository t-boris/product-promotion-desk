// How a saved post is remembered on the idea it was made from, with the session, the angle and the suggestion it came with.

import { ApiError } from '../../shared/api'
import { MAX_IDEA_TITLE, ideaTitleKey } from '../../shared/studio'
import type { Id } from '../../shared/types'
import { plainText } from '../assist/kit'
import type { Core } from '../core'
import { insertIdea } from './idea-rows'

/** What a new post says it was made from: an idea, a session of the workbench, the angle chosen there. Each is an id, or absent. */
export interface PostFrom {
  ideaId?: unknown
  sessionId?: unknown
  angleId?: unknown
  /** The picture or video the AI suggested with the post, as it was kept when the post was written. */
  suggestionId?: unknown
}

/** What links a post to its idea when the post is saved. Implemented here; the handlers that create a post call it through `core.services.studio`. */
export interface IdeaLinks {
  /**
   * Checks what a new post names before the post is made, and returns what records the link once it is: the ids of the post's versions go in.
   * Null when the post names nothing, or only things that are no longer kept (the post is the owner's work and is saved all the same). An idea or
   * a session of another product is refused. A post made in a session on a topic keeps the topic as an idea, so there is something to remember it on.
   */
  forPost(from: PostFrom, productId: Id): ((opportunityIds: Id[]) => void) | null
}

interface SessionRow {
  id: string
  idea_id: string | null
  title: string
}

/** What a new post names that is kept, each checked to be of the post's product. */
interface Kept {
  idea: { id: string } | undefined
  session: { id: string } | undefined
  angle: { id: string } | undefined
  suggestion: { id: string } | undefined
}

function named(value: unknown, what: string): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') throw new ApiError('invalid_input', `${what} of a post is named by its id.`)
  return value
}

function sessionOf(core: Core, id: string | null, productId: Id): SessionRow | undefined {
  if (id === null) return undefined
  const session = core.db.prepare('SELECT id, product_id, idea_id, title FROM studio_sessions WHERE id = ?').get(id) as (SessionRow & { product_id: string }) | undefined
  if (session && session.product_id !== productId) throw new ApiError('invalid_input', 'This session belongs to another product.')
  return session
}

function ideaOf(core: Core, id: string | null, productId: Id): { id: string } | undefined {
  if (id === null) return undefined
  const idea = core.db.prepare('SELECT id, product_id FROM studio_ideas WHERE id = ?').get(id) as { id: string; product_id: string } | undefined
  if (idea && idea.product_id !== productId) throw new ApiError('invalid_input', 'This idea belongs to another product.')
  return idea
}

/** An angle is remembered only as an angle of that session. */
function angleOf(core: Core, id: string | null, session: SessionRow | undefined): { id: string } | undefined {
  if (!session || id === null) return undefined
  return core.db.prepare('SELECT id FROM studio_angles WHERE id = ? AND session_id = ?').get(id, session.id) as { id: string } | undefined
}

/** A suggestion is remembered only as one of this product's; one that is gone (or another product's) is left out, and the post is saved all the same. */
function suggestionOf(core: Core, id: string | null, productId: Id): { id: string } | undefined {
  if (id === null) return undefined
  return core.db.prepare('SELECT id FROM studio_suggestions WHERE id = ? AND product_id = ?').get(id, productId) as { id: string } | undefined
}

/** The id of what was named, or null when it was removed since (or nothing was named). */
const stillKept = (core: Core, table: 'studio_ideas' | 'studio_angles' | 'studio_suggestions', item: { id: string } | undefined): string | null =>
  item && core.db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(item.id) ? item.id : null

/**
 * A session on a topic has no idea to remember the post on. The topic became a post, so it is kept as the owner's idea from here on (or joined to
 * the idea they already keep under that name), and the session is a session on it.
 */
function topicAsIdea(core: Core, session: SessionRow, productId: Id): Id {
  const key = ideaTitleKey(session.title)
  const same = (core.db.prepare("SELECT id, title FROM studio_ideas WHERE product_id = ? AND status <> 'rejected'").all(productId) as { id: string; title: string }[]).find((row) => ideaTitleKey(row.title) === key)
  const ideaId = same?.id ?? insertIdea(core, productId, { title: plainText(session.title, MAX_IDEA_TITLE), detail: '', source: 'owner', sourceNote: '' })
  core.db.prepare('UPDATE studio_sessions SET idea_id = ? WHERE id = ?').run(ideaId, session.id)
  return ideaId
}

/** Records the link of a saved post. Everything is looked up again: any of it may have been removed while the post was being saved. */
function recordPost(core: Core, kept: Kept, productId: Id, opportunityIds: Id[]): void {
  const now = core.clock.now().toISOString()
  const link = core.db.prepare('INSERT OR IGNORE INTO studio_idea_posts (idea_id, opportunity_id, session_id, angle_id, suggestion_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
  core.db.transaction(() => {
    const session = kept.session ? (core.db.prepare('SELECT id, idea_id, title FROM studio_sessions WHERE id = ?').get(kept.session.id) as SessionRow | undefined) : undefined
    const ideaId = !kept.idea && session ? topicAsIdea(core, session, productId) : stillKept(core, 'studio_ideas', kept.idea)
    // The idea may have been removed while the post was being saved: then there is nothing to link.
    if (ideaId === null) return
    const angleId = stillKept(core, 'studio_angles', kept.angle)
    const suggestionId = stillKept(core, 'studio_suggestions', kept.suggestion)
    for (const id of opportunityIds) link.run(ideaId, id, session?.id ?? null, angleId, suggestionId, now)
  })()
  core.events.changed('studio')
}

/** What `IdeaLinks.forPost` promises. */
export function linkForPost(core: Core, from: PostFrom, productId: Id): ((opportunityIds: Id[]) => void) | null {
  const ideaId = named(from.ideaId, 'The idea')
  const sessionId = named(from.sessionId, 'The session')
  const angleId = named(from.angleId, 'The angle')
  const session = sessionOf(core, sessionId, productId)
  // The post names its idea; a post made in a session on an idea has that idea even when only the session is named.
  const idea = ideaOf(core, ideaId ?? session?.idea_id ?? null, productId)
  if (!idea && !session) return null
  const angle = angleOf(core, angleId, session)
  const suggestion = suggestionOf(core, named(from.suggestionId, 'The suggestion'), productId)
  return (opportunityIds) => recordPost(core, { idea, session, angle, suggestion }, productId, opportunityIds)
}
