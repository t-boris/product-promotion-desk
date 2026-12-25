import type { Channel, PostResultsView } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { Button, Card, ErrorNote, Hint } from '../../ui'
import { relativeTime } from '../inbox/inbox-groups'
import { emptyReason, shownColumns } from './post-results'
import { PostResultsTable, PostResultsTotals } from './PostResultsTable'

/**
 * The Results tab of a channel: every post the owner sent there with what the site shows under it (views, likes or points, comments), how
 * that grew, and the totals. The application reads the numbers itself as each post ages; "Read now" reads them at once.
 */
export function PostResultsCard({ channel }: { channel: Channel }) {
  const results = useQuery('results.posts', { channelId: channel.id }, ['results', 'opportunities'])
  const [read, reading] = useAction(() => call('results.readPosts', { channelId: channel.id }))
  const view = results.data
  if (!view) return <Card title="Your posts here">{results.error ? <ErrorNote error={results.error} /> : <p className="muted">Loading…</p>}</Card>
  const empty = emptyReason(view)

  return (
    <Card
      title="Your posts here"
      className="post-results-card"
      actions={
        view.readable && view.posts.length > 0 ? <ReadNow view={view} busy={reading.busy} onRead={() => void read()} /> : undefined
      }
    >
      {empty ? (
        <p className="muted" data-testid="post-results-empty">
          {empty}
        </p>
      ) : (
        <PostResults view={view} channelId={channel.id} />
      )}
      <ErrorNote error={reading.error} />
    </Card>
  )
}

/** When the numbers were last read, and the button that reads them at once. */
function ReadNow({ view, busy, onRead }: { view: PostResultsView; busy: boolean; onRead: () => void }) {
  const lastRead = view.posts.map((p) => p.numbers?.readAt).filter((at): at is string => Boolean(at)).sort().at(-1)
  return (
    <>
      {lastRead && <Hint data-testid="post-results-read-at">read {relativeTime(lastRead)}</Hint>}
      <Button onClick={onRead} disabled={busy} data-testid="post-results-read">
        {busy ? 'Reading…' : 'Read now'}
      </Button>
    </>
  )
}

function PostResults({ view, channelId }: { view: PostResultsView; channelId: string }) {
  const columns = shownColumns(view.posts)
  return (
    <>
      {columns.length > 0 && <PostResultsTotals view={view} columns={columns} />}
      <PostResultsTable view={view} columns={columns} channelId={channelId} />
      {columns.length === 0 && (
        <p className="muted small" data-testid="post-results-waiting">
          {waitingReason(view)}
        </p>
      )}
    </>
  )
}

/** Why no post has a number yet, in words. */
function waitingReason(view: PostResultsView): string {
  if (view.posts.every((post) => post.removed)) return 'Nothing was read: the posts here were taken down, and a post that is not up has no numbers to read.'
  if (view.byAi) return 'Not read yet. On this channel the AI opens the account’s page and reads the numbers under your posts, about once a day; “Read now” starts it at once and takes a few minutes.'
  return 'Not read yet. The first reading comes about fifteen minutes after a post goes out, then every hour in its first day.'
}
