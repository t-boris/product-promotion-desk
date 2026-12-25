// A thread that was read as an ordinary one before it was linked to a study: what monitoring stored of it is withdrawn from the generic flow.

import type { Id } from '../../shared/types'
import type { Core } from '../core'
import { minimizeGuarded } from './evidence-minimize'
import { researchExcerpt } from './scrub'

const REASON = 'This thread belongs to a research study; automatic replies are disabled.'
const WITHDRAWABLE = "('discovered','analyzing','needs_user','no_reply','draft','awaiting_approval','ready','deferred','error')"
/** A sending that is under way or done: the rows it refers to must stay. */
const LOCKED = "('sending','confirmed','unknown_result')"

interface DiscussionRow { id: Id; channel_id: Id; title: string; body: string }

export function quarantineGenericThread(core: Core, productId: Id, channelId: Id, externalId: string): void {
  const channel = core.db.prepare('SELECT platform FROM channels WHERE id = ? AND product_id = ?').get(channelId, productId) as { platform: string } | undefined
  if (!channel) return
  // Every copy that will stay (a row a sent action still refers to, a meeting with a person, a picture's description) is reduced first, while
  // the rows that say which copies belong to this thread are still there.
  minimizeGuarded(core, productId, [{ platform: channel.platform, externalId }])
  const now = core.clock.now().toISOString()

  const discussions = core.db.prepare(`
    SELECT d.id, d.channel_id, d.title, d.body
      FROM discussions d
      JOIN channels c ON c.id = d.channel_id
     WHERE c.product_id = ? AND c.platform = ? AND d.external_id = ?
  `).all(productId, channel.platform, externalId) as DiscussionRow[]
  for (const discussion of discussions) {
    withdrawOpportunities(core, discussion.id, now)
    removeComments(core, productId, discussion)
    removeDiscussion(core, discussion)
  }
  removeFindings(core, productId, channel.platform, externalId)
}

/** Cancel all unsent opportunities on this discussion or its comments and invalidate their approvals. */
function withdrawOpportunities(core: Core, discussionId: Id, now: string): void {
  const pending = core.db.prepare(`
    SELECT id FROM opportunities
     WHERE (discussion_id = ? OR comment_id IN (SELECT id FROM comments WHERE discussion_id = ?))
       AND state IN ${WITHDRAWABLE}
  `).all(discussionId, discussionId) as { id: Id }[]
  for (const opportunity of pending) {
    core.db.prepare(`
      UPDATE approvals SET invalidated_at = ?, invalid_reason = ?
       WHERE invalidated_at IS NULL AND draft_id IN (SELECT id FROM drafts WHERE opportunity_id = ?)
    `).run(now, REASON, opportunity.id)
    core.db.prepare('UPDATE opportunities SET state = ?, reason = ?, scheduled_at = NULL, updated_at = ? WHERE id = ?')
      .run('cancelled', REASON, now, opportunity.id)
  }
}

/** Remove the comments of the discussion and the meetings with people derived from them. */
function removeComments(core: Core, productId: Id, discussion: DiscussionRow): void {
  const comments = core.db.prepare('SELECT id, external_id, body, is_own FROM comments WHERE discussion_id = ?')
    .all(discussion.id) as { id: Id; external_id: string; body: string; is_own: number }[]
  for (const comment of comments) {
    core.db.prepare('DELETE FROM people_interactions WHERE product_id = ? AND source_key = ?')
      .run(productId, `c:${discussion.channel_id}:${comment.external_id}`)
    const locked = core.db.prepare(`SELECT 1 FROM opportunities WHERE comment_id = ? AND state IN ${LOCKED} LIMIT 1`).get(comment.id) !== undefined
    if (!locked) core.db.prepare('DELETE FROM comments WHERE id = ?').run(comment.id)
    else if (!comment.is_own) core.db.prepare('UPDATE comments SET body = ? WHERE id = ?').run(researchExcerpt(comment.body), comment.id)
  }
}

function removeDiscussion(core: Core, discussion: DiscussionRow): void {
  const stillReferenced =
    core.db.prepare(`SELECT 1 FROM opportunities WHERE discussion_id = ? AND state IN ${LOCKED} LIMIT 1`).get(discussion.id) !== undefined ||
    core.db.prepare('SELECT 1 FROM comments WHERE discussion_id = ? LIMIT 1').get(discussion.id) !== undefined
  if (stillReferenced) {
    core.db.prepare('UPDATE discussions SET title = ?, body = ? WHERE id = ?').run(researchExcerpt(discussion.title), researchExcerpt(discussion.body), discussion.id)
  } else {
    core.db.prepare('DELETE FROM discussions WHERE id = ?').run(discussion.id)
  }
}

/** Clean any pre-existing Feed findings for this linked thread. */
function removeFindings(core: Core, productId: Id, platform: string, externalId: string): void {
  const findings = core.db.prepare(`
    SELECT f.id, f.title, f.relation, f.about, f.thread, f.reply_to, f.suggested_comment, f.opportunity_id
      FROM findings f
      JOIN channels c ON c.id = f.channel_id
     WHERE f.product_id = ? AND c.platform = ? AND f.external_id = ?
  `).all(productId, platform, externalId) as { id: Id; title: string; relation: string; about: string; opportunity_id: Id | null }[]
  for (const finding of findings) {
    core.db.prepare('DELETE FROM finding_comments WHERE finding_id = ?').run(finding.id)
    const locked = finding.opportunity_id !== null &&
      core.db.prepare(`SELECT 1 FROM opportunities WHERE id = ? AND state IN ${LOCKED} LIMIT 1`).get(finding.opportunity_id) !== undefined
    if (locked) {
      core.db.prepare('UPDATE findings SET title = ?, relation = ?, about = ?, thread = ?, reply_to = ?, suggested_comment = ? WHERE id = ?')
        .run(researchExcerpt(finding.title), researchExcerpt(finding.relation), researchExcerpt(finding.about), '', '', '', finding.id)
    } else {
      core.db.prepare('DELETE FROM findings WHERE id = ?').run(finding.id)
    }
  }
}
