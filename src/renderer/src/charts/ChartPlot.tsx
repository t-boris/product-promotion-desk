import type { ReactNode } from 'react'
import { axisFormatter, dayLabel } from './geometry'
import type { useChartCursor } from './parts'

/** The drawing of a chart in pixels: the whole of it, and the plot inside its margins. */
export interface PlotArea {
  width: number
  height: number
  left: number
  top: number
  plotW: number
  plotH: number
}

export function plotArea(width: number, height: number, pad: { left: number; right: number; top: number; bottom: number }): PlotArea {
  return { width, height, left: pad.left, top: pad.top, plotW: width - pad.left - pad.right, plotH: height - pad.top - pad.bottom }
}

/** The surface a chart is drawn on: one tab stop with a sentence for the whole chart. `dayAt` says which day lies at a distance from the left of the plot. */
export function ChartPlot({ area, label, cursor, dayAt, children }: {
  area: PlotArea; label: string; cursor: ReturnType<typeof useChartCursor>; dayAt: (offset: number) => number | null; children: ReactNode
}) {
  return (
    <svg
      width={area.width}
      height={area.height}
      viewBox={`0 0 ${area.width} ${area.height}`}
      tabIndex={0}
      role="img"
      aria-label={label}
      onKeyDown={cursor.onKeyDown}
      onBlur={() => cursor.set(null)}
      onPointerLeave={() => cursor.set(null)}
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect()
        cursor.set(dayAt(event.clientX - box.left - area.left))
      }}
    >
      {children}
    </svg>
  )
}

/** The grid with its values on the left and the days below, one day in `every` named. `dayX` is the middle of a day. */
export function ChartAxes({ area, ticks, y, days, dayX, every }: {
  area: PlotArea; ticks: number[]; y: (value: number) => number; days: string[]; dayX: (index: number) => number; every: number
}) {
  const format = axisFormatter(ticks)
  return (
    <>
      <g className="chart-grid">
        {ticks.map((tick) => (
          <line key={tick} x1={area.left} x2={area.left + area.plotW} y1={y(tick)} y2={y(tick)} />
        ))}
      </g>
      <g className="chart-axis">
        {ticks.map((tick) => (
          <text key={tick} x={area.left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle">
            {format(tick)}
          </text>
        ))}
        {days.map((day, i) =>
          i % every === 0 ? (
            <text key={day} x={dayX(i)} y={area.height - 6} textAnchor="middle">
              {dayLabel(day)}
            </text>
          ) : null
        )}
      </g>
    </>
  )
}
