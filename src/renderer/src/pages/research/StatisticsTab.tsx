import {
  PAYMENT_STATES,
  STORY_SCENARIOS,
  type AnalysisStory,
  type AnalysisView,
  type ResearchSample,
  type StudyDetail
} from '../../../../shared/research'
import {
  emptySetReason,
  hasActiveFilters,
  countUnits,
  unitDrilldown,
  type ResearchDrilldownOptions,
  type ResearchFilters
} from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { Badge, Button, Card, EmptyState, Hint } from '../../ui'
import { PAYMENT_LABELS, PAYMENT_TONE, SCENARIO_LABELS } from './labels'

export function StatisticsTab({
  study,
  allStories,
  filteredCounted,
  sample,
  metrics,
  filters,
  onDrilldown,
  onClearFilters,
  onShowIncluded,
  onFindStories
}: {
  study: StudyDetail
  allStories: AnalysisStory[]
  filteredCounted: AnalysisStory[]
  sample: ResearchSample
  metrics: AnalysisView['metrics']
  filters: ResearchFilters
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
  onClearFilters: () => void
  onShowIncluded: () => void
  onFindStories: () => void
}) {
  const totalStories = sample.stories.evidenceIds.length
  const totalIncludedAll = allStories.filter((story) => story.evidence.counts).length
  const reason = emptySetReason(allStories, filteredCounted, filters)

  if (reason) {
    return (
      <div className="stack" data-testid="research-panel-statistics">
        <EmptyState
          title={
            reason === 'excluded_only_filter'
              ? 'Excluded stories are not counted in statistics'
              : reason === 'filtered_out'
                ? 'No records match these filters'
                : reason === 'all_excluded_or_deleted'
                  ? 'No included verifiable stories'
                  : 'No stories collected yet'
          }
          art="list"
          action={
            reason === 'excluded_only_filter' ? (
              <Button variant="secondary" onClick={onShowIncluded} data-testid="research-stats-show-included">
                Show included stories
              </Button>
            ) : hasActiveFilters(filters) ? (
              <Button variant="secondary" onClick={onClearFilters} data-testid="research-stats-clear-filters">
                Clear filters
              </Button>
            ) : (
              <Button variant="primary" onClick={onFindStories}>Find stories</Button>
            )
          }
        >
          {reason === 'excluded_only_filter' ? (
            <>Excluded and unverifiable stories do not enter analysis statistics. Switch the inclusion filter back to Included to view sample statistics.</>
          ) : reason === 'filtered_out' ? (
            <>
              {totalIncludedAll} <span>stories are included, but none matches the active filters.</span>{' '}
              <strong>This is not evidence of zero demand</strong> — <span>only that the sample has no such record.</span>
            </>
          ) : reason === 'all_excluded_or_deleted' ? (
            <>
              {allStories.length} <span>collected stories are excluded or no longer verifiable.</span>{' '}
              <strong>This is not evidence of zero demand.</strong>
            </>
          ) : (
            <>
              <span>No buyer stories have been collected for this study yet.</span>{' '}
              <strong>This is not evidence of zero demand.</strong>
            </>
          )}
        </EmptyState>
      </div>
    )
  }

  const threadSelection = unitDrilldown('threads', sample.threads)
  const messageSelection = unitDrilldown('messages', sample.messages)
  const threadUnconf = countUnits(sample.threads, filteredCounted)
  const messageUnconf = countUnits(sample.messages, filteredCounted)

  const sharePct = (count: number): string =>
    totalStories > 0 ? `${Math.round((count / totalStories) * 100)}%` : '0%'

  const hasUnknownRegionRow = sample.regions.some((row) => row.region.trim() === '')
  const sortedRegions = [...sample.regions].sort((a, b) => {
    if (a.region === '') return 1
    if (b.region === '') return -1
    return b.count.evidenceIds.length - a.count.evidenceIds.length || a.region.localeCompare(b.region)
  })

  return (
    <div className="stack" data-testid="research-panel-statistics">
      <div className="research-analysis-metrics" data-testid="research-stats-cards">
        <button
          type="button"
          className="research-stat-card"
          disabled={!threadSelection.evidenceIds.length}
          onClick={() => onDrilldown(threadSelection.label, threadSelection.evidenceIds, { units: threadSelection.units })}
          data-testid="research-stat-threads"
        >
          <strong>{sample.threads.length}</strong>
          <span>Source threads</span>
          <small>
            {threadUnconf.unconfirmed} <span>unconfirmed</span> · {threadUnconf.unconfirmedLabels} <span>unconfirmed labels</span>
          </small>
        </button>

        <button
          type="button"
          className="research-stat-card"
          disabled={!messageSelection.evidenceIds.length}
          onClick={() => onDrilldown(messageSelection.label, messageSelection.evidenceIds, { units: messageSelection.units })}
          data-testid="research-stat-messages"
        >
          <strong>{sample.messages.length}</strong>
          <span>Unique messages</span>
          <small>
            {messageUnconf.unconfirmed} <span>unconfirmed</span> · {messageUnconf.unconfirmedLabels} <span>unconfirmed labels</span>
          </small>
        </button>

        <button
          type="button"
          className="research-stat-card"
          disabled={sample.stories.evidenceIds.length === 0}
          onClick={() => onDrilldown('Selected stories', sample.stories.evidenceIds)}
          data-testid="research-stat-stories"
        >
          <strong>{sample.stories.evidenceIds.length}</strong>
          <span>Selected stories</span>
          <small>
            {sample.stories.unconfirmed} <span>stories with unconfirmed labels</span> · {sample.stories.unconfirmedLabels} <span>unconfirmed labels</span>
          </small>
        </button>
      </div>

      <Hint>
        <span>Counting unit below: story</span> (n = {totalStories} <span>included</span>).{' '}
        <span>Several messages in one thread or links to several assumptions never multiply the story count. No market share is extrapolated.</span>
      </Hint>
      {sample.pendingLabels.evidenceIds.length > 0 && <Hint>Stories with payment or scenario labels awaiting extraction are omitted from the corresponding breakdown until labelled.</Hint>}

      <Card title="Payment status">
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Payment status">
          <table className="table research-stats-table" data-testid="research-stats-payment">
            <thead>
              <tr>
                <th>Payment status</th>
                <th className="study-count">Stories</th>
                <th className="study-count">Unconfirmed labels</th>
                <th>Share of sample</th>
              </tr>
            </thead>
            <tbody>
              {PAYMENT_STATES.map((state) => {
                const bucket = sample.payment[state]
                const count = bucket.evidenceIds.length
                return (
                  <tr key={state} className={state === 'no_data' ? 'research-row-unknown' : undefined}>
                    <td>
                      <Badge tone={PAYMENT_TONE[state]}>{PAYMENT_LABELS[state]}</Badge>
                    </td>
                    <td className="study-count">
                      {count > 0 ? (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onDrilldown('Payment status', bucket.evidenceIds, { detail: PAYMENT_LABELS[state] })}
                          data-testid={`research-stats-payment-${state}`}
                        >
                          {count}
                        </button>
                      ) : (
                        <span className="muted">0</span>
                      )}
                    </td>
                    <td className="study-count">{bucket.unconfirmedLabels}</td>
                    <td>
                      <span className="research-share-bar" aria-hidden="true">
                        <span style={{ width: sharePct(count) }} />
                      </span>{' '}
                      <span className="muted small">{count} <span>of</span> {totalStories}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Story outcomes">
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Story outcomes">
          <table className="table research-stats-table" data-testid="research-stats-scenarios">
            <thead>
              <tr>
                <th>Scenario</th>
                <th className="study-count">Stories</th>
                <th className="study-count">Unconfirmed labels</th>
              </tr>
            </thead>
            <tbody>
              {STORY_SCENARIOS.map((scenario) => {
                const bucket = sample.scenarios[scenario]
                const count = bucket.evidenceIds.length
                return (
                  <tr key={scenario} className={scenario === 'other' ? 'research-row-unknown' : undefined}>
                    <td>{SCENARIO_LABELS[scenario]}</td>
                    <td className="study-count">
                      {count > 0 ? (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onDrilldown('Scenario', bucket.evidenceIds, { detail: SCENARIO_LABELS[scenario] })}
                          data-testid={`research-stats-scenario-${scenario}`}
                        >
                          {count}
                        </button>
                      ) : (
                        <span className="muted">0</span>
                      )}
                    </td>
                    <td className="study-count">{bucket.unconfirmedLabels}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Region">
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Region">
          <table className="table research-stats-table" data-testid="research-stats-regions">
            <thead>
              <tr>
                <th>Region</th>
                <th className="study-count">Stories</th>
                <th className="study-count">Unconfirmed labels</th>
              </tr>
            </thead>
            <tbody>
              {sortedRegions.map(({ region, count }) => {
                const unknown = region.trim() === ''
                return (
                  <tr key={region || '__unknown'} className={unknown ? 'research-row-unknown' : undefined}>
                    <td>
                      {unknown ? (
                        <>
                          <span>Region unknown</span>
                          {study.geography.trim() && (
                            <> — <span>not counted as</span> <span translate="no">{study.geography.trim()}</span></>
                          )}
                        </>
                      ) : (
                        <span translate="no">{region}</span>
                      )}
                    </td>
                    <td className="study-count">
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onDrilldown(unknown ? 'Region unknown' : 'Region', count.evidenceIds, unknown ? undefined : { detail: region, detailLiteral: true })}
                        data-testid={unknown ? 'research-stats-region-unknown' : `research-stats-region-${region}`}
                      >
                        {count.evidenceIds.length}
                      </button>
                    </td>
                    <td className="study-count">{count.unconfirmedLabels}</td>
                  </tr>
                )
              })}
              {!hasUnknownRegionRow && (
                <tr className="research-row-unknown">
                  <td>
                    <span>Region unknown</span>
                    {study.geography.trim() && (
                      <> — <span>not counted as</span> <span translate="no">{study.geography.trim()}</span></>
                    )}
                  </td>
                  <td className="study-count"><span className="muted">0</span></td>
                  <td className="study-count"><span className="muted">0</span></td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Unknowns and sample gaps">
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Unknowns and sample gaps">
          <table className="table research-stats-table" data-testid="research-stats-unknowns">
            <thead>
              <tr>
                <th>Unknown or gap</th>
                <th className="study-count">Stories</th>
                <th className="study-count">Unconfirmed labels</th>
              </tr>
            </thead>
            <tbody>
              {[
                { key: 'date', label: 'Date unknown', count: sample.unknownDate },
                { key: 'price', label: 'Price unknown (not treated as zero)', count: sample.unknownPrice },
                { key: 'messages', label: 'Message identity unknown', count: sample.unknownMessages },
                { key: 'pending', label: 'Labels awaiting extraction', count: sample.pendingLabels }
              ].map((row) => (
                <tr key={row.key} className="research-row-unknown">
                  <td>{row.label}</td>
                  <td className="study-count">
                    {row.count.evidenceIds.length > 0 ? (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onDrilldown(row.label, row.count.evidenceIds)}
                        data-testid={`research-stats-unknown-${row.key}`}
                      >
                        {row.count.evidenceIds.length}
                      </button>
                    ) : (
                      <span className="muted">0</span>
                    )}
                  </td>
                  <td className="study-count">{row.count.unconfirmedLabels}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sample.earliestDate && (
          <div className="muted small">
            <span>Source dates</span> · {sample.earliestDate.slice(0, 10)} – {sample.latestDate?.slice(0, 10)}
          </div>
        )}
      </Card>

      <div className="research-analysis-columns">
        <Card title="By origin">
          <div className="stack">
            {[
              { key: 'replies', label: 'Replies to your question', count: sample.replies },
              { key: 'found', label: 'Found discussions', count: sample.found },
              { key: 'manual', label: 'Manually added links', count: sample.manual }
            ].map((row) => (
              <div key={row.key} className="row research-kv-row">
                <span>{row.label}</span>
                {row.count.evidenceIds.length > 0 ? (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => onDrilldown(row.label, row.count.evidenceIds)}
                    data-testid={`research-stats-origin-${row.key}`}
                  >
                    {row.count.evidenceIds.length}
                  </button>
                ) : (
                  <span className="muted">0</span>
                )}
                <span className="small muted">{row.count.unconfirmedLabels} <span>unconfirmed labels</span></span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Owner work (pilot metrics)">
          <div className="stack">
            <div className="row research-kv-row">
              <span>Corrected labels</span>
              <strong>{metrics.correctedLabels}</strong>
            </div>
            <div className="row research-kv-row">
              <span>Label corrections recorded</span>
              <strong>{metrics.labelCorrectionEvents}</strong>
            </div>
            <div className="row research-kv-row">
              <span>Conclusions corrected</span>
              <strong>{metrics.correctedConclusions}</strong>
            </div>
            <div className="row research-kv-row">
              <span>Decision revisions</span>
              <strong>{metrics.decisionCorrections}</strong>
            </div>
          </div>
        </Card>
      </div>
    </div>
  )
}
