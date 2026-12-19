import type { ReactNode } from 'react'
import { FIT_VALUES, gapKey } from '../../../../shared/research'
import type { AnalysisResult, FitValue, StudyDetail } from '../../../../shared/research'
import type { ResearchDrilldownOptions } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { call, useAction } from '../../hooks'
import { Badge, Button, ErrorNote, Hint, formatTime } from '../../ui'
import { studyStoppedReason } from './labels'

const FIT_LABELS: Record<FitValue, string> = { fits: 'Fits', differs: 'Does not fit', unknown: 'Not said' }

/** The same line, whatever its letter case, spacing and closing punctuation: it is already among the assumptions. */
const lineKey = gapKey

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
  onDrilldown: (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void
  onReload: () => void
  /** What is missing and what the program does about it (DEC-079), in place of the plain list of gaps. */
  coverage?: ReactNode
}) {
  const { fit, insights } = result
  const stopped = studyStoppedReason(study)
  const lines = study.hypothesis.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const known = new Set(lines.map(lineKey))
  const [add, adding] = useAction(async (statement: string) => {
    await call('research.update', { productId: study.productId, studyId: study.id, version: study.version, changes: { hypothesis: [...lines, statement].join('\n') } })
    onReload()
  })
  const described = Boolean(study.audience.trim() || study.geography.trim())

  return (
    <div className="stack" data-testid="research-insights">
      {issue && <Hint tone="warn" data-testid="research-insights-issue">{issue}</Hint>}
      <ErrorNote error={adding.error} />
      {insights && (
        <>
          <h4>What the stories say</h4>
          <div className="stack" data-testid="research-insights-summary">
            {insights.summary.map((paragraph, index) => <p key={index} translate="no">{paragraph}</p>)}
          </div>
          <p className="muted small">
            <span>Written by the AI from the stories</span> ({insights.storiesRead} <span>of</span> {insights.storiesTotal}) · {formatTime(insights.createdAt)}.{' '}
            <span>It is a reading of the stories, not a count: the numbers below are the evidence.</span>
          </p>
          {insights.contradictions.length > 0 && (
            <>
              <h4>Contradictions</h4>
              <ul className="study-history" data-testid="research-insights-contradictions">
                {insights.contradictions.map((text, index) => <li key={index} translate="no">{text}</li>)}
              </ul>
            </>
          )}
          {insights.recommendations.length > 0 && (
            <>
              <h4>What to do</h4>
              <ul className="study-history" data-testid="research-insights-recommendations">
                {insights.recommendations.map((text, index) => <li key={index} translate="no">{text}</li>)}
              </ul>
            </>
          )}
          {insights.observations.length > 0 && (
            <>
              <h4>New observations</h4>
              <Hint>What the stories show and none of your assumptions covers. Add one to the assumptions to have every story checked against it.</Hint>
              <div className="stack" data-testid="research-insights-observations">
                {insights.observations.map((observation, index) => (
                  <div className="stack source-row" key={index} data-testid="research-insights-observation">
                    <strong translate="no">{observation.title}</strong>
                    {observation.text && <span translate="no">{observation.text}</span>}
                    <div className="row">
                      <button type="button" className="link-btn" disabled={!observation.evidenceIds.length}
                        onClick={() => onDrilldown('Stories behind the observation', observation.evidenceIds, { detail: observation.title, detailLiteral: true })}>
                        {observation.evidenceIds.length} <span>stories</span>
                      </button>
                      {known.has(lineKey(observation.title)) ? <Badge tone="good">Added to assumptions</Badge> : (
                        <Button variant="quiet" icon="plus" disabled={adding.busy || Boolean(stopped)} title={stopped ?? undefined}
                          onClick={() => void add(observation.title)} data-testid="research-insights-add-assumption">
                          Add to assumptions
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {coverage ?? (insights.gaps.length > 0 && (
            <>
              <h4>What is missing</h4>
              <div className="stack" data-testid="research-insights-gaps">
                {insights.gaps.map((gap, index) => (
                  <div className="stack source-row" key={index}>
                    <strong translate="no">{gap.title}</strong>
                    {gap.text && <span><span className="muted">To find out</span>: <span translate="no">{gap.text}</span></span>}
                  </div>
                ))}
              </div>
            </>
          ))}
        </>
      )}

      <h4>How well the stories fit the study</h4>
      {!described ? (
        <Hint>Describe the audience and the place in Edit study: each story is then checked against them.</Hint>
      ) : !fit?.criteria.length ? (
        <Hint>The stories are not checked against the audience and the place yet. Recalculate to check them.</Hint>
      ) : (
        <>
          <table className="table research-stats-table" data-testid="research-fit">
            <thead>
              <tr>
                <th>Condition</th>
                {FIT_VALUES.map((value) => <th className="study-count" key={value}>{FIT_LABELS[value]}</th>)}
              </tr>
            </thead>
            <tbody>
              {fit.criteria.map((criterion) => (
                <tr key={criterion.id} data-testid="research-fit-row">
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
              ))}
            </tbody>
          </table>
          <p className="muted small">
            <span>A story fits a condition only when it says so itself. "Not said" is not a mismatch: the story does not tell.</span>
            {fit.pending.length > 0 && <> <span>Stories not checked yet</span>: {fit.pending.length}.</>}
          </p>
        </>
      )}
    </div>
  )
}
