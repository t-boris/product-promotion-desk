import { Fragment, useState } from 'react'
import type { Channel, Id, Product } from '../../../shared/types'
import { call, useAction } from '../hooks'
import { useCurrentProduct } from '../product-context'
import { Button, ErrorNote, OpenFormsScope, Page } from '../ui'
import { ChannelAction } from './feed/ChannelAction'
import { readableChannels, watchedChannels } from './feed/feed-filter'
import { FeedBody } from './feed/FeedBody'
import { useFeedLists } from './feed/useFeedLists'
import { useFeedKeys, useFeedPane } from './feed/useFeedPane'
import { useNotedStream } from './feed/useNotedStream'
import { NoProduct } from './ProductScreen'
import { OlderDiscussions } from './review/OlderDiscussions'
import './review/review.css'
import './feed/feed.css'

export function FeedPage() {
  const { current, loading, error } = useCurrentProduct()
  return (
    // One scope for the page: a form opened on an item owns the screen's filled button while it is open.
    <OpenFormsScope>
      {current ? (
        <Fragment key={current.id}>
          <FeedScreen product={current} />
        </Fragment>
      ) : (
        <Page title="Feed" subtitle="What happens in your channels, and what the AI proposes">
          <NoProduct loading={loading} error={error} />
        </Page>
      )}
    </OpenFormsScope>
  )
}

/**
 * What happens in the current product's channels (DEC-037 phase E, DEC-039, DEC-040): new posts, comments, replies to the account and
 * mentions, each with what the AI proposes, and what the AI noticed in the posts it judged. A line under the header says how the channels
 * are watched (how often, when last, when next, or why not). The segments choose the list (To decide, Noted, Sent, Skipped); beside them
 * the number of posts judged not relevant opens them, read-only, to check the AI. Chips choose the source (of the opportunity lists), a
 * pop-up the channel; the items are listed under the day they were found, with the selected one in full beside the list and its buttons
 * pinned under it, as in the Inbox. An item that needs a decision is the same object in the Inbox. A notice (Noted) is not an item to
 * decide: it has nothing to approve or send, and selecting it marks it seen. "Check now" and the older discussions of a channel stay in
 * the header; the screen's one filled button is the selected item's main action.
 */
function FeedScreen({ product }: { product: Product }) {
  const lists = useFeedLists(product.id)
  const stream = useNotedStream(lists)
  const pane = useFeedPane(lists)
  const [olderFor, setOlderFor] = useState<Id | null>(null)
  const { channelsQuery, channels, channelId, feed, findings, auditing } = lists
  const olderChannel = olderFor !== null ? readableChannels(channels, null).find((c) => c.id === olderFor) : undefined
  useFeedKeys(olderChannel === undefined, pane)

  // The result of a check is the line under the header: it says when the channel was last looked at and when it is next.
  const [checkNow, checking] = useAction(async (id: Id) => call('channels.checkNow', { channelId: id }))
  const backToFeed = (): void => {
    setOlderFor(null)
    lists.setAuditing(false)
  }

  // The Noted posts are one feed that scrolls with the whole page (the filters stay at the top); every other list is panes that scroll each on its own.
  const inPanes = olderChannel !== undefined || auditing || lists.list !== null
  return (
    <Page
      title="Feed"
      subtitle={`${product.name} · What happens in your channels, and what the AI proposes`}
      fill={inPanes}
      actions={
        olderChannel || auditing ? (
          <Button onClick={backToFeed} data-testid="feed-back">
            Back to the Feed
          </Button>
        ) : (
          <ChannelActions channels={channels} channelId={channelId} checking={checking.busy} onCheck={(id) => void checkNow(id)} onOlder={setOlderFor} />
        )
      }
    >
      <ErrorNote error={channelsQuery.error ?? feed.error ?? findings.error ?? checking.error} />

      {olderChannel ? (
        <div className="feed-scroll">
          <OlderDiscussions channel={olderChannel} defaultOpen />
        </div>
      ) : (
        <FeedBody productId={product.id} lists={lists} stream={stream} pane={pane} />
      )}
    </Page>
  )
}

/** A check is for every channel the app looks at, in the browser too (DEC-042); the older discussions are read through a connector only. */
function ChannelActions({ channels, channelId, checking, onCheck, onOlder }: { channels: readonly Channel[]; channelId: Id | null; checking: boolean; onCheck: (id: Id) => void; onOlder: (id: Id) => void }) {
  return (
    <>
      <ChannelAction label={checking ? 'Checking…' : 'Check now'} channels={watchedChannels(channels, channelId)} onPick={onCheck} disabled={checking} testId="check-now" />
      <ChannelAction label="Older discussions" variant="quiet" channels={readableChannels(channels, channelId)} onPick={onOlder} testId="feed-older" />
    </>
  )
}
