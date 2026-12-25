import { ChannelLimit } from './ChannelLimit'
import { useState } from 'react'
import { metricName } from '../../../../shared/channel-trial'
import { shortCount } from '../../../../shared/post-numbers'
import type { Channel, TrialView } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { Badge, Button, Card, ErrorNote, Hint } from '../../ui'
import { shortTime } from '../posts/short-time'
import { TrialForm } from './TrialForm'
import { TrialRunning } from './TrialRunning'

/**
 * The trial of a channel (DEC-058), above its results: what is expected of the channel, for how long, and which number means "keep", written
 * before the weeks are spent. The application counts the number; the verdict (keep, stop and park, extend) is the owner's.
 */
export function TrialCard({ channel }: { channel: Channel }) {
  const trials = useQuery('trials.get', { channelId: channel.id }, ['results', 'opportunities', 'channels'])
  const [open, setOpen] = useState(false)
  const view = trials.data
  if (!view) return trials.error ? <ErrorNote error={trials.error} /> : null
  return (
    <Card
      title="Trial"
      className="trial-card"
      actions={
        !view.current && !open ? (
          <Button onClick={() => setOpen(true)} data-testid="trial-open">
            Start a trial
          </Button>
        ) : undefined
      }
    >
      {view.current ? (
        <TrialRunning view={view} trial={view.current.trial} progress={view.current.progress} />
      ) : open ? (
        <TrialForm view={view} onDone={() => setOpen(false)} />
      ) : (
        <NoTrial parked={view.parked} />
      )}
      {view.past.length > 0 && <PastTrials view={view} />}
      <ChannelLimit productId={channel.productId} />
      <ChannelsInWork view={view} />
    </Card>
  )
}

/** What a trial is, while none is running; a parked channel says how it got there. */
function NoTrial({ parked }: { parked: boolean }) {
  return (
    <p className="muted" data-testid="trial-none">
      {parked
        ? 'This channel is parked: its last trial ended with “stop”. Nothing was deleted; “Resume” on the Status tab brings it back.'
        : 'No trial is running. A trial writes down, before you spend the weeks, what you expect of this channel, for how long, and which number means “keep”. At the end you see that number and decide.'}
    </p>
  )
}

function PastTrials({ view }: { view: TrialView }) {
  return (
    <table className="table trial-past" data-testid="trial-past">
      <thead>
        <tr>
          <th>Earlier trial</th>
          <th>Expected</th>
          <th>Came out</th>
          <th>Verdict</th>
        </tr>
      </thead>
      <tbody>
        {view.past.map(({ trial, progress }) => (
          <tr key={trial.id}>
            <td className="muted">
              {shortTime(trial.startedAt)}, {trial.weeks} weeks
            </td>
            <td>
              {shortCount(trial.threshold)} {metricName(trial.metric, view.platform, trial.ownLabel)}
            </td>
            <td>{progress.measured === null ? <span className="muted">not shown</span> : shortCount(progress.measured)}</td>
            <td>{trial.verdict === 'keep' ? <Badge tone="good">Kept</Badge> : <Badge>Stopped</Badge>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ChannelsInWork({ view }: { view: TrialView }) {
  return (
    <Hint data-testid="trial-in-work">
      {view.inWork} channel{view.inWork === 1 ? '' : 's'} of this product {view.inWork === 1 ? 'is' : 'are'} in work now{view.onTrial > 0 ? `, ${view.onTrial} on trial` : ''}. One person keeps up one or two well.
    </Hint>
  )
}
