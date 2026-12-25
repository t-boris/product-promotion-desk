import type { IsoTime, Product } from '../../../../shared/types'
import { Button, EmptyState, Hint } from '../../ui'
import { connectChannelHref } from '../attention-links'
import { ShowMore } from '../ShowMore'
import { Campaigns } from './Campaigns'
import { DatesAhead } from './DatesAhead'
import { LaunchVenues } from './LaunchVenues'
import { LowTimeWeek } from './LowTimeWeek'
import { PostDetail } from './PostDetail'
import { offsetOn, plannedTimeOn } from './posts-calendar'
import type { PostRow } from './posts-filter'
import { PostsCalendar } from './PostsCalendar'
import { PostsList } from './PostsList'
import type { PostsCalendarState } from './usePostsCalendar'
import type { PostsListState } from './usePostsList'

export function NoChannels({ productId }: { productId: string }) {
  return (
    <EmptyState
      fill
      art="channel"
      title="No channels yet"
      action={
        <a className="btn btn-primary" href={connectChannelHref(productId)} data-testid="publications-connect-channel">
          Connect a channel
        </a>
      }
    >
      This product has no channels yet. Connect one on the Channels screen; posts are written for a specific channel.
    </EmptyState>
  )
}

export function NoPosts({ canWrite, onWrite }: { canWrite: boolean; onWrite: () => void }) {
  return (
    <EmptyState
      fill
      art="draft"
      title="No posts yet"
      action={
        <Button variant="primary" onClick={onWrite} disabled={!canWrite} data-testid="write-publication-empty">
          Write one myself
        </Button>
      }
    >
      Ask the AI for a suggestion or write one yourself. The AI proposes a topic and a draft from your approved product knowledge and the channel's rules. Every post needs your own approval; the automatic rules never publish posts.
    </EmptyState>
  )
}

/** The posts the filters leave, with the selected one in full beside them. */
export function ListView({ list }: { list: PostsListState }) {
  const { visible, listed, paged, selected, main } = list
  if (visible.length === 0) {
    return (
      <EmptyState
        fill
        art="draft"
        title="No post matches"
        action={
          <Button onClick={list.clearFilters} data-testid="posts-clear-filters">
            Show all posts
          </Button>
        }
      >
        Nothing fits the state, the channel and the search you chose.
      </EmptyState>
    )
  }
  return (
    <div className="posts-split">
      <PostsList rows={listed} selectedId={list.selectedId} onSelect={list.choose} footer={<ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="posts-show-more" />} />
      <div className="posts-detail-pane">
        {selected && (
          <PostDetail
            key={selected.id}
            card={selected.kind !== 'group' ? selected.cards[0] : null}
            group={list.selectedGroup}
            primaryAction={main.isOwner(selected.id)}
            onMainAction={main.offer}
          />
        )}
      </div>
    </div>
  )
}

/** The month of planned and sent posts, and under it what is worth a post: the owner's week, the campaigns, the dates ahead and the places to launch. */
export function CalendarView({ product, rows, list, calendar, onWrite }: { product: Product; /** Every post, also those the filters hide. */ rows: PostRow[]; list: PostsListState; calendar: PostsCalendarState; onWrite: (plannedAt: IsoTime) => void }) {
  const { mixUnread } = calendar
  const showPrepared = (id: string): void => {
    list.setView('list')
    list.choose(rows.find((row) => row.id === id || row.cards.some((card) => card.opportunity.id === id))?.id ?? id)
  }
  return (
    <div className="posts-scroll">
      {mixUnread > 0 && (
        <Hint data-testid="calendar-mix-unread">
          The content mix of {mixUnread === 1 ? 'one channel' : `${mixUnread} channels`} could not be read, so the faint lines for its days are missing.
        </Hint>
      )}
      <PostsCalendar
        rows={list.visible}
        month={calendar.month}
        onMonth={calendar.setMonth}
        today={calendar.today}
        offsetMinutes={calendar.offset}
        rhythm={calendar.rhythm}
        dates={calendar.dateNames}
        day={calendar.day}
        onDay={calendar.setDay}
        onOpen={list.show}
        onWrite={(date) => onWrite(plannedTimeOn(date, offsetOn(date)))}
      />
      <LowTimeWeek productId={product.id} />
      <Campaigns productId={product.id} />
      {calendar.seasonal && <DatesAhead product={product} view={calendar.seasonal} onPrepared={showPrepared} />}
      <LaunchVenues productId={product.id} />
    </div>
  )
}
