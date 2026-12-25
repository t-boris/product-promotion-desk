import type { ReactNode } from 'react'
import { FIT_VALUES, gapKey } from '../../../../shared/research'
import type { AnalysisResult, FitValue, ResearchGap, ResearchInsights, ResearchObservation, SampleFit, StudyDetail } from '../../../../shared/research'
import { call, useAction } from '../../hooks'
import { Badge, Button, ErrorNote, Hint, formatTime } from '../../ui'
import type { OnDrilldown } from './drilldown'
import { studyStoppedReason } from './labels'

const FIT_LABELS: Record<FitValue, string> = { fits: 'Fits', differs: 'Does not fit', unknown: 'Not said' }

/** The same line, whatever its letter case, spacing and closing punctuation: it is already among the assumptions. */
const lineKey = gapKey

/** A titled list of the AI's sentences; nothing when there are none. */
function TextList({ title, texts, testId }: { title: string; texts: string[]; testId: string }) {
  if (!texts.length) return null
  return (
    <>
      <h4>{title}</h4>
      <ul className="study-history" data-testid={testId}>
        {texts.map((text, index) => <li key={index} translate="no">{text}</li>)}
      </ul>
    </>
  )
}

/** What the assumptions of the study hold already, and how a new one is added to them. */
interface AssumptionLines {
  known: Set<string>
  /** Why nothing can be added now (the study is paused or ended), or null. */
  stopped: string | null
  busy: boolean
  add: (statement: string) => void
}

function Observation({ observation, assumptions, onDrilldown }: {
  observation: ResearchObservation; assumptions: AssumptionLines; onDrilldown: OnDrilldown
}) {
  return (
    <div className="stack source-row" data-testid="research-insights-observation">
      <strong translate="no">{observation.title}</strong>
      {observation.text && <span translate="no">{observation.text}</span>}
      <div className="row">
        <button type="button" className="link-btn" disabled={!observation.evidenceIds.length}
          onClick={() => onDrilldown('Stories behind the observation', observation.evidenceIds, { detail: observation.title, detailLiteral: true })}>
          {observation.evidenceIds.length} <span>stories</span>
        </button>
        {assumptions.known.has(lineKey(observation.title)) ? <Badge tone="good">Added to assumptions</Badge> : (
          <Button variant="quiet" icon="plus" disabled={assumptions.busy || Boolean(assumptions.stopped)} title={assumptions.stopped ?? undefined}
            onClick={() => assumptions.add(observation.title)} data-testid="research-insights-add-assumption">
            Add to assumptions
          </Button>
        )}
      </div>
    </div>
  )
}

function Observations({ observations, assumptions, onDrilldown }: {
  observations: ResearchObservation[]; assumptions: AssumptionLines; onDrilldown: OnDrilldown
}) {
  if (!observations.length) return null
  return (
    <>
      <h4>New observations</h4>
      <Hint>What the stories show and none of your assumptions covers. Add one to the assumptions to have every story checked against it.</Hint>
      <div className="stack" data-testid="research-insights-observations">
        {observations.map((observation, index) => (
          <Observation key={index} observation={observation} assumptions={assumptions} onDrilldown={onDrilldown} />
        ))}
      </div>
    </>
  )
}

function GapList({ gaps }: { gaps: ResearchGap[] }) {
  if (!gaps.length) return null
  return (
    <>
      <h4>What is missing</h4>
      <div className="stack" data-testid="research-insights-gaps">
        {gaps.map((gap, index) => (
          <div className="stack source-row" key={index}>
            <strong translate="no">{gap.title}</strong>
            {gap.text && <span><span className="muted">To find out</span>: <span translate="no">{gap.text}</span></span>}
          </div>
        ))}
      </div>
    </>
  )
}

