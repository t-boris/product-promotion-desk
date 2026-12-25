import type { ReactNode } from 'react'
import { platformLabel } from '../../../../shared/post-format'
import type { Channel, Id, OverviewChannel } from '../../../../shared/types'
import { Sparkline } from '../../charts/Sparkline'
import { channelHref } from '../../route'
import { formatNumber } from '../../charts/geometry'
import { Icon } from '../../icons'
import { Button } from '../../ui'
import { CHANNEL_STATUS_LABEL, CHANNEL_STATUS_TONE } from '../channels/model'
import { useWatchingContext } from '../feed/useWatching'
import { watchingLine, type WatchingLine } from '../feed/watching-line'
import { shortTime } from '../posts/short-time'
import type { TileLine } from './overview-data'
import { hiddenNames } from './overview-tiles'

const NO_DETAILS: readonly Channel[] = []
const NO_CHANNELS: readonly OverviewChannel[] = []

export const HIDE_TITLE = 'Hide from the Overview. The channel keeps working.'

/** What the owner can do to a tile; a tile without them (the list of channels elsewhere) has no buttons. */
export interface TileActions {
  onStar: (channelId: Id, starred: boolean) => void
  onHide: (channelId: Id, hidden: boolean) => void
  busy?: boolean
}

/** The small line of the channel's main metric with its newest number, or that there is no history of one yet. */
function TileMetric({ line }: { line: TileLine | null }) {
  return (
    <span className="ov-tile-metric">
      {line ? (
        <>
          {line.drawn && <Sparkline values={line.values} label={line.label} />}
          <span className="ov-tile-latest">
            {line.latest !== null ? formatNumber(line.latest) : '–'} <span className="muted">{line.label}</span>
          </span>
        </>
      ) : (
        <span className="muted">No metric history yet</span>
      )}
    </span>
  )
}

/** The words of a tile: one link to the channel's page. */
function TileLink({ channel, line, watching, days }: { channel: OverviewChannel; line: TileLine | null; watching: WatchingLine | null; days: number }) {
  return (
    <a className="ov-tile" href={channelHref(channel.channelId)} data-testid={`overview-channel-${channel.channelId}`}>
      <span className="ov-tile-top">
        <span className="ov-tile-target">{channel.target}</span>
        <span className="ov-tile-platform">{platformLabel(channel.platform)}</span>
      </span>
      <span className="dot-line">
        <span className={`dot ${CHANNEL_STATUS_TONE[channel.status]}`} aria-hidden="true" />
        {CHANNEL_STATUS_LABEL[channel.status]}
      </span>
      <span className="ov-tile-counts">
        {channel.waiting} waiting · {channel.sent} sent in {days} days
      </span>
      <TileMetric line={line} />
      <span className="ov-tile-when">{channel.lastSuccessAt ? `Last read ${shortTime(channel.lastSuccessAt)}` : 'Not read yet'}</span>
      {watching && (
        <span className="ov-tile-when" data-testid={`overview-watching-${channel.channelId}`} data-watching={watching.watching}>
          {watching.text}
        </span>
      )}
    </a>
  )
}

/** The star and "hide", in the corner of a tile that is shown. */
function TileTools({ channel, actions }: { channel: OverviewChannel; actions: TileActions }) {
  return (
    <span className="ov-tile-tools">
      <button
        type="button"
        className={`icon-btn ov-tile-star${channel.starred ? ' on' : ''}`}
        aria-label="Favorite"
        aria-pressed={channel.starred}
        title={channel.starred ? 'Remove from favorites' : 'Add to favorites: favorites come first'}
        disabled={actions.busy}
        onClick={() => actions.onStar(channel.channelId, !channel.starred)}
        data-testid={`overview-star-${channel.channelId}`}
      >
        <Icon name={channel.starred ? 'starFilled' : 'star'} />
      </button>
      <button
        type="button"
        className="icon-btn ov-tile-hide"
        aria-label="Hide from the Overview"
        aria-pressed={false}
        title={HIDE_TITLE}
        disabled={actions.busy}
        onClick={() => actions.onHide(channel.channelId, true)}
        data-testid={`overview-hide-${channel.channelId}`}
      >
        <Icon name="eyeOff" />
      </button>
    </span>
  )
}

/** Under a hidden channel's dimmed tile: the button that shows it again. */
function ShowAgain({ channel, actions }: { channel: OverviewChannel; actions: TileActions }) {
  return (
    <span className="ov-tile-foot">
      <Button aria-pressed={true} disabled={actions.busy} onClick={() => actions.onHide(channel.channelId, false)} data-testid={`overview-unhide-${channel.channelId}`}>
        Show in the Overview
      </Button>
    </span>
  )
}

