import { numbersLine, shortCount } from '../../../../shared/post-numbers'
import type { PostResult, PostResultsView } from '../../../../shared/types'
import { Sparkline } from '../../charts/Sparkline'
import { Badge } from '../../ui'
import { AddressLink } from '../AddressLink'
import { shortTime } from '../posts/short-time'
import { columnLabel, lineOf, totalOf, type NumberKey } from './post-results'

/** How many posts there are and the sum of each number the site shows, with how many of the posts it is known for. */
export function PostResultsTotals({ view, columns }: { view: PostResultsView; columns: NumberKey[] }) {
  return (
    <dl className="post-results-totals" data-testid="post-results-totals">
      <div>
        <dt>Posts</dt>
        <dd>{view.posts.length}</dd>
      </div>
      {columns.map((key) => (
        <Total key={key} view={view} column={key} />
      ))}
    </dl>
  )
}

function Total({ view, column }: { view: PostResultsView; column: NumberKey }) {
  const total = totalOf(view.posts, column)
  return (
    <div>
      <dt>{columnLabel(column, view.platform)}</dt>
      <dd>{shortCount(total.sum)}</dd>
      {total.known < view.posts.length && <span className="muted small">known for {total.known} of {view.posts.length}</span>}
    </div>
  )
}

/** One row per post: when it was sent, each number the site shows under it, and how the first of them grew. */
export function PostResultsTable({ view, columns, channelId }: { view: PostResultsView; columns: NumberKey[]; channelId: string }) {
  return (
    <table className="table post-results-table" data-testid="post-results-table">
      <thead>
        <tr>
          <th>Post</th>
          <th>Sent</th>
          {columns.map((key) => (
            <th key={key} className="num">
              {columnLabel(key, view.platform)}
            </th>
          ))}
          {columns.length > 0 && <th>Over time</th>}
        </tr>
      </thead>
      <tbody>
        {view.posts.map((post) => (
          <PostRow key={post.actionId} post={post} platform={view.platform} columns={columns} channelId={channelId} />
        ))}
      </tbody>
    </table>
  )
}

function PostRow({ post, platform, columns, channelId }: { post: PostResult; platform: string; columns: NumberKey[]; channelId: string }) {
  const title = post.title || 'Untitled post'
  return (
    <tr data-testid={`post-result-${post.actionId}`}>
      <td>
        {post.url ? <AddressLink url={post.url} channelId={channelId}>{title}</AddressLink> : title} {post.removed && <Badge tone="bad">Removed</Badge>}
      </td>
      <td className="muted">{shortTime(post.sentAt)}</td>
      {columns.map((key) => (
        <td key={key} className="num">
          {typeof post.numbers?.[key] === 'number' ? shortCount(post.numbers[key] as number) : <span className="muted">—</span>}
        </td>
      ))}
      {columns[0] && (
        <td>
          <Sparkline values={lineOf(post, columns[0])} label={`${columnLabel(columns[0], platform)} of this post over time: ${numbersInWords(post, platform)}`} />
        </td>
      )}
    </tr>
  )
}

const numbersInWords = (post: PostResult, platform: string): string => (post.numbers && numbersLine(platform, post.numbers)) ?? 'not read yet'
