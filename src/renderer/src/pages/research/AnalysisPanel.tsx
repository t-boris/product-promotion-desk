import { useState } from 'react'
import {
  PAYMENT_STATES, STORY_SCENARIOS, STANCES, STORY_LABELS,
  type AnalysisResult, type AnalysisStory, type AnalysisView, type DecisionStatus,
  type LabelReview, type LabelReviewInput, type ResearchCount, type ResearchDecision,
  type ResearchStudy, type StoryLabel
} from '../../../../shared/research'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Card, Disclosure, ErrorNote, Field, Hint, Loading, formatTime } from '../../ui'
import { AddressLink } from '../AddressLink'

const LABEL_NAMES: Record<StoryLabel, string> = {
  situation: 'Situation', difficulty: 'Difficulty', action: 'Action', outcome: 'Outcome', spending: 'Spending',
  payment: 'Payment status', price: 'Stated price', scenario: 'Scenario', theme: 'Theme'
}
const VALUE_NAMES: Record<string, string> = {
  paid: 'Completed payment', willing: 'Willing to pay', free: 'Free solution', no_data: 'No payment data',
  purchase: 'Described purchases', alternative: 'Alternative scenarios', search: 'Searches without confirmed deal', other: 'Other or unknown',
  for: 'For', against: 'Against', unclear: 'Unclear'
}
const REVIEW_NAMES: Record<LabelReview, string> = {
  unconfirmed: 'AI · not confirmed', confirmed: 'Confirmed by you', corrected: 'Corrected by you'
}
const ORIGIN_NAMES = { web_search: 'Web search', community: 'Chosen community', reply: 'Reply to your question', owner_link: 'Link you added' }

