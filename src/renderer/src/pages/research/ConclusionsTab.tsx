import { Fragment, useState } from 'react'
import { STORY_SCENARIOS } from '../../../../shared/research'
import type {
  AnalysisResult,
  AnalysisStory,
  AnalysisView,
  ConclusionSnapshot,
  DecisionStatus,
  ResearchCount,
  ResearchDecision,
  ResearchSample,
  ResearchTheme,
  StudyDetail
} from '../../../../shared/research'
import {
  effectiveStoryOrigin,
  emptySetReason,
  hasActiveFilters,
  hasNarrowingFilters,
  type ResearchDrilldownOptions,
  type ResearchFilters
} from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { AiProgressPanel } from '../../AiProgress'
import { Badge, Button, Card, ConfirmAction, Disclosure, EmptyState, ErrorNote, Field, Hint, formatTime, useMainVariant } from '../../ui'
import { outreachNewHref } from '../../route'
import { AnalysisSummary } from './AnalysisPanel'
import { CollectionIssue, EvidenceSummary, ResearchAddressLink, ORIGIN_LABELS, RegionLabel, SCENARIO_LABELS, studyStoppedReason, themeForCounts } from './labels'
import { CoveragePanel } from './Coverage'
import { InsightsPanel } from './Insights'
import { Conclusions } from './Sources'

