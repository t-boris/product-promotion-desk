import type { HistoryEntry } from '../../../../shared/types'
import { useQuery } from '../../hooks'
import { LocationNote } from '../review/LocationNote'
import { Badge, Card, EmptyState, ErrorNote, Loading, formatTime } from '../../ui'
import { SEND_STATE_LABEL, SEND_STATE_TONE } from './labels'
import { useVersionLabels } from './useVersionLabels'
import { headingOf } from '../review/quick/labels'
import { AddressLink } from '../AddressLink'

const EXCERPT = 220

function excerpt(text: string): string {
  return text.length > EXCERPT ? `${text.slice(0, EXCERPT - 1)}…` : text
}

function isWebLink(url: string | null): url is string {
  return !!url && /^https?:\/\//i.test(url)
}

function HistoryRow({ entry, versionLabel }: { entry: HistoryEntry; versionLabel: string | null }) {
  const { action } = entry
  const when = action.completedAt ?? action.attemptedAt
  return (
    <tr data-testid={`history-${action.id}`}>
      <td className="log-fit">
        {formatTime(when)}
        {action.completedAt && <div className="muted small">Attempted {formatTime(action.attemptedAt)}</div>}
      </td>
      <SentCell entry={entry} />
      <WhereCell entry={entry} />
      <td className="log-text">
        <div data-testid={`basis-${action.id}`}>{action.authorizationBasis}</div>
        <div className="muted small">Knowledge {versionLabel ?? action.knowledgeVersionId?.slice(0, 8) ?? 'not recorded'}</div>
      </td>
      <ResultCell action={action} />
    </tr>
  )
}

function SentCell({ entry: { draft, opportunity } }: { entry: HistoryEntry }) {
  // By the type of the post, never by an empty title: a quick post is named by the first words of its caption.
  const heading = headingOf(draft)
  return (
    <td className="log-text">
      {heading.heading && <strong>{heading.heading}</strong>}
      {!heading.repeats && <div>{excerpt(draft.text)}</div>}
      {draft.link && <div className="muted small">Link: {draft.link}</div>}
      <div className="muted small">{opportunity.kind === 'standalone' ? 'Standalone publication' : 'Reply'}</div>
    </td>
  )
}

function WhereCell({ entry }: { entry: HistoryEntry }) {
  const { destination } = entry.action
  return (
    <td className="log-text">
      <div>
        {entry.channelTarget} as {entry.accountLabel}
      </div>
      {isWebLink(destination) ? (
        <AddressLink className="small" url={destination}>
          {destination}
        </AddressLink>
      ) : (
        <div className="muted small">{destination}</div>
      )}
    </td>
  )
}

function ResultCell({ action }: { action: HistoryEntry['action'] }) {
  return (
    <td className="log-text">
      <Badge tone={SEND_STATE_TONE[action.state] ?? 'neutral'}>{SEND_STATE_LABEL[action.state] ?? action.state}</Badge>
      {isWebLink(action.resultUrl) && (
        <div>
          <AddressLink className="small" url={action.resultUrl} testId={`result-link-${action.id}`}>
            Open published message
          </AddressLink>
        </div>
      )}
      {action.location && (
        <div className="small">
          Location: <LocationNote action={action} />
        </div>
      )}
      {action.error && <div className="muted small">{action.error}</div>}
    </td>
  )
}

/** What was sent, where, when and on what basis (REQ-006). */
export function HistoryTab() {
  const history = useQuery('history.list', { limit: 200 }, ['opportunities', 'logs'])
  const labels = useVersionLabels(history.data?.map((e) => e.opportunity.productId) ?? [])

  return (
    <div className="log-tab" data-testid="history-tab">
      <ErrorNote error={history.error} />
      {history.loading && !history.data && <Loading what="Loading action history" />}
      {history.data && (
        <Card className="log-card">
          {history.data.length === 0 && <EmptyState art="list" title="Nothing has been sent yet">Every message the application sends is recorded here, with the approval or rule that allowed it.</EmptyState>}
          {history.data.length > 0 && <HistoryTable entries={history.data} labels={labels} />}
        </Card>
      )}
    </div>
  )
}

function HistoryTable({ entries, labels }: { entries: HistoryEntry[]; /** The labels of the knowledge versions by id. */ labels: Map<string, string> }) {
  return (
    <table className="table log-table" data-testid="history-table">
      <thead>
        <tr>
          <th>When</th>
          <th>What was sent</th>
          <th>Where</th>
          <th>On what basis</th>
          <th>Result</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <HistoryRow key={entry.action.id} entry={entry} versionLabel={entry.action.knowledgeVersionId ? (labels.get(entry.action.knowledgeVersionId) ?? null) : null} />
        ))}
      </tbody>
    </table>
  )
}
