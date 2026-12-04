// A series of the Studio and the posts of an idea, rendered to markup (the renderer has no test runner of its own; this file is compiled with the
// renderer): the panel that plans a series with its preview rows, the list of series as the progress of their making, "Plan a series" in the
// workbench, the posts of an idea with where each stands and its numbers, the words these say, and all of it as the Russian window shows it. The
// components import the application's transport, which wants a window with the bridge of the preload script: it is stubbed first.

import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { translateText } from '../shared/i18n'
import { inRussian } from '../shared/i18n/markup-fixture'
import type { StudioAngle, StudioIdea, StudioSessionDetail } from '../shared/studio'
import { SERIES_PROBLEM_WORDS, type IdeaPostVersion, type SeriesChannel, type SeriesPost, type SeriesRow, type StudioSeries } from '../shared/studio-series'
import type { IdeaCard as IdeaCardComponent } from '../renderer/src/pages/studio/IdeaCard'
import type { IdeaCompact as IdeaCompactComponent } from '../renderer/src/pages/studio/IdeaCompact'
import type { IdeaPosts as IdeaPostsComponent } from '../renderer/src/pages/studio/IdeaPosts'
import type { SeriesList as SeriesListComponent } from '../renderer/src/pages/studio/SeriesList'
import type { SeriesPanelView as SeriesPanelViewComponent } from '../renderer/src/pages/studio/SeriesPanel'
import type { WorkbenchView as WorkbenchViewComponent } from '../renderer/src/pages/studio/Workbench'
import {
  RHYTHM_OPTIONS,
  SERIES_DRAFTS_NOTE,
  SERIES_STATE_LABEL,
  defaultAngleIds,
  defaultChannelIds,
  fromLocalInput,
  makeLabel,
  makeOffReason,
  numberParts,
  planOffReason,
  previewRows,
  resultParts,
  seriesAngles,
  seriesTitle,
  standingOf,
  toLocalInput
} from '../renderer/src/pages/studio/series-view'
import { SORTS } from '../renderer/src/pages/studio/studio-view'
import { scheduleHint } from '../renderer/src/pages/review/schedule-words'
import { postHref } from '../renderer/src/route'

const html = (element: ReactElement): string => renderToStaticMarkup(element)
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''
/** The element with this test id, up to the next element that closes its row. */
const from = (markup: string, testId: string): string => markup.slice(markup.indexOf(`data-testid="${testId}"`))
const row = (markup: string, testId: string): string => from(markup, testId).split('</li>')[0] ?? ''
const ru = (text: string): string => translateText(text, 'ru')

const KNOWN = [{ platform: 'instagram', label: 'Instagram' }]
const angle = (id: string, over: Partial<StudioAngle> = {}): StudioAngle =>
  ({ id, sessionId: 's1', turnId: 't2', title: `Angle ${id}`, hook: 'h', sketch: 's', audience: 'a', format: 'video', platforms: ['instagram'], scores: null, fit: [], risks: '', needs: '', parents: [], uses: [], status: 'kept', createdAt: '2026-12-01T10:00:00Z', ...over }) as StudioAngle
