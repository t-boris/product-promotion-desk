import { useState } from 'react'
import {
  EXPANSION_LIMITS, gapKey,
  type ExpansionOutcome, type ExpansionRound, type ExpansionRun, type ExpansionStep, type ExpansionView, type GapAction, type ResearchGap,
  type StudyDetail
} from '../../../../shared/research'
import type { Id } from '../../../../shared/types'
import { AiProgressPanel } from '../../AiProgress'
import { call, useAction, useQuery } from '../../hooks'
import { Badge, Button, Disclosure, ErrorNote, Field, Hint, formatTime } from '../../ui'
import type { OnDrilldown } from './drilldown'
import { studyStoppedReason } from './labels'

const ACTION_LABELS: Record<GapAction, string> = { search: 'Search', ask: 'Question' }

const OUTCOME_TEXT: Record<ExpansionOutcome, string> = {
  iterations: 'All the iterations were made.',
  requests: 'The limit of AI requests was reached.',
  no_new: 'The last round found no new stories.',
  nothing_to_search: 'Nothing is left for a search to fill: the rest can only be learned by asking buyers.',
  nothing_missing: 'The reading of the stories names nothing missing.',
  stopped: 'Stopped.',
  interrupted: 'Interrupted: the application was closed while it worked.',
  failed: 'It could not finish.'
}

const WORKING_TEXT: Record<GapAction, string> = { search: 'Searching…', ask: 'Preparing the question…' }

function KnownSkipped({ count }: { count: number }) {
  return count > 0 && <span className="muted small"> · <span>known addresses skipped</span>: {count}</span>
}

function StepDetail({ text }: { text: string | undefined }) {
  return text && <div className="muted small">{text}</div>
}

function StepResult({ step, onDrilldown }: { step: ExpansionStep | undefined; onDrilldown: OnDrilldown }) {
  if (!step) return <span className="muted">Not done yet</span>
  const known = <KnownSkipped count={step.known} />
  const detail = <StepDetail text={step.detail} />
  switch (step.status) {
    case 'found':
      return (
        <>
          <button type="button" className="link-btn" onClick={() => onDrilldown('New stories of the continued research', step.evidenceIds, { detail: step.gap, detailLiteral: true })}
            data-testid="research-coverage-new">
            <span>New stories</span>: {step.evidenceIds.length}
          </button>
          {known}
        </>
      )
    case 'nothing_new':
      return <><span>Nothing new</span>{known}{detail}</>
    case 'proposed':
      return <span>Question proposed in Questions</span>
    case 'failed':
      return <><Badge tone="warn">Not done</Badge>{detail}</>
    case 'skipped':
      return <><Badge tone="warn">Not done</Badge>{detail}</>
    case 'stopped':
      return <span>Stopped before it finished</span>
    case 'working':
      return <><span>{WORKING_TEXT[step.action]}</span>{detail}</>
    case 'waiting':
      return <span className="muted">Waiting</span>
  }
}

/** The run in one line: how far it went within its limits and what it found. */
function RunLine({ run }: { run: ExpansionRun }) {
  const steps = run.rounds.flatMap((round) => round.steps)
  const found = steps.reduce((sum, step) => sum + step.evidenceIds.length, 0)
  const known = steps.reduce((sum, step) => sum + step.known, 0)
  return (
    <p className="muted small" data-testid="research-coverage-run">
      <span>{run.running ? 'Continuing' : 'Last run'}</span>: <span>iteration</span> {Math.max(1, run.rounds.length)} <span>of</span> {run.limits.iterations}
      {' · '}<span>AI requests used</span> {run.used} <span>of</span> {run.limits.requests}
      {' · '}<span>new stories</span> {found}
      {' · '}<span>known addresses skipped</span> {known}
      {!run.running && run.finishedAt && <> · {formatTime(run.finishedAt)}</>}
      {!run.running && run.outcome && <>. <span>{OUTCOME_TEXT[run.outcome]}</span></>}
      {!run.running && run.detail && <> <span>{run.detail}</span></>}
    </p>
  )
}

const DEFAULT_LIMITS: ExpansionRun['limits'] = { iterations: EXPANSION_LIMITS.iterations.default, requests: EXPANSION_LIMITS.requests.default }

type LimitBounds = { min: number; max: number }

const within = (value: number, bounds: LimitBounds): boolean => Number.isInteger(value) && value >= bounds.min && value <= bounds.max

