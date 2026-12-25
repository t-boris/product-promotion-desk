// What a study says above its tabs: a summary that is out of date, sends that are on the schedule, and the earlier wordings of the question.
import type { StudyDetail, StudyPost } from '../../../../shared/research'
import { Badge, Button, Card, ConfirmAction, Disclosure, Hint, formatTime } from '../../ui'
import { STATE_LABEL, STATE_TONE } from '../review/labels'
import type { OpenStudy, StudyActions } from './study-state'

export function StudyNotices({ open: { study, tab, moves }, actions }: { open: OpenStudy; actions: StudyActions }) {
  return (
    <>
      {study.summaryStale && <StaleSummary study={study} onOpenConclusions={tab === 'conclusions' ? null : () => moves.selectTab('conclusions')} />}
      {study.scheduledPosts.length > 0 && <ScheduledSends posts={study.scheduledPosts} busy={actions.busy} onCancel={actions.cancel} />}
      {study.history.length > 1 && <QuestionHistory study={study} />}
    </>
  )
}

/** `onOpenConclusions` is null when the conclusions are already open: there is no button to them then. */
function StaleSummary({ study, onOpenConclusions }: { study: StudyDetail; onOpenConclusions: (() => void) | null }) {
  return (
    <div className="row research-stale-bar">
      <Hint tone="warn">
        {study.summaryVersion !== study.version
          ? 'The question changed. Review the summary against the new wording.'
          : 'The evidence has changed since the last summary.'}
      </Hint>
      {onOpenConclusions && (
        <Button variant="quiet" onClick={onOpenConclusions}>
          Open Conclusions
        </Button>
      )}
    </div>
  )
}

function ScheduledSends({ posts, busy, onCancel }: { posts: StudyPost[]; busy: boolean; onCancel: StudyActions['cancel'] }) {
  return (
    <Card title="Scheduled sends">
      <Hint tone="warn">Pausing the study leaves these sends on the schedule.</Hint>
      {posts.map((post) => (
        <div className="row study-post" key={post.opportunityId}>
          <Badge tone={STATE_TONE[post.state]}>{post.state === 'ready' ? 'Scheduled' : STATE_LABEL[post.state]}</Badge>
          <strong translate="no">{post.target}</strong>
          <span translate="no">{post.account}</span>
          <span>{formatTime(post.scheduledAt)}</span>
          <ConfirmAction
            key={post.scheduledAt}
            label="Cancel send"
            question="Remove this send from the schedule?"
            confirmLabel="Remove from schedule"
            disabled={busy}
            onConfirm={() => onCancel(post)}
            testId="research-cancel-send"
          />
        </div>
      ))}
    </Card>
  )
}

function QuestionHistory({ study }: { study: StudyDetail }) {
  return (
    <Disclosure title="Question history" aside={String(study.history.length)} testId="research-history">
      <ol className="study-history" reversed>
        {study.history.map((entry) => (
          <li key={entry.version} value={entry.version}>
            <div translate="no">{entry.question}</div>
            <span className="muted small">{formatTime(entry.createdAt)}</span>
            {entry.version === study.version && <Badge>Current</Badge>}
          </li>
        ))}
      </ol>
    </Disclosure>
  )
}