function tileClass(channel: OverviewChannel, dimmed: boolean, withTools: boolean): string {
  return `ov-tile-box${channel.starred ? ' starred' : ''}${dimmed ? ' dimmed' : ''}${withTools ? ' with-tools' : ''}`
}

/** One channel's tile. `dimmed` is a channel the owner hid: it is drawn paler, with the button that shows it again in place of the tools. */
function ChannelTile({ channel, line, watching, days, actions, dimmed }: { channel: OverviewChannel; line: TileLine | null; watching: WatchingLine | null; days: number; actions: TileActions | undefined; dimmed: boolean }) {
  return (
    <li className={tileClass(channel, dimmed, actions !== undefined && !dimmed)} data-testid={`overview-tile-${channel.channelId}`}>
      <TileLink channel={channel} line={line} watching={watching} days={days} />
      {actions && !dimmed && <TileTools channel={channel} actions={actions} />}
      {actions && dimmed && <ShowAgain channel={channel} actions={actions} />}
    </li>
  )
}

/** The quiet line that names the hidden channels, and their tiles (the children) when it is open. */
function HiddenChannels({ hidden, open, onOpen, children }: { hidden: readonly OverviewChannel[]; open: boolean; onOpen: ((open: boolean) => void) | undefined; children: ReactNode }) {
  return (
    <div className="ov-hidden" data-testid="overview-hidden">
      <p className="ov-hidden-line">
        <span className="muted">
          <span>Hidden:</span> {hidden.length} ({hiddenNames(hidden)})
        </span>
        <Button variant="quiet" aria-expanded={open} onClick={() => onOpen?.(!open)} data-testid="overview-hidden-toggle">
          {open ? 'Hide again' : 'Show'}
        </Button>
      </p>
      {open && (
        <ul className="ov-tiles" data-testid="overview-hidden-tiles">
          {children}
        </ul>
      )}
    </div>
  )
}

/**
 * One tile for each channel of the product: where it is, how it stands, what waits and what went out in the period, a small line of its
 * main metric where the platform gives one, and how it is watched (how often, when last, when next, or why not: DEC-040). The words of a
 * tile are a link to the channel's page; the star and "hide" are buttons beside that link in the tile's corner, never inside it, so
 * pressing one does not open the channel. The watching line is made of the channel's own settings and times, which the Overview's
 * numbers do not carry: `details` are the product's channels as the Channels list gives them; a tile without its channel there has no
 * such line.
 *
 * `channels` are the tiles drawn, already filtered and in order. `hidden` are the channels the owner hid from the Overview: one quiet
 * line names them, and "Show" (`hiddenOpen`) draws them dimmed, each with the button that shows it again.
 */
export function ChannelTiles({
  channels,
  lines,
  days,
  details = NO_DETAILS,
  actions,
  hidden = NO_CHANNELS,
  hiddenOpen = false,
  onHiddenOpen,
  empty
}: {
  channels: readonly OverviewChannel[]
  lines: ReadonlyMap<string, TileLine | null>
  days: number
  details?: readonly Channel[]
  actions?: TileActions
  hidden?: readonly OverviewChannel[]
  hiddenOpen?: boolean
  onHiddenOpen?: (open: boolean) => void
  /** What to say when no tile is drawn. */
  empty?: string
}) {
  const context = useWatchingContext()
  const tile = (channel: OverviewChannel, dimmed: boolean) => {
    const detail = details.find((c) => c.id === channel.channelId)
    const watching = detail && context ? watchingLine(detail, context) : null
    return <ChannelTile key={channel.channelId} channel={channel} line={lines.get(channel.channelId) ?? null} watching={watching} days={days} actions={actions} dimmed={dimmed} />
  }
  return (
    <>
      {channels.length > 0 ? (
        <ul className="ov-tiles" data-testid="overview-channels">
          {channels.map((channel) => tile(channel, false))}
        </ul>
      ) : (
        empty && (
          <p className="muted" data-testid="overview-channels-none">
            {empty}
          </p>
        )
      )}
      {hidden.length > 0 && (
        <HiddenChannels hidden={hidden} open={hiddenOpen} onOpen={onHiddenOpen}>
          {hiddenOpen && hidden.map((channel) => tile(channel, true))}
        </HiddenChannels>
      )}
    </>
  )
}
