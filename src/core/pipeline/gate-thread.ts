// The live thread (REQ-004): before a reply goes out, the thread it answers is read from the platform as it is now, so that nothing is sent into a thread
// that is gone, closed or changed, or that already has the owner's answer.

import type { Comment, Discussion } from '../../shared/types'
import type { Core } from '../core'
import { TakeoverError, type Connector, type ConnectorContext, type RemoteDiscussion } from '../ports'
import { block, type GateBlock, type Snapshot } from './gate-block'
import { commentBodyHash } from './hash'
import { isPostTarget, postHash } from './reply-target'
import type { FlowStore } from './store'
import { errorMessage, normalizeIdentity } from './util'

export interface ThreadAccess {
  core: Core
  store: FlowStore
  connector: Connector
  ctx: ConnectorContext
}

export async function checkLiveThread(access: ThreadAccess, s: Snapshot): Promise<GateBlock | null> {
  // A reply to a new post answers the post itself: its parent is the post, and it is the post (not a comment) whose change matters.
  const post = isPostTarget(s.opp) ? s.post : null
  const parent = post ?? (s.comment as Comment)
  const discussion = post ?? access.core.repos.discussion((s.comment as Comment).discussionId)

  const remote = await readOpenThread(access, discussion.externalId)
  if ('allowed' in remote) return remote
  if (alreadyReplied(access.store, s, remote, parent.externalId)) {
    return block('cancel', 'already_replied', `You already replied to this ${post ? 'post' : 'comment'} (found under it on the platform), so the application did not send another reply.`)
  }
  // The connector could not read the whole thread (collapsed "load more" parts): "no reply found" proves nothing.
  if (remote.incomplete === true) {
    return block('hold', 'thread_incomplete', 'The thread is too large to check for an existing reply, so the reply was not sent. Check the thread yourself and send it manually if no reply exists.')
  }
  return post ? checkPostUnchanged(remote, post) : checkCommentUnchanged(remote, s.comment as Comment)
}

/** The thread as the platform shows it now, or why nothing can be sent into it. */
async function readOpenThread({ connector, ctx }: ThreadAccess, externalId: string): Promise<RemoteDiscussion | GateBlock> {
  let remote: RemoteDiscussion | null
  try {
    remote = await connector.fetchThread(ctx, externalId)
  } catch (error) {
    if (error instanceof TakeoverError) return block('hold', 'unavailable', 'The account browser is under your control. Hand it back so the application can send.')
    // If the thread cannot be read, its state cannot be verified, so nothing is sent.
    return block('hold', 'thread_unreadable', `The current thread could not be read, so the reply was not sent: ${errorMessage(error)}`)
  }
  if (!remote) return block('cancel', 'thread_unavailable', 'The discussion is no longer available on the platform.')
  if (remote.locked === true || remote.archived === true) {
    return block('cancel', 'thread_locked', `The discussion is ${remote.locked ? 'locked' : 'archived'}; new replies are not possible.`)
  }
  return remote
}

/**
 * A reply by this account under the comment - including one the owner typed by hand - means the job is done.
 * Evidence of a reply is conclusive even in a partial snapshot; only the ABSENCE of one is not.
 */
function alreadyReplied(store: FlowStore, s: Snapshot, remote: RemoteDiscussion, parentExternalId: string): boolean {
  const identity = normalizeIdentity(s.account.identity)
  const remoteReply = identity !== '' && remote.comments.some((c) => c.parentExternalId === parentExternalId && normalizeIdentity(c.author) === identity)
  return remoteReply || Boolean(store.ownReplyUnder(s.channel.id, parentExternalId))
}

/** The post as it is now, against the post the draft was prepared from. */
function checkPostUnchanged(remote: RemoteDiscussion, post: Discussion): GateBlock | null {
  if (postHash(remote) === postHash(post)) return null
  return { ...block('review', 'post_changed', 'The post changed after the draft was prepared. Review the reply against the new text.'), thread: remote }
}

function checkCommentUnchanged(remote: RemoteDiscussion, comment: Comment): GateBlock | null {
  const target = remote.comments.find((c) => c.externalId === comment.externalId)
  if (!target) return block('cancel', 'comment_gone', 'The comment you are replying to was removed from the discussion.')
  if (commentBodyHash(target.body) === comment.contentHash) return null
  return { ...block('review', 'comment_changed', 'The comment changed after the draft was prepared. Review the reply against the new text.'), thread: remote }
}