/** The AI's reading of the stories, marked as its own. */
function StoriesReading({ insights, assumptions, onDrilldown, coverage }: {
  insights: ResearchInsights; assumptions: AssumptionLines; onDrilldown: OnDrilldown; coverage: ReactNode
}) {
  return (
    <>
      <h4>What the stories say</h4>
      <div className="stack" data-testid="research-insights-summary">
        {insights.summary.map((paragraph, index) => <p key={index} translate="no">{paragraph}</p>)}
      </div>
      <p className="muted small">
        <span>Written by the AI from the stories</span> ({insights.storiesRead} <span>of</span> {insights.storiesTotal}) · {formatTime(insights.createdAt)}.{' '}
        <span>It is a reading of the stories, not a count: the numbers below are the evidence.</span>
      </p>
      <TextList title="Contradictions" texts={insights.contradictions} testId="research-insights-contradictions" />
      <TextList title="What to do" texts={insights.recommendations} testId="research-insights-recommendations" />
      <Observations observations={insights.observations} assumptions={assumptions} onDrilldown={onDrilldown} />
      {coverage ?? <GapList gaps={insights.gaps} />}
    </>
  )
}

function FitRow({ criterion, onDrilldown }: { criterion: SampleFit['criteria'][number]; onDrilldown: OnDrilldown }) {
  return (
    <tr data-testid="research-fit-row">
      <td translate="no">{criterion.title}</td>
      {FIT_VALUES.map((value) => (
        <td className="study-count" key={value}>
          <button type="button" className="link-btn" disabled={!criterion[value].length}
            onClick={() => onDrilldown(FIT_LABELS[value], criterion[value], { detail: criterion.title, detailLiteral: true })}
            data-testid={`research-fit-${value}`}>
            {criterion[value].length}
          </button>
        </td>
      ))}
    </tr>
  )
}

/** How many stories fit each condition of the audience and the place, or what to do to have them checked. */
function FitSection({ study, fit, onDrilldown }: { study: StudyDetail; fit: SampleFit | undefined; onDrilldown: OnDrilldown }) {
  const described = Boolean(study.audience.trim() || study.geography.trim())
  if (!described) return <Hint>Describe the audience and the place in Edit study: each story is then checked against them.</Hint>
  if (!fit?.criteria.length) return <Hint>The stories are not checked against the audience and the place yet. Recalculate to check them.</Hint>
  return (
    <>
      <table className="table research-stats-table" data-testid="research-fit">
        <thead>
          <tr>
            <th>Condition</th>
            {FIT_VALUES.map((value) => <th className="study-count" key={value}>{FIT_LABELS[value]}</th>)}
          </tr>
        </thead>
        <tbody>
          {fit.criteria.map((criterion) => <FitRow key={criterion.id} criterion={criterion} onDrilldown={onDrilldown} />)}
        </tbody>
      </table>
      <p className="muted small">
        <span>A story fits a condition only when it says so itself. "Not said" is not a mismatch: the story does not tell.</span>
        {fit.pending.length > 0 && <> <span>Stories not checked yet</span>: {fit.pending.length}.</>}
      </p>
    </>
  )
}

/**
 * What the AI reads in the stories as a whole, above the counts: how buyers behave, what contradicts what, what to do, what no assumption
 * covers yet, what is missing, and how well the stories fit whom the study is about. The texts are the AI's and are marked as such; the
 * numbers of the fit are counted by the application from the AI's answer for each story and open the stories behind them.
 */
export function InsightsPanel({
  study,
  result,
  issue,
  onDrilldown,
  onReload,
  coverage
}: {
  study: StudyDetail
  result: Pick<AnalysisResult, 'fit' | 'insights'>
  issue: string | undefined
  onDrilldown: OnDrilldown
  onReload: () => void
  /** What is missing and what the program does about it (DEC-079), in place of the plain list of gaps. */
  coverage?: ReactNode
}) {
  const { fit, insights } = result
  const lines = study.hypothesis.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const [add, adding] = useAction(async (statement: string) => {
    await call('research.update', { productId: study.productId, studyId: study.id, version: study.version, changes: { hypothesis: [...lines, statement].join('\n') } })
    onReload()
  })
  const assumptions: AssumptionLines = {
    known: new Set(lines.map(lineKey)),
    stopped: studyStoppedReason(study),
    busy: adding.busy,
    add: (statement) => void add(statement)
  }

  return (
    <div className="stack" data-testid="research-insights">
      {issue && <Hint tone="warn" data-testid="research-insights-issue">{issue}</Hint>}
      <ErrorNote error={adding.error} />
      {insights && <StoriesReading insights={insights} assumptions={assumptions} onDrilldown={onDrilldown} coverage={coverage} />}

      <h4>How well the stories fit the study</h4>
      <FitSection study={study} fit={fit} onDrilldown={onDrilldown} />
    </div>
  )
}