const channel = (id: string, over: Partial<SeriesChannel> = {}): SeriesChannel => ({ id, name: `@${id}`, platform: 'instagram', language: 'Spanish', slots: [], taken: [], ...over })
const at = (day: number, hours = 9): string => new Date(2026, 11, day, hours, 30).toISOString()
const ANGLES = [angle('a1', { title: 'Settings' }), angle('a2', { format: 'picture' }), angle('a3', { status: 'new' })]
const CHANNELS = [channel('c1'), channel('c2', { name: 'r/sailing', platform: 'mastodon', language: 'English' })]
const ROWS: SeriesRow[] = [
  { angleId: 'a1', channelId: 'c1', at: at(5) },
  { angleId: 'a2', channelId: 'c1', at: at(7) }
]
const version = (opportunityId: string, over: Partial<IdeaPostVersion> = {}): IdeaPostVersion => ({ opportunityId, channel: 'r/sailing', angle: null, state: 'draft', scheduledAt: null, sentAt: null, numbers: null, ...over })
const IDEA = { id: 'i1', productId: 'p1', title: 'A proposal on a yacht', detail: '', status: 'new', scores: null, platforms: [], parents: [], posts: [], results: null, source: 'owner', sourceNote: '' } as unknown as StudioIdea
const USED: StudioIdea = {
  ...IDEA,
  posts: [
    { opportunityId: 'o1', title: 'Sunset on board', versions: [version('o1', { state: 'confirmed', sentAt: at(1), angle: 'Settings', numbers: { likes: 20, comments: 3, views: null } }), version('o2', { channel: '@vivaa', state: 'confirmed', sentAt: at(1) })] },
    { opportunityId: 'o3', title: '', versions: [version('o3', { state: 'ready', scheduledAt: at(9) })] },
    { opportunityId: 'o4', title: 'Approved one', versions: [version('o4', { state: 'ready' })] },
    { opportunityId: 'o5', title: 'Planned draft', versions: [version('o5', { scheduledAt: at(9) })] },
    { opportunityId: 'o6', title: 'Plain draft', versions: [version('o6')] }
  ],
  results: { sent: 2, likes: 20, comments: 3, views: null }
}
const session = (over: Partial<StudioSessionDetail> = {}): StudioSessionDetail => ({ id: 's1', productId: 'p1', ideaId: 'i1', title: IDEA.title, chosenAngleId: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', idea: IDEA, turns: [], angles: ANGLES, ...over })
const made = (id: string, over: Partial<SeriesPost> = {}): SeriesPost => ({ id, angleId: 'a1', angleTitle: 'Settings', format: 'video', channelId: 'c1', channel: '@c1', platform: 'instagram', plannedAt: at(5), state: 'waiting', error: null, opportunityId: null, standing: null, ...over })
const series = (id: string, posts: SeriesPost[], over: Partial<StudioSeries> = {}): StudioSeries => ({ id, sessionId: 's1', rhythm: 'weekly', firstDay: '2026-12-05', createdAt: at(3), running: false, posts, ...over })

let SeriesPanelView: typeof SeriesPanelViewComponent
let SeriesList: typeof SeriesListComponent
let IdeaPosts: typeof IdeaPostsComponent
let IdeaCard: typeof IdeaCardComponent
let IdeaCompact: typeof IdeaCompactComponent
let WorkbenchView: typeof WorkbenchViewComponent

beforeAll(async () => {
  vi.stubGlobal('window', { ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} }, location: { search: '', hash: '' } })
  ;({ SeriesPanelView } = await import('../renderer/src/pages/studio/SeriesPanel'))
  ;({ SeriesList } = await import('../renderer/src/pages/studio/SeriesList'))
  ;({ IdeaPosts } = await import('../renderer/src/pages/studio/IdeaPosts'))
  ;({ IdeaCard } = await import('../renderer/src/pages/studio/IdeaCard'))
  ;({ IdeaCompact } = await import('../renderer/src/pages/studio/IdeaCompact'))
  ;({ WorkbenchView } = await import('../renderer/src/pages/studio/Workbench'))
})

const nothing = (): void => undefined
const panel = (over: Partial<Parameters<typeof SeriesPanelViewComponent>[0]> = {}): string =>
  html(
    createElement(SeriesPanelView, {
      angles: ANGLES,
      angleIds: ['a1', 'a2'],
      channels: CHANNELS,
      channelIds: ['c1'],
      rhythm: 'every_2_days',
      firstDay: '2026-12-05',
      rows: ROWS,
      problems: [null, null],
      knownPlatforms: KNOWN,
      onAngle: nothing,
      onChannel: nothing,
      onRhythm: nothing,
      onFirstDay: nothing,
      onRowTime: nothing,
      onRowRemove: nothing,
      onMake: nothing,
      onCancel: nothing,
      ...over
    })
  )
