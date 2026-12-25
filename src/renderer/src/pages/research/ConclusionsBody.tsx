import { STORY_SCENARIOS } from '../../../../shared/research'
import type { AnalysisResult, AnalysisView, ResearchSample, StudyDetail } from '../../../../shared/research'
import { Hint } from '../../ui'
import { CoveragePanel } from './Coverage'
import type { OnDrilldown } from './drilldown'
import { InsightsPanel } from './Insights'
import { SCENARIO_LABELS } from './labels'
import { CollectionIssues, PendingLabelsHint } from './Records'
import { ThemeCard } from './ThemeCard'

function BasedOn({ sample }: { sample: ResearchSample }) {
  return (
    <p className="muted small">
      <span>Based on</span> <strong>{sample.stories.evidenceIds.length}</strong> <span>included stories</span> (
      {sample.replies.evidenceIds.length} <span>linked-thread replies</span>,{' '}
      {sample.found.evidenceIds.length} <span>found discussions</span>,{' '}
      {sample.manual.evidenceIds.length} <span>manually added links</span>
      ).
    </p>
  )
}

function StoryOutcomes({ sample, onOpen }: { sample: ResearchSample; onOpen: OnDrilldown }) {
  return (
    <>
      <h4>Story outcomes</h4>
      <PendingLabelsHint sample={sample} />
      <div className="stack" data-testid="research-conclusion-outcomes">
        {STORY_SCENARIOS.map((scenario) => {
          const { evidenceIds } = sample.scenarios[scenario]
          return (
            <div className="row research-kv-row" key={scenario}>
              <span>{SCENARIO_LABELS[scenario]}</span>
              <button type="button" className="link-btn" disabled={!evidenceIds.length}
                onClick={() => onOpen(SCENARIO_LABELS[scenario], evidenceIds)}
                data-testid={`research-conclusion-outcome-${scenario}`}>
                {evidenceIds.length}
              </button>
            </div>
          )
        })}
      </div>
    </>
  )
}

function Themes({ study, result, onOpen }: { study: StudyDetail; result: AnalysisResult; onOpen: OnDrilldown }) {
  return (
    <>
      <h4>Themes and assumptions</h4>
      {result.themes.length === 0 ? (
        <Hint>No labelled themes yet.</Hint>
      ) : (
        <div className="stack">
          {result.themes.map((theme, index) => (
            <ThemeCard key={`${theme.kind}:${theme.title}:${index}`} study={study} theme={theme} stories={result.stories} onDrilldown={onOpen} />
          ))}
        </div>
      )}
    </>
  )
}

interface ConclusionsBodyProps {
  study: StudyDetail
  view: AnalysisView
  /** The result whose counts are shown: the filtered stories, the saved conclusion or the live evidence. */
  result: AnalysisResult
  narrowed: boolean
  /** Opens stories as they are now. */
  onOpenLive: OnDrilldown
  /** Opens the stories of `result`, which may be a saved conclusion. */
  onOpenResult: OnDrilldown
  onReload: () => void
}

function Reading({ study, view, result, onOpenLive, onOpenResult, onReload }: Omit<ConclusionsBodyProps, 'narrowed'>) {
  const { current } = view
  return (
    <InsightsPanel
      study={study}
      // A conclusion saved before the stories were read as a whole shows today's reading beside its counts.
      result={{ fit: result.fit ?? current.fit, insights: result.insights ?? current.insights }}
      issue={view.insightsIssue}
      onDrilldown={onOpenResult}
      onReload={onReload}
      // The live reading: the run acts on it and its new stories may not be in the saved conclusion yet.
      coverage={<CoveragePanel study={study} gaps={current.insights?.gaps ?? result.insights?.gaps ?? []} onDrilldown={onOpenLive} />}
    />
  )
}

/** The conclusion itself: the AI's reading of the stories, then the counts it stands on. */
export function ConclusionsBody({ narrowed, ...reading }: ConclusionsBodyProps) {
  const { study, result, onOpenResult } = reading
  return (
    <div className="stack" data-testid="research-conclusions-body">
      {narrowed ? (
        <Hint>The reading of the stories and the fit of the sample are written for all included stories. Clear the filters to see them.</Hint>
      ) : (
        <Reading {...reading} />
      )}
      <h4>The counts</h4>
      <BasedOn sample={result.sample} />

      {result.sample.stories.evidenceIds.length === 0 ? (
        <Hint tone="warn">No included verifiable stories. There is insufficient evidence to assess demand.</Hint>
      ) : (
        <>
          <StoryOutcomes sample={result.sample} onOpen={onOpenResult} />
          <Themes study={study} result={result} onOpen={onOpenResult} />
        </>
      )}

      <CollectionIssues issues={result.collectionIssues} />
    </div>
  )
}
