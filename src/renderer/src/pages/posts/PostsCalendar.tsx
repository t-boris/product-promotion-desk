import { useMemo } from 'react'
import { getLocaleTag, useLanguage } from '../../i18n'
import { Badge, Button, IconButton } from '../../ui'
import { STATE_LABEL } from './PostsList'
import { calendarEntries, canWriteOn, monthGrid, monthTitle, shiftMonth, type CalendarDay, type CalendarEntry, type YearMonth } from './posts-calendar'
import type { PostRow } from './posts-filter'
import { shortTime } from './short-time'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** A cell shows this many posts; the rest are said as a count, and all of them are in the day's list below the grid. */
const PER_CELL = 2

/** "Nov 12" for a day key of the grid. */
function dayName(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString(getLocaleTag(), { month: 'short', day: 'numeric', timeZone: 'UTC' })
}

interface PostsCalendarProps {
  rows: PostRow[]
  month: YearMonth
  onMonth: (month: YearMonth) => void
  /** The viewer's today, "YYYY-MM-DD". */
  today: string
  offsetMinutes: number
  /** The content mix's due days by day, with the names of the kinds. */
  rhythm: ReadonlyMap<string, string[]>
  /** The names of the product's dates ahead, by day (DEC-060). */
  dates: ReadonlyMap<string, string[]>
  day: string | null
  onDay: (date: string) => void
  /** Show a post in the list view. */
  onOpen: (rowId: string) => void
  /** Start a post planned for this day. */
  onWrite: (date: string) => void
}

/**
 * The month of planned and sent posts (DEC-037, phase B): a post is on the day it goes out or went out, in the viewer's own day, and the
 * faint lines are the days the content mix would prepare a draft. A day is chosen by pressing it; the chosen day lists its posts under the
 * grid and, when nothing is on it and it is not past, offers "Write one myself" for that date.
 */
export function PostsCalendar({ rows, month, onMonth, today, offsetMinutes, rhythm, dates, day, onDay, onOpen, onWrite }: PostsCalendarProps) {
  useLanguage()
  const weeks = useMemo(() => monthGrid(month, calendarEntries(rows), { today, offsetMinutes }, 0, rhythm), [rows, month, today, offsetMinutes, rhythm])
  const chosen: CalendarDay | undefined = weeks.flat().find((cell) => cell.date === day)

  return (
    <div className="posts-calendar" data-testid="posts-calendar">
      <MonthHead month={month} today={today} onMonth={onMonth} />
      <MonthGrid month={month} weeks={weeks} dates={dates} day={day} onDay={onDay} />

      {chosen && <DayPanel chosen={chosen} onOpen={onOpen} onWrite={onWrite} />}
    </div>
  )
}

/** The name of the month shown, a month back and forward, and the way back to this one. */
function MonthHead({ month, today, onMonth }: Pick<PostsCalendarProps, 'month' | 'today' | 'onMonth'>) {
  const [thisYear, thisMonth] = today.split('-').map(Number)
  const onThisMonth = month.year === thisYear && month.month === thisMonth - 1
  return (
    <div className="posts-cal-head">
      <IconButton icon="chevronRight" label="Previous month" className="flip" onClick={() => onMonth(shiftMonth(month, -1))} data-testid="calendar-prev" />
      <h2 className="posts-cal-title" aria-live="polite">
        {monthTitle(month)}
      </h2>
      <IconButton icon="chevronRight" label="Next month" onClick={() => onMonth(shiftMonth(month, 1))} data-testid="calendar-next" />
      <Button onClick={() => onMonth({ year: thisYear, month: thisMonth - 1 })} disabled={onThisMonth} data-testid="calendar-today">
        Today
      </Button>
    </div>
  )
}

