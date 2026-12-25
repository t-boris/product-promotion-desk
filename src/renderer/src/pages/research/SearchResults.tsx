import { retryable, searchSources, type SearchResult, type SearchSource, type SearchView } from '../../../../shared/research'
import { Badge, Button, Hint } from '../../ui'

import { STATUS_LABELS } from './labels'

export function SearchResults({ view, disabled, retryReason = null, onRetry, onContinue, continueDisabled }: {
  view: SearchView; disabled: boolean; /** Why a failed step cannot be retried now, shown beside the retry buttons. */ retryReason?: string | null
  onRetry: (index: number) => void; onContinue: () => void; continueDisabled: boolean
}) {
  const sources = searchSources(view.plan)
  const trouble = view.results.some((step) => retryable(step.status))
  return (
    <div className="search-results" aria-live="polite" data-testid="research-results">
      <strong>{resultsTitle(view, trouble)}</strong>
      {view.results.map((step, index) => (
        <SearchStep key={index} step={step} source={sources[index]} channels={view.channels} disabled={disabled} onRetry={() => onRetry(index)} />
      ))}
      {trouble && retryReason && <Hint data-testid="research-retry-reason">{retryReason}</Hint>}
      {!view.running && <>
        {trouble && <Hint>Saved stories are still available. Retry a failed step or continue with the evidence you have.</Hint>}
        <Button variant="secondary" disabled={continueDisabled} onClick={onContinue} data-testid="research-continue">Continue to conclusions</Button>
      </>}
    </div>
  )
}

function resultsTitle(view: SearchView, trouble: boolean): string {
  if (view.running) return 'Search progress'
  const partial = trouble && view.results.some((step) => step.found > 0 || step.status === 'empty')
  return partial ? 'Partial results' : 'Last search'
}

/** One source of the search: what it was, how reading it ended, and what was left out of it. */
function SearchStep({ step, source, channels, disabled, onRetry }: {
  step: SearchResult; source: SearchSource; channels: SearchView['channels']; disabled: boolean; onRetry: () => void
}) {
  const { status, found, issue, detail } = step
  return (
    <div className="row">
      <span className="search-source"><SourceName source={source} channels={channels} /></span>
      <Badge tone={stepTone(status)}>{STATUS_LABELS[status]}</Badge>
      {issue && <span>{STATUS_LABELS[issue]}</span>}
      {detail && <span>{detail}</span>}
      {!!found && <span>{found}</span>}
      <LeftOut step={step} />
      {retryable(status) && <Button variant="quiet" disabled={disabled} onClick={onRetry} data-testid="research-retry">Retry this step</Button>}
    </div>
  )
}

function stepTone(status: SearchResult['status']): 'warn' | 'good' | 'info' {
  if (retryable(status)) return 'warn'
  return status === 'found' ? 'good' : 'info'
}

function SourceName({ source, channels }: { source: SearchSource; channels: SearchView['channels'] }) {
  if (source.kind === 'web') return 'Web search'
  if (source.kind === 'link') return <span translate="no">{source.url}</span>
  const channel = channels.find((item) => item.id === source.channelId)
  return channel ? <span translate="no">{channel.target} · {channel.account}</span> : 'Community unavailable'
}

/** What a step found and did not keep because of the places the plan excludes. */
function LeftOut({ step: { excluded, unplaced } }: { step: SearchResult }) {
  return (
    <>
      {!!excluded?.length && (
        <span className="muted small" data-testid="research-excluded-found">
          <span>Addresses discarded from excluded places</span>: <span translate="no">{excluded.map(({ place, count }) => `${place} ${count}`).join(', ')}</span>
        </span>
      )}
      {!!unplaced && (
        <span className="muted small" data-testid="research-unplaced-found">
          <span>Left out: a part of the site is excluded, and the page does not tell which part it is from</span>: {unplaced}
        </span>
      )}
    </>
  )
}
