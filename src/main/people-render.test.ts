// The People screen rendered to markup (the renderer has no test runner of its own; this file is compiled with the renderer): the controls and the
// chips, the table with its sort marks, badges and empty states, the line about followers and likes in its three states, and a person's panel for a
// person the application met and for one the owner types. The components import the application's transport, which wants a window with the bridge
// of the preload script: it is stubbed before they are loaded.

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { AudienceChannelState, PeopleCounts, Person, PersonInteraction } from '../shared/people'
import type { AudienceStrip as AudienceStripComponent } from '../renderer/src/pages/people/AudienceStrip'
import type { PeopleControls as PeopleControlsComponent } from '../renderer/src/pages/people/PeopleControls'
import type { PeopleList as PeopleListComponent } from '../renderer/src/pages/people/PeopleTable'
import type { PersonPanel as PersonPanelComponent } from '../renderer/src/pages/people/PersonPanel'
import type { JoinPerson as JoinPersonComponent, JoinPickerView as JoinPickerViewComponent, PersonNames as PersonNamesComponent } from '../renderer/src/pages/people/PersonJoin'
import { NO_FILTERS } from '../renderer/src/pages/people/people-view'

const NOW = new Date('2026-12-03T12:00:00Z')
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()
const HOUR = 3_600_000
const DAY = 24 * HOUR
const KNOWN = [
  { platform: 'instagram', label: 'Instagram' },
  { platform: 'facebook', label: 'Facebook' }
]

const person = (id: string, over: Partial<Person> = {}): Person => ({
  id,
  productId: 'p1',
  handle: `@${id}`,
  platform: 'instagram',
  where: '',
  note: '',
  owed: '',
  testimonial: '',
  testimonialSource: '',
  permission: 'none',
  origin: 'app',
  profileUrl: '',
  firstSeenAt: '2026-11-12T10:00:00Z',
  lastSeenAt: ago(2 * HOUR),
  lastKind: 'comment',
  times: 4,
  follows: false,
  followedAt: null,
  names: [],
  createdAt: '2026-11-12T10:00:00Z',
  updatedAt: '2026-11-12T10:00:00Z',
  ...over
})
const meeting = (id: string, over: Partial<PersonInteraction> = {}): PersonInteraction => ({
  id,
  kind: 'comment',
  at: '2026-12-02T09:00:00Z',
  url: '',
  postTitle: '',
  text: '',
  channelId: 'c1',
  channelName: 'Insta Vivaa',
  platform: 'instagram',
  ...over
})
const audience = (id: string, over: Partial<AudienceChannelState> = {}): AudienceChannelState => ({
  channelId: id,
  channelName: `Channel ${id}`,
  platform: 'instagram',
  way: 'api',
  followersReadAt: null,
  followersSeen: 0,
  followersComplete: false,
  likesReadAt: null,
  reading: false,
  problem: '',
  ...over
})
const COUNTS: PeopleCounts = {
  all: 1284,
  comment: 5,
  reply: 2,
  mention: 0,
  follow: 940,
  like: 3,
  notes: 1,
  owed: 1,
  testimonials: 0,
  mine: 2
}

