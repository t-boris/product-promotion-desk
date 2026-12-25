import type { AnalysisStageName, EngineStatus, PassportView, Product } from '../../../../shared/types'
import { call, useAction, useQuery } from '../../hooks'
import { productHref } from '../../route'
import { Badge, Button, Card, ErrorNote, formatTime, Hint } from '../../ui'
import { describeSources, planStages, progressOf, type PlannedStage } from './analysis-plan'
import { ANALYSIS_LABELS, ANALYSIS_TONES, STAGE_LABELS, STAGE_STATUS_LABELS, STAGE_TONES } from './labels'
import { useTabMainVariant } from './LaunchPath'

function StageRow({ planned }: { planned: PlannedStage }) {
  const { stage, needed, reason } = planned
  return (
    <div className={`list-row${needed ? '' : ' not-needed'}`} data-testid={`stage-${stage.name as AnalysisStageName}`} data-status={needed ? stage.status : 'not_needed'}>
      <div>
        <strong>{STAGE_LABELS[stage.name]}</strong>
        {!needed && <div className="hint">{reason}</div>}
        {needed && stage.detail && <div className="hint">{stage.detail}</div>}
      </div>
      <div className="row">
        {needed && stage.status !== 'pending' && stage.updatedAt && <span className="hint">{formatTime(stage.updatedAt)}</span>}
        {needed ? <Badge tone={STAGE_TONES[stage.status]}>{STAGE_STATUS_LABELS[stage.status]}</Badge> : <Badge>Not needed</Badge>}
      </div>
    </div>
  )
}

type AnalysisStatus = Product['analysisStatus']

const RESUMABLE: AnalysisStatus[] = ['paused', 'failed']

function startLabel(status: AnalysisStatus): string {
  if (RESUMABLE.includes(status)) return 'Resume analysis'
  return status === 'complete' ? 'Run again' : 'Start analysis'
}

/** The AI engine chosen in Settings, and whether it is known to be missing: nothing is said before the settings and the engines have arrived. */
function useAnalysisEngine(): { engine: EngineStatus | undefined; missing: boolean } {
  const settings = useQuery('app.settings.get', undefined, ['settings'])
  const engines = useQuery('engines.list', undefined, ['settings'])
  const engine = engines.data?.find((e) => e.id === settings.data?.engineId)
  const known = !settings.loading && !engines.loading
  return { engine, missing: known && engine?.ready !== true }
}

/** One status: the badge and the step count. The same word is in the product header, which links here. */
function AnalysisProgress({ status, done, total }: { status: AnalysisStatus; done: number; total: number }) {
  return (
    <>
      <div className="row">
        <Badge tone={status === 'idle' ? 'warn' : ANALYSIS_TONES[status]}>{ANALYSIS_LABELS[status]}</Badge>
        <span className="hint" data-testid="analysis-progress">
          {done} of {total} steps finished
        </span>
      </div>
      {/* An empty bar before a run says nothing; it appears when there is something to follow. */}
      {status !== 'idle' && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}>
          <div className="progress-bar" style={{ width: `${total === 0 ? 0 : (done / total) * 100}%` }} />
        </div>
      )}
    </>
  )
}

/** What the analysis will read, and the one reason it cannot start for the lack of it. */
function AnalysisReads({ view, blocked }: { view: PassportView; blocked: string | null }) {
  return (
    <>
      <Hint tone="strong" data-testid="analysis-reads">
        Will read: {describeSources(view.sources)}.{' '}
        <a href={productHref(view.product.id, 'sources')} data-testid="analysis-sources-link">
          {view.sources.length === 0 ? 'Add a source' : 'Sources'}
        </a>
      </Hint>
      {blocked && (
        <Hint tone="warn" data-testid="analysis-blocked">
          {blocked}
        </Hint>
      )}
    </>
  )
}

function EngineMissing({ engine }: { engine: EngineStatus | undefined }) {
  return (
    <div className="note warn" data-testid="analysis-no-engine">
      {engine ? `${engine.label} is not ready${engine.detail ? ` (${engine.detail})` : ''}.` : 'No AI engine is selected.'} Analysis needs one. You can still fill in the passport by hand on the Passport tab, or{' '}
      <a href="#/settings">choose an engine in Settings</a>.
    </div>
  )
}

/** Runs and follows the analysis. It needs a working AI engine; the passport can always be filled in by hand instead. */
export function AnalysisTab({ view }: { view: PassportView }) {
  const { product } = view
  const { engine, missing: engineMissing } = useAnalysisEngine()

  const [start, starting] = useAction(() => call('analysis.start', { productId: product.id }))
  const [stop, stopping] = useAction(() => call('analysis.stop', { productId: product.id }))

  const planned = planStages(view.stages, view.sources)
  const { done, total } = progressOf(planned)
  // The one reason the button is off, at reading size beside it. The engine has its own note below.
  const blocked = view.sources.length === 0 ? 'Add a source first: there is nothing to analyze.' : null
  // Starting the analysis is the main action of this tab while the passport is the path's next stage, unless the product's edit form is open and
  // owns the filled button. Once the passport is approved the next stage owns it, and "Run again" is a bezel (BUG-065).
  const mainVariant = useTabMainVariant('analysis')

  const stopButton = (
    <Button onClick={() => void stop()} disabled={stopping.busy} data-testid="analysis-stop">
      {stopping.busy ? 'Stopping…' : 'Stop'}
    </Button>
  )
  const startButton = (
    <Button variant={mainVariant} onClick={() => void start()} disabled={starting.busy || engineMissing || blocked !== null} title={blocked ?? undefined} data-testid="analysis-start">
      {starting.busy ? 'Starting…' : startLabel(product.analysisStatus)}
    </Button>
  )

  return (
    <div className="stack" data-testid="analysis-tab">
      <Card title="Analysis" actions={product.analysisStatus === 'running' ? stopButton : startButton}>
        <div className="stack">
          <AnalysisProgress status={product.analysisStatus} done={done} total={total} />
          <AnalysisReads view={view} blocked={blocked} />
          <ul className="plain-list analysis-points">
            <li>The AI reads your sources and proposes statements for the passport. Nothing is approved automatically.</li>
            <li>Stopping keeps the finished steps; resuming continues from where it stopped.</li>
            <li>Running it again after it is complete starts over and adds new proposals to a draft. The approved passport is not changed.</li>
          </ul>
          {engineMissing && <EngineMissing engine={engine} />}
          <ErrorNote error={starting.error ?? stopping.error} />
        </div>
        <div className="rows analysis-steps" data-testid="analysis-stages">
          {planned.map((p) => (
            <StageRow key={p.stage.name} planned={p} />
          ))}
        </div>
      </Card>
    </div>
  )
}
