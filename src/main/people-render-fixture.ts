// People, their meetings and the state of the channels for the tests that draw the People screen, and what its parts are given when a test says nothing else.

import type { AudienceChannelState, PeopleCounts, Person, PersonInteraction } from '../shared/people'

export const NOW = new Date('2026-12-03T12:00:00Z')
export const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()
export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const KNOWN = [
  { platform: 'instagram', label: 'Instagram' },
  { platform: 'facebook', label: 'Facebook' }
]

export const person = (id: string, over: Partial<Person> = {}): Person => ({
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
export const meeting = (id: string, over: Partial<PersonInteraction> = {}): PersonInteraction => ({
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
export const audience = (id: string, over: Partial<AudienceChannelState> = {}): AudienceChannelState => ({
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
export const COUNTS: PeopleCounts = {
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

/** The opening tag that carries a test id. */
export const tagOf = (markup: string, testId: string): string => new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0] ?? ''

/** One who follows, one who is owed something, and one the owner typed. */
export const PEOPLE = [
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
/** A person the application met, and what they did, the newest first. */
export const MET = person('anna.k', {
  profileUrl: 'https://www.instagram.com/anna.k/',
  follows: true,
  followedAt: '2026-11-20T10:00:00Z',
  note: 'asked about transits',
  owed: 'a chart'
})
export const HISTORY = [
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
/** A channel read whole by its platform, one read in part in the browser, and one that cannot be read. */
export const STATES = [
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

export const LIST_PROPS = {
  first: false,
  failed: false,
  people: PEOPLE,
  total: 1284,
  narrowed: false,
  sort: 'last' as const,
  selectedId: null,
  knownPlatforms: KNOWN,
  busy: false,
  loadingMore: false,
  now: NOW,
  locale: 'en-US' as const,
  onSort: () => {},
  onOpen: () => {},
  onMore: () => {},
  onClear: () => {}
}
export const STRIP_PROPS = {
  open: false,
  busy: false,
  error: null,
  started: null,
  now: NOW,
  locale: 'en-US' as const,
  onToggle: () => {},
  onRead: () => {}
}
export const PANEL_PROPS = {
  productId: 'p1',
  start: null,
  interactions: [],
  interactionsTotal: 0,
  historyBusy: false,
  knownPlatforms: KNOWN,
  now: NOW,
  locale: 'en-US' as const,
  onMoreHistory: () => {},
  onClose: () => {},
  onSaved: () => {},
  onGone: () => {}
}
