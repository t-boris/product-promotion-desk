import type {
  AnalysisResult,
  AnalysisSnapshot,
  AnalysisStory,
  AnalysisView,
  ConclusionSnapshot,
  ResearchSample,
  ResearchTheme,
  StudyDetail
} from '../../../../shared/research'
import { emptySetReason, hasActiveFilters, hasNarrowingFilters, type EmptySetReason, type ResearchFilters } from '../../../../shared/research-filters'
import { call, useAction } from '../../hooks'
import { AiProgressPanel } from '../../AiProgress'
import { Button, Card, Disclosure, EmptyState, ErrorNote, Hint, formatTime, useMainVariant } from '../../ui'
import { outreachNewHref } from '../../route'
import { AnalysisSummary } from './AnalysisPanel'
import { ConclusionsBody } from './ConclusionsBody'
import { DecisionCard } from './DecisionCard'
import type { OnDrilldown } from './drilldown'
import { studyStoppedReason } from './labels'
import { PrivacyRedactedHint } from './Records'
import { Conclusions } from './Sources'

interface ConclusionsTabProps {
  study: StudyDetail
  view: AnalysisView
  legacyConclusions: ConclusionSnapshot[]
  filteredCounted: AnalysisStory[]
  filteredSample: ResearchSample
  filteredThemes: ResearchTheme[]
  filters: ResearchFilters
  onDrilldown: OnDrilldown
  onClearFilters: () => void
  onReload: () => void
}

/** The result whose counts are shown: under a filter the filtered stories, else the saved conclusion, else the live evidence. */
function shownResult({ view, filteredCounted, filteredSample, filteredThemes }: ConclusionsTabProps, narrowed: boolean): AnalysisResult {
  if (narrowed) return { ...view.current, stories: filteredCounted, sample: filteredSample, themes: filteredThemes }
  return view.snapshots[0]?.result ?? view.current
}

/** Calculates the conclusion of the question as it is now. */
function useRecalculate(study: StudyDetail, onReload: () => void) {
  const [recalculate, calculating] = useAction(async () => {
    await call('research.analysis.recalculate', { productId: study.productId, studyId: study.id, version: study.version })
    onReload()
  })
  return { recalculate, calculating }
}

function RecalculateButton({ again, disabled, onPress }: { again: boolean; disabled: boolean; onPress: () => void }) {
  const variant = useMainVariant()
  return (
    <Button variant={variant} disabled={disabled} onClick={onPress} data-testid="research-recalculate">
      {again ? 'Recalculate' : 'Calculate conclusion'}
    </Button>
  )
}

/** Why nothing can be calculated, that it is being calculated, or what went wrong. */
function CalculationState({ study, calculating, error }: { study: StudyDetail; calculating: boolean; error: string | null }) {
  const stopped = studyStoppedReason(study)
  return (
    <>
      {stopped && <Hint data-testid="research-recalculate-reason">{stopped}</Hint>}
      {calculating && <><Hint>Calculating…</Hint><AiProgressPanel subject={study.id} /></>}
      <ErrorNote error={error} />
    </>
  )
}

function StaleHint({ study }: { study: StudyDetail }) {
  return (
    <Hint tone="warn">
      {study.summaryVersion !== study.version
        ? 'The question changed. Review the summary against the new wording.'
        : 'Saved conclusion needs review. Recalculate using the current evidence.'}
    </Hint>
  )
}

function FilteredNote({ shown, total }: { shown: number; total: number }) {
  return (
    <Hint tone="warn" data-testid="research-conclusions-filtered-note">
      <span>Active filters show</span> {shown} <span>of</span> {total} <span>included stories</span>.{' '}
      <span>Saved conclusion snapshots always use all included verifiable stories.</span>
    </Hint>
  )
}

/** Which conclusion the counts below belong to when no filter narrows them. */
function SavedNote({ saved }: { saved: AnalysisSnapshot | undefined }) {
  if (!saved) return <Hint>Current evidence preview. Calculate to save a conclusion snapshot.</Hint>
  return (
    <>
      <div className="muted small">
        <span>Saved conclusion</span> · {formatTime(saved.createdAt)} · <span>Question version</span> v{saved.result.questionVersion}
      </div>
      {saved.privacyRedaction && <PrivacyRedactedHint />}
    </>
  )
}

function NoMatches({ reason, filters, onClearFilters }: { reason: EmptySetReason; filters: ResearchFilters; onClearFilters: () => void }) {
  return (
    <EmptyState
      title="No records match these filters"
      art="list"
      action={hasActiveFilters(filters) ? <Button variant="secondary" onClick={onClearFilters}>Clear filters</Button> : undefined}
    >
      {reason === 'excluded_only_filter'
        ? 'Excluded and unverifiable stories do not support conclusions.'
        : 'This is not evidence of zero demand — only that the active filters match no story in this sample.'}
    </EmptyState>
  )
}

