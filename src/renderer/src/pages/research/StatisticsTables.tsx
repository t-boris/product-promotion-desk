import type { ReactNode } from 'react'
import { PAYMENT_STATES, STORY_SCENARIOS, type PaymentState, type ResearchSample, type StoryScenario } from '../../../../shared/research'
import type { ResearchDrilldownOptions } from '../../../../shared/research-filters'
import type { Id } from '../../../../shared/types'
import { Badge, Card } from '../../ui'
import { PAYMENT_LABELS, PAYMENT_TONE, RegionLabel, SCENARIO_LABELS } from './labels'

/** Opens the exact records behind a number. */
export type OnDrilldown = (label: string, evidenceIds: Id[], options?: ResearchDrilldownOptions) => void

interface TableProps {
  sample: ResearchSample
  onDrilldown: OnDrilldown
}

function CountButton({ count, testId, onPress }: { count: number; testId: string; onPress: () => void }) {
  return <button type="button" className="link-btn" onClick={onPress} data-testid={testId}>{count}</button>
}

/** A number that opens its records; a zero has none to open. */
export function CountOrZero(props: { count: number; testId: string; onPress: () => void }) {
  return props.count > 0 ? <CountButton {...props} /> : <span className="muted">0</span>
}

/** A table of story counts. It scrolls sideways on its own, so it is a region the keyboard can reach. */
function StatsTable({ name, rowHeading, shareHeading, testId, children }: {
  name: string; rowHeading: string; shareHeading?: string; testId: string; children: ReactNode
}) {
  return (
    <div className="research-table-wrap" tabIndex={0} role="region" aria-label={name}>
      <table className="table research-stats-table" data-testid={testId}>
        <thead>
          <tr>
            <th>{rowHeading}</th>
            <th className="study-count">Stories</th>
            {shareHeading && <th>{shareHeading}</th>}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function StatsRow({ unknown, name, children }: { unknown: boolean; name: ReactNode; children: ReactNode }) {
  return (
    <tr className={unknown ? 'research-row-unknown' : undefined}>
      <td>{name}</td>
      <td className="study-count">{children}</td>
    </tr>
  )
}

export function PaymentTable({ sample, onDrilldown }: TableProps) {
  const total = sample.stories.evidenceIds.length
  return (
    <Card title="Payment status">
      <StatsTable name="Payment status" rowHeading="Payment status" shareHeading="Share of sample" testId="research-stats-payment">
        {PAYMENT_STATES.map((state) => (
          <PaymentRow key={state} state={state} evidenceIds={sample.payment[state].evidenceIds} total={total} onDrilldown={onDrilldown} />
        ))}
      </StatsTable>
    </Card>
  )
}

function PaymentRow({ state, evidenceIds, total, onDrilldown }: { state: PaymentState; evidenceIds: Id[]; total: number; onDrilldown: OnDrilldown }) {
  const count = evidenceIds.length
  const share = total > 0 ? `${Math.round((count / total) * 100)}%` : '0%'
  return (
    <tr className={state === 'no_data' ? 'research-row-unknown' : undefined}>
      <td>
        <Badge tone={PAYMENT_TONE[state]}>{PAYMENT_LABELS[state]}</Badge>
      </td>
      <td className="study-count">
        <CountOrZero count={count} testId={`research-stats-payment-${state}`}
          onPress={() => onDrilldown('Payment status', evidenceIds, { detail: PAYMENT_LABELS[state] })} />
      </td>
      <td>
        <span className="research-share-bar" aria-hidden="true">
          <span style={{ width: share }} />
        </span>{' '}
        <span className="muted small">{count} <span>of</span> {total}</span>
      </td>
    </tr>
  )
}

export function ScenarioTable({ sample, onDrilldown }: TableProps) {
  return (
    <Card title="Story outcomes">
      <StatsTable name="Story outcomes" rowHeading="Scenario" testId="research-stats-scenarios">
        {STORY_SCENARIOS.map((scenario) => (
          <ScenarioRow key={scenario} scenario={scenario} evidenceIds={sample.scenarios[scenario].evidenceIds} onDrilldown={onDrilldown} />
        ))}
      </StatsTable>
    </Card>
  )
}

function ScenarioRow({ scenario, evidenceIds, onDrilldown }: { scenario: StoryScenario; evidenceIds: Id[]; onDrilldown: OnDrilldown }) {
  return (
    <StatsRow unknown={scenario === 'other'} name={SCENARIO_LABELS[scenario]}>
      <CountOrZero count={evidenceIds.length} testId={`research-stats-scenario-${scenario}`}
        onPress={() => onDrilldown('Scenario', evidenceIds, { detail: SCENARIO_LABELS[scenario] })} />
    </StatsRow>
  )
}

type RegionRow = ResearchSample['regions'][number]

/** The most told region first; the unknown one last, whatever its count. */
function byCountUnknownLast(a: RegionRow, b: RegionRow): number {
  if (a.region === '') return 1
  if (b.region === '') return -1
  return b.count.evidenceIds.length - a.count.evidenceIds.length || a.region.localeCompare(b.region)
}

export function RegionTable({ sample, geography, onDrilldown }: TableProps & { geography: string }) {
  const hasUnknown = sample.regions.some((row) => row.region.trim() === '')
  return (
    <Card title="Region">
      <StatsTable name="Region" rowHeading="Region" testId="research-stats-regions">
        {[...sample.regions].sort(byCountUnknownLast).map(({ region, count }) => (
          <RegionCountRow key={region || '__unknown'} region={region} evidenceIds={count.evidenceIds} geography={geography} onDrilldown={onDrilldown} />
        ))}
        {!hasUnknown && (
          <tr className="research-row-unknown">
            <td><RegionLabel region="" geography={geography} /></td>
            <td className="study-count"><span className="muted">0</span></td>
            <td className="study-count"><span className="muted">0</span></td>
          </tr>
        )}
      </StatsTable>
    </Card>
  )
}

function RegionCountRow({ region, evidenceIds, geography, onDrilldown }: {
  region: string; evidenceIds: Id[]; geography: string; onDrilldown: OnDrilldown
}) {
  const unknown = region.trim() === ''
  const open = (): void =>
    onDrilldown(unknown ? 'Region unknown' : 'Region', evidenceIds, unknown ? undefined : { detail: region, detailLiteral: true })
  return (
    <StatsRow unknown={unknown} name={<RegionLabel region={region} geography={geography} />}>
      <CountButton count={evidenceIds.length} testId={unknown ? 'research-stats-region-unknown' : `research-stats-region-${region}`} onPress={open} />
    </StatsRow>
  )
}

export function GapsTable({ sample, onDrilldown }: TableProps) {
  const gaps = [
    { key: 'date', label: 'Date unknown', count: sample.unknownDate },
    { key: 'price', label: 'Price unknown (not treated as zero)', count: sample.unknownPrice },
    { key: 'messages', label: 'Message identity unknown', count: sample.unknownMessages },
    { key: 'pending', label: 'Labels awaiting extraction', count: sample.pendingLabels }
  ]
  return (
    <Card title="Unknowns and sample gaps">
      <StatsTable name="Unknowns and sample gaps" rowHeading="Unknown or gap" testId="research-stats-unknowns">
        {gaps.map(({ key, label, count }) => (
          <StatsRow key={key} unknown name={label}>
            <CountOrZero count={count.evidenceIds.length} testId={`research-stats-unknown-${key}`} onPress={() => onDrilldown(label, count.evidenceIds)} />
          </StatsRow>
        ))}
      </StatsTable>
      {sample.earliestDate && (
        <div className="muted small">
          <span>Source dates</span> · {sample.earliestDate.slice(0, 10)} – {sample.latestDate?.slice(0, 10)}
        </div>
      )}
    </Card>
  )
}
