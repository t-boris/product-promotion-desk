import type { CSSProperties, ReactNode } from 'react'
import type { Comment, Discussion, OpportunityCard } from '../../../../shared/types'
import { Badge, formatTime } from '../../ui'
import { OPEN_IN_ACCOUNT_BROWSER } from '../channels/open-browser'
import { OpenChannelBrowser } from '../channels/OpenChannelBrowser'
import { HideComment } from './HideComment'
import { isHttpUrl } from './labels'
import { AddressLink } from '../AddressLink'

const BODY_PREVIEW = 700

function preview(text: string): string {
  return text.length > BODY_PREVIEW ? `${text.slice(0, BODY_PREVIEW)}…` : text
}

function ExternalLink({ url, children }: { url: string | null | undefined; children: string }) {
  if (!isHttpUrl(url)) return null
  return (
    <AddressLink url={url} testId="open-in-browser">
      {children}
    </AddressLink>
  )
}

/** One comment of the conversation: who and when, then the words. A reply steps in by its depth; the one being answered has a bar. */
function CommentBox({ comment, highlight, depth, extra, under }: { comment: Comment; highlight?: boolean; depth: number; extra?: ReactNode; under?: ReactNode }) {
  return (
    <div className={`thread-line${highlight ? ' highlight' : ''}`} style={{ '--depth': Math.min(depth, 4) } as CSSProperties} data-testid={highlight ? 'original-comment' : 'thread-comment'}>
      <div className="thread-meta">
        <strong data-no-i18n>{comment.author}</strong>
        {comment.isOwn && <Badge>Your account</Badge>}
        {comment.hidden && <Badge>Hidden</Badge>}
        {comment.postedAt && <span>{formatTime(comment.postedAt)}</span>}
        {highlight && <ExternalLink url={comment.url}>Open comment in browser</ExternalLink>}
        {extra}
      </div>
      <div className="thread-line-body" data-no-i18n>{preview(comment.body)}</div>
      {under}
    </div>
  )
}

/** The chain of comments above the one being answered, the first one first, as far as it is known. */
function ancestorsOf(comment: Comment | null | undefined, thread: readonly Comment[]): Comment[] {
  const byExternalId = new Map(thread.map((c) => [c.externalId, c]))
  const ancestors: Comment[] = []
  const seen = new Set<string>()
  let parent = comment?.parentExternalId ?? null
  while (parent && !seen.has(parent)) {
    seen.add(parent)
    const found = byExternalId.get(parent)
    if (!found) break
    ancestors.unshift(found)
    parent = found.parentExternalId
  }
  return ancestors
}

/** The post the conversation is under, with its links beside the author. */
function ThreadPost({ discussion, inAccount }: { discussion: Discussion; inAccount: ReactNode }) {
  return (
    <div className="thread-post">
      <div className="thread-meta">
        <strong data-testid="discussion-title">{discussion.title || 'Untitled post'}</strong>
        <span>by {discussion.author}</span>
        <ExternalLink url={discussion.url}>Open post in browser</ExternalLink>
        {inAccount}
      </div>
      {discussion.body && <div className="thread-post-body">{preview(discussion.body)}</div>}
    </div>
  )
}

/**
 * The conversation around the comment being answered: the post, the chain of parent comments, the comment
 * itself and the replies already under it (REQ-003 criterion 2: the owner sees the same context the AI used).
 * It reads as one quoted conversation on a well, its lines split by hairlines.
 */
export function ThreadView({ card }: { card: OpportunityCard }) {
  const { discussion, comment, thread } = card
  const ancestors = ancestorsOf(comment, thread)
  // The same place in the browser of the account the channel is served by, signed in as it (DEC-028): the comment, else the post.
  // One control for the thread, in the post's line, or in the comment's when the post is not known.
  const browseUrl = [comment?.url, discussion?.url].find(isHttpUrl)
  const inAccount = browseUrl ? <OpenChannelBrowser channelId={card.opportunity.channelId} url={browseUrl} label={OPEN_IN_ACCOUNT_BROWSER} testId={`thread-browse-${card.opportunity.id}`} /> : null
  const ancestorIds = new Set(ancestors.map((c) => c.id))
  const others = thread.filter((c) => !ancestorIds.has(c.id) && c.id !== comment?.id)

  return (
    <div className="thread" data-testid="thread-view">
      {discussion && <ThreadPost discussion={discussion} inAccount={inAccount} />}
      {ancestors.map((c, i) => (
        <CommentBox key={c.id} comment={c} depth={i} />
      ))}
      {comment && <CommentBox comment={comment} highlight depth={ancestors.length} extra={discussion ? null : inAccount} under={<HideComment card={card} />} />}
      {others.length > 0 && <div className="thread-replies-label">Replies under it</div>}
      {others.map((c) => (
        <CommentBox key={c.id} comment={c} depth={ancestors.length + 1} />
      ))}
    </div>
  )
}
