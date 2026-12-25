// The calendar of the Posts screen (src/renderer/src/pages/posts/posts-calendar.ts): the grid of a month, what stands on a day, and the rhythm of the content mix.

import { describe, expect, it } from 'vitest'
import type { MixCard } from '../shared/types'
import { buildPostRows } from '../renderer/src/pages/posts/posts-filter'
import { calendarEntries, canWriteOn, monthGrid, monthOf, monthTitle, plannedTimeOn, rhythmDays, rhythmMarkers, shiftMonth } from '../renderer/src/pages/posts/posts-calendar'
import { card, group } from './posts-fixture'

describe('calendar', () => {
  const NOV = { year: 2026, month: 10 }
  it('names months and moves between them across a year', () => {
    expect(monthTitle(NOV)).toBe('November 2026')
    expect(shiftMonth(NOV, 2)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth({ year: 2027, month: 0 }, -1)).toEqual({ year: 2026, month: 11 })
    expect(shiftMonth(NOV, -11)).toEqual({ year: 2025, month: 11 })
    expect(monthOf('2026-11-08')).toEqual(NOV)
  })

  it('lays a month out in whole weeks starting on the chosen day, with the days of the neighbouring months marked', () => {
    const sunday = monthGrid(NOV, [], { today: '2026-11-08', offsetMinutes: 0 })
    // 1 November 2026 is a Sunday: five full weeks, the last one reaching into December.
    expect(sunday).toHaveLength(5)
    expect(sunday[0][0].date).toBe('2026-11-01')
    expect(sunday[0][0].inMonth).toBe(true)
    expect(sunday[4][6].date).toBe('2026-12-05')
    expect(sunday[4][6].inMonth).toBe(false)
    const monday = monthGrid(NOV, [], { today: '2026-11-08', offsetMinutes: 0 }, 1)
    expect(monday[0][0].date).toBe('2026-10-26')
    expect(monday[0][0].inMonth).toBe(false)
    expect(monday[0][6].date).toBe('2026-11-01')
    expect(monday.every((week) => week.length === 7)).toBe(true)
  })
  it('marks today and the days before it', () => {
    const grid = monthGrid(NOV, [], { today: '2026-11-08', offsetMinutes: 0 }).flat()
    expect(grid.filter((d) => d.isToday).map((d) => d.date)).toEqual(['2026-11-08'])
    expect(grid.find((d) => d.date === '2026-11-07')?.isPast).toBe(true)
    expect(grid.find((d) => d.date === '2026-11-08')?.isPast).toBe(false)
    expect(grid.find((d) => d.date === '2026-11-09')?.isPast).toBe(false)
  })
  it('handles a month that needs six weeks, February of four, and a leap year', () => {
    expect(monthGrid({ year: 2026, month: 7 }, [], { today: '2026-08-01', offsetMinutes: 0 })).toHaveLength(6)
    expect(monthGrid({ year: 2026, month: 1 }, [], { today: '2026-02-01', offsetMinutes: 0 })).toHaveLength(4)
    const leap = monthGrid({ year: 2028, month: 1 }, [], { today: '2028-02-01', offsetMinutes: 0 }).flat()
    expect(leap.some((d) => d.date === '2028-02-29' && d.inMonth)).toBe(true)
  })

  it('puts a planned and a sent post on the local day they belong to', () => {
    const rows = buildPostRows(
      [
        card({ id: 'p', state: 'ready', scheduledAt: '2026-11-09T22:30:00.000Z', target: 'r/alpha' }),
        card({ id: 's', state: 'confirmed', completedAt: '2026-11-03T09:00:00.000Z', target: '@beta' }),
        card({ id: 'd' }),
        card({ id: 'x', state: 'cancelled' })
      ],
      []
    )
    const entries = calendarEntries(rows)
    expect(entries.map((e) => [e.rowId, e.kind, e.state])).toEqual([['s', 'sent', 'sent'], ['p', 'planned', 'scheduled']])
    const utc = monthGrid(NOV, entries, { today: '2026-11-08', offsetMinutes: 0 }).flat()
    expect(utc.find((d) => d.date === '2026-11-09')?.entries.map((e) => e.rowId)).toEqual(['p'])
    expect(utc.find((d) => d.date === '2026-11-03')?.entries.map((e) => e.target)).toEqual(['@beta'])
    // Three hours east of UTC the post planned for 22:30 goes out on the 10th.
    const shifted = monthGrid(NOV, entries, { today: '2026-11-08', offsetMinutes: 180 }).flat()
    expect(shifted.find((d) => d.date === '2026-11-10')?.entries.map((e) => e.rowId)).toEqual(['p'])
    expect(shifted.find((d) => d.date === '2026-11-09')?.entries).toEqual([])
  })
  it('puts a draft with a planned time on its day as planned and unapproved, and leaves out a deleted one', () => {
    const rows = buildPostRows(
      [card({ id: 'd', state: 'draft', scheduledAt: '2026-11-12T10:00:00.000Z' }), card({ id: 'a', state: 'awaiting_approval', scheduledAt: '2026-11-13T10:00:00.000Z' }), card({ id: 'x', state: 'cancelled', scheduledAt: '2026-11-14T10:00:00.000Z' }), card({ id: 'n', state: 'draft' })],
      []
    )
    expect(calendarEntries(rows).map((e) => [e.rowId, e.kind, e.state])).toEqual([['d', 'planned', 'draft'], ['a', 'planned', 'draft']])
  })
  it('puts a sent post on the day it went out, not on the time it had been planned for', () => {
    const rows = buildPostRows([card({ id: 's', state: 'confirmed', scheduledAt: '2026-11-02T10:00:00.000Z', completedAt: '2026-11-04T10:05:00.000Z' })], [])
    expect(calendarEntries(rows).map((e) => [e.kind, e.at])).toEqual([['sent', '2026-11-04T10:05:00.000Z']])
  })
  it('keeps each version of a group on its own day, and a sent post without a send time on the day it was last updated', () => {
    const rows = buildPostRows([], [group('g', [card({ id: 'a', state: 'ready', scheduledAt: '2026-11-12T10:00:00.000Z' }), card({ id: 'b', state: 'ready', scheduledAt: '2026-11-14T10:00:00.000Z' })])])
    expect(calendarEntries(rows).map((e) => e.at)).toEqual(['2026-11-12T10:00:00.000Z', '2026-11-14T10:00:00.000Z'])
    const noSend = buildPostRows([card({ id: 's', state: 'confirmed', updatedAt: '2026-11-05T08:00:00.000Z' })], [])
    expect(calendarEntries(noSend)[0].at).toBe('2026-11-05T08:00:00.000Z')
  })
  it('offers to write on a day with nothing from today on, not on a day with a post or in the past', () => {
    const entries = calendarEntries(buildPostRows([card({ id: 'p', state: 'ready', scheduledAt: '2026-11-09T10:00:00.000Z' })], []))
    const grid = monthGrid(NOV, entries, { today: '2026-11-08', offsetMinutes: 0 }).flat()
    const on = (date: string): boolean => canWriteOn(grid.find((d) => d.date === date)!)
    expect(on('2026-11-08')).toBe(true)
    expect(on('2026-11-10')).toBe(true)
    expect(on('2026-11-09')).toBe(false)
    expect(on('2026-11-07')).toBe(false)
  })
  it('plans a post written from the calendar for ten in the morning of the viewer', () => {
    expect(plannedTimeOn('2026-11-10', 0)).toBe('2026-11-10T10:00:00.000Z')
    expect(plannedTimeOn('2026-11-10', 180)).toBe('2026-11-10T07:00:00.000Z')
    expect(plannedTimeOn('2026-11-10', -480, 9)).toBe('2026-11-10T17:00:00.000Z')
  })
})

