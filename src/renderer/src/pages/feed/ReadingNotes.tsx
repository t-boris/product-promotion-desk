import { channelDisplayName } from '../../../../shared/channel-name'
import type { Channel, Id } from '../../../../shared/types'
import { Icon } from '../../icons'
import { Hint, More } from '../../ui'
import { channelHref } from '../../route'
import { BROWSER_WATCH_NOTE, OWN_POSTS_NO_CHECK } from '../channels/own-posts'
import { browserWatchedChannels, readingProblems, unreadChannels, watchedChannels, type FeedSourceFilter } from './feed-filter'
import { watchingLine, type WatchingContext } from './watching-line'
import './feed.css'

/** Problems shown before "and n more": the rest are on the Channels screen, where they are fixed. */
const SHOWN = 3

/**
 * Why a source may be empty although the channel is there, said on the Feed where the owner is looking: an ability the source depends on is
 * unavailable or needs the owner (the reason is the channel's own words, from its capability), or the app does not read the channel at
 * all (DEC-034). Where it is fixed is one link away. With several channels the app looks at (through a connector or, where it has none, in the
 * browser: DEC-042), each one's own watching line (how often, when last, when next, or why not: DEC-040) is one click away under "Each channel";
 * the header line of the Feed is the product's one line. A channel the AI watches in the browser is told apart by one quiet sentence.
 * Nothing is shown while every channel in view reads well and there is only one.
 */
export function ReadingNotes({ channels, source, channelId, watching }: { channels: readonly Channel[]; source: FeedSourceFilter; channelId: Id | null; watching: WatchingContext | null }) {
  const problems = readingProblems(channels, { source, channelId })
  const unread = unreadChannels(channels, channelId)
  // The channel's own line is for a product that has several channels to tell apart; with one the header line says it.
  const own = watching !== null && watchedChannels(channels, null).length > 1 ? watchedChannels(channels, channelId) : []
  const inBrowser = browserWatchedChannels(channels, channelId)
  // One channel with a problem is fixed on its own page (Status shows the abilities); several are fixed from the list.
  const problemChannels = new Set(problems.map((problem) => problem.channelId))
  const fixHref = problemChannels.size === 1 ? channelHref([...problemChannels][0]) : '#/channels'
  if (problems.length === 0 && unread.length === 0 && own.length === 0 && inBrowser.length === 0) return null
  return (
    <div className="feed-notes" data-testid="feed-notes">
      {problems.length > 0 && (
        <div className="note warn" data-testid="feed-reading-problems">
          <div>
            <strong>Not everything is being read</strong>
          </div>
          {problems.slice(0, SHOWN).map((problem) => (
            <div key={`${problem.channelId}-${problem.key}`} data-testid={`feed-problem-${problem.key}`}>
              <strong>{problem.target}</strong> · {problem.ability}: {problem.status.toLowerCase()}. {problem.detail}
            </div>
          ))}
          {problems.length > SHOWN && <div className="muted small">and {problems.length - SHOWN} more.</div>}
          <div>
            Fix it on the{' '}
            <a href={fixHref} data-testid="feed-open-channels">
              {problemChannels.size === 1 ? 'channel’s page' : 'Channels screen'}
            </a>
            .
          </div>
        </div>
      )}
      {((own.length > 0 && watching !== null) || inBrowser.length > 0) && (
        <div className="feed-notes-row">
          {own.length > 0 && watching !== null && (
            <More label="Each channel">
              <ul className="feed-watching-list" data-testid="feed-watching-channels">
                {own.map((channel) => (
                  <li key={channel.id} data-testid={`feed-watching-${channel.id}`}>
                    <strong>{channelDisplayName(channel)}</strong> · {watchingLine(channel, watching).text}
                  </li>
                ))}
              </ul>
            </More>
          )}
          {/* How the AI watches a channel in the browser: one sentence, behind a small button so it does not take a line of the screen. */}
          {inBrowser.length > 0 && (
            <details className="feed-help" data-testid="feed-browser-watch-help">
              <summary aria-label="How the AI watches these channels" title="How the AI watches these channels">
                <Icon name="info" />
              </summary>
              <Hint data-testid="feed-browser-watch">{BROWSER_WATCH_NOTE}</Hint>
            </details>
          )}
        </div>
      )}
      {unread.length > 0 &&
        (channelId !== null ? (
          <Hint data-testid="own-posts-no-check">{OWN_POSTS_NO_CHECK}</Hint>
        ) : (
          <Hint data-testid="feed-unread">Not read by the app: {unread.map((channel) => channelDisplayName(channel)).join(', ')}. They are for your own posts, which are in Posts.</Hint>
        ))}
    </div>
  )
}
