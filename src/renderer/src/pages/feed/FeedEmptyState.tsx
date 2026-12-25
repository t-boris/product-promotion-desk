import type { Channel, Id } from '../../../../shared/types'
import { postsHref } from '../../route'
import { Button, EmptyState } from '../../ui'
import { connectChannelHref } from '../attention-links'
import { nothingFoundWords } from './feed-filter'
import type { NotedEmpty } from './finding-rows'

function NoChannels({ productId }: { productId: Id }) {
  return (
    <EmptyState
      fill
      art="channel"
      title="No channels yet"
      action={
        <a className="btn btn-primary" href={connectChannelHref(productId)} data-testid="opportunities-connect-channel">
          Connect a channel
        </a>
      }
    >
      The Feed shows what happens in your channels: new posts that match your topics, comments, replies to you and mentions. This product has no channel yet.
    </EmptyState>
  )
}

function NothingRead({ productId }: { productId: Id }) {
  return (
    <EmptyState
      fill
      art="channel"
      title="Nothing to read here"
      action={
        <a className="btn" href={postsHref(productId)} data-testid="feed-open-posts">
          Open Posts
        </a>
      }
    >
      The app does not read any channel of this product: they are for your own posts, so there are no comments to check. Your posts are in Posts.
    </EmptyState>
  )
}

function NothingFound({ channels }: { channels: readonly Channel[] }) {
  return (
    <EmptyState fill art="inbox" title="Nothing found yet">
      {nothingFoundWords(channels)}
    </EmptyState>
  )
}

function NothingNoted() {
  return (
    <EmptyState fill art="inbox" title="Nothing noted yet">
      The AI looks at every post of your channels when it checks them. A post that is worth knowing about, or worth a reply, is listed here with what is said under it. Press Check now to look again.
    </EmptyState>
  )
}

function NoMatch({ noted, onShowAll }: { noted: boolean; onShowAll: () => void }) {
  return (
    <EmptyState
      fill
      art="inbox"
      title="Nothing matches"
      action={
        <Button onClick={onShowAll} data-testid="feed-clear-filters">
          Show all
        </Button>
      }
    >
      {noted ? 'Nothing was noted in the channel you chose.' : 'Nothing fits the source, the channel and the list you chose.'}
    </EmptyState>
  )
}

/** Why the list is empty, and what to do about it. `noted` says it is the list of the Noted posts. */
export function FeedEmptyState({ kind, productId, channels, noted, onShowAll }: { kind: NotedEmpty; productId: Id; channels: readonly Channel[]; noted: boolean; onShowAll: () => void }) {
  switch (kind) {
    case 'no_channels':
      return <NoChannels productId={productId} />
    case 'nothing_read':
      return <NothingRead productId={productId} />
    case 'nothing_found':
      return <NothingFound channels={channels} />
    case 'nothing_noted':
      return <NothingNoted />
    case 'no_match':
      return <NoMatch noted={noted} onShowAll={onShowAll} />
  }
}
