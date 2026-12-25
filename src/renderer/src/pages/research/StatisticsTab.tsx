import type { ReactNode } from 'react'
import type { AnalysisStory, AnalysisView, ResearchSample, StudyDetail } from '../../../../shared/research'
import { emptySetReason, unitDrilldown, type ResearchFilters } from '../../../../shared/research-filters'
import { Card, Hint } from '../../ui'
import { StatisticsEmpty } from './StatisticsEmpty'
import { CountOrZero, GapsTable, PaymentTable, RegionTable, ScenarioTable, type OnDrilldown } from './StatisticsTables'

interface StatisticsTabProps {
  study: StudyDetail
  allStories: AnalysisStory[]
  filteredCounted: AnalysisStory[]
  sample: ResearchSample
  metrics: AnalysisView['metrics']
  filters: ResearchFilters
  onDrilldown: OnDrilldown
  onClearFilters: () => void
  onShowIncluded: () => void
  onFindStories: () => void
}

export function StatisticsTab({
  study, allStories, filteredCounted, sample, metrics, filters, onDrilldown, onClearFilters, onShowIncluded, onFindStories
}: StatisticsTabProps) {
  const reason = emptySetReason(allStories, filteredCounted, filters)
  if (reason) {
    return (
      <StatisticsEmpty reason={reason} allStories={allStories} filters={filters}
        onClearFilters={onClearFilters} onShowIncluded={onShowIncluded} onFindStories={onFindStories} />
    )
  }

  return (
    <div className="stack" data-testid="research-panel-statistics">
      <SampleSize sample={sample} onDrilldown={onDrilldown} />
      <Hint>
        <span>Counting unit below: story</span> (n = {sample.stories.evidenceIds.length} <span>included</span>).{' '}
        <span>Several messages in one thread or links to several assumptions never multiply the story count. No market share is extrapolated.</span>
      </Hint>
      {sample.pendingLabels.evidenceIds.length > 0 && <Hint>Stories with payment or scenario labels awaiting extraction are omitted from the corresponding breakdown until labelled.</Hint>}

      <PaymentTable sample={sample} onDrilldown={onDrilldown} />
      <ScenarioTable sample={sample} onDrilldown={onDrilldown} />
      <RegionTable sample={sample} geography={study.geography} onDrilldown={onDrilldown} />
      <GapsTable sample={sample} onDrilldown={onDrilldown} />

      <div className="research-analysis-columns">
        <OriginCounts sample={sample} onDrilldown={onDrilldown} />
        <OwnerWork metrics={metrics} />
      </div>
    </div>
  )
}

/** How much was read: threads, the messages in them, and the stories they hold. */
function SampleSize({ sample, onDrilldown }: { sample: ResearchSample; onDrilldown: OnDrilldown }) {
  const threads = unitDrilldown('threads', sample.threads)
  const messages = unitDrilldown('messages', sample.messages)
  const stories = sample.stories.evidenceIds
  return (
    <div className="research-analysis-metrics" data-testid="research-stats-cards">
      <StatCard label="Source threads" count={sample.threads.length} disabled={!threads.evidenceIds.length} testId="research-stat-threads"
        onPress={() => onDrilldown(threads.label, threads.evidenceIds, { units: threads.units })} />
      <StatCard label="Unique messages" count={sample.messages.length} disabled={!messages.evidenceIds.length} testId="research-stat-messages"
        onPress={() => onDrilldown(messages.label, messages.evidenceIds, { units: messages.units })} />
      <StatCard label="Selected stories" count={stories.length} disabled={stories.length === 0} testId="research-stat-stories"
        onPress={() => onDrilldown('Selected stories', stories)} />
    </div>
  )
}

function StatCard({ label, count, disabled, testId, onPress }: {
  label: string; count: number; disabled: boolean; testId: string; onPress: () => void
}) {
  return (
    <button type="button" className="research-stat-card" disabled={disabled} onClick={onPress} data-testid={testId}>
      <strong>{count}</strong>
      <span>{label}</span>
    </button>
  )
}

function LabelledValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row research-kv-row">
      <span>{label}</span>
      {children}
    </div>
  )
}

function OriginCounts({ sample, onDrilldown }: { sample: ResearchSample; onDrilldown: OnDrilldown }) {
  const origins = [
    { key: 'replies', label: 'Replies to your question', count: sample.replies },
    { key: 'found', label: 'Found discussions', count: sample.found },
    { key: 'manual', label: 'Manually added links', count: sample.manual }
  ]
  return (
    <Card title="By origin">
      <div className="stack">
        {origins.map(({ key, label, count }) => (
          <LabelledValue key={key} label={label}>
            <CountOrZero count={count.evidenceIds.length} testId={`research-stats-origin-${key}`} onPress={() => onDrilldown(label, count.evidenceIds)} />
          </LabelledValue>
        ))}
      </div>
    </Card>
  )
}

function OwnerWork({ metrics }: { metrics: AnalysisView['metrics'] }) {
  return (
    <Card title="Owner work (pilot metrics)">
      <div className="stack">
        <LabelledValue label="Corrected labels"><strong>{metrics.correctedLabels}</strong></LabelledValue>
        <LabelledValue label="Label corrections recorded"><strong>{metrics.labelCorrectionEvents}</strong></LabelledValue>
        <LabelledValue label="Conclusions corrected"><strong>{metrics.correctedConclusions}</strong></LabelledValue>
        <LabelledValue label="Decision revisions"><strong>{metrics.decisionCorrections}</strong></LabelledValue>
      </div>
    </Card>
  )
}