function MonthGrid({ month, weeks, dates, day, onDay }: Pick<PostsCalendarProps, 'month' | 'dates' | 'day' | 'onDay'> & { weeks: CalendarDay[][] }) {
  return (
    <div className="posts-cal-grid" role="grid" aria-label={monthTitle(month)}>
      <div className="posts-cal-week posts-cal-weekdays" role="row">
        {WEEKDAYS.map((name) => (
          <span key={name} role="columnheader" className="posts-cal-weekday">
            {name}
          </span>
        ))}
      </div>
      {weeks.map((week) => (
        <div key={week[0].date} className="posts-cal-week" role="row">
          {week.map((cell) => (
            <DayCell key={cell.date} cell={cell} dates={dates.get(cell.date) ?? []} chosen={cell.date === day} onDay={onDay} />
          ))}
        </div>
      ))}
    </div>
  )
}

function dayClass(cell: CalendarDay, chosen: boolean): string {
  return `posts-cal-day${cell.inMonth ? '' : ' outside'}${cell.isPast ? ' past' : ''}${cell.isToday ? ' today' : ''}${chosen ? ' chosen' : ''}`
}

/** One day of the grid: its first posts, the product's dates that fall on it and what the content mix would prepare. */
function DayCell({ cell, dates, chosen, onDay }: { cell: CalendarDay; dates: string[]; chosen: boolean; onDay: (date: string) => void }) {
  const shown = cell.entries.slice(0, PER_CELL)
  const more = cell.entries.length - shown.length
  return (
    <button
      type="button"
      role="gridcell"
      aria-selected={chosen}
      aria-current={cell.isToday ? 'date' : undefined}
      className={dayClass(cell, chosen)}
      onClick={() => onDay(cell.date)}
      data-testid={`calendar-day-${cell.date}`}
    >
      <span className="posts-cal-num">{Number(cell.date.slice(8))}</span>
      {shown.map((entry) => (
        <EntryLine key={entry.id} entry={entry} />
      ))}
      {more > 0 && <span className="posts-cal-more">+{more} more</span>}
      {dates.length > 0 && (
        <span className="posts-cal-date" title={dates.join(', ')}>
          {dates.join(', ')}
        </span>
      )}
      {cell.rhythm.length > 0 && (
        <span className="posts-cal-rhythm" title={`The content mix would prepare: ${cell.rhythm.join(', ')}`}>
          {cell.rhythm.join(', ')}
        </span>
      )}
    </button>
  )
}

function EntryLine({ entry }: { entry: CalendarEntry }) {
  return (
    <span
      className={`posts-cal-entry ${entry.kind}${entry.isComment ? ' comment' : ''}`}
      title={`${entry.isComment ? 'Comment: ' : ''}${entry.title} · ${entry.target}`}
      data-testid={`calendar-entry-${entry.id}`}
    >
      {entry.isComment ? `Comment · ${entry.target}` : entry.target}
    </span>
  )
}

/** The chosen day under the grid: all its posts, and the way to write one when it is empty and not past. */
function DayPanel({ chosen, onOpen, onWrite }: Pick<PostsCalendarProps, 'onOpen' | 'onWrite'> & { chosen: CalendarDay }) {
  return (
    <section className="posts-cal-day-panel" aria-label={dayName(chosen.date)} data-testid="calendar-day-panel">
      <h3>{dayName(chosen.date)}</h3>
      {chosen.entries.length === 0 ? <p className="muted">Nothing is planned or sent on this day.</p> : null}
      <ul className="posts-cal-agenda">
        {chosen.entries.map((entry) => (
          <li key={entry.id}>
            <span className="posts-cal-agenda-time">{shortTime(entry.at)}</span>
            {entry.isComment && <Badge>Comment</Badge>}
            <span className="posts-cal-agenda-text">
              <strong>{entry.title}</strong> · {entry.target} · {STATE_LABEL[entry.state]}
            </span>
            <Button variant="quiet" className="accent" onClick={() => onOpen(entry.rowId)} data-testid={`calendar-open-${entry.id}`}>
              Open
            </Button>
          </li>
        ))}
      </ul>
      {chosen.rhythm.length > 0 && <p className="muted">The content mix would prepare a draft this day: {chosen.rhythm.join(', ')}.</p>}
      {canWriteOn(chosen) && (
        <Button onClick={() => onWrite(chosen.date)} data-testid="calendar-write">
          Write one myself
        </Button>
      )}
    </section>
  )
}
