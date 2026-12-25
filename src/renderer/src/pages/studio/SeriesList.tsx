import { useEffect, useState } from 'react'
import type { StudioSeries } from '../../../../shared/studio-series'
import { Badge, Button, ErrorNote, formatTime } from '../../ui'
import { PostStandingLine } from './PostStandingLine'
import { SERIES_STATE_LABEL, SERIES_STATE_TONE, rhythmLabel, seriesTitle } from './series-view'

interface SeriesListProps {
  series: readonly StudioSeries[]
  /** A Stop is being carried out. */
  stopping?: boolean
  error?: string | null
  postHrefOf: (opportunityId: string) => string
  onStop: (seriesId: string) => void
  /** Writes one failed post again; without it no "Try again" is offered. */
  onRetry?: (postId: string) => void
}

/** One post of a series: its time, channel and angle, where its making stands, and what became of the draft. */
function SeriesPostRow({ post, stopping, postHrefOf, onRetry }: { post: StudioSeries['posts'][number] } & Pick<SeriesListProps, 'stopping' | 'postHrefOf' | 'onRetry'>) {
  return (
    <li className="studio-series-row" data-testid={`series-post-${post.id}`} data-state={post.state}>
      <span className="studio-series-cell" data-no-i18n>
        {formatTime(post.plannedAt)}
      </span>
      <span className="studio-series-cell" data-no-i18n>
        {post.channel}
      </span>
      <span className="studio-series-cell studio-series-angle" data-no-i18n>
        {post.angleTitle}
      </span>
      <Badge tone={SERIES_STATE_TONE[post.state]}>{SERIES_STATE_LABEL[post.state]}</Badge>
      {post.opportunityId && (
        <a href={postHrefOf(post.opportunityId)} data-testid={`series-post-open-${post.id}`}>
          Open in Posts
        </a>
      )}
      {post.standing && <PostStandingLine standing={post.standing} className="muted small" testId={`series-post-standing-${post.id}`} />}
      {post.state === 'done' && !post.opportunityId && <span className="muted small">Deleted in Posts</span>}
      {post.error && (
        <span className="studio-series-problem" data-testid={`series-post-error-${post.id}`}>
          {post.error}
        </span>
      )}
      {/* Only a post that was not made is written again: one whose draft exists (its time was refused) is opened in Posts. */}
      {onRetry && post.state === 'failed' && !post.opportunityId && (
        <Button variant="quiet" onClick={() => onRetry(post.id)} disabled={stopping} data-testid={`series-post-retry-${post.id}`}>
          Try again
        </Button>
      )}
    </li>
  )
}

/** One series: when and how it was planned, Stop while it is being written, and its posts. */
function OneSeries({ series, stopping, postHrefOf, onStop, onRetry }: { series: StudioSeries } & Pick<SeriesListProps, 'stopping' | 'postHrefOf' | 'onStop' | 'onRetry'>) {
  return (
    <section className="studio-series-one" data-testid={`series-${series.id}`}>
      <div className="studio-series-one-head">
        <span className="muted small">
          <span>Planned on</span> <span data-no-i18n>{formatTime(series.createdAt)}</span>
          {' · '}
          <span>{rhythmLabel(series.rhythm)}</span>
        </span>
        {series.running && (
          <>
            <span className="small" role="status" data-testid={`series-running-${series.id}`}>
              The AI writes the drafts one after another.
            </span>
            <Button variant="quiet" onClick={() => onStop(series.id)} disabled={stopping} title="The post being written is finished; the rest are not made." data-testid={`series-stop-${series.id}`}>
              Stop
            </Button>
          </>
        )}
      </div>
      <ol className="studio-series-rows">
        {series.posts.map((post) => (
          <SeriesPostRow key={post.id} post={post} stopping={stopping} postHrefOf={postHrefOf} onRetry={onRetry} />
        ))}
      </ol>
    </section>
  )
}

/**
 * The series made from a session, the newest first. Each row is one post: when it is planned, for which channel, from which angle, and where its
 * making stands (waiting, being written, made, failed with the reason and "Try again", or left unmade after Stop). A made draft links to itself in Posts and
 * says where it stands there. While a series is being written the list is open and is its progress; Stop leaves the rest unmade.
 */
export function SeriesList({ series, stopping = false, error = null, postHrefOf, onStop, onRetry }: SeriesListProps) {
  const running = series.some((one) => one.running)
  // Open while a series is written, and it stays open when the writing ends: the owner is reading the result.
  const [open, setOpen] = useState(running)
  useEffect(() => {
    if (running) setOpen(true)
  }, [running])
  if (series.length === 0) return null
  return (
    <details className="disclosure studio-series-list" open={open} onToggle={(event) => setOpen(event.currentTarget.open)} data-testid="series-list">
      <summary>{seriesTitle(series.length)}</summary>
      <ErrorNote error={error} />
      {series.map((one) => (
        <OneSeries key={one.id} series={one} stopping={stopping} postHrefOf={postHrefOf} onStop={onStop} onRetry={onRetry} />
      ))}
    </details>
  )
}
