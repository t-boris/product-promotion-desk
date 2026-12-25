// Builds what the review UI needs about one opportunity or publication.

import { channelDisplayName } from '../../shared/channel-name'
import type { Account, Comment, Discussion, Id, Opportunity, OpportunityCard } from '../../shared/types'
import type { Core } from '../core'
import { mapComment } from '../repos'
import { commentHiding } from './comment-hiding'
import type { FlowStore } from './store'

const MAX_CHILDREN = 5
const MAX_ANCESTORS = 8

/** The post a card is about; null when it has none, or it is no longer stored. */
function discussionOf(core: Core, discussionId: Id | null | undefined): Discussion | null {
  if (!discussionId) return null
  try {
    return core.repos.discussion(discussionId)
  } catch {
    return null
  }
}

function accountLabel(account: Account | null | undefined): string {
  if (!account) return '(removed account)'
  return account.identity ? `${account.label} (${account.identity})` : account.label
}

export function buildCard(core: Core, store: FlowStore, opp: Opportunity): OpportunityCard {
  const channel = store.requireChannel(opp.channelId)
  const lastAction = core.repos.lastAction(opp.id)
  // What went out is labelled with the login it went out with, even after the channel moved to another one and that login was removed.
  const sentWith = lastAction && lastAction.state !== 'failed' ? lastAction.accountId : null
  const account = sentWith ? core.repos.findAccount(sentWith) : core.repos.account(channel.accountId)
  const draft = core.repos.latestDraft(opp.id)
  const comment = opp.commentId ? store.comment(opp.commentId) : null
  const discussion = discussionOf(core, comment?.discussionId ?? opp.discussionId)

  return {
    opportunity: opp,
    channelTarget: channelDisplayName(channel),
    channelPlatform: channel.platform,
    channelReads: channel.reads,
    channelPostingSlots: channel.settings.postingSlots.length,
    accountLabel: accountLabel(account),
    comment,
    commentHiding: commentHiding(core, channel, comment, discussion),
    discussion,
    thread: comment ? threadAround(core, store, comment) : [],
    draft,
    approval: draft ? core.repos.activeApproval(draft.id) : null,
    lastAction
  }
}

/** The parent chain (oldest first) followed by a few direct replies under the comment, such as the account's own. */
function threadAround(core: Core, store: FlowStore, comment: Comment): Comment[] {
  const ancestors: Comment[] = []
  const seen = new Set<string>([comment.externalId])
  let parentId = comment.parentExternalId
  while (parentId && ancestors.length < MAX_ANCESTORS && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = store.commentByExternalId(comment.channelId, parentId)
    if (!parent) break
    ancestors.unshift(parent)
    parentId = parent.parentExternalId
  }
  const children = (
    core.db
      .prepare('SELECT * FROM comments WHERE channel_id = ? AND parent_external_id = ? ORDER BY COALESCE(posted_at, first_seen_at), rowid LIMIT ?')
      .all(comment.channelId, comment.externalId, MAX_CHILDREN) as Record<string, unknown>[]
  ).map(mapComment)
  return [...ancestors, ...children]
}