const list = (all: StudioSeries[], over: Partial<Parameters<typeof SeriesListComponent>[0]> = {}): string => html(createElement(SeriesList, { series: all, postHrefOf: postHref, onStop: nothing, ...over }))
const bench = (s: StudioSessionDetail, over: Partial<Parameters<typeof WorkbenchViewComponent>[0]> = {}): string =>
  html(
    createElement(WorkbenchView, {
      session: s,
      view: 'thread',
      text: '',
      selected: [],
      busy: false,
      blocked: null,
      error: null,
      knownPlatforms: KNOWN,
      backHref: '#/studio',
      makeHref: '#/posts?session=s1',
      onPlan: nothing,
      onView: nothing,
      onText: nothing,
      onSay: nothing,
      onCross: nothing,
      onClearSelection: nothing,
      onSelect: nothing,
      onStatus: nothing,
      onChoose: nothing,
      ...over
    })
  )

describe('what the panel of a series decides', () => {
  it('offers the angles that were not dropped, the kept first, and ticks the kept ones', () => {
    const s = { angles: [angle('n', { status: 'new' }), angle('d', { status: 'dropped' }), angle('k', { status: 'kept' })] }
    expect(seriesAngles(s).map((a) => a.id)).toEqual(['k', 'n'])
    expect(defaultAngleIds(s)).toEqual(['k'])
    expect(defaultAngleIds({ angles: Array.from({ length: 12 }, (_, i) => angle(`k${i}`)) })).toHaveLength(10)
  })

  it('ticks the channels on a platform the ticked angles name', () => {
    expect(defaultChannelIds(CHANNELS, [angle('a', { platforms: ['mastodon', 'x'] })])).toEqual(['c2'])
    expect(defaultChannelIds(CHANNELS, [angle('a', { platforms: [] })])).toEqual([])
  })

  it('"Plan a series" needs two angles that were not dropped', () => {
    expect(planOffReason({ angles: [angle('a'), angle('b', { status: 'dropped' })] })).toBe('A series needs at least two angles. Ask the AI for angles first.')
    expect(planOffReason({ angles: [angle('a'), angle('b', { status: 'new' })] })).toBeNull()
  })

  it('the preview is the plan without the removed rows and with the times set by hand', () => {
    expect(previewRows(ROWS, { 'a2:c1': at(8) }, ['a1:c1'])).toEqual([{ angleId: 'a2', channelId: 'c1', at: at(8) }])
    expect(previewRows(ROWS, {}, [])).toEqual(ROWS)
  })

  it('says why the drafts cannot be made yet', () => {
    const ok = { angleCount: 2, channelCount: 1, rows: ROWS, problems: [null, null] }
    expect(makeOffReason(ok)).toBeNull()
    expect(makeOffReason({ ...ok, angleCount: 1 })).toBe('Tick at least two angles.')
    expect(makeOffReason({ ...ok, angleCount: 11 })).toBe('Tick ten angles at most.')
    expect(makeOffReason({ ...ok, channelCount: 0 })).toBe('Tick at least one channel.')
    expect(makeOffReason({ ...ok, rows: Array.from({ length: 31 }, () => ROWS[0]!) })).toMatch(/^A series makes at most 30 posts/)
    expect(makeOffReason({ ...ok, rows: ROWS.slice(0, 1), problems: [null] })).toMatch(/^The rows that are left are of one angle/)
    expect(makeOffReason({ ...ok, problems: [null, 'taken'] })).toBe('Fix the rows marked below first.')
  })

  it('a time goes to a "date and time" field and back in the computer’s own zone', () => {
    expect(toLocalInput(at(5))).toBe('2026-12-05T09:30')
    expect(fromLocalInput('2026-12-05T09:30')).toBe(at(5))
    expect(toLocalInput('never')).toBe('')
    expect(fromLocalInput('')).toBe('')
  })

  it('names where a post stands in the words of Posts; a draft with a time is still a draft', () => {
    expect(standingOf({ state: 'draft', scheduledAt: null, sentAt: null })).toEqual({ label: 'Draft', at: null })
    expect(standingOf({ state: 'draft', scheduledAt: at(9), sentAt: null })).toEqual({ label: 'Draft, planned for', at: at(9) })
    expect(standingOf({ state: 'needs_user', scheduledAt: null, sentAt: null }).label).toBe('Draft')
    expect(standingOf({ state: 'ready', scheduledAt: null, sentAt: null })).toEqual({ label: 'Approved', at: null })
    expect(standingOf({ state: 'ready', scheduledAt: at(9), sentAt: null })).toEqual({ label: 'Scheduled for', at: at(9) })
    expect(standingOf({ state: 'confirmed', scheduledAt: null, sentAt: at(1) })).toEqual({ label: 'Sent on', at: at(1) })
    expect(standingOf({ state: 'cancelled', scheduledAt: null, sentAt: null }).label).toBe('Deleted')
  })

  it('words the numbers: a number the site does not show is left out', () => {
    expect(numberParts({ likes: 1, comments: 0, views: null })).toEqual(['1 like', '0 comments'])
    expect(numberParts({ likes: null, comments: null, views: 1200 })).toEqual(['1.2k views'])
    expect(resultParts({ sent: 2, likes: 31, comments: 4, views: null })).toEqual(['2 sent', '31 likes', '4 comments'])
    expect(resultParts({ sent: 1, likes: null, comments: null, views: null })).toEqual(['1 sent'])
  })

  it('the board can be ordered by results', () => {
    expect(SORTS.find((sort) => sort.id === 'results')?.label).toBe('Best results first')
  })
})

