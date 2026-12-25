// People, their meetings and the state of the channels as the core gives them, for the tests of the People screen's rules.

import type { AudienceChannelState, PeopleCounts, PeoplePage, Person, PersonInteraction } from '../shared/people'

export const NOW = new Date('2026-12-03T12:00:00Z')
export const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()
export const HOUR = 3_600_000
export const DAY = 24 * HOUR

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
  firstSeenAt: ago(20 * DAY),
  lastSeenAt: ago(2 * HOUR),
  lastKind: 'comment',
  times: 4,
  follows: false,
  followedAt: null,
  names: [],
  createdAt: ago(20 * DAY),
  updatedAt: ago(20 * DAY),
  ...over
})
export const counts = (over: Partial<PeopleCounts> = {}): PeopleCounts => ({
  all: 12,
  comment: 5,
  reply: 2,
  mention: 0,
  follow: 7,
  like: 3,
  notes: 1,
  owed: 1,
  testimonials: 0,
  mine: 2,
  ...over
})
export const page = (people: Person[], total: number): PeoplePage => ({
  total,
  people,
  counts: counts({ all: total }),
  platforms: ['instagram']
})
export const meeting = (id: string, over: Partial<PersonInteraction> = {}): PersonInteraction => ({
  id,
  kind: 'comment',
  at: ago(HOUR),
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
