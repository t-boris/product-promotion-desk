import { channelDisplayName } from '../../../../shared/channel-name'
import type { ResultsView } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, ErrorNote, formatTime, Hint } from '../../ui'
import { OWN_POSTS_NO_METRICS } from '../channels/own-posts'
import { metricDisplay } from './format'

type ChannelResults = ResultsView['channels'][number]

/** One metric: its value, or that the platform does not provide it. */
function MetricRow({ channelId, metric }: { channelId: string; metric: ChannelResults['metrics'][number] }) {
  const shown = metricDisplay(metric)
  return (
    <tr>
      <td>{metric.label}</td>
      <td data-testid={`metric-${channelId}-${metric.key}`}>
        {shown !== null ? (
          shown
        ) : (
          <span title="The platform does not provide this metric. This is not a zero.">
            <Badge tone="neutral">Unavailable</Badge>
          </span>
        )}
      </td>
    </tr>
  )
}

function MetricsTable({ channelId, metrics }: { channelId: string; metrics: ChannelResults['metrics'] }) {
  return (
    <table className="table" data-testid={`metrics-${channelId}`}>
      <thead>
        <tr>
          <th>Metric</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((metric) => (
          <MetricRow key={metric.id} channelId={channelId} metric={metric} />
        ))}
      </tbody>
    </table>
  )
}

/** One channel's latest platform metrics. "Unavailable" is a state of its own and is never rendered as 0. */
export function MetricsCard({ entry }: { entry: ChannelResults }) {
  const { channel, metrics } = entry
  const [refresh, state] = useAction(() => call('results.refresh', { channelId: channel.id }))
  const capability = channel.capabilities.find((c) => c.key === 'metrics')
  const capturedAt = metrics[0]?.capturedAt ?? null

  // A channel the app does not read has no metrics to refresh (DEC-034): one line says so, and there is no button that could only fail.
  if (!channel.reads) {
    return (
      <Card title={`${channelDisplayName(channel)} (${channel.platform})`} className="metrics-card">
        <p className="muted metrics-empty" data-testid={`no-metrics-${channel.id}`}>
          {OWN_POSTS_NO_METRICS}
        </p>
      </Card>
    )
  }

  return (
    <Card
      title={`${channelDisplayName(channel)} (${channel.platform})`}
      className="metrics-card"
      actions={
        <Button onClick={() => void refresh()} disabled={state.busy} data-testid={`refresh-${channel.id}`}>
          {state.busy ? 'Refreshing…' : 'Refresh'}
        </Button>
      }
    >
      <ErrorNote error={state.error} />
      {capability && capability.status !== 'verified' && (
        <Hint>
          Metrics for this channel: {capability.status.replace('_', ' ')}
          {capability.detail ? `. ${capability.detail}` : ''}
        </Hint>
      )}
      {metrics.length === 0 ? (
        <p className="muted metrics-empty" data-testid={`no-metrics-${channel.id}`}>No metrics captured yet. Press Refresh to read them from the platform.</p>
      ) : (
        <>
          <MetricsTable channelId={channel.id} metrics={metrics} />
          <Hint>As of {formatTime(capturedAt)}</Hint>
        </>
      )}
    </Card>
  )
}
