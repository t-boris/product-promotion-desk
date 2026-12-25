import { useEffect, useRef, type ReactNode } from 'react'
import { isVideoMime, type Attachment, type OpportunityCard } from '../../../../shared/types'
import { ViewableImage } from '../../pictures/ViewableImage'
import { mediaPicture } from '../../pictures/picture-viewer'
import { VideoTile } from '../../pictures/VideoTile'
import { Badge, type Tone } from '../../ui'
import { useThumb } from '../review/useMedia'
import { shortTime } from './short-time'
import { removedFlag, type PostRow, type PostState } from './posts-filter'

export const STATE_LABEL: Record<PostState, string> = { draft: 'Draft', approved: 'Approved', scheduled: 'Scheduled', sent: 'Sent', deleted: 'Deleted' }
const STATE_TONE: Record<PostState, Tone> = { draft: 'neutral', approved: 'info', scheduled: 'info', sent: 'good', deleted: 'neutral' }

/**
 * The small picture of a row, or an empty frame of the same size so the rows keep one rhythm. A press of the mouse on it opens the picture large. It is not a button of its own:
 * the row is one (a list box option), and the same picture is one press away in the pane the row opens, which the keyboard reaches.
 */
function Thumb({ attachment }: { attachment: Attachment | null }) {
  const url = useThumb(attachment?.mediaId, 80)
  // A video shows a frame of itself with a play mark; it is not opened large from the list.
  if (attachment && isVideoMime(attachment.mime)) {
    return (
      <span className="posts-thumb posts-thumb-video">
        <VideoTile poster={url} name={attachment.name} />
      </span>
    )
  }
  if (!url || !attachment?.mediaId) return <span className="posts-thumb posts-thumb-empty" aria-hidden="true" />
  return <ViewableImage className="posts-thumb" src={url} alt="" keyboard={false} picture={mediaPicture({ id: attachment.mediaId, name: attachment.name })} />
}

/** What the row says about time: when it went out, when it is planned to, or when it was last touched. */
function whenOf(row: PostRow): string {
  if (row.state === 'sent' && row.sentAt) return `Sent ${shortTime(row.sentAt)}`
  if (row.scheduledAt && (row.state === 'scheduled' || row.state === 'draft' || row.state === 'approved')) return `Planned ${shortTime(row.scheduledAt)}`
  return `Updated ${shortTime(row.updatedAt)}`
}

/** What needs the owner's eye is coloured before the state is: a failure or a removal as bad, the rest as a warning. */
function toneOf(row: PostRow): Tone {
  if (!row.attention) return STATE_TONE[row.state]
  return row.attention === 'Failed' || row.attention === 'Removed' ? 'bad' : 'warn'
}

function RowButton({ row, selected, onSelect }: { row: PostRow; selected: boolean; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      className={`posts-row${selected ? ' selected' : ''}`}
      onClick={() => onSelect(row.id)}
      data-testid={`post-row-${row.id}`}
      data-kind={row.kind}
      data-state={row.state}
    >
      <Thumb attachment={row.thumbnail} />
      <span className="posts-row-main">
        <span className="posts-row-top">
          <span className="posts-row-title">{row.title}</span>
          {row.kind === 'comment' && <Badge>Comment</Badge>}
          <Badge tone={toneOf(row)}>{row.attention ?? STATE_LABEL[row.state]}</Badge>
        </span>
        <span className="posts-row-line">
          {row.targets.join(' · ')}
          {row.replyContext ? ` · ${row.replyContext}` : ''}
        </span>
        <span className="posts-row-line posts-row-when">
          {whenOf(row)}
          {row.numbers && <span data-testid={`post-row-numbers-${row.id}`}> · {row.numbers}</span>}
        </span>
      </span>
    </button>
  )
}

/** The versions a group opens into, one line for each channel. */
function Versions({ row }: { row: PostRow }) {
  return (
    <div className="posts-versions" role="group" aria-label="Versions of this post" data-testid="post-versions">
      {row.cards.map((card, at) => (
        <VersionLine key={card.opportunity.id} card={card} state={row.states[at] ?? row.state} />
      ))}
    </div>
  )
}

function VersionLine({ card, state }: { card: OpportunityCard; state: PostState }) {
  // The community that took the post down is the one that says so; the others keep their own state.
  const removed = removedFlag(card)
  return (
    <div className="posts-version" data-testid="post-version">
      <span className="posts-version-target">{card.channelTarget}</span>
      <span className={`posts-version-state${removed ? ' bad' : ''}`}>{removed ?? STATE_LABEL[state]}</span>
    </div>
  )
}

/**
 * The left pane of the list view: one compact row for each post and each group (a post for several channels), the first picture as a
 * small thumbnail, the title, where it goes, its state and its time. A selected group opens into its versions, one line each. The list is
 * a listbox: the owner moves through it with the arrow keys (the page handles them) and the selected row is the one shown beside it.
 */
export function PostsList({ rows, selectedId, onSelect, footer }: { rows: PostRow[]; selectedId: string | null; onSelect: (id: string) => void; footer?: ReactNode }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row) return
    if (list.current?.contains(document.activeElement)) row.focus()
    row.scrollIntoView({ block: 'nearest' })
  }, [selectedId])
  return (
    <div className="posts-list" role="listbox" aria-label="Posts" ref={list} data-testid="posts-list">
      {rows.map((row) => (
        <div key={row.id} className="posts-row-wrap">
          <RowButton row={row} selected={row.id === selectedId} onSelect={onSelect} />
          {row.id === selectedId && row.kind === 'group' && <Versions row={row} />}
        </div>
      ))}
      {footer}
    </div>
  )
}
