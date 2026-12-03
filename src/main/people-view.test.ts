// The People screen's rules (src/renderer/src/pages/people/people-view.ts): what the controls ask the core for, the chips, the sentences of a row and of
// a person's history, the pages of a long list put together, and the line about followers and likes. And every English line of the screen in Russian.

import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'
import type { AudienceChannelState, PeopleCounts, PeoplePage, Person, PersonInteraction } from '../shared/people'
import {
  alsoText,
  joinQuestion,
  nameWithPlatform,
  onSeveralPlatforms,
  platformsOf,
  separateQuestion,
  EMPTY_LIST,
  NO_FILTERS,
  PERIODS,
  SORTS,
  ariaSortOf,
  audienceSummary,
  audienceWay,
  chipModel,
  clearedFilters,
  followersLine,
  interactionSentence,
  isNarrowed,
  lastLine,
  likesLine,
  loadMoreLabel,
  mergeInteractions,
  mergePage,
  notePreview,
  pageQuery,
  peopleCountLine,
  platformText,
  savedFields,
  seenLine,
  showingLine,
  sortOfColumn,
  toggleChip,
  whenText,
  type PeopleFilters
} from '../renderer/src/pages/people/people-view'

const NOW = new Date('2026-12-03T12:00:00Z')
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString()
const HOUR = 3_600_000
const DAY = 24 * HOUR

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
const counts = (over: Partial<PeopleCounts> = {}): PeopleCounts => ({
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
const page = (people: Person[], total: number): PeoplePage => ({
  total,
  people,
  counts: counts({ all: total }),
  platforms: ['instagram']
})
const meeting = (id: string, over: Partial<PersonInteraction> = {}): PersonInteraction => ({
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

describe('what the controls ask the core for', () => {
  it('asks for the first fifty, the latest met first, and nothing else while no control is touched', () => {
    expect(pageQuery('p1', NO_FILTERS)).toEqual({
      productId: 'p1',
      sort: 'last',
      offset: 0,
      limit: 50
    })
  })

  it('sends each control as its own part of the question, the search without the spaces around it', () => {
    const filters: PeopleFilters = {
      search: '  anna ',
      kinds: ['comment', 'like'],
      mark: 'owed',
      platform: 'instagram',
      channelId: 'c1',
      sinceDays: 30,
      sort: 'times'
    }
    expect(pageQuery('p1', filters, 100)).toEqual({
      productId: 'p1',
      query: 'anna',
      kinds: ['comment', 'like'],
      mark: 'owed',
      platform: 'instagram',
      channelId: 'c1',
      sinceDays: 30,
      sort: 'times',
      offset: 100,
      limit: 50
    })
  })

  it('knows whether anything narrows the list (the sort does not), and clears the filters keeping the sort', () => {
    expect(isNarrowed(NO_FILTERS)).toBe(false)
    expect(isNarrowed({ ...NO_FILTERS, sort: 'name' })).toBe(false)
    expect(isNarrowed({ ...NO_FILTERS, search: ' ' })).toBe(false)
    for (const one of [{ search: 'a' }, { kinds: ['follow' as const] }, { mark: 'mine' as const }, { platform: 'reddit' }, { channelId: 'c1' }, { sinceDays: 7 }]) expect(isNarrowed({ ...NO_FILTERS, ...one })).toBe(true)
    expect(
      clearedFilters({
        search: 'a',
        kinds: ['like'],
        mark: 'owed',
        platform: 'x',
        channelId: 'c',
        sinceDays: 7,
        sort: 'name'
      })
    ).toEqual({ ...NO_FILTERS, sort: 'name' })
  })

  it('offers all time and three periods, and four orders', () => {
    expect(PERIODS.map((p) => p.days)).toEqual([null, 7, 30, 90])
    expect(SORTS.map((s) => s.id)).toEqual(['last', 'times', 'first', 'name'])
  })
})

describe('the chips', () => {
  it('are ten in the approved order, with the numbers the core counted', () => {
    const chips = chipModel(counts(), NO_FILTERS)
    expect(chips.map((c) => `${c.label} ${c.count}`)).toEqual(['All 12', 'Commented 5', 'Replied to me 2', 'Mentioned me 0', 'Followers 7', 'Liked 3', 'With my notes 1', 'Owed 1', 'Testimonials 0', 'Added by me 2'])
    expect(chips.filter((c) => c.on).map((c) => c.id)).toEqual(['all'])
  })

  it('keep a chip nobody is behind in its place, quiet, unless it is the chosen one', () => {
    expect(
      chipModel(counts(), NO_FILTERS)
        .filter((c) => c.quiet)
        .map((c) => c.id)
    ).toEqual(['mention', 'testimonials'])
    expect(chipModel(counts(), { kinds: ['mention'], mark: null }).find((c) => c.id === 'mention')).toMatchObject({ on: true, quiet: false })
  })

  it('have no numbers before the first answer', () => {
    expect(chipModel(null, NO_FILTERS).every((c) => c.count === null && !c.quiet)).toBe(true)
  })

  it('choose several kinds at once, one mark on top of them, and All clears both', () => {
    let filters = toggleChip(NO_FILTERS, 'like')
    filters = toggleChip(filters, 'comment')
    expect(filters.kinds).toEqual(['comment', 'like'])
    filters = toggleChip(filters, 'owed')
    filters = toggleChip(filters, 'testimonials')
    expect(filters).toMatchObject({
      kinds: ['comment', 'like'],
      mark: 'testimonials'
    })
    expect(
      chipModel(counts(), filters)
        .filter((c) => c.on)
        .map((c) => c.id)
    ).toEqual(['comment', 'like', 'testimonials'])
    expect(toggleChip(filters, 'comment').kinds).toEqual(['like'])
    expect(toggleChip(filters, 'testimonials').mark).toBeNull()
    expect(toggleChip(filters, 'all')).toMatchObject({ kinds: [], mark: null })
  })

  it('send the followers chip as the kind the core counted it by', () => {
    expect(pageQuery('p1', toggleChip(NO_FILTERS, 'follow')).kinds).toEqual(['follow'])
  })
})

describe('sorting by a column', () => {
  it('names the order a header asks for and marks only the header of the chosen order', () => {
    expect([sortOfColumn('who'), sortOfColumn('last'), sortOfColumn('times')]).toEqual(['name', 'last', 'times'])
    expect([ariaSortOf('who', 'name'), ariaSortOf('last', 'last'), ariaSortOf('times', 'times')]).toEqual(['ascending', 'descending', 'descending'])
    expect([ariaSortOf('who', 'last'), ariaSortOf('last', 'first'), ariaSortOf('times', 'first')]).toEqual(['none', 'none', 'none'])
  })
})

describe('the words of a row', () => {
  it('says how long ago in the fewest words, and the day after a week', () => {
    expect(whenText(ago(20_000), NOW)).toBe('just now')
    expect(whenText(ago(5 * 60_000), NOW)).toBe('5 min ago')
    expect(whenText(ago(2 * HOUR), NOW)).toBe('2 h ago')
    expect(whenText(ago(3 * DAY), NOW)).toBe('3 d ago')
    expect(whenText('2026-11-12T10:00:00Z', NOW)).toBe('Nov 12')
    expect(whenText('2025-11-12T10:00:00Z', NOW)).toBe('Nov 12, 2025')
    expect(whenText('nonsense', NOW)).toBe('—')
  })

  it('says what a person did last and when, and a dash for one never met', () => {
    expect(lastLine(person('a'), NOW)).toBe('commented · 2 h ago')
    expect(lastLine(person('a', { lastKind: 'follow', lastSeenAt: ago(DAY) }), NOW)).toBe('followed · 1 d ago')
    expect(lastLine(person('a', { lastKind: 'reply' }), NOW)).toBe('replied to you · 2 h ago')
    expect(lastLine(person('a', { lastKind: 'mention' }), NOW)).toBe('mentioned you · 2 h ago')
    expect(lastLine(person('a', { lastKind: 'like' }), NOW)).toBe('liked · 2 h ago')
    expect(lastLine(person('a', { lastKind: '', lastSeenAt: null }), NOW)).toBe('—')
  })

  it('shows the first words of a note on one line', () => {
    expect(notePreview('  met at\nthe fair ')).toBe('met at the fair')
    expect(notePreview('x'.repeat(200))).toHaveLength(80)
    expect(notePreview('x'.repeat(200)).endsWith('…')).toBe(true)
  })

  it('names a platform the application knows by its label and leaves the owner’s own word alone', () => {
    const known = [{ platform: 'instagram', label: 'Instagram' }]
    expect(platformText('instagram', known)).toBe('Instagram')
    expect(platformText('a fair in Miami', known)).toBe('a fair in Miami')
  })

  it('counts the people and the rows with the thousands apart', () => {
    expect(peopleCountLine(1284)).toBe('1,284 people')
    expect(peopleCountLine(1)).toBe('1 person')
    expect(showingLine(150, 1284)).toBe('Showing 150 of 1,284')
    expect(loadMoreLabel(150, 1284)).toBe('Load 50 more')
    expect(loadMoreLabel(1270, 1284)).toBe('Load 14 more')
  })
})

describe('a person’s panel', () => {
  it('says when they were first seen, how many times, and since when they follow', () => {
    expect(seenLine(person('a', { firstSeenAt: '2026-11-12T10:00:00Z' }), NOW)).toBe('First seen Nov 12 · 4 times')
    expect(
      seenLine(
        person('a', {
          firstSeenAt: '2026-11-12T10:00:00Z',
          times: 1,
          follows: true,
          followedAt: '2026-11-20T10:00:00Z'
        }),
        NOW
      )
    ).toBe('First seen Nov 12 · 1 time · Follows since Nov 20')
    expect(seenLine(person('a', { firstSeenAt: null, times: 0, origin: 'owner' }), NOW)).toBe('Added by you')
    expect(seenLine(person('a', { firstSeenAt: null, times: 0, follows: true }), NOW)).toBe('Not met yet · Follows you')
  })

  it('writes each meeting as a sentence by its kind', () => {
    expect(interactionSentence(meeting('i', { postTitle: 'Moon in  Aries' }))).toBe('commented on “Moon in Aries”')
    expect(interactionSentence(meeting('i'))).toBe('commented')
    expect(interactionSentence(meeting('i', { kind: 'reply' }))).toBe('replied to you')
    expect(interactionSentence(meeting('i', { kind: 'mention' }))).toBe('mentioned you')
    expect(interactionSentence(meeting('i', { kind: 'follow' }))).toBe('started following Insta Vivaa')
    expect(interactionSentence(meeting('i', { kind: 'follow', channelName: '' }))).toBe('started following you')
    expect(interactionSentence(meeting('i', { kind: 'like', postTitle: 'Moon' }))).toBe('liked “Moon”')
    expect(interactionSentence(meeting('i', { kind: 'like' }))).toBe('liked a post')
  })

  it('keeps each meeting once, the newest first, when more of the history or a fresh reading comes', () => {
    const first = [meeting('b', { at: ago(2 * HOUR) }), meeting('a', { at: ago(3 * HOUR) })]
    const merged = mergeInteractions(first, [meeting('c', { at: ago(HOUR) }), meeting('b', { at: ago(2 * HOUR), text: 'edited' }), meeting('z', { at: ago(9 * HOUR) })])
    expect(merged.map((m) => m.id)).toEqual(['c', 'b', 'a', 'z'])
    expect(merged[1].text).toBe('edited')
  })

  it('does not send the name and the platform of a person the application met', () => {
    const form = {
      handle: '@anna',
      platform: 'instagram',
      where: 'w',
      note: 'n',
      owed: 'o',
      testimonial: 't',
      testimonialSource: 's',
      permission: 'given' as const
    }
    expect(savedFields(form, 'app')).toEqual({
      where: 'w',
      note: 'n',
      owed: 'o',
      testimonial: 't',
      testimonialSource: 's',
      permission: 'given'
    })
    expect(savedFields(form, 'owner')).toEqual(form)
    expect(savedFields(form, null)).toEqual(form)
  })
})

describe('the pages of the list', () => {
  it('replaces the rows with a first page and adds a further page after them, each person once', () => {
    const first = mergePage(EMPTY_LIST, { ticket: 1, offset: 0, page: page([person('a'), person('b')], 5) }, 1)
    expect(first).toMatchObject({ ticket: 1, total: 5 })
    const second = mergePage(first, { ticket: 1, offset: 2, page: page([person('b'), person('c')], 5) }, 1)
    expect(second.people.map((p) => p.id)).toEqual(['a', 'b', 'c'])
    const again = mergePage(second, { ticket: 2, offset: 0, page: page([person('z')], 1) }, 2)
    expect(again.people.map((p) => p.id)).toEqual(['z'])
    expect(again.counts?.all).toBe(1)
  })

  it('drops an answer that comes after a newer question was asked', () => {
    const shown = mergePage(EMPTY_LIST, { ticket: 2, offset: 0, page: page([person('new')], 1) }, 2)
    // The answer to the earlier filters arrives late: the rows stay those of the newer ones.
    expect(mergePage(shown, { ticket: 1, offset: 0, page: page([person('old')], 1) }, 2)).toBe(shown)
    // A further page of the earlier filters arrives after the filters changed and before the new first page came.
    const waiting = mergePage(EMPTY_LIST, { ticket: 1, offset: 0, page: page([person('a')], 9) }, 1)
    expect(mergePage(waiting, { ticket: 1, offset: 1, page: page([person('b')], 9) }, 2)).toBe(waiting)
  })

  it('does not add a further page to rows of another question', () => {
    const shown = mergePage(EMPTY_LIST, { ticket: 1, offset: 0, page: page([person('a')], 9) }, 1)
    expect(mergePage(shown, { ticket: 3, offset: 1, page: page([person('b')], 9) }, 3)).toBe(shown)
  })
})

describe('followers and likes', () => {
  it('says for how many channels they were read and when last', () => {
    const states = [
      audience('1', {
        followersReadAt: ago(5 * HOUR),
        likesReadAt: ago(2 * HOUR)
      }),
      audience('2', { likesReadAt: ago(DAY) }),
      audience('3'),
      audience('4', { way: 'none', problem: 'No account.' }),
      audience('5', { followersReadAt: ago(3 * DAY) })
    ]
    expect(audienceSummary(states, NOW)).toBe('Followers and likes: read for 3 of 5 channels · last 2 h ago')
    expect(audienceSummary([audience('1', { likesReadAt: ago(60_000) })], NOW)).toBe('Followers and likes: read for 1 of 1 channel · last 1 min ago')
  })

  it('says so when nothing was read yet and while a reading runs', () => {
    expect(audienceSummary([audience('1'), audience('2')], NOW)).toBe('Followers and likes: not read yet')
    expect(audienceSummary([audience('1', { followersReadAt: ago(HOUR) }), audience('2', { reading: true })], NOW)).toBe('Followers and likes: reading now…')
  })

  it('says where a channel’s followers come from, or what stands in the way', () => {
    expect(audienceWay(audience('1'))).toEqual({
      text: 'the platform gives the list',
      problem: false
    })
    expect(audienceWay(audience('1', { way: 'browser' }))).toEqual({
      text: "read in the account's browser",
      problem: false
    })
    expect(
      audienceWay(
        audience('1', {
          way: 'none',
          problem: 'Threads shows no list of followers.'
        })
      )
    ).toEqual({ text: 'Threads shows no list of followers.', problem: true })
    expect(
      audienceWay(
        audience('1', {
          way: 'browser',
          problem: 'The account is signed out.'
        })
      )
    ).toEqual({ text: 'The account is signed out.', problem: true })
    expect(audienceWay(audience('1', { way: 'none' }))).toEqual({
      text: 'cannot be read for this channel',
      problem: true
    })
  })

  it('says how the last reading of each went', () => {
    expect(
      followersLine(
        audience('1', {
          followersReadAt: ago(2 * HOUR),
          followersSeen: 940,
          followersComplete: true
        }),
        NOW
      )
    ).toBe('followers read 2 h ago, 940 seen (the whole list)')
    expect(followersLine(audience('1', { followersReadAt: ago(2 * HOUR), followersSeen: 1940 }), NOW)).toBe('followers read 2 h ago, 1,940 seen (part of the list)')
    expect(followersLine(audience('1'), NOW)).toBe('followers not read yet')
    expect(likesLine(audience('1', { likesReadAt: ago(3 * DAY) }), NOW)).toBe('likes read 3 d ago')
    expect(likesLine(audience('1'), NOW)).toBe('likes not read yet')
  })
})

describe('every line of the People screen in Russian', () => {
  const ru = (text: string): string => translateText(text, 'ru')
  // Words the screen writes itself: the labels, and one of each sentence it builds.
  const built = [
    ...PERIODS.map((p) => p.label),
    ...SORTS.map((s) => s.label),
    ...chipModel(counts(), NO_FILTERS).map((c) => c.label),
    ...(['comment', 'reply', 'mention', 'follow', 'like'] as const).flatMap((kind) => [lastLine(person('a', { lastKind: kind }), NOW), interactionSentence(meeting('i', { kind })), interactionSentence(meeting('i', { kind, postTitle: 'Moon', channelName: '' }))]),
    whenText(ago(1000), NOW),
    peopleCountLine(1284),
    peopleCountLine(1),
    showingLine(150, 1284),
    loadMoreLabel(0, 1284),
    seenLine(person('a'), NOW),
    seenLine(person('a', { times: 1, follows: true, followedAt: ago(DAY) }), NOW),
    seenLine(person('a', { firstSeenAt: null, origin: 'owner' }), NOW),
    seenLine(person('a', { firstSeenAt: null, follows: true }), NOW),
    audienceSummary([audience('1', { likesReadAt: ago(HOUR) }), audience('2')], NOW),
    audienceSummary([audience('1')], NOW),
    audienceSummary([audience('1', { reading: true })], NOW),
    audienceWay(audience('1')).text,
    audienceWay(audience('1', { way: 'browser' })).text,
    audienceWay(audience('1', { way: 'none' })).text,
    followersLine(
      audience('1', {
        followersReadAt: ago(HOUR),
        followersSeen: 940,
        followersComplete: true
      }),
      NOW
    ),
    followersLine(audience('1', { followersReadAt: ago(HOUR), followersSeen: 1940 }), NOW),
    followersLine(audience('1'), NOW),
    likesLine(audience('1', { likesReadAt: ago(HOUR) }), NOW),
    likesLine(audience('1'), NOW)
  ]
  // Words written in the components.
  const written = [
    'People',
    'Who you met, what was said, what you owe',
    'Add a person',
    'Search people',
    'Platform',
    'All platforms',
    'Channel',
    'All channels',
    'Period',
    'Sort',
    'Show',
    'Who',
    'Last',
    'Times',
    'Follows',
    'Note',
    'by you',
    'Owed',
    'Testimonial',
    'Loading the people',
    'Nobody yet',
    'People appear here when they comment, reply, mention you, follow or like — and you can add anyone yourself.',
    'Nobody matches',
    'Clear the filters',
    'Read now',
    'Some channels were not read:',
    'Person',
    'A new person',
    'Open profile',
    'Close',
    'Loading the person',
    'What they did',
    'Nothing read from them yet.',
    'Open the page',
    'Show more',
    'My notes',
    'These are your own notes: the application gives none of them to the AI and posts none of them.',
    'Remove from the list',
    'They will not be added again.',
    'Yes, remove',
    'Removing…',
    'Keep'
  ]

  it('has a Russian line for each, with no English word left in it', () => {
    for (const text of [...built, ...written]) {
      const russian = ru(text)
      expect(russian, text).not.toBe(text)
      // What stays in Latin letters is what the owner or a site wrote (a title, a channel, a day).
      expect(russian.replace(/Moon|Insta Vivaa|Nov|Dec|\d/g, ''), text).not.toMatch(/[A-Za-z]/)
    }
  })

  it('says the sentences as a Russian reader would', () => {
    expect(ru('commented · 2 h ago')).toBe('комментарий · 2 ч назад')
    expect(ru('1,284 people')).toBe('1,284 человека')
    expect(ru('1 person')).toBe('1 человек')
    expect(ru('Showing 150 of 1,284')).toBe('Показано 150 из 1,284')
    expect(ru('Load 50 more')).toBe('Загрузить ещё 50')
    expect(ru('First seen Nov 12 · 4 times · Follows since Nov 20')).toBe('Впервые замечен: Nov 12 · 4 раза · Подписан с Nov 20')
    expect(ru('commented on “Moon in Aries”')).toBe('комментарий к «Moon in Aries»')
    expect(ru('started following Insta Vivaa')).toBe('подписка на Insta Vivaa')
    expect(ru('Followers and likes: read for 3 of 5 channels · last 2 h ago')).toBe('Подписчики и лайки: прочитаны для 3 из 5 каналов · последний раз 2 ч назад')
    expect(ru('followers read 5 min ago, 940 seen (the whole list)')).toBe('подписчики прочитаны 5 минут назад, замечено 940 (весь список)')
    expect(ru('likes read just now')).toBe('лайки прочитаны только что')
  })

  it('leaves a handle, a note and a channel’s own words as they are', () => {
    for (const text of ['@anna.k', 'Maria Lopez', 'met at the fair, wants a chart', 'Insta Vivaa']) expect(ru(text)).toBe(text)
  })
})

describe('one person under several names', () => {
  const known = [
    { platform: 'instagram', label: 'Instagram' },
    { platform: 'facebook', label: 'Facebook' }
  ]
  const ru = (text: string): string => translateText(text, 'ru')
  const dia = person('dia', { handle: 'di_amond_lady', names: [{ id: 'n1', handle: 'Dia Mond', platform: 'facebook', profileUrl: '' }] })

  it('says the other names quietly after the handle, and nothing for a person with one name', () => {
    expect(alsoText(dia)).toBe('also Dia Mond')
    expect(alsoText({ names: [...dia.names, { id: 'n2', handle: '@dia', platform: 'threads', profileUrl: '' }] })).toBe('also Dia Mond, @dia')
    expect(alsoText(person('a'))).toBe('')
  })

  it('lists every platform of the person once, their own first', () => {
    expect(platformsOf(dia, known)).toEqual(['Instagram', 'Facebook'])
    expect(platformsOf({ platform: 'instagram', names: [{ id: 'n', handle: 'x', platform: 'instagram', profileUrl: '' }, { id: 'm', handle: 'y', platform: '', profileUrl: '' }] }, known)).toEqual(['Instagram'])
    expect(platformsOf({ platform: '', names: [] }, known)).toEqual([])
    expect(onSeveralPlatforms(dia)).toBe(true)
    expect(onSeveralPlatforms(person('a'))).toBe(false)
    expect(onSeveralPlatforms({ platform: 'instagram', names: [{ id: 'n', handle: 'x', platform: 'instagram', profileUrl: '' }] })).toBe(false)
  })

  it('asks before joining, naming the person who is kept first, and before separating', () => {
    expect(nameWithPlatform({ handle: 'Joe', platform: '' }, known)).toBe('Joe')
    expect(joinQuestion(dia, { handle: 'Dia Mond', platform: 'facebook' }, known)).toBe('Join di_amond_lady (Instagram) with Dia Mond (Facebook)? They become one person: what both did and your notes are kept together. You can separate them later.')
    expect(separateQuestion({ handle: 'Dia Mond' })).toBe('Separate Dia Mond? What they did under this name goes back to it; your notes stay here.')
  })

  it('says all of it in Russian, leaving the names as they are', () => {
    expect(ru(alsoText(dia))).toBe('также Dia Mond')
    expect(ru(joinQuestion(dia, { handle: 'Dia Mond', platform: 'facebook' }, known))).toBe('Объединить di_amond_lady (Instagram) с Dia Mond (Facebook)? Они станут одним человеком: всё, что делали оба, и ваши заметки будут храниться вместе. Позже их можно разделить.')
    expect(ru(separateQuestion({ handle: 'Dia Mond' }))).toBe('Разделить с Dia Mond? То, что человек делал под этим именем, вернётся к нему; ваши заметки останутся здесь.')
    for (const text of ['Same person as…', 'Save your notes first.', 'Separate', 'Yes, separate', 'Separating…', 'Join', 'Joining…', 'Cancel', 'Nobody found.', 'Other names', 'Open profile', 'Search people', 'Loading…']) {
      expect(ru(text), text).not.toBe(text)
      expect(ru(text), text).not.toMatch(/[A-Za-z]/)
    }
  })
})
