import { PAYMENT_STATES, STORY_SCENARIOS, type AnalysisResult, type AnalysisStory, type ResearchCount } from '../../../../shared/research'
import { effectiveStoryOrigin, countStories, countUnits } from '../../../../shared/research-filters'
import { Badge, Disclosure, Hint } from '../../ui'
import { ORIGIN_LABELS, PAYMENT_LABELS, SCENARIO_LABELS, CollectionIssue, EvidenceSummary, ResearchAddressLink } from './labels'

function References({ ids, stories }: { ids: string[]; stories: AnalysisStory[] }) {
  const wanted = new Set(ids)
  return (
    <ul className="study-history">
      {stories.filter((s) => wanted.has(s.evidence.id)).map((story) => (
        <li key={story.evidence.id}>
          <Badge>{ORIGIN_LABELS[effectiveStoryOrigin(story)]}</Badge>{' '}
          <EvidenceSummary text={story.evidence.summary} />{' '}
          <ResearchAddressLink url={story.evidence.url} />
        </li>
      ))}
    </ul>
  )
}

function CountRow({ title, count, stories }: { title: string; count: ResearchCount; stories: AnalysisStory[] }) {
  return (
    <Disclosure title={title} aside={<span>{count.evidenceIds.length} · {count.unconfirmedLabels} <span>unconfirmed labels</span></span>}>
      {count.evidenceIds.length ? <References ids={count.evidenceIds} stories={stories} /> : <Hint>No records in this sample.</Hint>}
    </Disclosure>
  )
}

export function AnalysisSummary({ result }: { result: AnalysisResult }) {
  const { sample, stories, themes } = result
  const threadCounts = countUnits(sample.threads, stories)
  const messageCounts = countUnits(sample.messages, stories)
  return (
    <div className="stack" data-testid="research-analysis-summary">
      <div className="research-analysis-metrics">
        <div><strong>{sample.stories.evidenceIds.length}</strong><span>Included stories</span><small>{sample.stories.unconfirmed} <span>stories with unconfirmed labels</span> · {sample.stories.unconfirmedLabels} <span>unconfirmed labels</span></small></div>
        <div><strong>{sample.threads.length}</strong><span>Source threads</span><small>{threadCounts.unconfirmed} <span>unconfirmed</span> · {threadCounts.unconfirmedLabels} <span>unconfirmed labels</span></small></div>
        <div><strong>{sample.messages.length}</strong><span>Identified buyer messages</span><small>{messageCounts.unconfirmed} <span>unconfirmed</span> · {messageCounts.unconfirmedLabels} <span>unconfirmed labels</span></small></div>
      </div>
      <Hint>Counts describe the collected sample. A story may contain several messages and test several assumptions.</Hint>
      {sample.pendingLabels.evidenceIds.length > 0 && <Hint>Stories with payment or scenario labels awaiting extraction are omitted from the corresponding breakdown until labelled.</Hint>}
      {!sample.stories.evidenceIds.length && <Hint tone="warn">No included verifiable stories. There is insufficient evidence to assess demand.</Hint>}
      <div className="research-analysis-columns">
        <div className="stack">
          <h4>Story origin</h4>
          <CountRow title="Found discussions" count={sample.found} stories={stories} />
          <CountRow title="Linked-thread replies" count={sample.replies} stories={stories} />
          <CountRow title="Manually added links" count={sample.manual} stories={stories} />
          <h4>Payment status</h4>
          {PAYMENT_STATES.map((value) => <CountRow key={value} title={PAYMENT_LABELS[value]} count={sample.payment[value]} stories={stories} />)}
        </div>
        <div className="stack">
          <h4>Story outcomes</h4>
          {STORY_SCENARIOS.map((value) => <CountRow key={value} title={SCENARIO_LABELS[value]} count={sample.scenarios[value]} stories={stories} />)}
          <h4>Sample bounds and gaps</h4>
          {sample.regions.map(({ region, count }) => <CountRow key={region} title={region || 'Region unknown'} count={count} stories={stories} />)}
          {sample.earliestDate && <div className="muted small"><span>Source dates</span> · {sample.earliestDate.slice(0, 10)} – {sample.latestDate?.slice(0, 10)}</div>}
          <CountRow title="Date unknown" count={sample.unknownDate} stories={stories} />
          <CountRow title="Price unknown" count={sample.unknownPrice} stories={stories} />
          <CountRow title="Message identity unknown" count={sample.unknownMessages} stories={stories} />
          <CountRow title="Labels awaiting extraction" count={sample.pendingLabels} stories={stories} />
        </div>
      </div>
      {result.collectionIssues.length > 0 && (
        <div className="stack">
          <Hint tone="warn">Some sources could not be collected completely. The successful evidence is retained.</Hint>
          <ul className="study-history">
            {result.collectionIssues.map((issue, index) => <li key={index}><CollectionIssue {...issue} /></li>)}
          </ul>
        </div>
      )}
      <h4>Themes and assumptions</h4>
      {!themes.length && <Hint>No labelled themes yet.</Hint>}
      {themes.map((theme, i) => (
        <div className="research-theme stack" key={i}>
          <div className="row">
            <strong translate="no">{theme.title}</strong>
            <Badge>{theme.sample.stories.evidenceIds.length} <span>stories</span></Badge>
            {theme.kind === 'topic' && <Badge>{countStories(stories.filter((story) => theme.sample.stories.evidenceIds.includes(story.evidence.id)), 'theme').unconfirmedLabels} <span>unconfirmed theme labels</span></Badge>}
            <Badge tone="warn">{theme.sample.stories.unconfirmedLabels} <span>unconfirmed labels</span></Badge>
          </div>
          <div className="muted small">{theme.sample.threads.length} <span>source threads</span> ({countUnits(theme.sample.threads, stories).unconfirmedLabels} <span>unconfirmed labels</span>) · {theme.sample.messages.length} <span>Identified buyer messages</span> ({countUnits(theme.sample.messages, stories).unconfirmedLabels} <span>unconfirmed labels</span>) · {Math.max(0, ...theme.sample.threads.map((t) => t.evidenceIds.length))} <span>stories from the same thread at most</span></div>
          <CountRow title="Found discussions" count={theme.sample.found} stories={stories} />
          <CountRow title="Linked-thread replies" count={theme.sample.replies} stories={stories} />
          {theme.sample.manual.evidenceIds.length > 0 && <CountRow title="Manually added links" count={theme.sample.manual} stories={stories} />}
          <CountRow title={theme.kind === 'assumption' ? 'Supporting stories' : 'Paid or willing stories'} count={theme.support} stories={stories} />
          <CountRow title={theme.kind === 'assumption' ? 'Contradicting stories' : 'Alternatives and unconfirmed searches'} count={theme.counter} stories={stories} />
          <CountRow title="Unclear stories" count={theme.unclear} stories={stories} />
          <CountRow title="All theme sources" count={theme.sample.stories} stories={stories} />
          {theme.sample.regions.map(({ region, count }) => <CountRow key={region} title={region || 'Region unknown'} count={count} stories={stories} />)}
          {theme.sample.earliestDate && <div className="muted small"><span>Source dates</span> · {theme.sample.earliestDate.slice(0, 10)} – {theme.sample.latestDate?.slice(0, 10)}</div>}
          <CountRow title="Date unknown" count={theme.sample.unknownDate} stories={stories} />
          <CountRow title="Price unknown" count={theme.sample.unknownPrice} stories={stories} />
        </div>
      ))}
    </div>
  )
}
