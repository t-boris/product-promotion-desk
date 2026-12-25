import type { Id } from '../../../../shared/types'
import { Button } from '../../ui'
import { ShowMore } from '../ShowMore'
import { focusLine } from './analysis-card'
import { FeedAnalysisCard, type FeedFocus } from './FeedAnalysisCard'
import { FindingStream } from './FindingStream'
import { tagFilterLine } from './tags-card'
import type { Findings } from './useFindings'
import type { NotedStream } from './useNotedStream'

/** The tags the posts are narrowed to, each a way to take it off. */
export function TagFilter({ stream }: { stream: NotedStream }) {
  return (
    <div className="feed-focus feed-tag-filter" data-testid="feed-tag-filter">
      <ul className="tag-chips" aria-label="Tags the posts are narrowed to">
        {stream.pickedTags.map((name) => (
          <li key={name}>
            <button type="button" className="tag-chip on removable" onClick={() => stream.pickTag(name)} aria-label={`Take the tag ${name} off`} data-testid="feed-tag-picked" data-tag={name}>
              {name} <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
      <span className="muted small">{tagFilterLine(stream.pickedTags, stream.rows.length)}</span>
      <Button variant="secondary" onClick={stream.clearTags} data-testid="feed-tag-clear">
        Clear tags
      </Button>
    </div>
  )
}

/** The theme of the analysis the posts are narrowed to. */
function FocusLine({ focus, posts, onClear }: { focus: FeedFocus; posts: number; onClear: () => void }) {
  return (
    <div className="feed-focus" data-testid="feed-focus">
      <span className="muted small">{focusLine(focus.label, posts, focus.ids.size)}</span>
      <Button variant="secondary" onClick={onClear} data-testid="feed-focus-clear">
        Show all posts
      </Button>
    </div>
  )
}

function StreamHead({ stream, onMarkRead }: { stream: NotedStream; onMarkRead: Findings['markSeen'] }) {
  const { unread } = stream
  return (
    <div className="feed-stream-head">
      <h3 className="feed-stream-title" data-testid="feed-stream-title">
        Posts <span className="muted">{stream.rows.length}</span>
      </h3>
      <Button
        variant="quiet"
        onClick={() => void onMarkRead(unread)}
        disabled={unread.length === 0}
        title="Marks every post the filters show as read"
        data-testid="feed-mark-all-read"
      >
        {unread.length === 0 ? 'Mark all as read' : `Mark all as read (${unread.length})`}
      </Button>
    </div>
  )
}

/** The whole analysis, above the posts. */
function FullAnalysis({ productId, channelId, stream }: { productId: Id; channelId: Id | null; stream: NotedStream }) {
  const close = (): void => stream.setAnalysisOpen(false)
  // Showing the posts of a theme closes the full analysis: the posts are below it, and a press that seemed to do nothing would be worse.
  const showPosts = (next: FeedFocus | null): void => {
    stream.setFocus(next)
    if (next !== null) close()
  }
  return (
    <div className="feed-full-analysis" data-testid="feed-full-analysis">
      <Button variant="quiet" className="feed-full-close" onClick={close} data-testid="feed-analysis-close-full">
        Close full analysis
      </Button>
      <FeedAnalysisCard productId={productId} channelId={channelId} onFocus={showPosts} pickedTags={stream.pickedTags} onTag={stream.pickTag} />
    </div>
  )
}

/** The Noted posts as one feed that scrolls with the page, with the analysis of them in the right rail, or above them while the whole of it is open. */
export function NotedFeed({ productId, channelId, stream, findings }: { productId: Id; channelId: Id | null; stream: NotedStream; findings: Findings }) {
  const { paged, focus, setFocus, analysisOpen, pickedTags, pickTag } = stream
  return (
    <div className="feed-columns" data-analysis={analysisOpen ? 'open' : 'closed'} data-testid="feed-noted-scroll">
      {analysisOpen && <FullAnalysis productId={productId} channelId={channelId} stream={stream} />}
      <div className="feed-main">
        {focus !== null && <FocusLine focus={focus} posts={stream.rows.length} onClear={() => setFocus(null)} />}
        <StreamHead stream={stream} onMarkRead={findings.markSeen} />
        <FindingStream
          rows={paged.visible}
          markSeen={findings.markSeen}
          markUnseen={findings.markUnseen}
          setStarred={findings.setStarred}
          tags={pickedTags}
          onTag={pickTag}
          footer={<ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="feed-show-more" />}
        />
      </div>
      {!analysisOpen && (
        <aside className="feed-rail" data-testid="feed-rail">
          <FeedAnalysisCard productId={productId} channelId={channelId} onFocus={setFocus} pickedTags={pickedTags} onTag={pickTag} compact onOpenFull={() => stream.setAnalysisOpen(true)} />
        </aside>
      )}
    </div>
  )
}