function EarlierSnapshots({ snapshots }: { snapshots: AnalysisSnapshot[] }) {
  if (snapshots.length === 0) return null
  return (
    <Disclosure title="Earlier analysis snapshots" aside={String(snapshots.length)} testId="research-earlier-snapshots">
      {snapshots.map((snapshot) => (
        <Disclosure key={snapshot.id} title={`${formatTime(snapshot.createdAt)} · v${snapshot.result.questionVersion}`}>
          {snapshot.privacyRedaction && <PrivacyRedactedHint />}
          <AnalysisSummary result={snapshot.result} />
        </Disclosure>
      ))}
    </Disclosure>
  )
}

function CampaignCard({ study }: { study: StudyDetail }) {
  return (
    <Card title="Test it with companies" actions={<a className="btn" href={outreachNewHref({ studyId: study.id })} data-testid="research-to-outreach">Create a campaign from the conclusion</a>}>
      <Hint>The question, the assumptions and this conclusion come along. People from the discussions never become recipients.</Hint>
    </Card>
  )
}

/** The counts and the reading, or why the filters leave nothing to count. */
function ShownConclusion({ tab, narrowed }: { tab: ConclusionsTabProps; narrowed: boolean }) {
  const { study, view, filters } = tab
  const saved: AnalysisSnapshot | undefined = view.snapshots[0]
  const reason = emptySetReason(view.current.stories, tab.filteredCounted, filters)
  if (narrowed && reason) return <NoMatches reason={reason} filters={filters} onClearFilters={tab.onClearFilters} />

  const openResultRecords: OnDrilldown = (label, ids, options) => {
    tab.onDrilldown(label, ids, { ...options, ...(!narrowed && saved ? { snapshotId: saved.id } : {}) })
  }
  return (
    <ConclusionsBody
      study={study}
      view={view}
      result={shownResult(tab, narrowed)}
      narrowed={narrowed}
      onOpenLive={tab.onDrilldown}
      onOpenResult={openResultRecords}
      onReload={tab.onReload}
    />
  )
}

/** The card with the conclusion: how it is calculated, which one is shown, and the earlier ones. */
function ConclusionCard({ tab, error }: { tab: ConclusionsTabProps; error: string | null }) {
  const { study, view, filters } = tab
  const saved: AnalysisSnapshot | undefined = view.snapshots[0]
  const stale = Boolean(saved && study.summaryStale)
  const narrowed = hasNarrowingFilters(filters) || filters.inclusion === 'excluded'
  const { recalculate, calculating } = useRecalculate(study, tab.onReload)
  const disabled = studyStoppedReason(study) !== null || calculating.busy

  return (
    <Card
      title="Research conclusions"
      actions={<RecalculateButton again={Boolean(saved)} disabled={disabled} onPress={() => void recalculate()} />}
    >
      <CalculationState study={study} calculating={calculating.busy} error={calculating.error ?? error} />
      {stale && <StaleHint study={study} />}
      <Hint>
        Recalculating keeps your decision below and never changes the product passport or posts.
      </Hint>
      {narrowed ? <FilteredNote shown={tab.filteredSample.stories.evidenceIds.length} total={view.current.sample.stories.evidenceIds.length} /> : <SavedNote saved={saved} />}

      <ShownConclusion tab={tab} narrowed={narrowed} />
      {stale && !narrowed && (
        <Disclosure title="Current evidence preview">
          <AnalysisSummary result={view.current} />
        </Disclosure>
      )}
      <EarlierSnapshots snapshots={view.snapshots.slice(1)} />
      <Conclusions conclusions={tab.legacyConclusions} />
    </Card>
  )
}

export function ConclusionsTab(props: ConclusionsTabProps) {
  const { study, view, onReload } = props
  const [endStudy, ending] = useAction(async () => {
    await call('research.update', { productId: study.productId, studyId: study.id, version: study.version, changes: { stage: 'ended' } })
    onReload()
  })

  return (
    <div className="stack" data-testid="research-panel-conclusions">
      <ConclusionCard tab={props} error={ending.error} />
      <DecisionCard
        key={`${view.snapshots[0]?.id ?? 'none'}:${view.decisions[0]?.id ?? 'new'}`}
        study={study}
        view={view}
        endingBusy={ending.busy}
        onEndStudy={endStudy}
        onSaved={onReload}
      />
      <CampaignCard study={study} />
    </div>
  )
}
