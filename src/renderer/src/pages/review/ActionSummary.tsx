import type { Approval, OpportunityCard, SendAction } from '../../../../shared/types'
import { numbersLine } from '../../../../shared/post-numbers'
import { Badge, formatTime } from '../../ui'
import { SEND_STATE_LABEL, SEND_STATE_TONE, isHttpUrl } from './labels'
import { AddressLink } from '../AddressLink'
import { StandingNote } from './StandingNote'
import { LocationNote } from './LocationNote'

/** What the owner approved: by whom and when, and the exact account and destination it is bound to. */
function ApprovalSummary({ approval, accountLabel }: { approval: Approval; accountLabel: string }) {
  return (
    <dl className="kv" data-testid="approval-summary">
      <dt>Approved</dt>
      <dd>
        {approval.approvedBy === 'user' ? 'By you' : `Automatically by rule ${approval.ruleId ?? ''}`} on {formatTime(approval.approvedAt)}
      </dd>
      <dt>Account</dt>
      <dd>{accountLabel}</dd>
      <dt>Destination</dt>
      <dd>
        <code>{approval.destination}</code>
      </dd>
    </dl>
  )
}

/** The numbers the site shows under the post, when any were read. */
function NumbersRow({ platform, numbers }: { platform: string; numbers: NonNullable<SendAction['numbers']> }) {
  const line = numbersLine(platform, numbers)
  if (!line) return null
  return (
    <>
      <dt>Numbers</dt>
      <dd data-testid="post-numbers">
        {line}
        <span className="muted"> · read {formatTime(numbers.readAt)}</span>
      </dd>
    </>
  )
}

/** Whether the post is still up on the site, as it was when it was last looked at. */
function StandingRow({ action }: { action: SendAction }) {
  const removed = action.standing === 'removed'
  return (
    <>
      <dt>On the site</dt>
      <dd data-testid="standing">
        <Badge tone={removed ? 'bad' : 'good'}>{removed ? 'Removed' : 'Up'}</Badge>{' '}
        {removed ? <StandingNote action={action} /> : action.standingNote}
        {action.standingCheckedAt && <span className="muted"> · looked at {formatTime(action.standingCheckedAt)}</span>}
      </dd>
    </>
  )
}

/** A send the platform confirmed: when, where it is, and what became of it since. */
function PublishedRows({ action, platform }: { action: SendAction; platform: string }) {
  return (
    <>
      <dt>Published</dt>
      <dd>{formatTime(action.completedAt)}</dd>
      <dt>Link</dt>
      <dd>
        {isHttpUrl(action.resultUrl) ? (
          <AddressLink url={action.resultUrl} testId="result-link">
            {action.resultUrl}
          </AddressLink>
        ) : (
          <span className="muted">—</span>
        )}
      </dd>
      <dt>Platform id</dt>
      <dd>
        <code>{action.resultExternalId ?? '—'}</code>
      </dd>
      {action.numbers && <NumbersRow platform={platform} numbers={action.numbers} />}
      {action.standing && <StandingRow action={action} />}
    </>
  )
}

/** The last attempt to send: its state, what authorized it, and how it ended. */
function SendSummary({ action, platform }: { action: SendAction; platform: string }) {
  return (
    <dl className="kv" data-testid="send-summary">
      <dt>Last attempt</dt>
      <dd>
        <Badge tone={SEND_STATE_TONE[action.state]}>{SEND_STATE_LABEL[action.state]}</Badge> {formatTime(action.attemptedAt)}
      </dd>
      <dt>Authorized by</dt>
      <dd>{action.authorizationBasis}</dd>
      {action.location && (
        <>
          <dt>Location</dt>
          <dd>
            <LocationNote action={action} />
          </dd>
        </>
      )}
      {action.state === 'confirmed' && <PublishedRows action={action} platform={platform} />}
      {action.error && (
        <>
          <dt>{action.state === 'unknown' ? 'Why unknown' : 'Error'}</dt>
          <dd>{action.error}</dd>
        </>
      )}
    </dl>
  )
}

/**
 * What the owner approved and what happened when it was sent: the exact account and destination the approval
 * is bound to, and for a send the result link, platform id, time and the basis it was authorized on (REQ-004).
 */
export function ActionSummary({ card }: { card: OpportunityCard }) {
  const { approval, lastAction: action, accountLabel } = card
  if (!approval && !action) return null

  return (
    <div className="review-summary" data-testid="action-summary">
      {approval && !action?.completedAt && <ApprovalSummary approval={approval} accountLabel={accountLabel} />}
      {action && <SendSummary action={action} platform={card.channelPlatform} />}
    </div>
  )
}