describe('the panel of a series', () => {
  it('offers the angles and the channels with what is ticked, the rhythm as a list of four, and the first day as a date', () => {
    const markup = panel()
    expect(tagOf(markup, 'series-angle-a1')).toContain('checked')
    expect(tagOf(markup, 'series-angle-a3')).not.toContain('checked')
    expect(tagOf(markup, 'series-channel-c1')).toContain('checked')
    expect(tagOf(markup, 'series-channel-c2')).not.toContain('checked')
    const rhythm = from(markup, 'series-rhythm').split('</select>')[0]!
    expect(rhythm.match(/<option/g)).toHaveLength(4)
    expect(rhythm).toContain('<option value="every_2_days" selected="">Every 2 days</option>')
    expect(tagOf(markup, 'series-first-day')).toContain('type="date"')
    expect(tagOf(markup, 'series-first-day')).toContain('value="2026-12-05"')
  })

  it('previews one row for each post before anything is made: its time to change, its channel, its angle, its format, and Remove', () => {
    const markup = panel()
    expect(markup.match(/data-testid="series-row-[a-z0-9]+:[a-z0-9]+"/g)).toHaveLength(2)
    const first = row(markup, 'series-row-a1:c1')
    expect(tagOf(first, 'series-row-time-a1:c1')).toContain('type="datetime-local"')
    expect(tagOf(first, 'series-row-time-a1:c1')).toContain('value="2026-12-05T09:30"')
    expect(first).toContain('@c1')
    expect(first).toContain('Settings')
    expect(first).toContain('Video')
    expect(tagOf(first, 'series-row-remove-a1:c1')).not.toContain('disabled')
    expect(row(markup, 'series-row-a2:c1')).toContain('Picture')
    expect(tagOf(markup, 'series-make')).not.toContain('disabled')
    expect(from(markup, 'series-make')).toMatch(/^[^<]*>(?:<svg.*?<\/svg>)?(?:<span>)?Make 2 drafts/)
  })

  it('says in the application’s own words that these are drafts and a time sends nothing unless the draft is approved', () => {
    const note = from(panel(), 'series-note').split('</p>')[0]!
    expect(note).toContain(SERIES_DRAFTS_NOTE)
    expect(note).toContain(scheduleHint(false))
    expect(scheduleHint(false)).toContain('only if you approve it before that time')
  })

  it('marks a row that cannot be made, says why under it, and keeps the drafts from being made', () => {
    const markup = panel({ problems: [null, 'same_day'] })
    expect(row(markup, 'series-row-a2:c1')).toContain(SERIES_PROBLEM_WORDS.same_day)
    expect(tagOf(markup, 'series-row-time-a2:c1')).toContain('aria-invalid="true"')
    expect(markup).not.toContain('series-row-problem-a1:c1')
    expect(tagOf(markup, 'series-make')).toContain('disabled')
    expect(from(markup, 'series-off')).toContain('Fix the rows marked below first.')
  })

  it('with nothing ticked there are no rows and nothing to make; while the series is kept everything waits', () => {
    const empty = panel({ angleIds: [], channelIds: [], rows: [], problems: [] })
    expect(empty).toContain('Tick angles and channels to see the posts and their dates.')
    expect(tagOf(empty, 'series-make')).toContain('disabled')
    expect(panel({ channels: [], channelIds: [], rows: [], problems: [] })).toContain('This product has no channel that can take posts yet.')
    const busy = panel({ busy: true })
    for (const id of ['series-make', 'series-cancel', 'series-rhythm', 'series-first-day', 'series-angle-a1', 'series-row-remove-a1:c1', 'series-row-time-a1:c1']) expect(tagOf(busy, id), id).toContain('disabled')
    expect(busy).toContain('Starting…')
  })

  it('without an engine or approved facts it says what to fix and makes nothing', () => {
    const markup = panel({ blocked: { text: 'No AI engine is selected.', fix: { href: '#/settings', label: 'Open Settings' } } as never })
    expect(from(markup, 'series-blocked')).toContain('href="#/settings"')
    expect(tagOf(markup, 'series-make')).toContain('disabled')
  })

  it('nests no control inside another', () => {
    const markup = panel({ problems: [null, 'taken'] })
    expect(markup).not.toMatch(/<button[^>]*>(?:(?!<\/button>).)*<(?:button|a|input|select)\b/s)
  })
})

