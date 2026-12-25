import type { ReactNode } from 'react'
import { platformLabel } from '../../../../shared/post-format'
import type { Id } from '../../../../shared/types'
import { Badge, formatTime } from '../../ui'
import { FIRST_LOOK, type FindingRow } from './finding-rows'
import { channelMark } from './stream-card'

/** Where the post is from, who wrote it and when, with the marks it earned. */
function StreamWho({ row }: { row: FindingRow }) {
  const { finding, channelTarget, channelPlatform } = row.card
  return (
    <div className="stream-who">
      <div className="stream-who-line">
        <strong data-testid="stream-channel">{channelTarget}</strong>
        <span className="muted small">{platformLabel(channelPlatform)}</span>
        {finding.author && <span className="muted small">by {finding.author}</span>}
        <span className="muted small">{formatTime(row.at)}</span>
      </div>
      {(finding.firstLook || row.own || row.worthReply) && (
        <div className="stream-badges">
          {finding.firstLook && <Badge>{FIRST_LOOK}</Badge>}
          {row.own && <Badge tone="good">Your post</Badge>}
          {row.worthReply && <Badge tone="info">The AI would answer it</Badge>}
        </div>
      )}
    </div>
  )
}

function StarButton({ row, onStar }: { row: FindingRow; onStar: (id: Id, starred: boolean) => void }) {
  return (
    <button
      type="button"
      className={`star${row.starred ? ' on' : ''}`}
      aria-pressed={row.starred}
      aria-label={row.starred ? 'Take the star off this post' : 'Star this post'}
      title={row.starred ? 'Starred: click to take the star off' : 'Star this post to find it again'}
      onClick={() => onStar(row.card.finding.id, !row.starred)}
      data-testid="stream-star"
    >
      <span aria-hidden="true">{row.starred ? '★' : '☆'}</span>
    </button>
  )
}

/** The top of a card: the mark of the channel, where the post is from, and what is done to the post as a whole (`menu` is the card's "⋯"). */
export function StreamCardHead({ row, onStar, menu }: { row: FindingRow; onStar: (id: Id, starred: boolean) => void; menu: ReactNode }) {
  const { channelPlatform } = row.card
  return (
    <header className="stream-head">
      <span className="stream-mark" aria-hidden="true" title={platformLabel(channelPlatform)}>
        {channelMark(channelPlatform)}
      </span>
      <StreamWho row={row} />
      <div className="stream-head-actions">
        {row.unseen && <span className="stream-dot" role="img" aria-label="Unread" title="Unread" data-testid="stream-unread-dot" />}
        <StarButton row={row} onStar={onStar} />
        {menu}
      </div>
    </header>
  )
}