/** Why the research cannot be continued now, or null. One sentence per disabled button, from the same condition that disables it. */
function continueBlockedReason(study: StudyDetail, gaps: ResearchGap[], limits: ExpansionRun['limits']): string | null {
  const stopped = studyStoppedReason(study)
  if (stopped) return stopped
  if (!gaps.length) return 'The reading of the stories names nothing missing.'
  if (within(limits.iterations, EXPANSION_LIMITS.iterations) && within(limits.requests, EXPANSION_LIMITS.requests)) return null
  return `Choose ${EXPANSION_LIMITS.iterations.min} to ${EXPANSION_LIMITS.iterations.max} iterations and ${EXPANSION_LIMITS.requests.min} to ${EXPANSION_LIMITS.requests.max} AI requests.`
}

function LimitField({ label, bounds, value, disabled, onChange, testId }: {
  label: string; bounds: LimitBounds; value: number; disabled: boolean; onChange: (value: number) => void; testId: string
}) {
  return (
    <Field label={label}>
      <input className="input research-coverage-limit" type="number" min={bounds.min} max={bounds.max} step={1}
        value={Number.isNaN(value) ? '' : value} disabled={disabled} onChange={(event) => onChange(event.target.valueAsNumber)}
        data-testid={testId} />
    </Field>
  )
}

/** The limits of a run, Continue research and Stop. The limits start from the last run's, so the owner's choice stays. */
function RunControls({ study, gaps, last, reload }: { study: StudyDetail; gaps: ResearchGap[]; last: ExpansionRun | null; reload: () => void }) {
  const ref = { productId: study.productId, studyId: study.id }
  const initial = last?.limits ?? DEFAULT_LIMITS
  const [iterations, setIterations] = useState<number>(initial.iterations)
  const [requests, setRequests] = useState<number>(initial.requests)
  const [start, starting] = useAction(async () => {
    await call('research.expansion.run', { ...ref, version: study.version, limits: { iterations, requests } })
    reload()
  })
  const [stop, stopping] = useAction(async () => {
    await call('research.expansion.stop', ref)
    reload()
  })
  const running = Boolean(last?.running) || starting.busy
  const blocked = continueBlockedReason(study, gaps, { iterations, requests })
  return (
    <>
      <div className="row research-coverage-actions">
        <LimitField label="Iterations" bounds={EXPANSION_LIMITS.iterations} value={iterations} disabled={running} onChange={setIterations}
          testId="research-coverage-iterations" />
        <LimitField label="AI requests" bounds={EXPANSION_LIMITS.requests} value={requests} disabled={running} onChange={setRequests}
          testId="research-coverage-requests" />
        <Button variant="secondary" disabled={running || Boolean(blocked)} onClick={() => void start()} data-testid="research-continue-research">
          Continue research
        </Button>
        {running && (
          <Button variant="quiet" disabled={stopping.busy} onClick={() => void stop()} data-testid="research-stop-continuing">Stop</Button>
        )}
      </div>
      {blocked && !running && <Hint data-testid="research-continue-reason">{blocked}</Hint>}
      <ErrorNote error={starting.error ?? stopping.error} />
    </>
  )
}

/** What the runs did about the gaps: the latest step of each gap, and the steps of the gaps no longer named. */
function stepsOfGaps(gaps: ResearchGap[], view: ExpansionView | undefined): { latest: Map<string, ExpansionStep>; dropped: ExpansionStep[] } {
  // What the program last did about each gap, by any run of this question version, whatever the case and closing punctuation of its title.
  const latest = new Map((view?.latest ?? []).map((step) => [gapKey(step.gap), step]))
  const named = new Set(gaps.map((gap) => gapKey(gap.title)))
  // The gaps the last run worked on that the new reading of the stories no longer names: what was done about them stays in sight.
  const dropped = [...new Map((view?.last?.rounds ?? []).flatMap((round) => round.steps).map((step) => [gapKey(step.gap), step])).entries()]
    .filter(([key]) => !named.has(key)).map(([key, step]) => latest.get(key) ?? step)
  return { latest, dropped }
}

function GapRow({ gap, step, onDrilldown }: { gap: ResearchGap; step: ExpansionStep | undefined; onDrilldown: OnDrilldown }) {
  return (
    <tr data-testid="research-coverage-row">
      <td>
        <strong translate="no">{gap.title}</strong>
        {gap.text && <div className="muted small"><span>To find out</span>: <span translate="no">{gap.text}</span></div>}
      </td>
      <td>
        {gap.action ? (
          <><Badge tone={gap.action === 'ask' ? 'info' : 'neutral'}>{ACTION_LABELS[gap.action]}</Badge> <span translate="no">{gap.next}</span></>
        ) : <span className="muted">Recalculate to plan the next action.</span>}
      </td>
      <td className="research-coverage-result"><StepResult step={step} onDrilldown={onDrilldown} /></td>
    </tr>
  )
}