describe('the series of a session', () => {
  const RUNNING = series('r1', [made('p1', { state: 'done', opportunityId: 'o1', standing: { state: 'draft', scheduledAt: at(5), sentAt: null } }), made('p2', { state: 'writing' }), made('p3')], { running: true })
  const DONE = series('r0', [
    made('q1', { state: 'done', opportunityId: 'o7', standing: { state: 'confirmed', scheduledAt: null, sentAt: at(2) } }),
    made('q2', { state: 'failed', error: 'The engine stopped answering.' }),
    made('q3', { state: 'stopped' }),
    made('q4', { state: 'done' })
  ])

  it('is not drawn while there is none', () => {
    expect(list([])).toBe('')
  })

  it('counts them, and is open while one is being written: each row says where its making stands, with Stop', () => {
    const markup = list([RUNNING, DONE])
    expect(markup).toContain('Series (2)')
    expect(tagOf(markup, 'series-list')).toContain('open')
    expect(tagOf(markup, 'series-stop-r1')).not.toContain('disabled')
    expect(markup).not.toContain('series-stop-r0')
    expect(row(markup, 'series-post-p1')).toContain('Draft made')
    expect(row(markup, 'series-post-p2')).toContain('Writing…')
    expect(row(markup, 'series-post-p3')).toContain('Waiting')
    expect(tagOf(markup, 'series-post-p2')).toContain('data-state="writing"')
    expect(tagOf(list([RUNNING], { stopping: true }), 'series-stop-r1')).toContain('disabled')
  })

  it('a made draft links to itself in Posts and says where it stands there; a failed one says why; a stopped one was not made', () => {
    const markup = list([DONE])
    expect(tagOf(markup, 'series-list')).not.toContain('open')
    expect(tagOf(markup, 'series-post-open-q1')).toContain('href="#/posts?post=o7"')
    expect(row(markup, 'series-post-q1')).toContain('Sent on')
    expect(row(list([RUNNING]), 'series-post-p1')).toContain('Draft, planned for')
    expect(row(markup, 'series-post-q2')).toContain('Failed')
    expect(row(markup, 'series-post-q2')).toContain('The engine stopped answering.')
    expect(row(markup, 'series-post-q2')).not.toContain('series-post-open')
    expect(row(markup, 'series-post-q3')).toContain('Not made')
    expect(row(markup, 'series-post-q4')).toContain('Deleted in Posts')
  })
})