function References({ ids, stories }: { ids: string[]; stories: AnalysisStory[] }) {
  const wanted = new Set(ids)
  return (
    <ul className="study-history">
      {stories.filter((s) => wanted.has(s.evidence.id)).map(({ evidence }) => (
        <li key={evidence.id}>
          <Badge>{ORIGIN_NAMES[evidence.origin]}</Badge>{' '}
          <span translate="no">{evidence.summary}</span>{' '}
          <AddressLink url={evidence.url}>Open the original</AddressLink>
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
  const unconfirmedIds = new Set(stories.filter((s) => Object.values(s.reviews).includes('unconfirmed') || s.stances.some((a) => a.review === 'unconfirmed')).map((s) => s.evidence.id))
  const unitCount = (records: typeof sample.threads) => records.filter((r) => r.evidenceIds.some((id) => unconfirmedIds.has(id))).length
  const unitLabels = (records: typeof sample.threads) => {
    const ids = new Set(records.flatMap((r) => r.evidenceIds))
    return stories.filter((s) => ids.has(s.evidence.id)).reduce((n, s) => n + Object.values(s.reviews).filter((r) => r === 'unconfirmed').length +
      s.stances.filter((a) => a.review === 'unconfirmed').length, 0)
  }
  return (
    <div className="stack" data-testid="research-analysis-summary">
      <div className="research-analysis-metrics">
        <div><strong>{sample.stories.evidenceIds.length}</strong><span>Included stories</span><small>{sample.stories.unconfirmed} <span>stories with unconfirmed labels</span> · {sample.stories.unconfirmedLabels} <span>unconfirmed labels</span></small></div>
        <div><strong>{sample.threads.length}</strong><span>Source threads</span><small>{unitCount(sample.threads)} <span>unconfirmed</span> · {unitLabels(sample.threads)} <span>unconfirmed labels</span></small></div>
        <div><strong>{sample.messages.length}</strong><span>Identified buyer messages</span><small>{unitCount(sample.messages)} <span>unconfirmed</span> · {unitLabels(sample.messages)} <span>unconfirmed labels</span></small></div>
      </div>
      <Hint>Counts describe the collected sample. A story may contain several messages and test several assumptions.</Hint>
      {!sample.stories.evidenceIds.length && <Hint tone="warn">No included verifiable stories. There is insufficient evidence to assess demand.</Hint>}
      <div className="research-analysis-columns">
        <div className="stack">
          <h4>Story origin</h4>
          <CountRow title="Found discussions" count={sample.found} stories={stories} />
          <CountRow title="Linked-thread replies" count={sample.replies} stories={stories} />
          <CountRow title="Manually added links" count={sample.manual} stories={stories} />
          <h4>Payment status</h4>
          {PAYMENT_STATES.map((value) => <CountRow key={value} title={VALUE_NAMES[value]!} count={sample.payment[value]} stories={stories} />)}
        </div>
        <div className="stack">
          <h4>Story outcomes</h4>
          {STORY_SCENARIOS.map((value) => <CountRow key={value} title={VALUE_NAMES[value]!} count={sample.scenarios[value]} stories={stories} />)}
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
            {result.collectionIssues.map((issue, index) => <li key={index}><span translate="no">{issue.source}</span> · <span>{issue.status}</span> · <span>Question version</span> {issue.questionVersion}</li>)}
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
            <Badge tone="warn">{theme.sample.stories.unconfirmedLabels} <span>unconfirmed labels</span></Badge>
          </div>
          <div className="muted small">{theme.sample.threads.length} <span>source threads</span> · {theme.sample.messages.length} <span>Identified buyer messages</span> · {Math.max(0, ...theme.sample.threads.map((t) => t.evidenceIds.length))} <span>stories from the same thread at most</span></div>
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

function LabelEditor({ title, value, review, options, onReview, busy }: {
  title: string; value: string; review: LabelReview; options?: readonly string[]; onReview: (value?: string | null) => Promise<unknown>; busy: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  return (
    <div className="research-label">
      <div><span className="muted small">{title}</span><div>{value ? options ? <span>{VALUE_NAMES[value]}</span> : <span translate="no">{value}</span> : <span className="muted">Not stated</span>}</div></div>
      <Badge tone={review === 'unconfirmed' ? 'warn' : 'good'}>{REVIEW_NAMES[review]}</Badge>
      {editing ? (
        <form className="row research-label-edit" onSubmit={async (e) => { e.preventDefault(); if (await onReview(draft)) setEditing(false) }}>
          {options
            ? <select aria-label={title} className="input" value={draft} onChange={(e) => setDraft(e.target.value)}>{options.map((v) => <option key={v} value={v}>{VALUE_NAMES[v]}</option>)}</select>
            : <input aria-label={title} className="input" value={draft} onChange={(e) => setDraft(e.target.value)} />}
          <Button type="submit" variant="primary" disabled={busy}>Save</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : <div className="row">
        {review === 'unconfirmed' && <Button variant="quiet" disabled={busy} onClick={() => void onReview()}>Confirm</Button>}
        <Button variant="quiet" disabled={busy} onClick={() => { setDraft(value); setEditing(true) }}>Correct</Button>
        {review !== 'unconfirmed' && <Button variant="quiet" disabled={busy} onClick={() => void onReview(null)}>Revert to AI</Button>}
      </div>}
    </div>
  )
}

export function StoryLabels({ story, busy, onReview }: { story: AnalysisStory; busy: boolean; onReview: (input: LabelReviewInput) => Promise<unknown> }) {
  const values: Record<StoryLabel, string> = { ...story.evidence, payment: story.payment, price: story.price ?? '', scenario: story.scenario, theme: story.theme }
  return (
    <Disclosure title={story.evidence.title || story.evidence.summary} aside={<Badge tone={story.evidence.counts ? 'info' : 'warn'}>{story.evidence.counts ? 'Included' : 'Excluded from analysis'}</Badge>}>
      <div className="stack" data-testid="research-story-labels">
        <div className="row">
          <Badge>{ORIGIN_NAMES[story.evidence.origin]}</Badge>
          {story.questionVersion !== null && <span><span>Question version</span> {story.questionVersion}</span>}
          {!story.labelled && <Badge tone="warn">Labels awaiting extraction</Badge>}
          <AddressLink url={story.evidence.url}>Open the original</AddressLink>
        </div>
        {STORY_LABELS.map((label) => <LabelEditor key={label} title={LABEL_NAMES[label]} value={values[label]} review={story.reviews[label]} busy={busy}
          options={label === 'payment' ? PAYMENT_STATES : label === 'scenario' ? STORY_SCENARIOS : undefined}
          onReview={(value) => onReview({ label, expectedValue: values[label], value })} />)}
        {story.stances.map((stance) => <LabelEditor key={stance.id + ':' + stance.questionVersion} title={stance.statement} value={stance.stance}
          review={stance.review} options={STANCES} busy={busy}
          onReview={(value) => onReview({ label: 'stance', assumptionId: stance.id, questionVersion: stance.questionVersion, expectedValue: stance.stance, value })} />)}
      </div>
    </Disclosure>
  )
}

function DecisionForm({ study, view, onSaved }: { study: ResearchStudy; view: AnalysisView; onSaved: () => void }) {
  const latest: ResearchDecision | undefined = view.decisions[0]
  const [decision, setDecision] = useState(latest?.decision ?? '')
  const [nextTest, setNext] = useState(latest?.nextTest ?? '')
  const [correction, setCorrection] = useState(latest?.conclusionCorrection ?? '')
  const [save, saving] = useAction(async (status: DecisionStatus) => {
    await call('research.analysis.decide', {
      productId: study.productId, studyId: study.id,
      input: { expectedDecisionId: latest?.id ?? null, snapshotId: view.snapshots[0]?.id ?? null, status, decision, nextTest, conclusionCorrection: correction }
    })
    onSaved()
  })
  return (
    <Card title="Your decision">
      <form onSubmit={(e) => { e.preventDefault(); void save('decided') }}>
        {latest && <div className="row"><Badge tone={latest.status === 'insufficient' ? 'warn' : 'info'}>{latest.status === 'insufficient' ? 'Data insufficient' : latest.status === 'decided' ? 'Decision saved' : 'Decision open'}</Badge>
          <span className="muted small">{formatTime(latest.createdAt)} · <span>Question version</span> {latest.questionVersion}</span></div>}
        <Field label="Decision"><textarea className="input" rows={2} value={decision} onChange={(e) => setDecision(e.target.value)} /></Field>
        <Field label="Next test"><textarea className="input" rows={2} value={nextTest} onChange={(e) => setNext(e.target.value)} /></Field>
        {view.snapshots.length > 0 && <Field label="Correction to the conclusion (optional)"><textarea className="input" rows={2} value={correction} onChange={(e) => setCorrection(e.target.value)} /></Field>}
        <ErrorNote error={saving.error} />
        <div className="row study-form-actions">
          <Button variant="quiet" disabled={saving.busy} onClick={() => void save('insufficient')}>Mark data as insufficient</Button>
          {latest?.status === 'insufficient' && <Button variant="quiet" disabled={saving.busy} onClick={() => void save('open')}>Undo insufficient status</Button>}
          {view.snapshots.length > 0 && <Button disabled={saving.busy || !correction.trim()} onClick={() => void save(latest?.status ?? 'open')}>Save conclusion correction</Button>}
          <Button type="submit" variant="primary" disabled={saving.busy || !decision.trim() || !nextTest.trim()}>Save decision</Button>
        </div>
      </form>
    </Card>
  )
}

export function AnalysisPanel({ study }: { study: ResearchStudy }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.analysis', ref, ['research'])
  const [review, reviewing] = useAction(async (evidenceId: string, input: LabelReviewInput) => {
    await call('research.analysis.review', { ...ref, evidenceId, input })
    query.reload()
    return true
  })
  const [recalculate, calculating] = useAction(async () => {
    await call('research.analysis.recalculate', { ...ref, version: study.version })
    query.reload()
  })
  if (query.error) return <ErrorNote error={query.error} />
  if (!query.data) return <Loading what="Loading analysis" />
  const view = query.data
  const saved = view.snapshots[0]
  return (
    <>
      <Card title="Story labels">
        <Hint>AI labels are included immediately. Confirm or correct any field to preserve your review.</Hint>
        <ErrorNote error={reviewing.error} />
        {!view.current.stories.length && <Hint>No stories to label yet.</Hint>}
        {view.current.stories.map((story) => <StoryLabels key={story.evidence.id} story={story} busy={reviewing.busy}
          onReview={(input) => review(story.evidence.id, input)} />)}
        <div className="row muted small">
          <span>{view.metrics.correctedLabels} <span>corrected labels</span></span>
          <span>{view.metrics.labelCorrectionEvents} <span>label corrections recorded</span></span>
          <span>{view.metrics.correctedConclusions} <span>corrected conclusions</span></span>
          <span>{view.metrics.decisionCorrections} <span>decision revisions</span></span>
        </div>
      </Card>
      <Card title="Research conclusions" actions={<Button variant="primary" disabled={study.paused || study.stage === 'ended' || calculating.busy} onClick={() => void recalculate()} data-testid="research-recalculate">
        {calculating.busy ? 'Calculating…' : saved ? 'Recalculate' : 'Calculate conclusion'}
      </Button>}>
        <ErrorNote error={calculating.error} />
        {saved && study.summaryStale && <Hint tone="warn">Saved conclusion needs review. Recalculate using the current evidence.</Hint>}
        {saved
          ? <div className="muted small"><span>Saved conclusion</span> · {formatTime(saved.createdAt)} · <span>Question version</span> {saved.result.questionVersion}</div>
          : <Hint>Current evidence preview. Calculate to save a conclusion snapshot.</Hint>}
        <AnalysisSummary result={saved?.result ?? view.current} />
        {saved && study.summaryStale && <Disclosure title="Current evidence preview"><AnalysisSummary result={view.current} /></Disclosure>}
        {view.snapshots.length > 1 && <Disclosure title="Earlier analysis snapshots" aside={String(view.snapshots.length - 1)}>
          {view.snapshots.slice(1).map((snapshot) => <Disclosure key={snapshot.id} title={formatTime(snapshot.createdAt)}><AnalysisSummary result={snapshot.result} /></Disclosure>)}
        </Disclosure>}
      </Card>
      <DecisionForm key={view.decisions[0]?.id ?? 'new'} study={study} view={view} onSaved={query.reload} />
    </>
  )
}
