import { useState } from 'react'
import { WATCH_REPLY_PREFIX } from '../../../../shared/finding-reply'
import { MAX_NOTE } from '../../../../shared/people'
import type { Finding, FindingComment } from '../../../../shared/types'
import { Icon } from '../../icons'
import { peopleNewHref } from '../../route'
import { Button } from '../../ui'
import type { FindingRow } from './finding-rows'
import { ThreadTree } from './FindingThread'
import { bodyShown, bodyState } from './post-tools'
import { ThreadInsights } from './PostReading'
import type { Place } from './reply-composer'
import { needsReadMore, peopleSay } from './stream-card'
import type { PostTranslation } from './usePostTranslation'
import type { ReadNow } from './useReadNow'

/** What the AI wrote about how the post relates to the goal, without the words that sent it to this list. */
const brief = (relation: string): string => (relation.startsWith(WATCH_REPLY_PREFIX) ? relation.slice(WATCH_REPLY_PREFIX.length) : relation)

/** The AI has read the post in full. */
export const isRead = (finding: Pick<Finding, 'about'>): boolean => finding.about.trim() !== ''

/** The text of the post itself, cut to a few lines until the owner asks for more; for a post with no text here, the AI's own words about it. */
export function StreamText({ finding, translation }: { finding: Finding; translation: PostTranslation }) {
  const [more, setMore] = useState(false)
  const text = bodyState(finding) === 'text' ? bodyShown(finding, translation.translation, translation.shown) : ''
  if (text === '') {
    return (
      <p className="stream-brief" data-testid="stream-brief">
        {isRead(finding) ? finding.about : brief(finding.relation).trim() || 'The AI gave no reason.'}
      </p>
    )
  }
  const long = needsReadMore(text)
  return (
    <div className="stream-text">
      <p className={`stream-body${long && !more ? ' cut' : ''}`} data-testid="stream-body">
        {text}
      </p>
      {long && (
        <Button variant="quiet" className="stream-more" onClick={() => setMore(!more)} aria-expanded={more} data-testid="stream-body-more">
          {more ? 'Show less' : 'Read more'}
        </Button>
      )}
    </div>
  )
}

/** Said of a post the AI has not read in full yet, with the press that has it read now. */
export function StreamUnread({ reading }: { reading: ReadNow }) {
  return (
    <div className="stream-unread" data-testid="stream-unread">
      <p className="muted small">
        The AI has not read this post in full yet: its thread, its pictures and what it is about. Press Check with AI to read it now; the AI also reads the recent ones at every check of the channel.
      </p>
      <Button variant="secondary" onClick={reading.check} disabled={reading.busy} data-testid="stream-check-ai">
        {reading.busy ? 'Reading…' : 'Check with AI'}
      </Button>
    </div>
  )
}

/** What the AI read of the thread, folded into one line: what people say, and the comments, each of which can be answered or its author remembered. */
export function StreamReading({ row, comments, place, onReply }: { row: FindingRow; comments: FindingComment[]; place: Place | null; onReply: (position: number) => void }) {
  const { finding, channelTarget, channelPlatform } = row.card
  const say = peopleSay(finding)
  const remember = (comment: FindingComment): void => {
    window.location.hash = peopleNewHref({ handle: comment.author.trim(), platform: channelPlatform, where: channelTarget, note: comment.text.slice(0, MAX_NOTE) })
  }
  return (
    <details className="stream-reading" data-testid="stream-reading">
      <summary>
        <span className="stream-reading-label">What people say{say !== null ? ':' : ''}</span>
        {say !== null && <span className="stream-reading-line muted">{say}</span>}
        <Icon name="chevronDown" small />
      </summary>
      <div className="stream-reading-body">
        <ThreadInsights finding={finding} />
        <div className="stream-thread" data-testid="stream-thread">
          {finding.thread.trim() !== '' && comments.length === 0 && <p className="muted small stream-thread-summary">{finding.thread}</p>}
          <ThreadTree comments={comments} onReply={onReply} onRemember={remember} active={typeof place === 'number' ? place : undefined} />
        </div>
      </div>
    </details>
  )
}
