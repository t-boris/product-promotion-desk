import type { ReactNode } from 'react'
import type { AnalysisView, ResearchSample } from '../../../../shared/research'
import { RESEARCH_TABS, type ResearchTab } from '../../route'
import { Button, Hint, Loading } from '../../ui'
import { AnswersTab } from './AnswersTab'
import { AssumptionsTab } from './AssumptionsTab'
import { ConclusionsTab } from './ConclusionsTab'
import { CustomerAnswers } from './CustomerAnswers'
import { QuestionsTab } from './QuestionsTab'
import { StatisticsTab } from './StatisticsTab'
import type { OpenStudy, StudyData } from './study-state'

/** The panel of the open tab, and an empty hidden one for each of the others, so that every tab names a panel that exists. */
export function StudySections({ open }: { open: OpenStudy }) {
  const { tab, data, selection } = open
  const view = data.analysis.data
  const sample = selection.filteredSample
  return (
    <>
      {RESEARCH_TABS.filter((id) => id !== tab).map((id) => (
        <div key={id} hidden role="tabpanel" id={`research-panel-${id}`} aria-labelledby={`research-tab-${id}`} />
      ))}
      <div
        className="stack research-tabpanel"
        role="tabpanel"
        id={`research-panel-${tab}`}
        aria-labelledby={`research-tab-${tab}`}
      >
        {view && sample ? <AnalysedSection open={open} view={view} sample={sample} /> : <SectionBeforeAnalysis open={open} />}
      </div>
    </>
  )
}

/** What stands where the numbers would be while there is no analysis: the wait, or the failure with the way to ask again. */
function AnalysisGate({ analysis }: { analysis: StudyData['analysis'] }) {
  if (!analysis.error) return <Loading what="Loading analysis" />
  return (
    <div className="stack" data-testid="research-analysis-failed">
      <Hint tone="warn">The analysis could not be loaded, so the counts and labels are not shown.</Hint>
      <div>
        <Button onClick={analysis.reload} data-testid="research-analysis-retry">Retry analysis</Button>
      </div>
    </div>
  )
}

function SectionBeforeAnalysis({ open }: { open: OpenStudy }) {
  const gate = <AnalysisGate analysis={open.data.analysis} />
  // Drafts, linked threads and replies do not need the analysis: the Questions tab works while it loads or after it failed.
  if (open.tab !== 'questions') return gate
  return (
    <QuestionsTab
      study={open.study}
      assumptions={[]}
      filteredStories={[]}
      analysisPending={gate}
      onDrilldown={open.moves.openDrilldown}
    />
  )
}

interface SectionProps {
  open: OpenStudy
  view: AnalysisView
  /** The sample counted from the stories the filters leave. */
  sample: ResearchSample
}

const SECTIONS: Record<ResearchTab, (props: SectionProps) => ReactNode> = {
  assumptions: AssumptionsSection,
  questions: QuestionsSection,
  answers: AnswersSection,
  statistics: StatisticsSection,
  conclusions: ConclusionsSection
}

function AnalysedSection(props: SectionProps) {
  const Section = SECTIONS[props.open.tab]
  return <Section {...props} />
}

function AssumptionsSection({ open: { study, data, screen, selection, moves } }: SectionProps) {
  return (
    <AssumptionsTab
      study={study}
      assumptions={selection.filteredAssumptions}
      filters={screen.filters}
      totalIncluded={selection.totalIncluded}
      filteredIncludedCount={selection.filteredCounted.length}
      onDrilldown={moves.openDrilldown}
      onReload={data.reloadAll}
    />
  )
}

function QuestionsSection({ open: { study, screen, selection, moves } }: SectionProps) {
  return (
    <QuestionsTab
      study={study}
      assumptions={selection.filteredAssumptions}
      filteredStories={selection.filteredCounted}
      versionFilter={screen.filters.questionVersion}
      onDrilldown={moves.openDrilldown}
    />
  )
}

function AnswersSection({ open: { study, data, screen, selection, moves }, view }: SectionProps) {
  return (
    <>
      <AnswersTab
        study={study}
        allStories={selection.allStories}
        visibleStories={selection.visibleAnswers}
        assumptions={selection.filteredAssumptions}
        repliesView={data.replies.data}
        sample={view.current.sample}
        filters={screen.filters}
        drilldown={screen.drilldown}
        privacyRedacted={selection.privacyRedacted}
        searchOpen={screen.searchOpen}
        onToggleSearch={screen.setSearchOpen}
        onClearFilters={moves.clearFilters}
        onClearDrilldown={moves.clearDrilldown}
        onContinueToConclusions={moves.continueToConclusions}
        onReload={data.reloadAll}
      />
      {!screen.drilldown && <CustomerAnswers study={study} assumptions={view.current.assumptions} />}
    </>
  )
}

function StatisticsSection({ open: { study, screen, selection, moves }, view, sample }: SectionProps) {
  return (
    <StatisticsTab
      study={study}
      allStories={selection.allStories}
      filteredCounted={selection.filteredCounted}
      sample={sample}
      metrics={view.metrics}
      filters={screen.filters}
      onDrilldown={moves.openDrilldown}
      onClearFilters={moves.clearFilters}
      onShowIncluded={() => moves.changeFilters({ ...screen.filters, inclusion: 'included' })}
      onFindStories={moves.findStories}
    />
  )
}

function ConclusionsSection({ open: { study, data, screen, selection, moves }, view, sample }: SectionProps) {
  return (
    <ConclusionsTab
      study={study}
      view={view}
      legacyConclusions={data.evidence.data?.conclusions ?? []}
      filteredCounted={selection.filteredCounted}
      filteredSample={sample}
      filteredThemes={selection.filteredThemes}
      filters={screen.filters}
      onDrilldown={moves.openDrilldown}
      onClearFilters={moves.clearFilters}
      onReload={data.reloadAll}
    />
  )
}
