import type { Channel, ChannelPlan, PlatformInfo } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, Card, ErrorNote, formatTime } from '../../ui'
import { PLAN_FORMAT_LABEL, platformLabel } from './model'

/** One step of the plan: what to post, how often, and what the owner prepares for it. */
function PlanStepRow({ step, number }: { step: ChannelPlan['steps'][number]; number: number }) {
  return (
    <div className="plan-step" data-testid="plan-step">
      <div>
        <strong>
          {number}. {step.title}
        </strong>{' '}
        <Badge>{PLAN_FORMAT_LABEL[step.format]}</Badge>
        {step.frequency && <span className="muted small"> · {step.frequency}</span>}
      </div>
      <div>{step.detail}</div>
      {step.youPrepare && (
        <div className="muted small">
          <strong>You prepare:</strong> {step.youPrepare}
        </div>
      )}
    </div>
  )
}

/** The plan as the AI wrote it: its summary, the steps, what to check first, and when it was prepared. */
function PlanView({ plan }: { plan: ChannelPlan }) {
  return (
    <div className="stack" data-testid="plan">
      <p data-testid="plan-summary">{plan.summary}</p>
      <div className="rows">
        {plan.steps.map((step, index) => (
          <PlanStepRow key={`${index}:${step.title}`} step={step} number={index + 1} />
        ))}
      </div>
      {plan.watchOut.length > 0 && (
        <div className="note warn" data-testid="plan-watch-out">
          <strong>Check first</strong>
          <ul className="plain-list">
            {plan.watchOut.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted small">
        Prepared {formatTime(plan.generatedAt)} with {plan.engineId === 'claude' ? 'Claude Code' : 'Codex'}. Check it yourself before acting on it.
      </p>
    </div>
  )
}

/**
 * What to do on this channel (DEC-013): the AI reads the approved passport, the goals and what the platform accepts, and proposes steps.
 * It is advice stored with the channel. Nothing in it is done by the application, and nothing is published without the owner's approval.
 */
export function ChannelPlanCard({ channel, platforms, blockedReason }: { channel: Channel; platforms: PlatformInfo[]; blockedReason: string | null }) {
  const [prepare, state] = useAction(() => call('channels.preparePlan', { channelId: channel.id }))
  const plan = channel.plan
  const platform = platformLabel(channel.platform, platforms)
  const prepareLabel = plan ? 'Plan again' : 'Plan with AI'

  return (
    <Card
      title="What to do here"
      actions={
        <Button variant="secondary" onClick={() => void prepare()} disabled={blockedReason !== null || state.busy} data-testid="plan-prepare">
          {state.busy ? 'Thinking…' : prepareLabel}
        </Button>
      }
    >
      <p className="hint">
        The AI reads the approved passport, your goals and what {platform} accepts, and proposes what to do on this channel. It is advice only: the app does nothing from it, and nothing is published without your approval.
      </p>
      {blockedReason && (
        <p className="hint warn" data-testid="plan-blocked">
          {blockedReason}
        </p>
      )}
      <ErrorNote error={state.error} />
      {!plan && !state.busy && !state.error && <p className="muted">No plan yet. Press “Plan with AI”.</p>}
      {plan && <PlanView plan={plan} />}
    </Card>
  )
}
