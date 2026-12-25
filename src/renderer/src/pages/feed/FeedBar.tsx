import { useMemo, type ReactNode } from 'react'
import { Button, SegmentedControl } from '../../ui'
import { OpenChannelBrowser } from '../channels/OpenChannelBrowser'
import { FEED_SOURCES, channelOptionLabel, sourceCounts, type FeedSourceFilter, type FeedState } from './feed-filter'
import { FEED_TABS, judgedLine, notedCount, unseenNoticeCount, type FeedTab, type JudgedLine } from './finding-rows'
import { STREAM_SORTS, visibleFilters, type StreamFilter, type StreamSort } from './stream-filter'
import type { FeedLists } from './useFeedLists'
import type { NotedStream } from './useNotedStream'

/** "Noted 12", with how many of them are unread. */
function NotedLabel({ label, noted, unseen }: { label: string; noted: number; unseen: number }) {
  return (
    <>
      {label} {noted}
      {unseen > 0 && (
        <span className="count neutral" title={`${unseen} unread`} data-testid="feed-noted-unseen">
          <span aria-hidden="true">{unseen}</span>
          <span className="sr-only">{`${unseen} unread`}</span>
        </span>
      )}
    </>
  )
}

function FeedTabs({ lists }: { lists: FeedLists }) {
  const { findings, channelId, states } = lists
  const tabLabel = (id: FeedTab, label: string): ReactNode => {
    if (id !== 'noted') return `${label} ${states[id]}`
    return <NotedLabel label={label} noted={notedCount(findings.counts, findings.notices, channelId)} unseen={unseenNoticeCount(findings.counts, findings.notices, channelId)} />
  }
  return (
    <SegmentedControl<FeedTab>
      label="State"
      name="feed-state"
      testIdPrefix="feed-state-"
      value={lists.tab}
      onChange={lists.setTab}
      options={FEED_TABS.map((t) => ({ value: t.id, label: tabLabel(t.id, t.label) }))}
    />
  )
}

/** How many posts were judged not relevant, and the way to look at them. */
function JudgedCount({ judged, onShow }: { judged: JudgedLine; onShow: () => void }) {
  return (
    <span className="feed-judged" data-testid="feed-judged">
      <span data-testid="feed-judged-count">{judged.text}</span>
      {judged.waiting !== null && (
        <>
          <span aria-hidden="true">·</span>
          <span title="The AI judges posts when its engine is ready (Settings); a post waits until then" data-testid="feed-judged-waiting">
            {judged.waiting}
          </span>
        </>
      )}
      {judged.canShow && (
        <>
          <span aria-hidden="true">·</span>
          <Button variant="quiet" className="accent" onClick={onShow} aria-label="Show the posts judged not relevant" data-testid="feed-judged-show">
            Show
          </Button>
        </>
      )}
    </span>
  )
}

/** The source chips of an opportunity list, each with how many items of that list it has. */
function SourceFilter({ lists, state }: { lists: FeedLists; state: FeedState }) {
  const { rows, channelId } = lists
  const sources = useMemo(() => sourceCounts(rows, { state, channelId }), [rows, state, channelId])
  return (
    <SegmentedControl<FeedSourceFilter>
      label="Source"
      name="feed-source"
      testIdPrefix="feed-source-"
      value={lists.source}
      onChange={lists.setSource}
      options={FEED_SOURCES.map((s) => ({ value: s.id, label: `${s.label} ${sources[s.id]}` }))}
    />
  )
}

/** What to show of the Noted posts, a search in them, and their order. */
function StreamControls({ stream }: { stream: NotedStream }) {
  return (
    <>
      <SegmentedControl<StreamFilter>
        label="Show"
        name="feed-filter"
        testIdPrefix="feed-filter-"
        value={stream.filter}
        onChange={stream.setFilter}
        options={visibleFilters(stream.counts, stream.filter).map((f) => ({ value: f.id, label: `${f.label} ${stream.counts[f.id]}` }))}
      />
      <input
        className="input feed-search"
        type="search"
        value={stream.search}
        placeholder="Search posts and tags"
        aria-label="Search posts and tags"
        onChange={(e) => stream.setSearch(e.target.value)}
        data-testid="feed-search"
      />
      <select className="input feed-sort" aria-label="Sort by" value={stream.sort} onChange={(e) => stream.setSort(e.target.value as StreamSort)} data-testid="feed-sort">
        {STREAM_SORTS.map((s) => (
          <option key={s.id} value={s.id}>
            {`Sort: ${s.label}`}
          </option>
        ))}
      </select>
    </>
  )
}

function ChannelFilter({ lists }: { lists: FeedLists }) {
  return (
    <select className="input feed-channel" aria-label="Channel" value={lists.channelId ?? ''} onChange={(e) => lists.setChosenChannel(e.target.value)} data-testid="channel-filter">
      <option value="">All channels</option>
      {lists.channels.map((c) => (
        <option key={c.id} value={c.id}>
          {channelOptionLabel(c)}
        </option>
      ))}
    </select>
  )
}

/** The choice of the list, and what narrows it. `sticky` keeps the bar at the top while the page scrolls. */
export function FeedBar({ lists, stream, sticky }: { lists: FeedLists; stream: NotedStream; sticky: boolean }) {
  const judged = judgedLine(lists.findings.counts)
  return (
    <div className={`feed-bar${sticky ? ' sticky' : ''}`} data-testid="feed-bar">
      <div className="feed-lists" data-testid="feed-lists">
        <FeedTabs lists={lists} />
        {judged && <JudgedCount judged={judged} onShow={() => lists.setAuditing(true)} />}
      </div>
      <div className="feed-controls" data-testid="feed-controls">
        {lists.list === null ? <StreamControls stream={stream} /> : <SourceFilter lists={lists} state={lists.list} />}
        <ChannelFilter lists={lists} />
        {/* The chosen channel's page in the browser of its account, to look around signed in as it (DEC-028). It sits in this row, which wraps: a sentence of it takes a line. */}
        {lists.channelId !== null && <OpenChannelBrowser channelId={lists.channelId} testId="opportunities-browse" />}
      </div>
    </div>
  )
}