const html = (node: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(node)
/** The opening tag that carries a test id. */
const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''

let PeopleControls: typeof PeopleControlsComponent
let PeopleList: typeof PeopleListComponent
let AudienceStrip: typeof AudienceStripComponent
let PersonPanel: typeof PersonPanelComponent
let PersonNames: typeof PersonNamesComponent
let JoinPickerView: typeof JoinPickerViewComponent
let JoinPerson: typeof JoinPersonComponent

beforeAll(async () => {
  vi.stubGlobal('window', {
    ppd: { invoke: () => new Promise(() => {}), onEvent: () => () => {} },
    location: { search: '', hash: '' }
  })
  ;({ PeopleControls } = await import('../renderer/src/pages/people/PeopleControls'))
  ;({ PeopleList } = await import('../renderer/src/pages/people/PeopleTable'))
  ;({ AudienceStrip } = await import('../renderer/src/pages/people/AudienceStrip'))
  ;({ PersonPanel } = await import('../renderer/src/pages/people/PersonPanel'))
  ;({ PersonNames, JoinPickerView, JoinPerson } = await import('../renderer/src/pages/people/PersonJoin'))
})

describe('the controls above the list', () => {
  const controls = (over: Partial<Parameters<typeof PeopleControlsComponent>[0]> = {}): string =>
    html(
      createElement(PeopleControls, {
        filters: NO_FILTERS,
        search: '',
        counts: COUNTS,
        platforms: ['facebook', 'instagram'],
        knownPlatforms: KNOWN,
        channels: [
          { id: 'c1', name: 'Insta Vivaa', target: '@vivaa' },
          { id: 'c2', name: null, target: 'r/astrology' }
        ] as Parameters<typeof PeopleControlsComponent>[0]['channels'],
        onSearch: () => {},
        onChange: () => {},
        ...over
      })
    )

  it('are a labelled search box and four labelled choices: platform, channel, period, order', () => {
    const markup = controls()
    for (const label of ['Search people', 'Platform', 'Channel', 'Period', 'Sort']) expect(markup).toContain(`aria-label="${label}"`)
    expect(markup).toContain('type="search"')
    for (const option of ['All platforms', 'Facebook', 'Instagram', 'All channels', 'Insta Vivaa', 'r/astrology', 'All time', 'Last 7 days', 'Last 30 days', 'Last 90 days', 'Latest met first', 'Most times first', 'Newest people first', 'By name']) expect(markup).toContain(`>${option}</option>`)
  })

  it('show the chosen platform, channel, period and order', () => {
    const markup = controls({
      filters: {
        ...NO_FILTERS,
        platform: 'facebook',
        channelId: 'c2',
        sinceDays: 30,
        sort: 'first'
      }
    })
    for (const chosen of ['<option value="facebook" selected="">', '<option value="c2" selected="">', '<option value="30" selected="">', '<option value="first" selected="">']) expect(markup).toContain(chosen)
  })

  it('draw every chip with its number, the chosen ones pressed and an empty one quiet', () => {
    const markup = controls({
      filters: { ...NO_FILTERS, kinds: ['comment', 'follow'], mark: 'owed' }
    })
    expect(markup.match(/data-testid="people-chip-/g)).toHaveLength(10)
    expect(markup).toContain('<span>Followers</span><span class="people-chip-count">940</span>')
    for (const on of ['comment', 'follow', 'owed']) expect(tagOf(markup, `people-chip-${on}`)).toContain('aria-pressed="true"')
    for (const off of ['all', 'reply', 'like', 'notes', 'mine']) expect(tagOf(markup, `people-chip-${off}`)).toContain('aria-pressed="false"')
    expect(tagOf(markup, 'people-chip-mention')).toContain('quiet')
    expect(tagOf(markup, 'people-chip-testimonials')).toContain('quiet')
    expect(tagOf(markup, 'people-chip-comment')).not.toContain('quiet')
    expect(tagOf(controls(), 'people-chip-all')).toContain('aria-pressed="true"')
  })
})

describe('the table of people', () => {
  const PEOPLE = [
    person('anna.k', { follows: true, followedAt: ago(9 * DAY) }),
    person('maria', {
      handle: 'Maria Lopez',
      platform: 'facebook',
      lastSeenAt: '2026-11-20T10:00:00Z',
      times: 2,
      owed: 'a chart',
      testimonial: 'Loved it',
      note: 'Met at the fair in Miami,\nasked about transits'
    }),
    person('joe', {
      origin: 'owner',
      platform: 'a fair',
      firstSeenAt: null,
      lastSeenAt: null,
      lastKind: '',
      times: 0
    })
  ]
  const list = (over: Partial<Parameters<typeof PeopleListComponent>[0]> = {}): string =>
    html(
      createElement(PeopleList, {
        first: false,
        failed: false,
        people: PEOPLE,
        total: 1284,
        narrowed: false,
        sort: 'last',
        selectedId: null,
        knownPlatforms: KNOWN,
        busy: false,
        loadingMore: false,
        now: NOW,
        locale: 'en-US',
        onSort: () => {},
        onOpen: () => {},
        onMore: () => {},
        onClear: () => {},
        ...over
      })
    )

  it('is a real table with six column headers and a row for each person', () => {
    const markup = list()
    expect(markup).toContain('<table')
    expect(markup.match(/<th scope="col"/g)).toHaveLength(6)
    for (const header of ['Who', 'Platform', 'Last', 'Times', 'Follows', 'Note']) expect(markup).toContain(`>${header}<`)
    expect(markup.match(/<tr data-testid="person-/g)).toHaveLength(3)
  })

  it('says who, where, what they did last, how many times and whether they follow', () => {
    const markup = list()
    for (const text of ['@anna.k', 'Instagram', 'commented · 2 h ago', 'Maria Lopez', 'Facebook', 'commented · Nov 20', 'a fair']) expect(markup).toContain(text)
    expect(markup.match(/class="sr-only">Follows</g)).toHaveLength(1)
    // A person the owner typed and nobody met: a dash for the last meeting, no times, and the mark that says whose entry it is.
    expect(markup).toContain('<td class="people-last">—</td>')
    expect(markup.match(/class="people-mine">by you</g)).toHaveLength(1)
  })

  it('opens a person from a real button, and marks the row whose panel is open', () => {
    const markup = list({ selectedId: 'maria' })
    expect(markup.match(/<button type="button" class="people-open"/g)).toHaveLength(3)
    expect(markup.match(/aria-current="true"/g)).toHaveLength(1)
    expect(markup).toMatch(/<tr class="selected" data-testid="person-maria">/)
    expect(list()).not.toContain('aria-current')
  })

  it('shows what is owed, a testimonial and the first words of the note on one line', () => {
    const markup = list()
    expect(markup.match(/badge badge-warn">Owed</g)).toHaveLength(1)
    expect(markup.match(/badge-neutral">Testimonial</g)).toHaveLength(1)
    expect(markup).toContain('Met at the fair in Miami, asked about transits')
  })

  it('marks the header of the chosen order with an arrow and aria-sort, and no other', () => {
    const last = list()
    expect(last).toMatch(/<th scope="col" aria-sort="descending"><button[^>]*data-testid="people-sort-last"/)
    expect(last.match(/aria-sort="none"/g)).toHaveLength(2)
    expect(last.match(/↓/g)).toHaveLength(1)
    const name = list({ sort: 'name' })
    expect(name).toMatch(/<th scope="col" aria-sort="ascending"><button[^>]*data-testid="people-sort-who"/)
    expect(name.match(/↑/g)).toHaveLength(1)
    // "Newest people first" has no column of its own: no header is marked.
    expect(list({ sort: 'first' }).match(/aria-sort="none"/g)).toHaveLength(3)
  })

  it('says how much of the list is shown and offers the next fifty, never the whole list', () => {
    const markup = list()
    expect(markup).toContain('Showing 3 of 1,284')
    expect(markup).toContain('Load 50 more')
    expect(tagOf(list({ loadingMore: true }), 'people-more-button')).toContain('disabled')
    const whole = list({ total: 3 })
    expect(whole).toContain('Showing 3 of 3')
    expect(whole).not.toContain('people-more-button')
  })

  it('keeps the rows of the last answer while the next one is on its way', () => {
    const markup = list({ busy: true })
    expect(tagOf(markup, 'people-table')).toContain('aria-busy="true"')
    expect(markup.match(/<tr data-testid="person-/g)).toHaveLength(3)
  })

  it('says how people come to be here while there is nobody', () => {
    const markup = list({ people: [], total: 0 })
    expect(markup).toContain('Nobody yet')
    expect(markup).toContain('People appear here when they comment, reply, mention you, follow or like — and you can add anyone yourself.')
    expect(markup).not.toContain('<table')
    expect(markup).not.toContain('people-clear')
  })

  it('says that nobody matches and offers to clear the filters when they leave nobody', () => {
    const markup = list({ people: [], total: 0, narrowed: true })
    expect(markup).toContain('Nobody matches')
    expect(tagOf(markup, 'people-clear')).toContain('<button')
    expect(markup).toContain('Clear the filters')
    expect(markup).not.toContain('Nobody yet')
  })

  it('says it is loading before the first answer, and nothing when the first question failed', () => {
    expect(list({ first: true, people: [], total: 0 })).toContain('Loading the people')
    expect(list({ first: true, failed: true, people: [], total: 0 })).toBe('')
  })
})

describe('the line about followers and likes', () => {
  const strip = (states: AudienceChannelState[], over: Partial<Parameters<typeof AudienceStripComponent>[0]> = {}): string =>
    html(
      createElement(AudienceStrip, {
        states,
        open: false,
        busy: false,
        error: null,
        started: null,
        now: NOW,
        locale: 'en-US',
        onToggle: () => {},
        onRead: () => {},
        ...over
      })
    )
  const STATES = [
    audience('1', {
      channelName: 'Insta Vivaa',
      followersReadAt: ago(5 * HOUR),
      followersSeen: 940,
      followersComplete: true,
      likesReadAt: ago(2 * HOUR)
    }),
    audience('2', {
      channelName: 'Vivaa Page',
      way: 'browser',
      followersReadAt: ago(DAY),
      followersSeen: 120
    }),
    audience('3', {
      channelName: 'Threads Vivaa',
      way: 'none',
      problem: 'Threads shows no list of followers.'
    })
  ]

  it('draws nothing at all while the core names no channel', () => {
    expect(strip([])).toBe('')
  })

  it('is one line when folded: for how many channels, when last, and the press to read now', () => {
    const markup = strip(STATES)
    expect(markup).toContain('Followers and likes: read for 2 of 3 channels · last 2 h ago')
    expect(tagOf(markup, 'people-audience-toggle')).toContain('aria-expanded="false"')
    expect(tagOf(markup, 'people-audience-read')).not.toContain('disabled')
    expect(markup).toContain('Read now')
    expect(markup).not.toContain('people-audience-channels')
    expect(markup).not.toContain('ai-ring')
  })

  it('opens to one row for each channel: where its followers come from and how the last reading went', () => {
    const markup = strip(STATES, { open: true })
    expect(tagOf(markup, 'people-audience-toggle')).toContain('aria-expanded="true"')
    expect(markup.match(/<li data-testid="people-audience-\d"/g)).toHaveLength(3)
    for (const text of [
      'Insta Vivaa',
      'the platform gives the list',
      'followers read 5 h ago, 940 seen (the whole list)',
      'likes read 2 h ago',
      'Vivaa Page',
      'read in the account&#x27;s browser',
      'followers read 1 d ago, 120 seen (part of the list)',
      'likes not read yet',
      'Threads Vivaa',
      'Threads shows no list of followers.',
      'followers not read yet'
    ])
      expect(markup).toContain(text)
    expect(markup.match(/class="people-audience-problem"/g)).toHaveLength(1)
  })

  it('turns the spinner and takes the press away while a reading runs or the press is on its way', () => {
    const running = strip([STATES[0], audience('2', { reading: true })])
    expect(running).toContain('Followers and likes: reading now…')
    expect(running).toContain('class="ai-ring"')
    expect(tagOf(running, 'people-audience-read')).toContain('disabled')
    expect(tagOf(strip(STATES, { busy: true }), 'people-audience-read')).toContain('disabled')
  })

  it('says which channels the press left out and why, and why a press failed', () => {
    const markup = strip(STATES, {
      started: {
        started: 1,
        skipped: [
          {
            channelName: 'Threads Vivaa',
            reason: 'Threads shows no list of followers.'
          }
        ]
      }
    })
    expect(tagOf(markup, 'people-audience-skipped')).toContain('role="status"')
    expect(markup).toContain('Some channels were not read:')
    expect(markup).toMatch(/<strong data-no-i18n="true">Threads Vivaa<\/strong><span>: <\/span><span>Threads shows no list of followers\.<\/span>/)
    expect(strip(STATES, { started: { started: 2, skipped: [] } })).not.toContain('people-audience-skipped')
    expect(strip(STATES, { error: 'The reading could not start.' })).toContain('The reading could not start.')
  })
})

describe('a person’s panel', () => {
  const panel = (who: Person | null, over: Partial<Parameters<typeof PersonPanelComponent>[0]> = {}): string =>
    html(
      createElement(PersonPanel, {
        productId: 'p1',
        person: who,
        start: null,
        interactions: [],
        interactionsTotal: 0,
        historyBusy: false,
        knownPlatforms: KNOWN,
        now: NOW,
        locale: 'en-US',
        onMoreHistory: () => {},
        onClose: () => {},
        onSaved: () => {},
        onGone: () => {},
        ...over
      })
    )
  const MET = person('anna.k', {
    profileUrl: 'https://www.instagram.com/anna.k/',
    follows: true,
    followedAt: '2026-11-20T10:00:00Z',
    note: 'asked about transits',
    owed: 'a chart'
  })
  const HISTORY = [
    meeting('i3', {
      at: '2026-12-02T09:00:00Z',
      postTitle: 'Moon in Aries',
      text: 'Is this for the whole week?',
      url: 'https://www.instagram.com/p/abc/c/1'
    }),
    meeting('i2', {
      kind: 'like',
      at: '2026-11-25T09:00:00Z',
      postTitle: 'Moon in Aries'
    }),
    meeting('i1', { kind: 'follow', at: '2026-11-20T10:00:00Z' })
  ]

  it('is a labelled side panel with a Close button, not a dialog', () => {
    const markup = panel(MET)
    expect(tagOf(markup, 'person-panel')).toMatch(/^<aside[^>]*aria-label="Person"/)
    expect(markup).not.toContain('role="dialog"')
    expect(markup).not.toContain('aria-modal')
    expect(tagOf(markup, 'person-close')).toContain('<button')
    expect(markup).toContain('class="sr-only">Close<')
  })

  it('names a person the application met in its header and asks for neither the name nor the platform', () => {
    const markup = panel(MET, { interactions: HISTORY, interactionsTotal: 3 })
    expect(markup).toContain('<h2><span data-no-i18n="true">@anna.k</span></h2>')
    expect(markup).toContain('<span>Instagram</span>')
    expect(markup).toContain('First seen Nov 12 · 4 times · Follows since Nov 20')
    expect(tagOf(markup, 'person-profile')).toContain('href="https://www.instagram.com/anna.k/"')
    expect(markup).toContain('Open profile')
    expect(markup).not.toContain('data-testid="person-handle"')
    expect(markup).not.toContain('data-testid="person-platform"')
  })

  it('shows what they did, the newest first: the day, a sentence, their words, the channel and the way to the page', () => {
    const markup = panel(MET, { interactions: HISTORY, interactionsTotal: 3 })
    expect(markup).toContain('<h3>What they did</h3>')
    const order = ['commented on “Moon in Aries”', 'liked “Moon in Aries”', 'started following Insta Vivaa'].map((sentence) => markup.indexOf(sentence))
    expect(order.every((at) => at > 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    for (const day of ['Dec 2', 'Nov 25', 'Nov 20']) expect(markup).toContain(`>${day}</span>`)
    expect(markup).toContain('<blockquote class="people-history-words" data-no-i18n="true">Is this for the whole week?</blockquote>')
    expect(tagOf(markup, 'interaction-open-i3')).toContain('href="https://www.instagram.com/p/abc/c/1"')
    expect(markup.match(/Open the page/g)).toHaveLength(1)
    // All of the history is shown: nothing more is offered.
    expect(markup).not.toContain('person-history-more')
  })

  it('offers more of the history while the core keeps more than is shown', () => {
    const markup = panel(MET, {
      interactions: HISTORY,
      interactionsTotal: 120
    })
    expect(markup).toContain('Showing 3 of 120')
    expect(tagOf(markup, 'person-history-more')).not.toContain('disabled')
    expect(
      tagOf(
        panel(MET, {
          interactions: HISTORY,
          interactionsTotal: 120,
          historyBusy: true
        }),
        'person-history-more'
      )
    ).toContain('disabled')
  })

  it('keeps the owner’s form under the history: the place, the note, what is owed, the testimonial, where it was said, the permission', () => {
    const markup = panel(MET, { interactions: HISTORY, interactionsTotal: 3 })
    for (const field of ['person-where', 'person-note', 'person-owed', 'person-owed-done', 'person-testimonial', 'person-source', 'person-permission-none', 'person-permission-asked', 'person-permission-given', 'person-save', 'person-delete']) expect(markup).toContain(`data-testid="${field}"`)
    for (const label of ['Where you met (optional)', 'What was said', 'What I owe', 'Done, nothing owed', 'Testimonial (optional)', 'Where they said it (address, optional)', 'Permission to quote:']) expect(markup).toContain(label)
    expect(markup.indexOf('person-history')).toBeLessThan(markup.indexOf('person-form'))
    expect(markup).toContain('asked about transits')
    // Nothing differs from what is kept: there is nothing to save.
    expect(tagOf(markup, 'person-save')).toContain('disabled')
  })

  it('says what deleting a person the application met does', () => {
    const markup = panel(MET)
    expect(markup).toMatch(/data-testid="person-delete"[^>]*>Remove from the list<\/button>/)
    expect(markup).not.toMatch(/>Delete<\/button>/)
  })

  it('says so when nothing was read from a person the application added', () => {
    expect(
      panel(
        person('quiet', {
          times: 0,
          firstSeenAt: null,
          lastSeenAt: null,
          lastKind: ''
        })
      )
    ).toContain('Nothing read from them yet.')
  })

  it('asks for the name and the platform of a person the owner added, keeps Delete, and shows no empty history', () => {
    const mine = person('joe', {
      origin: 'owner',
      handle: 'Joe',
      platform: 'a fair',
      firstSeenAt: null,
      lastSeenAt: null,
      lastKind: '',
      times: 0
    })
    const markup = panel(mine)
    expect(tagOf(markup, 'person-handle')).toContain('value="Joe"')
    expect(tagOf(markup, 'person-platform')).toContain('value="a fair"')
    expect(markup).toMatch(/data-testid="person-delete"[^>]*>Delete<\/button>/)
    expect(markup).not.toContain('Remove from the list')
    expect(markup).not.toContain('person-history')
    expect(markup).toContain('Added by you')
    expect(markup).toMatch(/data-testid="person-save"[^>]*>Save</)
  })

  it('shows the history of a person the owner added once the application met them', () => {
    const mine = person('joe', { origin: 'owner', times: 1 })
    expect(panel(mine, { interactions: [meeting('i1')], interactionsTotal: 1 })).toContain('person-history')
  })

  it('is the empty form for a new person, filled with what the Feed handed over, and offers Add', () => {
    const empty = panel(null)
    expect(empty).toContain('<h2>A new person</h2>')
    expect(tagOf(empty, 'person-handle')).toContain('value=""')
    expect(tagOf(empty, 'person-save')).toContain('disabled')
    expect(empty).toMatch(/data-testid="person-save"[^>]*>Add</)
    for (const absent of ['person-delete', 'person-history', 'person-meta', 'person-profile']) expect(empty).not.toContain(absent)
    const filled = panel(null, {
      start: {
        handle: 'u/Moon_Reader',
        platform: 'reddit',
        where: 'r/astrology',
        note: 'asked about houses'
      }
    })
    expect(tagOf(filled, 'person-handle')).toContain('value="u/Moon_Reader"')
    expect(tagOf(filled, 'person-platform')).toContain('value="reddit"')
    expect(tagOf(filled, 'person-where')).toContain('value="r/astrology"')
    expect(filled).toContain('asked about houses')
    expect(tagOf(filled, 'person-save')).not.toContain('disabled')
  })

  it('says why the person or more of the history could not be read', () => {
    expect(panel(MET, { error: 'The person is gone.' })).toContain('The person is gone.')
  })
})

describe('one person under several names', () => {
  const NAMES = [
    { id: 'n1', handle: 'Dia Mond', platform: 'facebook', profileUrl: 'https://www.facebook.com/dia.mond' },
    { id: 'n2', handle: 'Dia at the fair', platform: '', profileUrl: '' }
  ]
  const DIA = person('dia', { handle: 'di_amond_lady', names: NAMES })
  const base = { productId: 'p1', start: null, interactions: [], interactionsTotal: 0, historyBusy: false, knownPlatforms: KNOWN, now: NOW, locale: 'en-US' as const, onMoreHistory: () => {}, onClose: () => {}, onSaved: () => {}, onGone: () => {} }

  it('shows the other names after the handle in the table, and all the platforms once', () => {
    const markup = html(
      createElement(PeopleList, { first: false, failed: false, people: [DIA, person('anna')], total: 2, narrowed: false, sort: 'last', selectedId: null, knownPlatforms: KNOWN, busy: false, loadingMore: false, now: NOW, locale: 'en-US', onSort: () => {}, onOpen: () => {}, onMore: () => {}, onClear: () => {} })
    )
    expect(markup.match(/class="people-also">also Dia Mond, Dia at the fair</g)).toHaveLength(1)
    expect(markup).toContain('<td class="people-platforms"><span data-no-i18n="true">Instagram</span>, <span data-no-i18n="true">Facebook</span></td>')
    expect(markup).toContain('<td class="people-platforms"><span data-no-i18n="true">Instagram</span></td>')
  })

  it('gives each other name a line in the panel: its platform, its profile when it has one, and a quiet Separate', () => {
    const markup = html(createElement(PersonPanel, { ...base, person: DIA }))
    expect(tagOf(markup, 'person-names')).toContain('aria-label="Other names"')
    expect(markup).toMatch(/<span data-no-i18n="true">Dia Mond<\/span><span aria-hidden="true"> · <\/span><span data-no-i18n="true">Facebook<\/span>/)
    expect(tagOf(markup, 'person-name-profile-n1')).toContain('href="https://www.facebook.com/dia.mond"')
    expect(markup).not.toContain('person-name-profile-n2')
    expect(markup.match(/btn-quiet[^>]*>Separate</g)).toHaveLength(2)
    expect(html(createElement(PersonPanel, { ...base, person: person('anna') }))).not.toContain('person-names')
  })

  it('asks once, in the line, before a name is separated', () => {
    const markup = html(createElement(PersonNames, { names: NAMES, knownPlatforms: KNOWN, asking: 'n1', onChanged: () => {} }))
    expect(markup).toContain('Separate Dia Mond? What they did under this name goes back to it; your notes stay here.')
    expect(markup).toMatch(/data-testid="person-name-separate-yes-n1"[^>]*>Yes, separate</)
    expect(markup).toContain('>Cancel<')
    // The other name keeps its own Separate.
    expect(markup).toContain('data-testid="person-name-separate-n2"')
    expect(markup).not.toContain('data-testid="person-name-separate-n1"')
  })

  it('says on which platform each thing happened only for a person on several', () => {
    const history = [meeting('i1', { platform: 'facebook' }), meeting('i2', { platform: 'instagram', at: '2026-11-30T09:00:00Z' })]
    const several = html(createElement(PersonPanel, { ...base, person: DIA, interactions: history, interactionsTotal: 2 }))
    expect(several).toMatch(/data-testid="interaction-platform-i1"[^>]*>Facebook</)
    expect(several).toMatch(/data-testid="interaction-platform-i2"[^>]*>Instagram</)
    expect(html(createElement(PersonPanel, { ...base, person: person('anna'), interactions: history, interactionsTotal: 2 }))).not.toContain('interaction-platform-')
  })

  it('offers "Same person as…" for a kept person and not for a new one', () => {
    const kept = html(createElement(PersonPanel, { ...base, person: DIA }))
    expect(tagOf(kept, 'person-join-open')).not.toContain('disabled')
    expect(kept).toContain('Same person as…')
    expect(kept).not.toContain('Save your notes first.')
    expect(html(createElement(PersonPanel, { ...base, person: null }))).not.toContain('person-join-open')
  })

  it('waits for the notes to be saved before joining', () => {
    const markup = html(createElement(JoinPerson, { person: DIA, blocked: true, knownPlatforms: KNOWN, locale: 'en-US', onJoined: () => {} }))
    expect(tagOf(markup, 'person-join-open')).toContain('disabled')
    expect(markup).toContain('Save your notes first.')
  })

  const picker = (over: Partial<Parameters<typeof JoinPickerViewComponent>[0]> = {}): string =>
    html(createElement(JoinPickerView, { person: DIA, query: '', candidates: undefined, loading: true, chosen: null, busy: false, error: null, knownPlatforms: KNOWN, now: NOW, locale: 'en-US', onQuery: () => {}, onChoose: () => {}, onJoin: () => {}, onCancel: () => {}, ...over }))
  const OTHERS = [person('maria', { handle: 'Maria Lopez', platform: 'facebook' }), person('joe', { handle: 'Joe', platform: '', lastSeenAt: null, lastKind: '' })]

  it('is a picker inside the panel, not a dialog: a labelled search and the people to choose from', () => {
    const markup = picker({ candidates: OTHERS, loading: false, query: 'ma' })
    expect(tagOf(markup, 'person-join')).toMatch(/^<section[^>]*aria-label="Same person as…"/)
    expect(markup).not.toContain('role="dialog"')
    expect(tagOf(markup, 'person-join-search')).toContain('aria-label="Search people"')
    expect(tagOf(markup, 'person-join-search')).toContain('value="ma"')
    expect(markup.match(/<button type="button" class="people-join-row"/g)).toHaveLength(2)
    for (const text of ['Maria Lopez', 'Facebook', 'commented · 2 h ago', 'Joe']) expect(markup).toContain(text)
    expect(markup).toContain('data-testid="person-join-cancel"')
    expect(markup).not.toContain('person-join-question')
  })

  it('says it is loading before the first answer and that nobody was found when the search leaves nobody', () => {
    expect(picker()).toContain('Loading…')
    expect(picker({ candidates: [], loading: false })).toContain('Nobody found.')
  })

  it('asks before joining, with the person being looked at named first, and offers Join and Cancel', () => {
    const markup = picker({ candidates: OTHERS, loading: false, chosen: OTHERS[0] })
    expect(markup).toContain('Join di_amond_lady (Instagram) with Maria Lopez (Facebook)? They become one person: what both did and your notes are kept together. You can separate them later.')
    expect(markup).toMatch(/data-testid="person-join-yes"[^>]*>Join</)
    expect(markup).toMatch(/data-testid="person-join-back"[^>]*>Cancel</)
    expect(markup).not.toContain('person-join-list')
    const busy = picker({ candidates: OTHERS, loading: false, chosen: OTHERS[0], busy: true })
    expect(tagOf(busy, 'person-join-yes')).toContain('disabled')
    expect(busy).toContain('Joining…')
  })

  it('shows what the core refused as the screen shows other errors', () => {
    expect(picker({ candidates: OTHERS, loading: false, chosen: OTHERS[0], error: 'These two are already one person.' })).toMatch(/class="error-note" role="alert">These two are already one person\./)
  })
})
