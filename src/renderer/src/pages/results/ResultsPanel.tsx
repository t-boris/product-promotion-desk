import { call, useAction, useQuery } from '../../hooks'
import { Button, EmptyState, ErrorNote, Hint, Loading } from '../../ui'
import { productHref } from '../../route'
import { useTabMainVariant } from '../products/LaunchPath'
import { ConversionsNote } from './ConversionsNote'
import { GoalsCard } from './GoalsCard'
import { MetricsCard } from './MetricsCard'
import './results.css'

/** "Refresh all" and what it does; there is nothing to press while the product has no channels. */
function RefreshBar({ busy, empty, onRefresh }: { busy: boolean; empty: boolean; onRefresh: () => void }) {
  return (
    <div className="results-bar">
      <Button onClick={onRefresh} disabled={busy || empty} data-testid="refresh-all">
        {busy ? 'Refreshing…' : 'Refresh all'}
      </Button>
      <Hint>{empty ? 'No channels to refresh yet.' : 'Reads the latest metrics from each channel’s platform.'}</Hint>
    </div>
  )
}

/**
 * Results of one product (DEC-009): its promotion goal and the metrics each of its channels' platforms provide.
 * Nothing about other products is requested or shown. Version 1 does not measure business conversions, and a
 * metric the platform did not provide is "Unavailable", never zero (REQ-006, DEC-002).
 */
export function ResultsPanel({ productId }: { productId: string }) {
  const results = useQuery('results.get', { productId }, ['results', 'products', 'channels'])
  const [refreshAll, all] = useAction(async () => {
    // A channel the app does not read has nothing to refresh, and one that cannot be refreshed must not stop the others (DEC-034).
    for (const entry of results.data?.channels ?? []) if (entry.channel.reads) await call('results.refresh', { channelId: entry.channel.id })
  })

  const channels = results.data?.channels ?? []
  // "Connect a channel" is the channel stage's own action: filled only while that stage is the path's next one (BUG-065).
  const connectVariant = useTabMainVariant('results')

  return (
    <div className="results" data-testid="results-panel">
      <RefreshBar busy={all.busy} empty={channels.length === 0} onRefresh={() => void refreshAll()} />
      <ErrorNote error={results.error ?? all.error} />
      {results.loading && !results.data && <Loading what="Loading results" />}
      {results.data && <GoalsCard goals={results.data.goals} />}
      {results.data && channels.length === 0 && (
        <EmptyState
          art="channel"
          title="No channels for this product yet"
          action={
            <a className={`btn btn-${connectVariant}`} href={productHref(productId, 'channels')} data-testid="results-channels-link">
              Connect a channel
            </a>
          }
        >
          Metrics appear here once a channel is connected: the platform provides them.
        </EmptyState>
      )}
      {channels.map((entry) => (
        <MetricsCard key={entry.channel.id} entry={entry} />
      ))}
      {/* A standing caveat, folded to one line: it used to take more room than the goal above it. */}
      <ConversionsNote productId={productId} />
    </div>
  )
}