function DroppedGapRow({ step, onDrilldown }: { step: ExpansionStep; onDrilldown: OnDrilldown }) {
  return (
    <tr className="research-coverage-dropped" data-testid="research-coverage-dropped">
      <td><strong translate="no">{step.gap}</strong></td>
      <td>The new reading of the stories no longer names this gap.</td>
      <td className="research-coverage-result"><StepResult step={step} onDrilldown={onDrilldown} /></td>
    </tr>
  )
}

function GapTable({ gaps, latest, dropped, onDrilldown }: {
  gaps: ResearchGap[]; latest: Map<string, ExpansionStep>; dropped: ExpansionStep[]; onDrilldown: OnDrilldown
}) {
  return (
    <table className="table research-stats-table research-coverage" data-testid="research-coverage">
      <thead>
        <tr>
          <th>Gap</th>
          <th>Next action of the program</th>
          <th className="research-coverage-result">Result so far</th>
        </tr>
      </thead>
      <tbody>
        {gaps.map((gap, index) => (
          <GapRow key={`${gapKey(gap.title)}:${index}`} gap={gap} step={latest.get(gapKey(gap.title))} onDrilldown={onDrilldown} />
        ))}
        {dropped.map((step) => <DroppedGapRow key={`dropped:${gapKey(step.gap)}`} step={step} onDrilldown={onDrilldown} />)}
      </tbody>
    </table>
  )
}

function RoundSteps({ round, onDrilldown }: { round: ExpansionRound; onDrilldown: OnDrilldown }) {
  return (
    <div className="stack">
      <strong><span>Round</span> {round.iteration}</strong>
      <ul className="study-history">
        {round.steps.map((step, index) => (
          <li key={index}>
            <span translate="no">{step.gap}</span> — <Badge>{ACTION_LABELS[step.action]}</Badge> <span translate="no">{step.next}</span>
            {' — '}<StepResult step={step} onDrilldown={onDrilldown} />
            {step.question && <div className="muted small" translate="no">{step.question.title}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The last run: its line, its progress while it works, and what each round did. */
function RunReport({ run, studyId, onDrilldown }: { run: ExpansionRun; studyId: Id; onDrilldown: OnDrilldown }) {
  return (
    <>
      <RunLine run={run} />
      {run.running && <AiProgressPanel subject={studyId} />}
      {run.rounds.length > 0 && (
        <Disclosure title="What the last run did" aside={String(run.rounds.length)} testId="research-coverage-rounds">
          {run.rounds.map((round) => <RoundSteps key={round.iteration} round={round} onDrilldown={onDrilldown} />)}
        </Disclosure>
      )}
    </>
  )
}

/**
 * What the study lacks and what the program does about it (DEC-079): the gaps of the reading, each with the next action of the program
 * and what the last run did about it, the limits of a run, Continue research and Stop, and what each round did.
 */
export function CoveragePanel({ study, gaps, onDrilldown }: { study: StudyDetail; gaps: ResearchGap[]; onDrilldown: OnDrilldown }) {
  const ref = { productId: study.productId, studyId: study.id }
  const query = useQuery('research.expansion', ref, ['research'])
  const last = query.data?.last ?? null
  const { latest, dropped } = stepsOfGaps(gaps, query.data)
  return (
    <div className="stack" data-testid="research-coverage-panel">
      <h4>What is missing and what the program will do</h4>
      {gaps.length === 0 && <Hint>The reading of the stories names nothing missing.</Hint>}
      {gaps.length + dropped.length > 0 && (
        <>
          <Hint>
            Continue research acts on these rows: it searches the web for each "Search" row and never reads a page the study already has,
            and it prepares a question for each "Question" row. Nothing is posted. Then it reads the stories again and repeats with the new
            gaps, within the limits below.
          </Hint>
          <GapTable gaps={gaps} latest={latest} dropped={dropped} onDrilldown={onDrilldown} />
        </>
      )}

      {query.data && <RunControls key={last?.id ?? 'none'} study={study} gaps={gaps} last={last} reload={query.reload} />}
      <ErrorNote error={query.error} />
      {last && <RunReport run={last} studyId={study.id} onDrilldown={onDrilldown} />}
    </div>
  )
}
