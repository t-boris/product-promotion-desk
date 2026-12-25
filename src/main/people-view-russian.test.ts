// Every English line of the People screen in Russian: the words its rules build (src/renderer/src/pages/people/people-view.ts) and those written in the components.

import { describe, expect, it } from 'vitest'
import { translateText } from '../shared/i18n'
import {
  NO_FILTERS,
  PERIODS,
  SORTS,
  audienceSummary,
  audienceWay,
  chipModel,
  followersLine,
  interactionSentence,
  lastLine,
  likesLine,
  loadMoreLabel,
  peopleCountLine,
  seenLine,
  showingLine,
  whenText
} from '../renderer/src/pages/people/people-view'
import { DAY, HOUR, NOW, ago, audience, counts, meeting, person } from './people-view-fixture'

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
