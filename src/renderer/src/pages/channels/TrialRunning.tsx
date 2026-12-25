import { useState } from 'react'
import { EXTEND_WEEKS, thresholdLine, type ChannelTrial, type TrialProgress } from '../../../../shared/channel-trial'
import { shortCount } from '../../../../shared/post-numbers'
import type { TrialView } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field, Hint } from '../../ui'
import { shortTime } from '../posts/short-time'
import { metricTitle } from './trial-words'

interface RunningTrialProps {
  view: TrialView
  trial: ChannelTrial
  progress: TrialProgress
}

/** Whether the owner's own number, which the application cannot see, is typed and is a number a verdict can be given on. */
const isOwnResult = (text: string): boolean => text.trim() !== '' && Number.isFinite(Number(text)) && Number(text) >= 0

type Verdict = 'keep' | 'stop' | 'extend'

/** The trial that is on, or over and waiting for the verdict: what was expected, how far it is, and the three verdicts. */
export function TrialRunning({ view, trial, progress }: RunningTrialProps) {
  const [own, setOwn] = useState('')
  const needsOwn = trial.metric === 'own'
  const [decide, deciding] = useAction((verdict: Verdict) => call('trials.decide', { channelId: view.channelId, verdict, ...(needsOwn && verdict !== 'extend' ? { ownResult: own.trim() === '' ? null : Number(own) } : {}) }))
  const ownMissing = needsOwn && !isOwnResult(own)
  return (
    <div className="trial-running" data-testid="trial-running">
      <p className="trial-hypothesis">{trial.hypothesis}</p>
      <TrialNumbers view={view} trial={trial} progress={progress} />
      <Hint>{thresholdLine(trial, progress, view.platform)}. {progress.ended ? 'The trial is over: the verdict is yours.' : 'You may give the verdict before the end.'}</Hint>
      {needsOwn && (
        <Field label={`${metricTitle('own', view.platform, trial.ownLabel)} in the trial`} hint="The application cannot see this number: type it to give the verdict.">
          <input className="input trial-number" type="number" min={0} value={own} onChange={(e) => setOwn(e.target.value)} data-testid="trial-own-result" />
        </Field>
      )}
      <VerdictButtons progress={progress} busy={deciding.busy} ownMissing={ownMissing} onVerdict={(verdict) => void decide(verdict)} />
      <Hint>“Stop and park it” pauses the channel: nothing is deleted and nothing more is prepared for it until you resume it.</Hint>
      <ErrorNote error={deciding.error} />
    </div>
  )
}

/** The three verdicts. `ownMissing`: the owner's number is not typed yet; without it the trial can only be extended. */
function VerdictButtons({ progress, busy, ownMissing, onVerdict }: { progress: TrialProgress; busy: boolean; ownMissing: boolean; onVerdict: (verdict: Verdict) => void }) {
  return (
    <div className="trial-actions">
      <Button variant={progress.ended && progress.met !== false ? 'primary' : 'ghost'} onClick={() => onVerdict('keep')} disabled={busy || ownMissing} data-testid="trial-keep">
        Keep the channel
      </Button>
      <Button onClick={() => onVerdict('stop')} disabled={busy || ownMissing} data-testid="trial-stop">
        Stop and park it
      </Button>
      <Button onClick={() => onVerdict('extend')} disabled={busy} data-testid="trial-extend">
        Extend by {EXTEND_WEEKS} weeks
      </Button>
    </div>
  )
}

/** How far the trial is, as the application counted it. */
function TrialNumbers({ view, trial, progress }: RunningTrialProps) {
  return (
    <dl className="post-results-totals">
      <div>
        <dt>{progress.ended ? 'Over since' : 'Day'}</dt>
        <dd>{progress.ended ? shortTime(trial.endsAt) : `${progress.day} of ${progress.days}`}</dd>
      </div>
      <div>
        <dt>{metricTitle(trial.metric, view.platform, trial.ownLabel)}</dt>
        <dd data-testid="trial-measured">
          {progress.measured === null ? '—' : shortCount(progress.measured)} <span className="trial-of">of {shortCount(trial.threshold)}</span>
        </dd>
        {progress.met !== null && <span className={progress.met ? 'trial-met' : 'muted small'}>{progress.met ? 'reached' : 'not reached yet'}</span>}
      </div>
      <div>
        <dt>Posts</dt>
        <dd>{progress.posts}</dd>
      </div>
      <div>
        <dt>Replies</dt>
        <dd>{progress.replies}</dd>
      </div>
      {progress.removed > 0 && (
        <div>
          <dt>Taken down</dt>
          <dd>{progress.removed}</dd>
        </div>
      )}
      <div>
        <dt>Planned</dt>
        <dd>{trial.hoursPerWeek} h a week</dd>
      </div>
    </dl>
  )
}
