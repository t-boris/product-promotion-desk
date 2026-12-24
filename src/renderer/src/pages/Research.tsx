import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ResearchStage, ResearchStudy, StudyDetail, StudyPost } from '../../../shared/research'
import {
  DEFAULT_RESEARCH_FILTERS,
  computeFilteredAssumptions,
  computeFilteredSample,
  computeFilteredThemes,
  filterAnswerStories,
  filterCountedStories,
  type ResearchDrilldown,
  type ResearchDrilldownOptions,
  type ResearchFilters
} from '../../../shared/research-filters'
import type { Id, Product } from '../../../shared/types'
import { call, useAction, useQuery } from '../hooks'
import { usePaging } from '../list-paging'
import { AiProgressPanel } from '../AiProgress'
import {
  RESEARCH_NEW_HREF,
  RESEARCH_TABS,
  parseResearchHash,
  researchHref,
  searchPlanAsked,
  storyAsked,
  type ResearchTab
} from '../route'
import { tabAfterKey } from '../tab-keys'
import { useHash } from '../use-hash'
import {
  Badge,
  Button,
  Card,
  ConfirmAction,
  Disclosure,
  EmptyState,
  ErrorNote,
  Hint,
  Loading,
  ObjectHeader,
  formatTime
} from '../ui'
import { ProductScreen } from './ProductScreen'
import { ShowMore } from './ShowMore'
import { STATE_LABEL, STATE_TONE } from './review/labels'
import { AnswersTab } from './research/AnswersTab'
import { AssumptionsTab } from './research/AssumptionsTab'
import { ConclusionsTab } from './research/ConclusionsTab'
import { CustomerAnswers } from './research/CustomerAnswers'
import { studyStoppedReason } from './research/labels'
import { QuestionsTab } from './research/QuestionsTab'
import { SharedFilterBar } from './research/SharedFilterBar'
import { StatisticsTab } from './research/StatisticsTab'
import { STAGE_LABELS, StudyForm } from './research/StudyForm'
import './research.css'

const TAB_LABELS: Record<ResearchTab, string> = {
  assumptions: 'Assumptions',
  questions: 'Questions',
  answers: 'Answers',
  statistics: 'Statistics',
  conclusions: 'Conclusions'
}

const PROGRESS_STAGES: readonly ResearchStage[] = ['question', 'search', 'own_question', 'replies', 'summary', 'decision']

export function ResearchPage() {
  return (
    <ProductScreen title="Research" subtitle="Ask a question about your buyers, collect their stories and record what you decide" nextStage={false}>
      {(product) => <Studies product={product} />}
    </ProductScreen>
  )
}

// ProductScreen keys the entire subtree by product. Switching products unmounts the previous study,
// loads only the product-scoped study and resets all filters, drill-downs and forms.
function Studies({ product }: { product: Product }) {
  const route = parseResearchHash(useHash())
  const studies = useQuery('research.list', { productId: product.id }, ['research'])

  if (route.creating) {
    return (
      <StudyForm
        productId={product.id}
        onCancel={() => (window.location.hash = researchHref())}
        onSaved={(id) => { studies.reload(); window.location.hash = researchHref(id, 'assumptions') }}
      />
    )
  }

  if (route.studyId) {
    // The product-scoped detail route is authoritative. The list may be stale immediately after creation.
    return <StudyWorkspace key={`${product.id}:${route.studyId}`} product={product} studyId={route.studyId} tab={route.tab} />
  }

  return (
    <StudyList
      studies={studies.data}
      error={studies.error}
      onOpen={(id) => (window.location.hash = researchHref(id, 'assumptions'))}
      onNew={() => (window.location.hash = RESEARCH_NEW_HREF)}
    />
  )
}

function StudyList({
  studies,
  error,
  onOpen,
  onNew
}: {
  studies: ResearchStudy[] | undefined
  error: string | null
  onOpen: (id: Id) => void
  onNew: () => void
}) {
  const add = (
    <Button variant="primary" icon="plus" onClick={onNew} data-testid="research-new">
      New study
    </Button>
  )
  if (error) return <ErrorNote error={error} />
  if (!studies) return <Loading what="Loading studies" />
  if (!studies.length) {
    return (
      <EmptyState title="No studies yet" art="list" action={add}>
        Start with a question about your buyers. You can add the audience and the decision later.
      </EmptyState>
    )
  }
  return <StudyTable studies={studies} add={add} onOpen={onOpen} />
}