describe('the workbench offers a series', () => {
  it('"Plan a series" stands beside "Make the post" and needs two angles', () => {
    const markup = bench(session())
    expect(tagOf(markup, 'workbench-series')).not.toContain('disabled')
    expect(tagOf(markup, 'workbench-make')).toContain('btn-primary')
    const few = bench(session({ angles: [angle('a1')] }))
    expect(tagOf(few, 'workbench-series')).toContain('disabled')
    expect(tagOf(few, 'workbench-series')).toContain('title="A series needs at least two angles. Ask the AI for angles first."')
  })

  it('while the panel is open its own button is the one filled button, and the panel and the series are drawn under the header', () => {
    const markup = bench(session(), { planning: true, series: createElement('div', { 'data-testid': 'slot' }) })
    expect(tagOf(markup, 'workbench-make')).not.toContain('btn-primary')
    expect(tagOf(markup, 'workbench-series')).toContain('disabled')
    expect(markup.indexOf('data-testid="slot"')).toBeGreaterThan(markup.indexOf('data-testid="workbench-series"'))
    expect(markup.indexOf('data-testid="slot"')).toBeLessThan(markup.indexOf('data-testid="workbench-view'))
  })

  it('the talk bar steps aside while the panel is open, and is back when it is closed', () => {
    expect(bench(session(), { planning: true })).not.toContain('data-testid="workbench-say"')
    expect(bench(session(), { planning: true })).not.toContain('data-testid="workbench-send"')
    expect(bench(session())).toContain('data-testid="workbench-say"')
    expect(bench(session())).toContain('data-testid="workbench-send"')
  })

  it('the idea’s words stand under the title row, not in it: short ones whole, long ones three lines with a way to the whole', () => {
    const short = bench(session({ idea: { ...IDEA, detail: 'Show the route.' } }))
    const head = from(short, 'workbench-back').split('</header>')[0]!
    // The row with the buttons closes before the words begin.
    expect(head.indexOf('data-testid="workbench-detail"')).toBeGreaterThan(head.indexOf('data-testid="workbench-series"'))
    expect(tagOf(short, 'workbench-detail')).not.toContain('clamped')
    expect(short).not.toContain('workbench-detail-toggle')
    const long = bench(session({ idea: { ...IDEA, detail: 'A long thought. '.repeat(40) } }))
    expect(tagOf(long, 'workbench-detail')).toContain('clamped')
    expect(tagOf(long, 'workbench-detail-toggle')).toContain('aria-expanded="false"')
    expect(from(long, 'workbench-detail-toggle')).toContain('Show the whole idea')
  })

  it('shows the posts made from the idea in its header', () => {
    const markup = bench(session({ idea: USED }))
    expect(from(markup, 'idea-posts-i1')).toContain('5 posts made')
    expect(bench(session())).not.toContain('idea-posts-i1')
  })
})

