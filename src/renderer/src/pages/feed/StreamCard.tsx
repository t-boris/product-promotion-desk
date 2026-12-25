import { useRef, useState } from 'react'
import type { Id } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { CardMenu } from './CardMenu'
import type { FindingRow } from './finding-rows'
import { threadShown, titleShown } from './post-tools'
import { TranslationLine, useReadingLanguage, type PostPanel } from './PostTools'
import { PostPictures } from './PostReading'
import { ReplyComposer } from './ReplyComposer'
import type { Place } from './reply-composer'
import { StreamActions, StreamPanels, type ReadingTools } from './StreamCardActions'
import { StreamReading, StreamText, StreamUnread, isRead } from './StreamCardBody'
import { StreamCardHead } from './StreamCardHead'
import { TagChips } from './TagChips'
import { usePostTranslation } from './usePostTranslation'
import { heldUnread, useReadAfterShow } from './useReadMarks'
import { useReadNow } from './useReadNow'

interface StreamCardProps {
  row: FindingRow
  /** The tags the owner picked to filter the stream by: the chips of this card that are among them are pressed. */
  tags: readonly string[]
  /** The clock counted the card as read. */
  onSeen: (id: Id) => void
  /** The owner pressed Mark as read (`true`) or Mark as unread (`false`) on the card. */
  onMarkRead: (id: Id, read: boolean) => void
  onStar: (id: Id, starred: boolean) => void
  onTag: (name: string) => void
}

/** The place whose reply window is open, and the wish it opens with (from "Write a reply from this" in the explanation; empty for the owner's own press on a place). */
function useOpenReply() {
  const [place, setPlace] = useState<Place | null>(null)
  const [wish, setWish] = useState('')
  const open = (at: Place, withWish = ''): void => {
    setWish(withWish)
    setPlace(at)
  }
  return { place, wish, open, close: () => setPlace(null) }
}

/** The tools for reading: the explanation and the text of the post in a panel under the bar, and the translation the owner reads in place of the original. */
function useReadingTools(findingId: Id): ReadingTools {
  const [language, setLanguage] = useReadingLanguage()
  const [panel, setPanel] = useState<PostPanel>(null)
  const translation = usePostTranslation(findingId, language)
  return { panel, setPanel, language, setLanguage, translation }
}

/**
 * One post of the stream, as a card (owner, 2026-11-21: "like Facebook or Reddit"): who and where it is from, its title, the text of the post itself (cut to five
 * lines), its pictures across the card, a bar of what the site showed and of what the owner can do (Explain, Translate, Reply, Open post), and under it one folded
 * line for what the AI read of the thread. The AI read the post in the account's browser; what it saw is shown as plain text. "Reply here" (on the post or on any
 * comment) opens the reply window under the bar. A post the AI has not read yet says so and offers to look at it now.
 *
 * The card is marked read after three seconds on show (`useReadAfterShow`); the owner can mark it read or unread by hand from its menu, and a card marked unread
 * by hand is not counted again by the clock.
 */
export function StreamCard({ row, tags, onSeen, onMarkRead, onStar, onTag }: StreamCardProps) {
  const { finding } = row.card
  const thread = useQuery('findings.thread', { id: finding.id }, ['opportunities'])
  const comments = thread.data ?? []
  const reply = useOpenReply()
  const tools = useReadingTools(finding.id)
  const { panel, setPanel, translation } = tools
  const reading = useReadNow(finding.id)
  const read = isRead(finding)

  // A post the owner has had on show for three seconds is a post the owner has read; one the owner marked unread by hand is left as the owner said.
  const card = useRef<HTMLElement>(null)
  useReadAfterShow(card, row.unseen && !heldUnread.has(finding.id), () => onSeen(finding.id))

  const menu = (
    <CardMenu
      state={{ unread: row.unseen, aiRead: read, checking: reading.busy, readOpen: panel === 'read' }}
      onToggleRead={() => onMarkRead(finding.id, row.unseen)}
      onCheck={reading.check}
      onReadPost={() => setPanel(panel === 'read' ? null : 'read')}
    />
  )
  return (
    <article className="stream-card" ref={card} data-testid="stream-card" data-unseen={String(row.unseen)} data-read={String(read)} data-own={row.own ? 'true' : 'false'}>
      <StreamCardHead row={row} onStar={onStar} menu={menu} />
      <h3 className="stream-title" data-testid="stream-title">
        {titleShown(finding, translation.translation, translation.shown) || 'Untitled post'}
      </h3>
      <TranslationLine translation={translation.translation} translated={translation.shown} onShowOriginal={translation.showOriginal} />
      <TagChips tags={row.card.tags} picked={tags} onTag={onTag} />
      <StreamText finding={finding} translation={translation} />
      <PostPictures findingId={finding.id} />
      {!read && <StreamUnread reading={reading} />}
      <StreamActions finding={finding} tools={tools} onReply={() => reply.open('post')} />
      <StreamPanels finding={finding} comments={comments} tools={tools} reading={reading} onWrite={reply.open} />
      {reply.place !== null && read && <ReplyComposer key={`${reply.place}|${reply.wish}`} finding={finding} place={reply.place} comments={comments} initialWish={reply.wish} onClose={reply.close} />}
      {read && <StreamReading row={row} comments={threadShown(comments, translation.translation, translation.shown)} place={reply.place} onReply={(position) => reply.open(position)} />}
    </article>
  )
}
