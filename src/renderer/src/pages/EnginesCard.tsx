import type { AppSettings, EngineId, EngineStatus } from '../../../shared/types'
import { call, useAction, type Query } from '../hooks'
import { Icon } from '../icons'
import { Badge, Button, Card, EmptyState, ErrorNote, Hint, Loading, More } from '../ui'
import { engineChoiceVariant, recommendedEngineId, splitEngineDetail } from './engine-detail'
import { EngineModelField } from './EngineModelField'

/** The AI engines found on this Mac: what each one is and can do, its models, and which one the application uses. */
export function EnginesCard({ engines, current }: { engines: Query<EngineStatus[]>; current: AppSettings | undefined }) {
  const [selectEngine, selecting] = useAction((id: EngineId) => call('engines.select', { id }))
  const [recheck, rechecking] = useAction(async () => {
    engines.reload()
  })
  const recommendedId = recommendedEngineId(engines.data ?? [])
  const anySelected = engines.data?.some((engine) => engine.id === current?.engineId) ?? false
  return (
    <Card
      title="AI engine"
      actions={
        <Button onClick={() => void recheck()} disabled={rechecking.busy}>
          Re-check
        </Button>
      }
    >
      <Hint>Promotion data lives in this application, not in the engine. You can switch engines at any time; products, claims and history stay as they are.</Hint>
      <More label="Without an engine">
        <Hint>Without an engine you can still enter product data by hand.</Hint>
      </More>
      <ErrorNote error={engines.error ?? selecting.error} />
      {engines.loading && !engines.data && <Loading what="Checking installed engines" />}
      {engines.data && engines.data.length === 0 && <EmptyState title="No AI engines found">Install Codex or Claude Code to enable analysis and drafting.</EmptyState>}
      <div className="rows engines">
        {engines.data?.map((engine) => (
          <EngineRow key={engine.id} engine={engine} current={current} recommendedId={recommendedId} anySelected={anySelected} selecting={selecting.busy} onSelect={() => void selectEngine(engine.id)} />
        ))}
      </div>
    </Card>
  )
}

function EngineRow({
  engine,
  current,
  recommendedId,
  anySelected,
  selecting,
  onSelect
}: {
  engine: EngineStatus
  current: AppSettings | undefined
  recommendedId: string | null
  anySelected: boolean
  /** An engine is being chosen: the buttons wait. */
  selecting: boolean
  onSelect: () => void
}) {
  const selected = current?.engineId === engine.id
  return (
    <div className="engine" data-testid={`engine-${engine.id}`}>
      <div className="engine-body">
        <EngineName engine={engine} selected={selected} recommended={engine.id === recommendedId} />
        <EngineNotes engine={engine} />
        <EngineModelField key={engine.checkedAt} engine={engine.id} label={engine.label} saved={current?.models?.[engine.id] ?? ''} assistant={current?.assistantModels?.[engine.id] ?? { chat: '', background: '' }} installed={engine.installed} />
        <EnginePath engine={engine} />
      </div>
      {selected ? (
        <span className="engine-in-use" data-testid={`engine-in-use-${engine.id}`}>
          <Icon name="check" /> In use
        </span>
      ) : (
        <Button variant={engineChoiceVariant(engine.id, recommendedId, anySelected)} disabled={!engine.installed || selecting} onClick={onSelect}>
          Use this engine
        </Button>
      )}
    </div>
  )
}

/** One line says what is installed: "Claude Code 2.1.325 · Ready". The path is a detail (BUG-037). */
function EngineName({ engine, selected, recommended }: { engine: EngineStatus; selected: boolean; recommended: boolean }) {
  return (
    <div className="engine-name">
      <strong>{engine.label}</strong>
      {engine.version && (
        <span className="hint" data-testid={`engine-version-${engine.id}`}>
          {engine.version}
        </span>
      )}
      {selected && <Badge>Selected</Badge>}
      {recommended && !selected && <Badge tone="info">Recommended</Badge>}
      {engine.installed ? <Badge tone={engine.ready ? 'good' : 'warn'}>{engine.ready ? 'Ready' : 'Installed'}</Badge> : <Badge>Not installed</Badge>}
    </div>
  )
}

function EnginePath({ engine }: { engine: EngineStatus }) {
  if (!engine.path) return null
  return (
    <More label="Details">
      <div className="mono engine-location" data-testid={`engine-path-${engine.id}`}>
        {engine.path}
      </div>
    </More>
  )
}

/** What the engine says about itself, each part on a line of its own. */
function EngineNotes({ engine }: { engine: EngineStatus }) {
  const detail = splitEngineDetail(engine.detail)
  return (
    <>
      {/* The engine's own summary repeats the version and the badge when it answers; it is shown only when it says what is wrong:
          "codex was not found. Install Codex, then re-check.", or why the check failed. */}
      {!engine.ready && detail.summary && <div className="hint">{detail.summary}</div>}
      {detail.writing && <div className={`hint${detail.limits ? ' warn' : ''}`}>{detail.writing}</div>}
      {detail.missions && <div className="hint">{detail.missions}</div>}
    </>
  )
}
