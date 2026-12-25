import { PAYMENT_STATES, STORY_SCENARIOS, type AnalysisResult, type AnalysisStory, type ResearchCount, type ResearchSample, type ResearchTheme } from '../../../../shared/research'
import { Badge, Disclosure, Hint } from '../../ui'
import { PAYMENT_LABELS, SCENARIO_LABELS, themeForCounts } from './labels'
import { CollectionIssues, PendingLabelsHint, References } from './Records'

function CountRow({ title, count, stories }: { title: string; count: ResearchCount; stories: AnalysisStory[] }) {
  return (
    <Disclosure title={title} aside={<span>{count.evidenceIds.length}</span>}>
      {count.evidenceIds.length ? <References ids={count.evidenceIds} stories={stories} /> : <Hint>No records in this sample.</Hint>}
    </Disclosure>
  )
}

interface SampleProps {
  sample: ResearchSample
  /** The stories the counts of the sample refer to. */
  stories: AnalysisStory[]
}

function SampleMetrics({ sample }: { sample: ResearchSample }) {
  return (
    <div className="research-analysis-metrics">
      <div><strong>{sample.stories.evidenceIds.length}</strong><span>Included stories</span></div>
      <div><strong>{sample.threads.length}</strong><span>Source threads</span></div>
      <div><strong>{sample.messages.length}</strong><span>Identified buyer messages</span></div>
    </div>
  )
}

/** Where and when the stories come from, and how many of them do not say. */
function SampleBounds({ sample, stories }: SampleProps) {
  return (
    <>
      {sample.regions.map(({ region, count }) => <CountRow key={region} title={region || 'Region unknown'} count={count} stories={stories} />)}
      {sample.earliestDate && <div className="muted small"><span>Source dates</span> · {sample.earliestDate.slice(0, 10)} – {sample.latestDate?.slice(0, 10)}</div>}
      <CountRow title="Date unknown" count={sample.unknownDate} stories={stories} />
      <CountRow title="Price unknown" count={sample.unknownPrice} stories={stories} />
    </>
  )
}

function OriginAndPayment({ sample, stories }: SampleProps) {
  return (
    <div className="stack">
      <h4>Story origin</h4>
      <CountRow title="Found discussions" count={sample.found} stories={stories} />
      <CountRow title="Linked-thread replies" count={sample.replies} stories={stories} />
      <CountRow title="Manually added links" count={sample.manual} stories={stories} />
      <h4>Payment status</h4>
      {PAYMENT_STATES.map((value) => <CountRow key={value} title={PAYMENT_LABELS[value]} count={sample.payment[value]} stories={stories} />)}
    </div>
  )
}

function OutcomesAndGaps({ sample, stories }: SampleProps) {
  return (
    <div className="stack">
      <h4>Story outcomes</h4>
      {STORY_SCENARIOS.map((value) => <CountRow key={value} title={SCENARIO_LABELS[value]} count={sample.scenarios[value]} stories={stories} />)}
      <h4>Sample bounds and gaps</h4>
      <SampleBounds sample={sample} stories={stories} />
      <CountRow title="Message identity unknown" count={sample.unknownMessages} stories={stories} />
      <CountRow title="Labels awaiting extraction" count={sample.pendingLabels} stories={stories} />
    </div>
  )
}

function ThemeSummary({ theme, stories }: { theme: ResearchTheme; stories: AnalysisStory[] }) {
  const { sample } = theme
  return (
    <div className="research-theme stack">
      <div className="row">
        <strong translate="no">{theme.title}</strong>
        <Badge>{sample.stories.evidenceIds.length} <span>stories</span></Badge>
      </div>
      <div className="muted small">{sample.threads.length} <span>source threads</span> · {sample.messages.length} <span>Identified buyer messages</span> · {Math.max(0, ...sample.threads.map((t) => t.evidenceIds.length))} <span>stories from the same thread at most</span></div>
      <CountRow title="Found discussions" count={sample.found} stories={stories} />
      <CountRow title="Linked-thread replies" count={sample.replies} stories={stories} />
      {sample.manual.evidenceIds.length > 0 && <CountRow title="Manually added links" count={sample.manual} stories={stories} />}
      {themeForCounts(theme).map(({ label, count, key }) => <CountRow key={key} title={label} count={count} stories={stories} />)}
      <CountRow title={theme.kind === 'assumption' ? 'Contradicting stories' : 'Alternatives and unconfirmed searches'} count={theme.counter} stories={stories} />
      <CountRow title="Unclear stories" count={theme.unclear} stories={stories} />
      <CountRow title="All theme sources" count={sample.stories} stories={stories} />
      <SampleBounds sample={sample} stories={stories} />
    </div>
  )
}

export function AnalysisSummary({ result }: { result: AnalysisResult }) {
  const { sample, stories, themes } = result
  return (
    <div className="stack" data-testid="research-analysis-summary">
      <SampleMetrics sample={sample} />
      <Hint>Counts describe the collected sample. A story may contain several messages and test several assumptions.</Hint>
      <PendingLabelsHint sample={sample} />
      {!sample.stories.evidenceIds.length && <Hint tone="warn">No included verifiable stories. There is insufficient evidence to assess demand.</Hint>}
      <div className="research-analysis-columns">
        <OriginAndPayment sample={sample} stories={stories} />
        <OutcomesAndGaps sample={sample} stories={stories} />
      </div>
      <CollectionIssues issues={result.collectionIssues} />
      <h4>Themes and assumptions</h4>
      {!themes.length && <Hint>No labelled themes yet.</Hint>}
      {themes.map((theme, i) => <ThemeSummary key={i} theme={theme} stories={stories} />)}
    </div>
  )
}
