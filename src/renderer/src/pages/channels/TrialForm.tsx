import { useState } from 'react'
import { TRIAL_WEEKS, type TrialMetric } from '../../../../shared/channel-trial'
import type { TrialView } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Button, ErrorNote, Field, Hint } from '../../ui'
import { canStartTrial, emptyTrialDraft, type TrialDraft } from './trial-draft'
import { metricTitle } from './trial-words'

/** What the owner expects of the channel, written before the trial starts; the AI may propose it. */
export function TrialForm({ view, onDone }: { view: TrialView; onDone: () => void }) {
  const [draft, setDraft] = useState<TrialDraft>(() => emptyTrialDraft(view.metrics[0] ?? 'posts'))
  const edit = (patch: Partial<TrialDraft>): void => setDraft((d) => ({ ...d, ...patch }))
  const [propose, proposing] = useAction(async () => {
    const p = await call('trials.propose', { channelId: view.channelId })
    setDraft({ hypothesis: p.hypothesis, weeks: p.weeks, hours: String(p.hoursPerWeek), metric: p.metric, ownLabel: p.ownLabel ?? '', threshold: String(p.threshold), why: p.why })
  })
  const [start, starting] = useAction(async () => {
    const { hypothesis, weeks, hours, metric, ownLabel, threshold } = draft
    await call('trials.start', { channelId: view.channelId, hypothesis, weeks, hoursPerWeek: Number(hours), metric, ownLabel: metric === 'own' ? ownLabel : null, threshold: Number(threshold) })
    onDone()
  })
  const busy = proposing.busy || starting.busy
  return (
    <div className="trial-form" data-testid="trial-form">
      <div className="trial-actions">
        <Button onClick={() => void propose()} disabled={busy} data-testid="trial-propose">
          {proposing.busy ? 'Proposing…' : 'Let the AI propose'}
        </Button>
        <Hint>The AI fills the form from the product and from this channel’s own numbers; you edit and decide. Nothing starts until you press “Start the trial”.</Hint>
      </div>
      <Field label="What you expect of this channel">
        <textarea className="input short" value={draft.hypothesis} onChange={(e) => edit({ hypothesis: e.target.value })} placeholder="Who is here, what they get from your posts, what you hope it leads to." disabled={busy} data-testid="trial-hypothesis" />
      </Field>
      <TrialTerms view={view} draft={draft} onEdit={edit} busy={busy} />
      {draft.why && <Hint>Why this number, by the AI: {draft.why}</Hint>}
      {!view.metrics.some((m) => m !== 'posts' && m !== 'own') && <Hint>The application cannot read likes, comments or views on this channel, so a trial here is judged by posts that stayed up or by a number of your own.</Hint>}
      <div className="trial-actions">
        <Button variant="primary" onClick={() => void start()} disabled={busy || !canStartTrial(draft)} data-testid="trial-start">
          Start the trial
        </Button>
        <Button onClick={onDone} disabled={busy}>
          Cancel
        </Button>
      </div>
      <ErrorNote error={proposing.error ?? starting.error} />
    </div>
  )
}

/** How long the trial runs, what it costs, and the number that decides it. */
function TrialTerms({ view, draft, onEdit, busy }: { view: TrialView; draft: TrialDraft; onEdit: (patch: Partial<TrialDraft>) => void; busy: boolean }) {
  return (
    <div className="trial-row">
      <Field label="Length">
        <select className="input" value={draft.weeks} onChange={(e) => onEdit({ weeks: Number(e.target.value) })} disabled={busy} data-testid="trial-weeks">
          {TRIAL_WEEKS.map((w) => (
            <option key={w} value={w}>
              {w} weeks
            </option>
          ))}
        </select>
      </Field>
      <Field label="Hours a week">
        <input className="input trial-number" type="number" min={1} max={40} value={draft.hours} onChange={(e) => onEdit({ hours: e.target.value })} disabled={busy} data-testid="trial-hours" />
      </Field>
      <Field label="Judged by">
        <select className="input" value={draft.metric} onChange={(e) => onEdit({ metric: e.target.value as TrialMetric })} disabled={busy} data-testid="trial-metric">
          {view.metrics.map((m) => (
            <option key={m} value={m}>
              {m === 'own' ? 'A number of my own (sales, sign-ups)' : metricTitle(m, view.platform, null)}
            </option>
          ))}
        </select>
      </Field>
      {draft.metric === 'own' && (
        <Field label="What that number is">
          <input className="input" value={draft.ownLabel} onChange={(e) => onEdit({ ownLabel: e.target.value })} placeholder="sales in the shop" disabled={busy} data-testid="trial-own-label" />
        </Field>
      )}
      <Field label="Keep the channel at">
        <input className="input trial-number" type="number" min={1} value={draft.threshold} onChange={(e) => onEdit({ threshold: e.target.value })} disabled={busy} data-testid="trial-threshold" />
      </Field>
    </div>
  )
}