/** The studies of the product, a page at a time like every long list of the application. */
function StudyTable({ studies, add, onOpen }: { studies: ResearchStudy[]; add: ReactNode; onOpen: (id: Id) => void }) {
  const paged = usePaging(studies, '')
  return (
    <div className="stack">
      <Card title="Studies" actions={add}>
        <div className="research-table-wrap" tabIndex={0} role="region" aria-label="Studies">
          <table className="table study-list" data-testid="research-list">
            <thead>
              <tr>
                <th>Question</th>
                <th>Stage</th>
                <th className="study-count">New replies</th>
                <th>Last update</th>
              </tr>
            </thead>
            <tbody>
              {paged.visible.map((study) => (
                <tr key={study.id}>
                  <td>
                    <button className="link-btn" translate="no" onClick={() => onOpen(study.id)}>
                      {study.question}
                    </button>
                  </td>
                  <td><StudyStatus study={study} /></td>
                  <td className="study-count">{study.newReplies}</td>
                  <td className="muted">{formatTime(study.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ShowMore hidden={paged.hidden} total={paged.total} onMore={paged.more} testId="research-list-more" />
      </Card>
      <Hint>
        Studies belong to this product only. A study of another product is never listed here, even when it shares an account.
      </Hint>
    </div>
  )
}

function StudyStatus({ study }: { study: ResearchStudy }) {
  return (
    <div className="row">
      <Badge tone={study.stage === 'ended' ? 'neutral' : 'info'}>{STAGE_LABELS[study.stage]}</Badge>
      {study.paused && <Badge tone="warn">Paused</Badge>}
      {study.summaryStale && <Badge tone="warn">Summary needs review</Badge>}
    </div>
  )
}

function StudyWorkspace({ product, studyId, tab }: { product: Product; studyId: Id; tab: ResearchTab }) {
  const ref = { productId: product.id, studyId }
  const detail = useQuery('research.get', ref, ['research', 'opportunities', 'channels', 'accounts'])
  const analysis = useQuery('research.analysis', ref, ['research'])
  const evidence = useQuery('research.evidence', ref, ['research'])
  const replies = useQuery('research.replies', ref, ['research', 'channels', 'accounts'])

  const [editing, setEditing] = useState<StudyDetail | null>(null)
  const [filters, setFilters] = useState<ResearchFilters>(DEFAULT_RESEARCH_FILTERS)
  const [drilldown, setDrilldown] = useState<ResearchDrilldown | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [saved, setSaved] = useState(false)

  // A link to one story (the assistant names its basis with such links) selects exactly that story.
  const hash = useHash()
  const story = storyAsked(hash)
  const planAsked = searchPlanAsked(hash)
  useEffect(() => {
    if (planAsked) setSearchOpen(true)
  }, [planAsked])
  useEffect(() => {
    if (story) setDrilldown({ label: 'Story the assistant refers to', evidenceIds: [story] })
  }, [story])

  const reloadAll = (): void => {
    detail.reload()
    analysis.reload()
    evidence.reload()
    replies.reload()
  }

  const [pause, pausing] = useAction(async (paused: boolean) => {
    await call('research.setPaused', { ...ref, paused })
    reloadAll()
  })
  const [remove, removing] = useAction(async () => {
    await call('research.delete', ref)
    window.location.hash = researchHref()
  })
  const [cancel, cancelling] = useAction(async (post: StudyPost) => {
    await call('research.cancelScheduled', { ...ref, opportunityId: post.opportunityId, scheduledAt: post.scheduledAt })
    reloadAll()
  })
  const [refreshReplies, refreshingReplies] = useAction(async () => {
    await call('research.replies.refresh', ref)
    reloadAll()
  })

  const study = detail.data
  const analysisView = analysis.data

  const selectedSnapshot = drilldown?.snapshotId
    ? analysisView?.snapshots.find((snapshot) => snapshot.id === drilldown.snapshotId)
    : undefined
  const allStories = analysisView?.current.stories ?? []
  const filteredCounted = useMemo(
    () => filterCountedStories(allStories, filters),
    [allStories, filters]
  )
  const visibleAnswers = useMemo(
    () => drilldown?.snapshotId
      ? (selectedSnapshot?.result.stories ?? []).filter((story) => drilldown.evidenceIds.includes(story.evidence.id))
      : filterAnswerStories(allStories, filters, drilldown),
    [allStories, filters, drilldown, selectedSnapshot]
  )
  const filteredSample = useMemo(
    () => (analysisView ? computeFilteredSample(analysisView.current.sample, filteredCounted) : null),
    [analysisView, filteredCounted]
  )
  const filteredAssumptions = useMemo(
    () => (analysisView ? computeFilteredAssumptions(analysisView.current.assumptions, filteredCounted) : []),
    [analysisView, filteredCounted]
  )
  const filteredThemes = useMemo(
    () => (analysisView ? computeFilteredThemes(analysisView.current, filteredCounted) : []),
    [analysisView, filteredCounted]
  )

  const back = (
    <Button variant="quiet" onClick={() => (window.location.hash = researchHref())} data-testid="research-back">
      All studies
    </Button>
  )

  if (detail.error) return <EmptyState title="Study unavailable" art="list" action={back}>This study could not be opened for the selected product.</EmptyState>
  if (!study) return <Loading what="Loading study" />
  if (editing) {
    return (
      <StudyForm
        productId={product.id}
        study={editing}
        onCancel={() => setEditing(null)}
        onSaved={() => {
          setEditing(null)
          setSaved(true)
          reloadAll()
        }}
      />
    )
  }

  const busy = pausing.busy || cancelling.busy || refreshingReplies.busy || removing.busy
  const stopped = studyStoppedReason(study)
  const audienceLine = [study.audience, study.geography, study.language, study.period].filter(Boolean).join(' · ')
  const stageIndex = PROGRESS_STAGES.indexOf(study.stage)
  const hasThreads = (replies.data?.threads.length ?? 0) > 0
  const totalIncluded = analysisView?.current.sample.stories.evidenceIds.length ?? 0

  // What stands where the numbers would be while there is no analysis: the wait, or the failure with the way to ask again.
  const analysisGate = analysis.error ? (
    <div className="stack" data-testid="research-analysis-failed">
      <Hint tone="warn">The analysis could not be loaded, so the counts and labels are not shown.</Hint>
      <div>
        <Button onClick={analysis.reload} data-testid="research-analysis-retry">Retry analysis</Button>
      </div>
    </div>
  ) : (
    <Loading what="Loading analysis" />
  )

  const selectTab = (next: ResearchTab): void => {
    window.location.hash = researchHref(study.id, next)
  }

  const openDrilldown = (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions): void => {
    setDrilldown({ label, evidenceIds, ...options })
    selectTab('answers')
  }

  const handleFilterChange = (next: ResearchFilters): void => {
    setDrilldown(null)
    setFilters(next)
  }

  const handleContinueToConclusions = async (): Promise<void> => {
    if (study.stage !== 'summary' && study.stage !== 'decision' && study.stage !== 'ended') {
      await call('research.update', { ...ref, version: study.version, changes: { stage: 'summary' } })
      reloadAll()
    }
    setSearchOpen(false)
    selectTab('conclusions')
  }

  return (
    <div className="stack study-card" data-testid="research-card">
      <div className="row research-crumb-row">
        {back}
        <span className="muted small" translate="no">{product.name}</span>
      </div>

      <div className="study-head" data-testid="research-study-header">
        <ObjectHeader
          title={<span translate="no">{study.question}</span>}
          actions={
            <>
              <Button
                disabled={busy}
                onClick={() => {
                  setSearchOpen(true)
                  selectTab('answers')
                }}
                data-testid="research-action-find"
              >
                Find stories
              </Button>
              <Button disabled={busy} onClick={() => selectTab('questions')} data-testid="research-action-ask">
                Ask a question
              </Button>
              {hasThreads && (
                <Button
                  disabled={busy || !!stopped}
                  onClick={() => void refreshReplies()}
                  data-testid="research-action-refresh"
                >
                  Refresh replies
                </Button>
              )}
              <Button
                icon={study.paused ? 'play' : 'pause'}
                disabled={busy}
                onClick={() => void pause(!study.paused)}
                data-testid="research-pause"
              >
                {study.paused ? 'Resume' : 'Pause'}
              </Button>
              <Button disabled={busy} onClick={() => { setSaved(false); setEditing(study) }} data-testid="research-edit">
                Edit study
              </Button>
              <ConfirmAction
                label="Delete study"
                question="Delete this study for good? Its question, search plan, found stories with their labels, conclusions, decisions and drafts are deleted and cannot be brought back. Nothing on any site is touched."
                confirmLabel="Delete study"
                busyLabel="Deleting"
                variant="quiet"
                disabled={busy}
                onConfirm={() => remove()}
                testId="research-delete"
                confirmTestId="research-delete-confirm"
              />
            </>
          }
        />

        {stopped && <Hint tone="warn" data-testid="research-stopped-reason">{stopped}</Hint>}

        <dl className="study-header-meta" data-testid="research-header-meta">
          <div>
            <dt className="muted small">Product</dt>
            <dd translate="no">{product.name}</dd>
          </div>
          <div>
            <dt className="muted small">Goal (decision)</dt>
            <dd>{study.pendingDecision ? <span translate="no">{study.pendingDecision}</span> : <span className="muted">Not stated</span>}</dd>
          </div>
          <div>
            <dt className="muted small">Audience</dt>
            <dd>{audienceLine ? <span translate="no">{audienceLine}</span> : <span className="muted">Not stated</span>}</dd>
          </div>
          <div data-testid="research-header-condition">
            <dt className="muted small">What would change your mind</dt>
            <dd>{study.changeCondition ? <span translate="no">{study.changeCondition}</span> : <span className="muted">Not stated</span>}</dd>
          </div>
          <div>
            <dt className="muted small">Status</dt>
            <dd><StudyStatus study={study} /></dd>
          </div>
          <div>
            <dt className="muted small">New replies</dt>
            <dd data-testid="research-header-replies">{study.newReplies}</dd>
          </div>
          <div>
            <dt className="muted small">Last update</dt>
            <dd>{formatTime(study.updatedAt)}</dd>
          </div>
        </dl>

        <ol className="research-stages" aria-label="Study stages">
          {PROGRESS_STAGES.map((stage, index) => {
            const done = study.stage === 'ended' || (stageIndex >= 0 && index < stageIndex)
            const current = study.stage === stage
            return (
              <li key={stage} className={current ? 'cur' : done ? 'done' : undefined} aria-current={current ? 'step' : undefined}>
                {STAGE_LABELS[stage]}
              </li>
            )
          })}
          {study.stage === 'ended' && (
            <li className="cur" aria-current="step">{STAGE_LABELS.ended}</li>
          )}
        </ol>
      </div>

      {saved && <Hint role="status">Study changes saved.</Hint>}
      {refreshingReplies.busy && <><Hint>Refreshing replies…</Hint><AiProgressPanel subject={studyId} /></>}
      <ErrorNote error={removing.error ?? pausing.error ?? cancelling.error ?? refreshingReplies.error ?? analysis.error ?? evidence.error ?? replies.error} />

      {analysisView?.labelIssue && <Hint tone="warn">{analysisView.labelIssue}</Hint>}

      {study.summaryStale && (
        <div className="row research-stale-bar">
          <Hint tone="warn">
            {study.summaryVersion !== study.version
              ? 'The question changed. Review the summary against the new wording.'
              : 'The evidence has changed since the last summary.'}
          </Hint>
          {tab !== 'conclusions' && (
            <Button variant="quiet" onClick={() => selectTab('conclusions')}>
              Open Conclusions
            </Button>
          )}
        </div>
      )}
      {study.scheduledPosts.length > 0 && (
        <Card title="Scheduled sends">
          <Hint tone="warn">Pausing the study leaves these sends on the schedule.</Hint>
          {study.scheduledPosts.map((post) => (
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
                onConfirm={() => cancel(post)}
                testId="research-cancel-send"
              />
            </div>
          ))}
        </Card>
      )}

      {study.history.length > 1 && (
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
      )}

      <div className="research-study-nav">
        <div className="tabs research-tabs" role="tablist" aria-label="Study sections">
          {RESEARCH_TABS.map((id) => {
            const selected = tab === id
            const tabBadge = !analysisView
              ? null
              : id === 'assumptions'
                ? filteredAssumptions.length
                : id === 'answers'
                  ? visibleAnswers.length
                  : null
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`research-tab-${id}`}
                aria-selected={selected}
                aria-controls={`research-panel-${id}`}
                tabIndex={selected ? 0 : -1}
                className={`tab research-tab${selected ? ' active' : ''}`}
                onClick={() => selectTab(id)}
                onKeyDown={(event) => {
                  const next = tabAfterKey(RESEARCH_TABS, id, event.key)
                  if (next === null) return
                  event.preventDefault()
                  selectTab(next)
                  document.getElementById(`research-tab-${next}`)?.focus()
                }}
                data-testid={`research-tab-${id}`}
              >
                <span>{TAB_LABELS[id]}</span>
                {tabBadge !== null && (
                  <span className="research-tab-count" data-testid={`research-tab-count-${id}`}>
                    {tabBadge}
                  </span>
                )}
                {id === 'conclusions' && study.summaryStale && (
                  <span className="research-tab-dot" aria-label="Needs review" />
                )}
              </button>
            )
          })}
        </div>

        {analysisView && <SharedFilterBar
          study={study}
          stories={allStories}
          filters={filters}
          drilldown={drilldown}
          shownCount={tab === 'answers' ? visibleAnswers.length : filteredCounted.length}
          showingAnswers={tab === 'answers'}
          totalIncluded={totalIncluded}
          onChange={handleFilterChange}
          onClearDrilldown={() => setDrilldown(null)}
        />}
      </div>

      {RESEARCH_TABS.filter((id) => id !== tab).map((id) => (
        <div key={id} hidden role="tabpanel" id={`research-panel-${id}`} aria-labelledby={`research-tab-${id}`} />
      ))}
      <div
        className="stack research-tabpanel"
        role="tabpanel"
        id={`research-panel-${tab}`}
        aria-labelledby={`research-tab-${tab}`}
      >
        {!analysisView || !filteredSample ? (
          // Drafts, linked threads and replies do not need the analysis: the Questions tab works while it loads or after it failed.
          tab === 'questions' ? (
            <QuestionsTab
              study={study}
              assumptions={[]}
              filteredStories={[]}
              analysisPending={analysisGate}
              onDrilldown={openDrilldown}
            />
          ) : analysisGate
        ) : (
          <>
            {tab === 'assumptions' && (
              <AssumptionsTab
                study={study}
                assumptions={filteredAssumptions}
                filters={filters}
                totalIncluded={totalIncluded}
                filteredIncludedCount={filteredCounted.length}
                onDrilldown={openDrilldown}
                onReload={reloadAll}
              />
            )}
            {tab === 'questions' && (
              <QuestionsTab
                study={study}
                assumptions={filteredAssumptions}
                filteredStories={filteredCounted}
                versionFilter={filters.questionVersion}
                onDrilldown={openDrilldown}
              />
            )}
            {tab === 'answers' && (
              <>
              <AnswersTab
                study={study}
                allStories={allStories}
                visibleStories={visibleAnswers}
                assumptions={filteredAssumptions}
                repliesView={replies.data}
                sample={analysisView.current.sample}
                filters={filters}
                drilldown={drilldown}
                privacyRedacted={!!selectedSnapshot?.privacyRedaction}
                searchOpen={searchOpen}
                onToggleSearch={setSearchOpen}
                onClearFilters={() => handleFilterChange(DEFAULT_RESEARCH_FILTERS)}
                onClearDrilldown={() => setDrilldown(null)}
                onContinueToConclusions={handleContinueToConclusions}
                onReload={reloadAll}
              />
              {!drilldown && <CustomerAnswers study={study} assumptions={analysisView.current.assumptions} />}
              </>
            )}
            {tab === 'statistics' && (
              <StatisticsTab
                study={study}
                allStories={allStories}
                filteredCounted={filteredCounted}
                sample={filteredSample}
                metrics={analysisView.metrics}
                filters={filters}
                onDrilldown={openDrilldown}
                onClearFilters={() => handleFilterChange(DEFAULT_RESEARCH_FILTERS)}
                onShowIncluded={() => handleFilterChange({ ...filters, inclusion: 'included' })}
                onFindStories={() => {
                  setSearchOpen(true)
                  selectTab('answers')
                }}
              />
            )}
            {tab === 'conclusions' && (
              <ConclusionsTab
                study={study}
                view={analysisView}
                legacyConclusions={evidence.data?.conclusions ?? []}
                filteredCounted={filteredCounted}
                filteredSample={filteredSample}
                filteredThemes={filteredThemes}
                filters={filters}
                onDrilldown={openDrilldown}
                onClearFilters={() => handleFilterChange(DEFAULT_RESEARCH_FILTERS)}
                onReload={reloadAll}
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