describe('the posts of an idea', () => {
  const posts = (idea: StudioIdea): string => html(createElement(IdeaPosts, { idea, postHrefOf: postHref }))

  it('is not drawn for an idea no post was made from', () => {
    expect(posts(IDEA)).toBe('')
  })

  it('"N posts made" opens the list; beside it one line of what the sent posts brought', () => {
    const markup = posts(USED)
    expect(markup).toMatch(/^<details[^>]*data-testid="idea-posts-i1"/)
    expect(tagOf(markup, 'idea-posts-i1')).not.toContain('open')
    const summary = markup.split('</summary>')[0]!
    expect(summary).toContain('5 posts made')
    expect(summary.replace(/<[^>]+>/g, '|')).toContain('2 sent||20 likes||3 comments')
    expect(posts({ ...USED, results: null })).not.toContain('idea-results-i1')
  })

  it('each post on each channel: where it stands, its numbers once it was sent, and the way to it in Posts', () => {
    const markup = posts(USED)
    for (const id of ['o1', 'o2', 'o3', 'o4', 'o5', 'o6']) expect(tagOf(markup, `idea-post-${id}`), id).toContain(`href="#/posts?post=${id}"`)
    const sent = row(markup, 'idea-post-row-o1')
    expect(sent).toContain('Sunset on board')
    expect(sent).toContain('r/sailing')
    expect(sent).toContain('Sent on')
    expect(sent).toContain('Angle:')
    expect(from(sent, 'idea-post-numbers-o1').replace(/<[^>]+>/g, '|')).toContain('20 likes||3 comments')
    expect(row(markup, 'idea-post-row-o2')).toContain('No numbers yet')
    expect(row(markup, 'idea-post-row-o3')).toContain('Scheduled for')
    expect(row(markup, 'idea-post-row-o3')).toContain('Untitled post')
    expect(from(row(markup, 'idea-post-row-o4'), 'idea-post-state-o4')).toContain('Approved')
    expect(row(markup, 'idea-post-row-o5')).toContain('Draft, planned for')
    expect(from(row(markup, 'idea-post-row-o6'), 'idea-post-state-o6')).toContain('<span>Draft</span>')
    // Only a sent post has numbers to speak of.
    for (const id of ['o3', 'o4', 'o5', 'o6']) expect(markup).not.toContain(`idea-post-numbers-${id}`)
  })

  it('is on the full card and on the compact one', () => {
    const card = html(
      createElement(IdeaCard, { idea: USED, selected: false, selectable: true, knownPlatforms: KNOWN, makeHref: '#/posts', postHrefOf: postHref, onSelect: nothing, onStar: nothing, onReject: nothing, onRestore: nothing, onRemove: nothing, onSave: async () => true })
    )
    const compact = html(createElement(IdeaCompact, { idea: USED, open: false, href: '#/studio?idea=i1', onStar: nothing, onExpand: nothing }))
    for (const markup of [card, compact]) {
      expect(from(markup, 'idea-results-i1')).toContain('2 sent')
      expect(tagOf(markup, 'idea-post-o1')).toContain('href="#/posts?post=o1"')
    }
  })
})

