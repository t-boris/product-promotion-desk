// The arithmetic of a series of the Studio: where its posts fall (each channel's own posting times, the rhythm, times already held, one post of
// the series a day in a channel), what is wrong with a row the owner moved, what a writer is told about the other posts, and what the sent posts
// of an idea brought. Dates are built in the computer's own zone, the zone the posting times are kept in.

import { describe, expect, it } from 'vitest'
import { MAX_POST_ABOUT, postAbout, type PostOrigin } from './studio'
import { SERIES_FALLBACK_MINUTE, dayKeyOf, dayStart, planSeries, resultsOf, rhythmOffset, seriesAbout, seriesRowProblems, tomorrowOf, type SeriesChannel, type SeriesRow } from './studio-series'

const NOW = new Date(2026, 10, 9, 12, 0)
/** The day `n` days after today, at a time of day. */
const day = (n: number, hours = 0, minutes = 0): Date => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + n, hours, minutes)
const everyDayAt = (minute: number) => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, minute }))
const channel = (id: string, over: Partial<SeriesChannel> = {}): SeriesChannel => ({ id, name: id, platform: 'reddit', language: 'English', slots: everyDayAt(9 * 60 + 30), taken: [], ...over })
const times = (rows: SeriesRow[], channelId?: string): string[] => rows.filter((row) => channelId === undefined || row.channelId === channelId).map((row) => row.at)
const iso = (...dates: Date[]): string[] => dates.map((date) => date.toISOString())
const plan = (channels: SeriesChannel[], rhythm: Parameters<typeof planSeries>[0]['rhythm'] = 'daily', angleIds = ['a', 'b', 'c'], firstDay = dayKeyOf(day(1))): SeriesRow[] => planSeries({ angleIds, channels, rhythm, firstDay, now: NOW })

describe('the rhythm of a series', () => {
  it('lays the posts a day, two days or a week apart, and twice a week three and four days apart', () => {
    const offsets = (rhythm: Parameters<typeof rhythmOffset>[0]): number[] => [0, 1, 2, 3, 4].map((index) => rhythmOffset(rhythm, index))
    expect(offsets('daily')).toEqual([0, 1, 2, 3, 4])
    expect(offsets('every_2_days')).toEqual([0, 2, 4, 6, 8])
    expect(offsets('twice_a_week')).toEqual([0, 3, 7, 10, 14])
    expect(offsets('weekly')).toEqual([0, 7, 14, 21, 28])
  })

  it('reads a day as the local day it names, and offers tomorrow first', () => {
    expect(dayStart('2026-12-05')?.getTime()).toBe(new Date(2026, 11, 5).getTime())
    expect(dayStart('2026-02-30')).toBeNull()
    expect(dayStart('tomorrow')).toBeNull()
    expect(tomorrowOf(new Date(2026, 11, 31, 23, 59))).toBe('2027-01-01')
  })
})

describe('where the posts of a series fall', () => {
  it("puts every angle on the channel's own posting time, one rhythm step apart, starting on the first day", () => {
    expect(times(plan([channel('c1')]))).toEqual(iso(day(1, 9, 30), day(2, 9, 30), day(3, 9, 30)))
    expect(times(plan([channel('c1')], 'every_2_days'))).toEqual(iso(day(1, 9, 30), day(3, 9, 30), day(5, 9, 30)))
    expect(times(plan([channel('c1')], 'weekly'))).toEqual(iso(day(1, 9, 30), day(8, 9, 30), day(15, 9, 30)))
    expect(times(plan([channel('c1')], 'twice_a_week'))).toEqual(iso(day(1, 9, 30), day(4, 9, 30), day(8, 9, 30)))
  })

  it('never takes a time an unsent post of the channel holds, and then never two posts of the series on one day', () => {
    const held = channel('c1', { taken: iso(day(2, 9, 30)) })
    // The second angle's day is taken, so it moves a day; the third would share that day, so it moves too.
    expect(times(plan([held]))).toEqual(iso(day(1, 9, 30), day(3, 9, 30), day(4, 9, 30)))
    // With two times a day the held one is stepped over on the same day, and the day still gets one post of the series only.
    const twice = channel('c1', { slots: [...everyDayAt(9 * 60 + 30), ...everyDayAt(18 * 60)], taken: iso(day(2, 9, 30)) })
    expect(times(plan([twice]))).toEqual(iso(day(1, 9, 30), day(2, 18, 0), day(3, 9, 30)))
  })

  it('a channel that posts on one day of the week gets its posts on successive weeks, whatever the rhythm asks', () => {
    const weekday = day(3).getDay()
    const weekly = channel('c1', { slots: [{ weekday, minute: 8 * 60 }] })
    expect(times(plan([weekly], 'daily'))).toEqual(iso(day(3, 8, 0), day(10, 8, 0), day(17, 8, 0)))
  })

  it('a channel without posting times takes ten in the morning', () => {
    const rows = plan([channel('c1', { slots: [] })], 'daily', ['a', 'b'])
    expect(times(rows)).toEqual(iso(day(1, 0, SERIES_FALLBACK_MINUTE), day(2, 0, SERIES_FALLBACK_MINUTE)))
  })

  it('gives each channel its own times, and lists the rows in the order they go out', () => {
    const rows = plan([channel('evening', { slots: everyDayAt(19 * 60) }), channel('morning', { slots: everyDayAt(7 * 60) })], 'daily', ['a', 'b'])
    expect(rows.map((row) => `${row.angleId}@${row.channelId}`)).toEqual(['a@morning', 'a@evening', 'b@morning', 'b@evening'])
    expect(times(rows, 'morning')).toEqual(iso(day(1, 7, 0), day(2, 7, 0)))
    expect(times(rows, 'evening')).toEqual(iso(day(1, 19, 0), day(2, 19, 0)))
  })

  it('a first day of today takes only a time that is still ahead; a posting time at midnight is not lost', () => {
    const today = dayKeyOf(NOW)
    // 09:30 has passed at noon: the first post moves to tomorrow, and the second keeps its own day after it.
    expect(times(plan([channel('c1')], 'daily', ['a', 'b'], today))).toEqual(iso(day(1, 9, 30), day(2, 9, 30)))
    expect(times(plan([channel('c1', { slots: everyDayAt(18 * 60) })], 'daily', ['a', 'b'], today))).toEqual(iso(day(0, 18, 0), day(1, 18, 0)))
    expect(times(plan([channel('c1', { slots: everyDayAt(0) })], 'daily', ['a', 'b']))).toEqual(iso(day(1, 0, 0), day(2, 0, 0)))
  })

  it('plans nothing without a first day, an angle or a channel', () => {
    expect(plan([channel('c1')], 'daily', ['a'], 'soon')).toEqual([])
    expect(plan([channel('c1')], 'daily', [])).toEqual([])
    expect(plan([])).toEqual([])
  })
})

