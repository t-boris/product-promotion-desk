import type { Id } from '../../../../shared/types'
import { EmptyState, Hint, Loading } from '../../ui'
import { emptyKind } from './feed-filter'
import { FeedBar } from './FeedBar'
import { FeedEmptyState } from './FeedEmptyState'
import { FeedSplit } from './FeedSplit'
import { notedEmptyKind, type NotedEmpty } from './finding-rows'
import { NotedFeed, TagFilter } from './NotedFeed'
import { ReadingNotes } from './ReadingNotes'
import { isFirstLoad, type FeedLists } from './useFeedLists'
import type { FeedPane } from './useFeedPane'
import type { NotedStream } from './useNotedStream'
import { productWatching } from './watching-line'

interface FeedParts {
  productId: Id
  lists: FeedLists
  stream: NotedStream
  pane: FeedPane
}

/** How the channels are watched: how often, when last, when next, or why not (DEC-040). It stays under the header whatever list is open. */
function WatchingHint({ lists: { channelsQuery, channels, watching } }: { lists: FeedLists }) {
  const summary = watching !== null && channelsQuery.data !== undefined ? productWatching(channels, watching) : null
  if (!summary) return null
  return (
    <Hint data-testid="feed-watching" data-watching={summary.watching}>
      {summary.text}
    </Hint>
  )
}

/** What narrows the lists, and what is said about reading the channels. */
function FeedFilters({ lists, stream }: { lists: FeedLists; stream: NotedStream }) {
  const { channelsQuery, channels, channelId, list, source, watching } = lists
  const noted = list === null
  return (
    <>
      {channelsQuery.data !== undefined && channels.length > 0 && <FeedBar lists={lists} stream={stream} sticky={noted} />}

      {channelsQuery.data !== undefined && <ReadingNotes channels={channels} source={noted ? 'new_post' : source} channelId={channelId} watching={watching} />}

      {noted && stream.pickedTags.length > 0 && <TagFilter stream={stream} />}
    </>
  )
}

/** Why the list on the screen is empty; null when it is not, or when it is the posts judged not relevant (they have words of their own). */
function emptyOf({ lists, stream, pane }: FeedParts): NotedEmpty | null {
  if (lists.auditing) return null
  if (lists.list === null) return notedEmptyKind(lists.channels, lists.findings.notices, stream.rows)
  return emptyKind(lists.channels, lists.rows, pane.visible)
}

/** The list on the screen, once it has loaded, or why it is empty. */
function FeedContent(parts: FeedParts) {
  const { productId, lists, stream, pane } = parts
  const noted = lists.list === null
  const empty = emptyOf(parts)
  const showAll = (): void => {
    lists.setChosenChannel('')
    stream.setFocus(null)
    if (noted) stream.showAll()
    else lists.widen()
  }
  if (empty !== null) return <FeedEmptyState kind={empty} productId={productId} channels={lists.channels} noted={noted} onShowAll={showAll} />
  if (noted && !lists.auditing) return stream.rows.length > 0 ? <NotedFeed productId={productId} channelId={lists.channelId} stream={stream} findings={lists.findings} /> : null
  if (pane.listed.length > 0) return <FeedSplit pane={pane} auditing={lists.auditing} />
  if (!lists.auditing) return null
  return (
    <EmptyState fill art="inbox" title="Nothing judged not relevant">
      Posts the AI judges not relevant to your goals are counted and listed here. There are none now.
    </EmptyState>
  )
}

/** Everything under the header of the Feed: how the channels are watched, the filters, and the list the owner chose. */
export function FeedBody(parts: FeedParts) {
  const { lists, stream } = parts
  const loading = isFirstLoad(lists)
  return (
    <>
      <WatchingHint lists={lists} />

      {lists.auditing ? (
        <Hint data-testid="feed-judged-note">Posts the AI judged not relevant to your goals, with its reason, so you can check its judgement. Nothing here is sent.</Hint>
      ) : (
        <FeedFilters lists={lists} stream={stream} />
      )}
      {(lists.feed.capped || lists.findings.capped) && <Hint data-testid="feed-capped">Only the newest 300 items of each list are shown.</Hint>}

      {loading && <Loading what="Loading" />}

      {!loading && lists.channelsQuery.data !== undefined && <FeedContent {...parts} />}
    </>
  )
}