describe('a series and the posts of an idea in Russian', () => {
  it('every word of the application is Russian', () => {
    const own = [
      ...RHYTHM_OPTIONS.map((option) => option.label),
      ...Object.values(SERIES_STATE_LABEL).filter((label) => label !== 'Writing…'),
      ...Object.values(SERIES_PROBLEM_WORDS),
      SERIES_DRAFTS_NOTE,
      scheduleHint(false),
      makeLabel(1),
      makeLabel(6),
      seriesTitle(3),
      'Plan a series',
      'Best results first',
      'A series needs at least two angles. Ask the AI for angles first.',
      'Tick at least two angles.',
      'Tick ten angles at most.',
      'Tick at least one channel.',
      'A series makes at most 30 posts. Remove some rows, or untick a channel.',
      'The rows that are left are of one angle: a series is made of at least two.',
      'Fix the rows marked below first.',
      'Draft',
      'Draft, planned for',
      'Scheduled for',
      'Approved',
      'Sent on',
      'Sent',
      'Deleted',
      'No numbers yet',
      'Open in Posts',
      'Deleted in Posts',
      'That series is not kept any more.',
      'Choose how often the posts of the series go out.',
      'Choose the first day of the series.',
      'The series has no posts: choose angles and channels.',
      'A series of this session is being written right now. Wait until it is done, or stop it.',
      'A post of the series names an angle that is not an angle of this session any more.',
      'A post of the series names a channel that cannot take posts.',
      'A series is made of 2 to 10 angles.',
      'The AI gave back no text.',
      'A series of 6 post(s) was planned from a session of the workbench'
    ]
    for (const text of own) {
      expect(ru(text), text).not.toBe(text)
      expect(ru(text), text).toMatch(/[а-яё]/i)
    }
  })

  it('counts in Russian', () => {
    expect(ru(makeLabel(2))).toBe('Сделать 2 черновика')
    expect(ru(makeLabel(5))).toBe('Сделать 5 черновиков')
    expect(ru(seriesTitle(3))).toBe('Серии (3)')
    expect(resultParts({ sent: 2, likes: 31, comments: 4, views: 1200 }).map(ru)).toEqual(['Отправлено: 2', '31 лайк', '4 комментария', '1.2 тыс. просмотров'])
    expect(numberParts({ likes: 1, comments: 1, views: 1 }).map(ru)).toEqual(['1 лайк', '1 комментарий', '1 просмотр'])
    expect(ru('“The route” is planned for @vivaa twice.')).toBe('«The route» запланирован для @vivaa дважды.')
    expect(ru(`“The route” on @vivaa: ${SERIES_PROBLEM_WORDS.past}`)).toBe('«The route», @vivaa: Это время уже прошло.')
    expect(ru('The draft was made, but its time was not set: boom')).toBe('Черновик сделан, но время ему не задано: boom')
  })

  it('the panel: the owner’s and the AI’s words stay, the application’s are Russian', () => {
    const shown = inRussian(panel({ problems: [null, 'taken'] })).split('\n')
    // An angle named like a word of the application, the channels and their languages are data.
    for (const kept of ['Settings', '@c1', 'r/sailing', 'Spanish', 'mastodon']) expect(shown, kept).toContain(kept)
    for (const own of ['Запланировать серию', 'Углы подачи (от 2 до 10)', 'Как часто', 'Первый день', 'Раз в 2 дня', 'Что будет сделано', 'Дата и время', 'На это время в этом канале уже запланирован другой пост.', 'Сначала исправьте строки, отмеченные ниже.', 'Сделать 2 черновика']) {
      expect(shown, own).toContain(own)
    }
    expect(shown.some((line) => line.startsWith('Это черновики.'))).toBe(true)
    for (const english of ['Plan a series', 'How often', 'First day', 'Remove', 'Cancel', 'What will be made', 'Channels']) expect(shown, english).not.toContain(english)
  })

  it('the list of series and the posts of an idea', () => {
    const all = [series('r1', [made('p1', { state: 'done', opportunityId: 'o1', standing: { state: 'draft', scheduledAt: at(5), sentAt: null } }), made('p2', { state: 'failed', error: 'The AI gave back no text.' }), made('p3', { state: 'stopped' })], { running: true })]
    const shown = inRussian(list(all)).split('\n')
    for (const own of ['Серии (1)', 'Запланирована', 'Раз в неделю', 'ИИ пишет черновики один за другим.', 'Черновик сделан', 'Ошибка', 'Не сделан', 'Открыть в «Постах»', 'Черновик, запланирован на', 'ИИ не вернул текст.']) expect(shown, own).toContain(own)
    expect(shown.filter((line) => line === 'Settings')).toHaveLength(3)

    const posts = inRussian(html(createElement(IdeaPosts, { idea: USED, postHrefOf: postHref }))).split('\n')
    for (const own of ['Сделано 5 постов', 'Отправлено: 2', '20 лайков', '3 комментария', 'Отправлен', 'Цифр пока нет', 'Запланирован на', 'Одобрено', 'Черновик', 'Угол подачи:', 'Пост без заголовка']) expect(posts, own).toContain(own)
    for (const kept of ['Sunset on board', 'r/sailing', '@vivaa', 'Settings']) expect(posts, kept).toContain(kept)
  })
})
