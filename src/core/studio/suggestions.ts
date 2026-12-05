// The picture or video the AI suggests with a post it wrote from an idea (owner, 2026-12-04: a post made from an idea has no empty place, and
// always says what its picture or video should be). The writers of the post form give the line in the same call that writes the post; here it
// is kept, so that the form, the saved post and "Translate" all read the same words, and a post remembers it through its link to its idea.
//
// A suggestion is advice to the owner: it is never published and never changes a post. One that no saved post names (the owner closed the form,
// or asked the AI again) is of no use after a week and is removed when the application starts.

import { ApiError } from '../../shared/api'
import { MEDIA_SUGGESTION_KINDS, type MediaSuggestion, type MediaSuggestionKind } from '../../shared/studio'
import type { Id } from '../../shared/types'
import { requireText } from '../channels/errors'
import type { Core } from '../core'
import { newId } from '../db/database'

const UNUSED_DAYS = 7

type Row = { id: string; product_id: string; kind: string; text: string }

const suggestionOf = (row: Row): MediaSuggestion => ({ id: row.id, kind: MEDIA_SUGGESTION_KINDS.find((kind) => kind === row.kind) ?? 'picture', text: row.text })

export class StudioSuggestions {
  constructor(private readonly core: Core) {
    const before = new Date(core.clock.now().getTime() - UNUSED_DAYS * 86_400_000).toISOString()
    core.db.prepare('DELETE FROM studio_suggestions WHERE created_at < ? AND id NOT IN (SELECT suggestion_id FROM studio_idea_posts WHERE suggestion_id IS NOT NULL)').run(before)
  }

  /** Keeps what a writer proposed, and gives it back as the window is told it. */
  keep(productId: Id, proposed: { kind: MediaSuggestionKind; text: string }): MediaSuggestion {
    const id = newId()
    this.core.db.prepare('INSERT INTO studio_suggestions (id, product_id, kind, text, created_at) VALUES (?, ?, ?, ?, ?)').run(id, productId, proposed.kind, proposed.text, this.core.clock.now().toISOString())
    return { id, kind: proposed.kind, text: proposed.text }
  }

  /** A kept suggestion and its product; refused when it is not kept any more. */
  get(rawId: unknown): MediaSuggestion & { productId: Id } {
    const row = this.core.db.prepare('SELECT id, product_id, kind, text FROM studio_suggestions WHERE id = ?').get(requireText(rawId, 'The suggestion')) as Row | undefined
    if (!row) throw new ApiError('not_found', 'That suggestion is not kept any more.')
    return { ...suggestionOf(row), productId: row.product_id }
  }

  /** The suggestion a post was saved with; null when it has none. */
  ofPost(args: { opportunityId: Id }): MediaSuggestion | null {
    const row = this.core.db
      .prepare('SELECT s.id, s.product_id, s.kind, s.text FROM studio_idea_posts l JOIN studio_suggestions s ON s.id = l.suggestion_id WHERE l.opportunity_id = ? ORDER BY l.created_at LIMIT 1')
      .get(requireText(args?.opportunityId, 'The post')) as Row | undefined
    return row ? suggestionOf(row) : null
  }
}