describe('the rhythm of the content mix', () => {
  it('lists the days a kind falls due from its next due time on, every N days, inside the window', () => {
    expect(rhythmDays('2026-11-10T08:00:00.000Z', 7, '2026-11-01', '2026-11-30', 0)).toEqual(['2026-11-10', '2026-11-17', '2026-11-24'])
    expect(rhythmDays('2026-11-10T08:00:00.000Z', 7, '2026-11-15', '2026-11-30', 0)).toEqual(['2026-11-17', '2026-11-24'])
    expect(rhythmDays('2026-11-10T08:00:00.000Z', 1, '2026-11-09', '2026-11-12', 0)).toEqual(['2026-11-10', '2026-11-11', '2026-11-12'])
  })
  it('shows nothing for a kind that is off, has no next time, or has no usable rhythm, and nothing before its next time', () => {
    expect(rhythmDays(null, 7, '2026-11-01', '2026-11-30', 0)).toEqual([])
    expect(rhythmDays('2026-11-10T08:00:00.000Z', 0, '2026-11-01', '2026-11-30', 0)).toEqual([])
    expect(rhythmDays('2026-11-10T08:00:00.000Z', 1.5, '2026-11-01', '2026-11-30', 0)).toEqual([])
    expect(rhythmDays('2026-12-10T08:00:00.000Z', 7, '2026-11-01', '2026-11-30', 0)).toEqual([])
  })
  it('reads the next time in the viewer’s local day', () => {
    expect(rhythmDays('2026-11-10T22:00:00.000Z', 30, '2026-11-01', '2026-11-30', 180)).toEqual(['2026-11-11'])
  })
  it('gathers the enabled kinds of every channel by day, with their names', () => {
    const kind = (k: string, enabled: boolean, nextAt: string | null, everyDays: number) => ({ kind: k, enabled, everyDays, lastDraftAt: null, nextAt, problem: null })
    const cards = [
      { channelId: 'c1', blocked: null, waiting: 0, cap: 3, kinds: [kind('product_post', true, '2026-11-10T08:00:00.000Z', 7), kind('showcase', false, '2026-11-10T08:00:00.000Z', 7)] },
      { channelId: 'c2', blocked: null, waiting: 2, cap: 3, kinds: [kind('own_update', true, '2026-11-10T08:00:00.000Z', 14)] }
    ] as unknown as MixCard[]
    const markers = rhythmMarkers(cards, '2026-11-01', '2026-11-30', 0)
    expect(markers.get('2026-11-10')).toEqual(['Product post', 'My update'])
    expect(markers.get('2026-11-17')).toEqual(['Product post'])
    expect(markers.get('2026-11-24')).toEqual(['Product post', 'My update'])
    expect([...markers.keys()]).toEqual(['2026-11-10', '2026-11-17', '2026-11-24'])
  })
  it('marks nothing for a channel the mix cannot run on now, or one that already holds as many drafts as the cap', () => {
    const kind = { kind: 'product_post', enabled: true, everyDays: 7, lastDraftAt: null, nextAt: '2026-11-10T08:00:00.000Z', problem: null }
    const blocked = { channelId: 'c1', blocked: 'Paused.', waiting: 0, cap: 3, kinds: [kind] }
    const full = { channelId: 'c2', blocked: null, waiting: 3, cap: 3, kinds: [kind] }
    const room = { channelId: 'c3', blocked: null, waiting: 2, cap: 3, kinds: [kind] }
    expect([...rhythmMarkers([blocked, full] as unknown as MixCard[], '2026-11-01', '2026-11-30', 0).keys()]).toEqual([])
    expect(rhythmMarkers([blocked, full, room] as unknown as MixCard[], '2026-11-01', '2026-11-30', 0).get('2026-11-10')).toEqual(['Product post'])
  })
  it('shows the markers on the days of the grid', () => {
    const markers = new Map([['2026-11-10', ['Product post']]])
    const grid = monthGrid({ year: 2026, month: 10 }, [], { today: '2026-11-08', offsetMinutes: 0 }, 0, markers).flat()
    expect(grid.find((d) => d.date === '2026-11-10')?.rhythm).toEqual(['Product post'])
    expect(grid.find((d) => d.date === '2026-11-11')?.rhythm).toEqual([])
  })
})
