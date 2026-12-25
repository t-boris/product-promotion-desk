import { ChartAxes, ChartPlot, plotArea, type PlotArea } from './ChartPlot'
import { dayLabel, describeSeries, formatNumber, linePaths, linearScale, niceTicks, type LineSeries } from './geometry'
import { ChartLegend, ChartTable, ChartTip, useChartCursor, type LegendItem } from './parts'
import { useChartWidth } from './use-chart-width'
import './charts.css'

export type { LineSeries }

const PAD = { left: 44, right: 12, top: 8, bottom: 24 }
/** At most this many lines: the fifth would be a colour nobody can tell from the others. */
export const MAX_LINES = 4

type Slot = LegendItem['slot']
const slotOf = (index: number): Slot => (index + 1) as Slot
const reading = (value: number | null): string => (value === null ? 'no reading' : formatNumber(value))

/** Where a day and a value lie on the plot. `step` is the distance between two days. */
function lineScales(count: number, shown: LineSeries[], { left, top, plotW, plotH }: PlotArea) {
  const known = shown.flatMap((s) => s.values).filter((v): v is number => v !== null)
  const ticks = niceTicks(known.length ? Math.min(...known) : 0, known.length ? Math.max(...known) : 1, 4)
  return {
    ticks,
    x: linearScale(0, Math.max(count - 1, 1), left, left + plotW),
    y: linearScale(ticks[0], ticks[ticks.length - 1], top + plotH, top),
    step: count > 1 ? plotW / (count - 1) : plotW
  }
}

/** One series: its unbroken runs, a dot for a reading that stands alone, and a dot for the day under the cursor (`at`). */
function SeriesLine({ values, slot, at, x, y }: { values: (number | null)[]; slot: Slot; at: number | null; x: (index: number) => number; y: (value: number) => number }) {
  const runs = linePaths(values.map((value, i) => ({ x: x(i), y: value === null ? null : y(value) })))
  const color = `var(--series-${slot})`
  return (
    <g>
      {runs.map((run, i) => run.d && <path key={i} className="chart-line" stroke={color} d={run.d} />)}
      {runs.filter((run) => run.points.length === 1).map((run) => <circle key={run.points[0].x} className="chart-dot" fill={color} cx={run.points[0].x} cy={run.points[0].y} r={4} />)}
      {at !== null && values[at] !== null && <circle className="chart-dot" fill={color} cx={x(at)} cy={y(values[at])} r={4} />}
    </g>
  )
}

/**
 * One metric over the days, a line for each series (a channel). Colour follows the series' place in the list given, so the caller keeps
 * the order stable. A missing reading breaks the line and is "no reading" in the readout, never zero. Hover or arrow keys give a day.
 */
export function LineChart({ days, series, unit, height = 200 }: { days: string[]; series: LineSeries[]; unit: string; height?: number }) {
  const shown = series.slice(0, MAX_LINES)
  const [ref, width] = useChartWidth()
  const cursor = useChartCursor(days.length)
  const at = cursor.index
  const area = plotArea(width, height, PAD)
  const { ticks, x, y, step } = lineScales(days.length, shown, area)
  const every = Math.max(1, Math.ceil(72 / Math.max(step, 1)))
  const legend: LegendItem[] = shown.map((s, i) => ({ key: s.key, label: s.label, slot: slotOf(i), shape: 'line' }))
  const described = shown.map((s) => describeSeries(s.label, s.values.map((value, i) => ({ day: days[i], value })))).join(' ')
  const dayAt = (offset: number): number | null => (days.length > 0 ? Math.max(0, Math.min(days.length - 1, Math.round(offset / Math.max(step, 1)))) : null)

  return (
    <div className="chart" data-testid="metric-chart">
      <div className="chart-surface" ref={ref}>
        <ChartPlot area={area} label={`${unit} over ${days.length} days. ${described} Arrow keys move through the days.`} cursor={cursor} dayAt={dayAt}>
          <ChartAxes area={area} ticks={ticks} y={y} days={days} dayX={x} every={every} />
          {at !== null && <line className="chart-cursor" x1={x(at)} x2={x(at)} y1={PAD.top} y2={PAD.top + area.plotH} />}
          {shown.map((s, i) => <SeriesLine key={s.key} values={s.values} slot={slotOf(i)} at={at} x={x} y={y} />)}
        </ChartPlot>
        {at !== null && <ChartTip x={x(at)} width={width} head={dayLabel(days[at])} rows={shown.map((s, i) => ({ ...legend[i], value: reading(s.values[at]) }))} />}
      </div>
      <ChartLegend items={legend} />
      {series.length > MAX_LINES && <p className="chart-empty">Showing {MAX_LINES} of {series.length} channels; the others are in each channel's own tile.</p>}
      <ChartTable head={['Day', ...shown.map((s) => s.label)]} rows={days.map((day, i) => [dayLabel(day), ...shown.map((s) => reading(s.values[i]))])} />
    </div>
  )
}