describe('what is wrong with a row', () => {
  const channels = [channel('c1', { taken: iso(day(4, 9, 30)) }), channel('c2')]
  const row = (angleId: string, channelId: string, at: Date | string): SeriesRow => ({ angleId, channelId, at: typeof at === 'string' ? at : at.toISOString() })

  it('nothing, for the rows the plan gives', () => {
    const rows = plan(channels)
    expect(seriesRowProblems(rows, channels, NOW)).toEqual(rows.map(() => null))
  })

  it('a time that is not one, a time that has passed, a time another post holds, and two posts of the series on one day of a channel', () => {
    const rows = [
      row('a', 'c1', 'never'),
      row('b', 'c1', day(0, 11, 0)),
      row('c', 'c1', day(4, 9, 30)),
      row('d', 'c1', day(6, 9, 0)),
      row('e', 'c1', day(6, 21, 0)),
      // The same day on another channel is no clash.
      row('d', 'c2', day(6, 9, 0))
    ]
    expect(seriesRowProblems(rows, channels, NOW)).toEqual(['invalid', 'past', 'taken', 'same_day', 'same_day', null])
  })
})

describe('what a writer is told about a post of a series', () => {
  const origin: PostOrigin = { ideaId: 'i1', sessionId: 's1', title: 'A proposal on a yacht', detail: 'Show the route.', angle: { id: 'a1', title: 'The route', hook: 'Three bays', sketch: 'Bay by bay.', format: 'picture' } }

  it('the idea and its angle, then the other angles of the series, so the posts do not repeat each other', () => {
    const about = seriesAbout(origin, ['The moment', ' The ring '])
    expect(about.startsWith(postAbout(origin))).toBe(true)
    expect(about).toContain('the other posts of the series are about: The moment; The ring.')
    expect(seriesAbout(origin, [])).toBe(postAbout(origin))
  })

  it('names as many of the other angles as fit the writers’ limit and never cuts the idea or the angle', () => {
    const long: PostOrigin = { ...origin, detail: 'd'.repeat(700), angle: { ...origin.angle!, sketch: 's'.repeat(600) } }
    const others = Array.from({ length: 9 }, (_, i) => `Angle number ${i} ${'x'.repeat(100)}`)
    const about = seriesAbout(long, others)
    expect(about.length).toBeLessThanOrEqual(MAX_POST_ABOUT)
    expect(about.startsWith(postAbout(long))).toBe(true)
    expect(about).toContain('Angle number 0')
    expect(about).not.toContain('Angle number 8')
  })
})

describe('what the sent posts of an idea brought', () => {
  const version = (state: string, numbers: { likes: number | null; comments: number | null; views: number | null } | null) => ({ state: state as 'draft', numbers })

  it('is nothing while no post was sent', () => {
    expect(resultsOf([])).toBeNull()
    expect(resultsOf([{ versions: [version('draft', null), version('ready', null)] }])).toBeNull()
  })

  it('counts the sent versions and adds their numbers; a number no sent post has stays unknown', () => {
    const posts = [{ versions: [version('confirmed', { likes: 20, comments: 3, views: null }), version('draft', null)] }, { versions: [version('confirmed', { likes: 11, comments: 1, views: null })] }, { versions: [version('confirmed', null)] }]
    expect(resultsOf(posts)).toEqual({ sent: 3, likes: 31, comments: 4, views: null })
  })
})