export function ConclusionsTab({
  study,
  view,
  legacyConclusions,
  filteredCounted,
  filteredSample,
  filteredThemes,
  filters,
  onDrilldown,
  onClearFilters,
  onReload
}: {
  study: StudyDetail
  view: AnalysisView
  legacyConclusions: ConclusionSnapshot[]
  filteredCounted: AnalysisStory[]
  filteredSample: ResearchSample
  filteredThemes: ResearchTheme[]
  filters: ResearchFilters
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
  onClearFilters: () => void
  onReload: () => void
}) {
  const ref = { productId: study.productId, studyId: study.id }
  const saved = view.snapshots[0]
  const variant = useMainVariant()
  const narrowed = hasNarrowingFilters(filters) || filters.inclusion === 'excluded'
  const stopped = studyStoppedReason(study)

  const [recalculate, calculating] = useAction(async () => {
    await call('research.analysis.recalculate', { ...ref, version: study.version })
    onReload()
  })

  const [endStudy, ending] = useAction(async () => {
    await call('research.update', { ...ref, version: study.version, changes: { stage: 'ended' } })
    onReload()
  })

  const activeResult: AnalysisResult = narrowed
    ? {
        ...view.current,
        stories: filteredCounted,
        sample: filteredSample,
        themes: filteredThemes
      }
    : (saved?.result ?? view.current)

  const openResultRecords: typeof onDrilldown = (label, ids, options) => {
    onDrilldown(label, ids, { ...options, ...(!narrowed && saved ? { snapshotId: saved.id } : {}) })
  }
  const totalIncludedAll = view.current.sample.stories.evidenceIds.length
  const reason = emptySetReason(view.current.stories, filteredCounted, filters)

  return (
    <div className="stack" data-testid="research-panel-conclusions">
      <Card
        title="Research conclusions"
        actions={
          <Button
            variant={variant}
            disabled={!!stopped || calculating.busy}
            onClick={() => void recalculate()}
            data-testid="research-recalculate"
          >
            {saved ? 'Recalculate' : 'Calculate conclusion'}
          </Button>
        }
      >
        {stopped && <Hint data-testid="research-recalculate-reason">{stopped}</Hint>}
        {calculating.busy && <><Hint>Calculating…</Hint><AiProgressPanel subject={study.id} /></>}
        <ErrorNote error={calculating.error ?? ending.error} />
        {saved && study.summaryStale && (
          <Hint tone="warn">
            {study.summaryVersion !== study.version
              ? 'The question changed. Review the summary against the new wording.'
              : 'Saved conclusion needs review. Recalculate using the current evidence.'}
          </Hint>
        )}
        <Hint>
          Recalculating keeps your decision below and never changes the product passport or posts.
        </Hint>
        {narrowed && (
          <Hint tone="warn" data-testid="research-conclusions-filtered-note">
            <span>Active filters show</span> {filteredSample.stories.evidenceIds.length} <span>of</span> {totalIncludedAll} <span>included stories</span>.{' '}
            <span>Saved conclusion snapshots always use all included verifiable stories.</span>
          </Hint>
        )}
        {!narrowed && (
          saved ? (
            <div className="muted small">
              <span>Saved conclusion</span> · {formatTime(saved.createdAt)} · <span>Question version</span> v{saved.result.questionVersion}
            </div>
          ) : (
            <Hint>Current evidence preview. Calculate to save a conclusion snapshot.</Hint>
          )
        )}
        {!narrowed && saved?.privacyRedaction && <Hint tone="warn">Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.</Hint>}

        {narrowed && reason ? (
          <EmptyState
            title="No records match these filters"
            art="list"
            action={hasActiveFilters(filters) ? <Button variant="secondary" onClick={onClearFilters}>Clear filters</Button> : undefined}
          >
            {reason === 'excluded_only_filter'
              ? 'Excluded and unverifiable stories do not support conclusions.'
              : 'This is not evidence of zero demand — only that the active filters match no story in this sample.'}
          </EmptyState>
        ) : (
          <div className="stack" data-testid="research-conclusions-body">
            {narrowed ? (
              <Hint>The reading of the stories and the fit of the sample are written for all included stories. Clear the filters to see them.</Hint>
            ) : (
              <InsightsPanel
                study={study}
                // A conclusion saved before the stories were read as a whole shows today's reading beside its counts.
                result={{ fit: activeResult.fit ?? view.current.fit, insights: activeResult.insights ?? view.current.insights }}
                issue={view.insightsIssue}
                onDrilldown={openResultRecords}
                onReload={onReload}
                // The live reading: the run acts on it and its new stories may not be in the saved conclusion yet.
                coverage={<CoveragePanel study={study} gaps={view.current.insights?.gaps ?? activeResult.insights?.gaps ?? []} onDrilldown={onDrilldown} />}
              />
            )}
            <h4>The counts</h4>
            <p className="muted small">
              <span>Based on</span> <strong>{activeResult.sample.stories.evidenceIds.length}</strong> <span>included stories</span> (
              {activeResult.sample.replies.evidenceIds.length} <span>linked-thread replies</span>,{' '}
              {activeResult.sample.found.evidenceIds.length} <span>found discussions</span>,{' '}
              {activeResult.sample.manual.evidenceIds.length} <span>manually added links</span>
              ).
            </p>

            {activeResult.sample.stories.evidenceIds.length === 0 ? (
              <Hint tone="warn">No included verifiable stories. There is insufficient evidence to assess demand.</Hint>
            ) : (
              <>
                <h4>Story outcomes</h4>
                {activeResult.sample.pendingLabels.evidenceIds.length > 0 && <Hint>Stories with payment or scenario labels awaiting extraction are omitted from the corresponding breakdown until labelled.</Hint>}
                <div className="stack" data-testid="research-conclusion-outcomes">
                  {STORY_SCENARIOS.map((scenario) => {
                    const count = activeResult.sample.scenarios[scenario]
                    return (
                      <div className="row research-kv-row" key={scenario}>
                        <span>{SCENARIO_LABELS[scenario]}</span>
                        <button type="button" className="link-btn" disabled={!count.evidenceIds.length}
                          onClick={() => openResultRecords(SCENARIO_LABELS[scenario], count.evidenceIds)}
                          data-testid={`research-conclusion-outcome-${scenario}`}>
                          {count.evidenceIds.length}
                        </button>
                      </div>
                    )
                  })}
                </div>
                <h4>Themes and assumptions</h4>
                {activeResult.themes.length === 0 ? (
                  <Hint>No labelled themes yet.</Hint>
                ) : (
                  <div className="stack">
                    {activeResult.themes.map((theme, index) => (
                      <ThemeCard
                        key={`${theme.kind}:${theme.title}:${index}`}
                        study={study}
                        theme={theme}
                        stories={activeResult.stories}
                        onDrilldown={openResultRecords}
                      />
                    ))}
                  </div>
                )}
              </>
            )}

            {activeResult.collectionIssues.length > 0 && (
              <div className="stack">
                <Hint tone="warn">Some sources could not be collected completely. The successful evidence is retained.</Hint>
                <ul className="study-history">
                  {activeResult.collectionIssues.map((issue, index) => (
                    <li key={index}>
                      <CollectionIssue {...issue} />
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {saved && study.summaryStale && !narrowed && (
          <Disclosure title="Current evidence preview">
            <AnalysisSummary result={view.current} />
          </Disclosure>
        )}

        {view.snapshots.length > 1 && (
          <Disclosure title="Earlier analysis snapshots" aside={String(view.snapshots.length - 1)} testId="research-earlier-snapshots">
            {view.snapshots.slice(1).map((snapshot) => (
              <Disclosure key={snapshot.id} title={`${formatTime(snapshot.createdAt)} · v${snapshot.result.questionVersion}`}>
                {snapshot.privacyRedaction && <Hint tone="warn">Personal details have been removed from this saved conclusion. Its historical counts and findings are retained.</Hint>}
                <AnalysisSummary result={snapshot.result} />
              </Disclosure>
            ))}
          </Disclosure>
        )}

        <Conclusions conclusions={legacyConclusions} />
      </Card>

      <DecisionCard
        key={`${view.snapshots[0]?.id ?? 'none'}:${view.decisions[0]?.id ?? 'new'}`}
        study={study}
        view={view}
        endingBusy={ending.busy}
        onEndStudy={endStudy}
        onSaved={onReload}
      />
      <Card title="Test it with companies" actions={<a className="btn" href={outreachNewHref({ studyId: study.id })} data-testid="research-to-outreach">Create a campaign from the conclusion</a>}>
        <Hint>The question, the assumptions and this conclusion come along. People from the discussions never become recipients.</Hint>
      </Card>
    </div>
  )
}

function ThemeCard({
  study,
  theme,
  stories,
  onDrilldown
}: {
  study: StudyDetail
  theme: ResearchTheme
  stories: AnalysisStory[]
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
}) {
  const maxPerThread = Math.max(0, ...theme.sample.threads.map((thread) => thread.evidenceIds.length))
  const forCounts = themeForCounts(theme)
  const split = theme.kind === 'topic' && forCounts.length > 1
  const counterLabel = theme.kind === 'assumption' ? 'Contradicting stories' : 'Alternatives and unconfirmed searches'

  const renderLinks = (count: ResearchCount) => {
    const wanted = new Set(count.evidenceIds)
    const matched = stories.filter((story) => wanted.has(story.evidence.id))
    return (
      <ul className="study-history">
        {matched.map((story) => (
          <li key={story.evidence.id}>
            <Badge>{ORIGIN_LABELS[effectiveStoryOrigin(story)]}</Badge>{' '}
            <EvidenceSummary text={story.evidence.summary} />{' '}
            <ResearchAddressLink url={story.evidence.url} />
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="research-theme stack" data-testid="research-theme-card">
      <div className="row source-top">
        <strong translate="no">{theme.title}</strong>
        <Badge>{theme.sample.stories.evidenceIds.length} <span>stories</span></Badge>
        <span className="source-actions">
          <Button
            variant="quiet"
            disabled={theme.sample.stories.evidenceIds.length === 0}
            onClick={() => onDrilldown('All theme sources', theme.sample.stories.evidenceIds, { detail: theme.title, detailLiteral: true })}
            data-testid="research-theme-drilldown"
          >
            <span>Open stories</span> ({theme.sample.stories.evidenceIds.length})
          </Button>
        </span>
      </div>

      <div className="row muted small research-theme-counts">
        {forCounts.map(({ label, count, key }) => (
          <Fragment key={key}>
            <button
              type="button"
              className="link-btn"
              disabled={!count.evidenceIds.length}
              onClick={() => onDrilldown(label, count.evidenceIds, { detail: theme.title, detailLiteral: true })}
              data-testid={`research-theme-${key}`}
            >
              <span>{label}</span>: {count.evidenceIds.length}
            </button>
            <span>·</span>
          </Fragment>
        ))}
        <button
          type="button"
          className="link-btn"
          disabled={!theme.counter.evidenceIds.length}
          onClick={() => onDrilldown(counterLabel, theme.counter.evidenceIds, { detail: theme.title, detailLiteral: true })}
        >
          <span>{counterLabel}</span>: {theme.counter.evidenceIds.length}
        </button>
        <span>·</span>
        <button
          type="button"
          className="link-btn"
          disabled={!theme.unclear.evidenceIds.length}
          onClick={() => onDrilldown('Unclear stories', theme.unclear.evidenceIds, { detail: theme.title, detailLiteral: true })}
        >
          <span>Unclear stories</span>: {theme.unclear.evidenceIds.length}
        </button>
      </div>
      {theme.kind === 'topic' && (
        <div className="muted small" data-testid="research-theme-precedence">
          {split
            ? 'Each story is counted once: a purchase or a payment comes first, then a stated willingness to pay, then an alternative or a search without a deal. A purchase is stronger evidence of demand than a willingness to pay.'
            : 'Each story is counted once: a purchase, a payment or willingness to pay comes first, then an alternative or a search without a deal.'}
        </div>
      )}

      <div className="muted small">
        <span>Sample bounds</span>: {theme.sample.threads.length} <span>source threads</span> · {theme.sample.messages.length} <span>Unique messages</span> · {maxPerThread} <span>stories from the same thread at most</span>
        {' · '}
        {theme.sample.found.evidenceIds.length} <span>found discussions</span>, {theme.sample.replies.evidenceIds.length} <span>linked-thread replies</span>, {theme.sample.manual.evidenceIds.length} <span>manually added links</span>
      </div>

      <div className="muted small">
        <span>Regions</span>:{' '}
        {theme.sample.regions.length > 0
          ? theme.sample.regions.map((r, index) => <span key={r.region}>{index > 0 && ', '}<RegionLabel region={r.region} geography={study.geography} /> ({r.count.evidenceIds.length})</span>)
          : 'None'}
        {theme.sample.unknownPrice.evidenceIds.length > 0 && (
          <> · <span>Price unknown</span>: {theme.sample.unknownPrice.evidenceIds.length}</>
        )}
        {theme.sample.unknownDate.evidenceIds.length > 0 && (
          <> · <span>Date unknown</span>: {theme.sample.unknownDate.evidenceIds.length}</>
        )}
      </div>

      {forCounts.filter(({ count }) => count.evidenceIds.length > 0).map(({ label, count, key }) => (
        <Disclosure key={key} title={label} aside={String(count.evidenceIds.length)}>
          {renderLinks(count)}
        </Disclosure>
      ))}
      {theme.counter.evidenceIds.length > 0 && (
        <Disclosure title={counterLabel} aside={String(theme.counter.evidenceIds.length)}>
          {renderLinks(theme.counter)}
        </Disclosure>
      )}
    </div>
  )
}

function DecisionCard({
  study,
  view,
  endingBusy,
  onEndStudy,
  onSaved
}: {
  study: StudyDetail
  view: AnalysisView
  endingBusy: boolean
  onEndStudy: () => Promise<unknown>
  onSaved: () => void
}) {
  const latest: ResearchDecision | undefined = view.decisions[0]
  const [decision, setDecision] = useState(latest?.decision ?? '')
  const [nextTest, setNext] = useState(latest?.nextTest ?? '')
  const snapshotId = view.snapshots[0]?.id ?? null
  const savedCorrection = view.decisions.find((entry) => entry.snapshotId === snapshotId)?.conclusionCorrection ?? ''
  const [correction, setCorrection] = useState(savedCorrection)
  const correctionChanged = correction.trim() !== savedCorrection

  const unchangedFor = (status: DecisionStatus): boolean =>
    !!latest && latest.status === status && latest.snapshotId === snapshotId &&
    latest.decision === decision.trim() && latest.nextTest === nextTest.trim() && !correctionChanged
  const decisionReason = !decision.trim() || !nextTest.trim()
    ? 'Record both a decision and a next test.'
    : unchangedFor('decided') ? 'No changes to save.' : null
  const insufficientReason = unchangedFor('insufficient') ? 'Data is already marked as insufficient.' : null
  const correctionReason = !correctionChanged ? 'No changes to the conclusion correction.'
    : latest?.status === 'decided' && (!decision.trim() || !nextTest.trim()) ? 'Record both a decision and a next test.' : null

  const [save, saving] = useAction(async (status: DecisionStatus) => {
    await call('research.analysis.decide', {
      productId: study.productId,
      studyId: study.id,
      input: {
        expectedDecisionId: latest?.id ?? null,
        snapshotId,
        status,
        decision,
        nextTest,
        ...(snapshotId && correctionChanged ? { conclusionCorrection: correction } : {})
      }
    })
    onSaved()
  })

  const busy = saving.busy || endingBusy

  return (
    <Card title="Your decision" data-testid="research-decision-card">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy && !decisionReason) void save('decided')
        }}
      >
        {latest && (
          <div className="row">
            <Badge tone={latest.status === 'insufficient' ? 'warn' : 'info'}>
              {latest.status === 'insufficient' ? 'Data insufficient' : latest.status === 'decided' ? 'Decision saved' : 'Decision open'}
            </Badge>
            <span className="muted small">
              {formatTime(latest.createdAt)} · <span>Question version</span> v{latest.questionVersion}
            </span>
          </div>
        )}
        <Field label="Decision">
          <textarea
            className="input"
            rows={2}
            value={decision}
            disabled={busy}
            onChange={(event) => setDecision(event.target.value)}
            data-testid="research-decision-text"
          />
        </Field>
        <Field label="Next test">
          <textarea
            className="input"
            rows={2}
            value={nextTest}
            disabled={busy}
            onChange={(event) => setNext(event.target.value)}
            data-testid="research-next-test-text"
          />
        </Field>
        {view.snapshots.length > 0 && (
          <Field label="Correction to the conclusion (optional)">
            <textarea
              className="input"
              rows={2}
              value={correction}
              disabled={busy}
              onChange={(event) => setCorrection(event.target.value)}
              data-testid="research-conclusion-correction"
            />
          </Field>
        )}
        <ErrorNote error={saving.error} />
        <div className="row study-form-actions research-draft-actions">
          <Button variant="quiet" disabled={busy || !!insufficientReason} onClick={() => void save('insufficient')} data-testid="research-mark-insufficient">
            Mark data as insufficient
          </Button>
          {latest?.status === 'insufficient' && (
            <Button variant="quiet" disabled={busy} onClick={() => void save('open')}>
              Undo insufficient status
            </Button>
          )}
          {study.stage !== 'ended' && (
            <ConfirmAction
              label="End study"
              question="End this study? New searches, reply reads and AI work will no longer start in it. Everything collected stays readable, and Edit study can set an earlier stage again."
              confirmLabel="End study"
              variant="quiet"
              disabled={busy}
              onConfirm={onEndStudy}
              testId="research-end-study"
              confirmTestId="research-end-study-confirm"
            />
          )}
          {view.snapshots.length > 0 && (
            <Button
              disabled={busy || !!correctionReason}
              onClick={() => void save(latest?.status ?? 'open')}
              data-testid="research-save-correction"
            >
              Save conclusion correction
            </Button>
          )}
          <Button
            type="submit"
            disabled={busy || !!decisionReason}
            data-testid="research-save-decision"
          >
            Save decision
          </Button>
        </div>
        {insufficientReason && <Hint>{insufficientReason}</Hint>}
        {view.snapshots.length > 0 && correctionReason && <Hint>{correctionReason}</Hint>}
        {decisionReason && <Hint>{decisionReason}</Hint>}
      </form>
    </Card>
  )
}
