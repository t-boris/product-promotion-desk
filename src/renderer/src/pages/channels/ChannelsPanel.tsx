import { useMemo, useState } from 'react'
import type { Channel } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { useHash } from '../../use-hash'
import { channelHref, channelsNewHref, parseChannelHash, type ChannelRoute } from '../../route'
import { Button, EmptyState, ErrorNote, Loading } from '../../ui'
import { useTabAccent } from '../products/LaunchPath'
import { useOverviewData } from '../overview/useOverviewData'
import { AddChannel } from './AddChannel'
import { ChannelPage } from './ChannelPage'
import { ChannelsList } from './ChannelsList'
import { channelRows, filterRows } from './channels-list'
import { setupStage, type SetupStage } from './setup-stage'
import type { Blocked } from './suggestion-block'
import { aiOf, listsOf, readError, shownDetail, startPlatformOf, useChannelsData, useListArrows, type ChannelsData, type ShownDetail } from './useChannelsScreen'
import './channels.css'

/** What the page of a channel and the flow both need: what was read, the address and why the AI cannot be asked. */
interface ScreenFacts {
  data: ChannelsData
  route: ChannelRoute
  blocked: Blocked | null
}

/** The "Add a channel" flow. It starts where the link says, and starts again when the link says something else. */
function AddFlow({ productId, data, route, blocked, engineLabel, shownId }: ScreenFacts & { productId: string; engineLabel: string | undefined; shownId: string | null }) {
  const { accounts, channels, everyChannel, products, platforms } = listsOf(data)
  const product = products.find((p) => p.id === productId)
  if (!product) return null
  const startPlatform = startPlatformOf(route, accounts, platforms)
  return (
    <AddChannel
      key={`${startPlatform ?? ''}|${route.accountId ?? ''}|${route.address ?? ''}`}
      product={product}
      accounts={accounts}
      channels={channels}
      allChannels={everyChannel}
      platforms={platforms}
      productName={(id) => products.find((p) => p.id === id)?.name ?? 'another product'}
      startPlatform={startPlatform}
      startTarget={route.address}
      firstAccountId={route.accountId}
      blocked={blocked}
      engineLabel={engineLabel}
      onConnected={(channel) => (window.location.hash = channelHref(channel.id))}
      onCancel={channels.length > 0 ? () => (window.location.hash = shownId ? channelHref(shownId) : '#/channels') : undefined}
    />
  )
}

/** The page of the channel open beside the list. */
function OpenChannel({ channel, data, route, blocked }: ScreenFacts & { channel: Channel }) {
  const { accounts, channels, products, platforms } = listsOf(data)
  // The stage of the setup path names the next step of a channel (Assess, Activate); the path decides whether that step is the screen's filled button.
  const stage = setupStage({ hasAccount: accounts.length > 0, channelCount: channels.length, selected: channel })
  const filledStage: SetupStage | null = useTabAccent('channels').own ? stage : null
  return (
    <ChannelPage
      channel={channel}
      tab={route.tab}
      products={products}
      accounts={accounts}
      platforms={platforms}
      planBlockedReason={blocked?.text ?? null}
      stage={filledStage}
      listed
      onRemoved={() => (window.location.hash = '#/channels')}
    />
  )
}

/** What the pane says when it has neither a channel nor the flow to show. */
function NoChannelShown({ detail }: { detail: ShownDetail }) {
  if (detail.missing) {
    return (
      <EmptyState art="channel" title="This channel is not here" action={<Button onClick={() => (window.location.hash = '#/channels')}>Show the list</Button>}>
        It may have been removed. The channels of this product are on the list.
      </EmptyState>
    )
  }
  if (detail.adding || detail.selected) return null
  return (
    <EmptyState art="channel" title="No channel fits this search">
      Change the search or the platform, or add a channel.
    </EmptyState>
  )
}

/**
 * The channels of one product (DEC-009, DEC-037, and the Channels page of 0.46.0): a list with a search box and the platforms as chips on the left,
 * and beside it either the open channel's page or the "Add a channel" flow. Posts live in Posts and accounts in Accounts: this screen is only about
 * channels. With no channel yet the flow is all there is. The address `#/channels/<id>` opens a channel, `#/channels/new` the flow.
 */
export function ChannelsPanel({ productId }: { productId: string }) {
  const data = useChannelsData(productId)
  const { accounts, channels, platforms } = data
  const route = parseChannelHash(useHash())
  // How many posts wait in each channel: the Overview's numbers, the same ones the owner saw on the tiles before.
  const overview = useOverviewData(productId, 30)
  const [platformFilter, setPlatformFilter] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const waiting = useMemo(() => new Map((overview.view?.channels ?? []).map((c) => [c.channelId, c.waiting])), [overview.view])
  const rows = useMemo(() => channelRows(channels.data ?? [], waiting, platforms.data ?? []), [channels.data, waiting, platforms.data])
  const visible = filterRows(rows, platformFilter, search)

  const loaded = channels.data !== undefined && accounts.data !== undefined
  const detail = shownDetail(route, channels, loaded, rows, visible)
  const { adding, shownId, selected } = detail
  useListArrows(adding, visible, shownId)

  if (!loaded) {
    return (
      <div className="pane channels-panel" data-testid="channels-panel">
        <ErrorNote error={readError(data)} />
        <Loading what="Loading channels" />
      </div>
    )
  }

  const { blocked, engineLabel } = aiOf(productId, data)
  const facts: ScreenFacts = { data, route, blocked }
  const flow = <AddFlow {...facts} productId={productId} engineLabel={engineLabel} shownId={shownId} />

  return (
    <div className="pane channels-panel" data-testid="channels-panel">
      <ErrorNote error={readError(data) ?? overview.error} />
      {rows.length === 0 ? (
        <div className="channels-detail-pane channels-first">{flow}</div>
      ) : (
        <div className="channels-split">
          <ChannelsList rows={rows} shownId={shownId} platform={platformFilter} search={search} onSelect={(id) => (window.location.hash = channelHref(id, route.channelId === id ? route.tab : undefined))} onPlatform={setPlatformFilter} onSearch={setSearch} />
          <div className="channels-detail-pane">
            {adding && flow}
            {selected && <OpenChannel key={selected.id} channel={selected} {...facts} />}
            <NoChannelShown detail={detail} />
          </div>
        </div>
      )}
    </div>
  )
}

/** "Add a channel" in the page header: a bezel (the flow's own Connect button is the filled one), off while the flow is open. */
export function AddChannelButton({ productId }: { productId: string }) {
  const channels = useQuery('channels.list', { productId }, ['channels'])
  const route = parseChannelHash(useHash())
  const none = channels.data !== undefined && channels.data.length === 0
  return (
    <Button icon="plus" onClick={() => (window.location.hash = channelsNewHref())} disabled={route.adding || none} data-testid="channel-add">
      Add a channel
    </Button>
  )
}

