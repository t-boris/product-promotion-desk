import { ChartAxes, ChartPlot, plotArea, type PlotArea } from './ChartPlot'
import { columnLayout, dayLabel, formatNumber, linearScale, niceTicks, roundedEndPath, stackSegments, type ColumnSlot } from './geometry'
import { ChartLegend, ChartTable, ChartTip, useChartCursor, type LegendItem } from './parts'
import { useChartWidth } from './use-chart-width'
import './charts.css'

export interface ColumnDay {
  day: string
  replies: number
  posts: number
}

const PAD = { left: 40, right: 8, top: 8, bottom: 24 }
const LEGEND: LegendItem[] = [
  { key: 'replies', label: 'Replies', slot: 1, shape: 'rect' },
  { key: 'posts', label: 'Own posts', slot: 2, shape: 'rect' }
]

/** The column of one day: its replies below, its own posts above them. `scale` is the pixels per unit. */
function DayColumn({ day, column, area, scale }: { day: ColumnDay; column: ColumnSlot; area: PlotArea; scale: number }) {
  const x = area.left + column.x
  return stackSegments([day.replies, day.posts], area.top + area.plotH, scale).map((rect) => {
    const fill = `var(--series-${rect.series + 1})`
    return rect.top ? (
      <path key={rect.series} className="chart-seg" fill={fill} d={roundedEndPath({ x, y: rect.y, width: column.width, height: rect.height }, 4, 'top')} />
    ) : (
      <rect key={rect.series} className="chart-seg" fill={fill} x={x} y={rect.y} width={column.width} height={rect.height} />
    )
  })
}

/** The day under the cursor in numbers. */
function DayTip({ day, x, width }: { day: ColumnDay; x: number; width: number }) {
  return (
    <ChartTip
      x={x}
      width={width}
      head={dayLabel(day.day)}
      rows={[
        { key: 'replies', label: 'Replies', value: formatNumber(day.replies), slot: 1, shape: 'rect' },
        { key: 'posts', label: 'Own posts', value: formatNumber(day.posts), slot: 2, shape: 'rect' }
      ]}
    />
  )
}

/**
 * What was sent each day: replies and own posts stacked, both counts of the same unit on one axis. Columns are at most 24px thick, a
 * 2px gap of surface sits between the two segments and only the top of a column is rounded. Hover or arrow keys give the readout of a day.
 */
export function ColumnChart({ days, height = 180 }: { days: ColumnDay[]; height?: number }) {
  const [ref, width] = useChartWidth()
  const cursor = useChartCursor(days.length)
  const area = plotArea(width, height, PAD)
  const { plotW, plotH } = area
  const ticks = niceTicks(0, Math.max(0, ...days.map((d) => d.replies + d.posts)), 4, { includeZero: true, whole: true })
  const yMax = ticks[ticks.length - 1]
  const y = linearScale(0, yMax, PAD.top + plotH, PAD.top)
  const layout = columnLayout(days.length, plotW)
  const slot = days.length > 0 ? plotW / days.length : plotW
  const every = Math.max(1, Math.ceil(64 / Math.max(slot, 1)))
  const middle = (index: number): number => PAD.left + layout[index].x + layout[index].width / 2
  const replies = days.reduce((sum, d) => sum + d.replies, 0)
  const posts = days.reduce((sum, d) => sum + d.posts, 0)
  const dayAt = (offset: number): number | null => {
    const at = Math.floor(offset / slot)
    return at >= 0 && at < days.length ? at : null
  }

  return (
    <div className="chart" data-testid="activity-chart">
      <div className="chart-surface" ref={ref}>
        <ChartPlot
          area={area}
          label={`Sent each day: ${formatNumber(replies)} replies and ${formatNumber(posts)} own posts in ${days.length} days. Arrow keys move through the days.`}
          cursor={cursor}
          dayAt={dayAt}
        >
          <ChartAxes area={area} ticks={ticks} y={y} days={days.map((d) => d.day)} dayX={middle} every={every} />
          {cursor.index !== null && <rect className="chart-band" x={PAD.left + cursor.index * slot} y={PAD.top} width={slot} height={plotH} />}
          {days.map((d, i) => <DayColumn key={d.day} day={d} column={layout[i]} area={area} scale={plotH / yMax} />)}
        </ChartPlot>
        {cursor.index !== null && <DayTip day={days[cursor.index]} x={middle(cursor.index)} width={width} />}
      </div>
      <ChartLegend items={LEGEND} />
      {replies + posts === 0 && <p className="chart-empty">Nothing was sent in this period.</p>}
      <ChartTable head={['Day', 'Replies', 'Own posts']} rows={days.map((d) => [dayLabel(d.day), formatNumber(d.replies), formatNumber(d.posts)])} />
    </div>
  )
}
