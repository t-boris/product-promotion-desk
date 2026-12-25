// What the Feed says of the channels it reads, watches in the browser or does not read, and why a list is empty: the rules of
// src/renderer/src/pages/feed/feed-filter.ts, a pure module, tested from here like the rest of them (feed-logic.test.ts).

import { describe, expect, it } from 'vitest'
import {
  NOTHING_FOUND,
  NOTHING_FOUND_BROWSER_ONLY,
  browserWatchedChannels,
  channelOptionLabel,
  emptyKind,
  nothingFoundWords,
  onlyWatchedInBrowser,
  readableChannels,
  readingProblems,
  unreadChannels,
  watchedChannels
} from '../renderer/src/pages/feed/feed-filter'
import { CAPABILITY_LABEL } from '../renderer/src/pages/channels/capability-words'
import { channel, rowOf } from './feed-logic-fixture'

describe('what is read', () => {
  const channels = [
    channel('c1', { target: 'r/alpha', capabilities: { read_inbox: 'verified', read_posts: 'verified', read_comments: 'verified' } }),
    channel('c2', { target: 'r/beta', capabilities: { read_inbox: 'unavailable', read_posts: 'needs_check', read_comments: 'verified' }, detail: 'No inbox here' }),
    channel('c3', { target: '@brand', reads: false, capabilities: { read_inbox: 'unavailable', read_posts: 'unavailable' } })
  ]

  it('gives the channels a check is for: the ones the app reads, the chosen one alone', () => {
    expect(readableChannels(channels, null).map((c) => c.id)).toEqual(['c1', 'c2'])
    expect(readableChannels(channels, 'c2').map((c) => c.id)).toEqual(['c2'])
    expect(readableChannels(channels, 'c3')).toEqual([])
    expect(readableChannels([], null)).toEqual([])
  })

  it('names the channels the app does not read, beside others it reads, or the chosen one', () => {
    expect(unreadChannels(channels, null).map((c) => c.id)).toEqual(['c3'])
    expect(unreadChannels(channels, 'c3').map((c) => c.id)).toEqual(['c3'])
    expect(unreadChannels(channels, 'c1')).toEqual([])
    // With every channel unread and none chosen the empty state says it, so none is named.
    const none = [channel('u1', { reads: false }), channel('u2', { reads: false })]
    expect(unreadChannels(none, null)).toEqual([])
    expect(unreadChannels(none, 'u1').map((c) => c.id)).toEqual(['u1'])
    // A chosen channel is always named, even when it is the only one the product has.
    expect(unreadChannels([channel('only', { reads: false })], 'only').map((c) => c.id)).toEqual(['only'])
    expect(unreadChannels([channel('only', { reads: false })], null)).toEqual([])
    expect(unreadChannels([], null)).toEqual([])
  })

  describe('a channel the AI watches in the browser (DEC-042)', () => {
    const ig = channel('ig', { target: '@brand', reads: false, watchedInBrowser: true, capabilities: { read_inbox: 'unavailable', read_posts: 'unavailable' } })
    const mixed = [...channels, ig]

    it('is checked, but is not one whose older discussions are read: a connector does that', () => {
      expect(watchedChannels(mixed, null).map((c) => c.id)).toEqual(['c1', 'c2', 'ig'])
      expect(watchedChannels(mixed, 'ig').map((c) => c.id)).toEqual(['ig'])
      expect(watchedChannels(mixed, 'c3')).toEqual([])
      expect(watchedChannels(mixed, 'c1').map((c) => c.id)).toEqual(['c1'])
      expect(readableChannels(mixed, null).map((c) => c.id)).toEqual(['c1', 'c2'])
      expect(readableChannels(mixed, 'ig')).toEqual([])
      expect(watchedChannels([], null)).toEqual([])
    })

    it('is named as watched in the browser, the chosen one alone when one is chosen', () => {
      expect(browserWatchedChannels(mixed, null).map((c) => c.id)).toEqual(['ig'])
      expect(browserWatchedChannels(mixed, 'ig').map((c) => c.id)).toEqual(['ig'])
      expect(browserWatchedChannels(mixed, 'c1')).toEqual([])
      expect(browserWatchedChannels(mixed, 'c3')).toEqual([])
      // A connector reads it: the flag does not make it a browser channel.
      expect(browserWatchedChannels([channel('x', { reads: true, watchedInBrowser: true })], null)).toEqual([])
    })

    it('is not "not read": the channels the app leaves alone are the ones that are neither', () => {
      expect(unreadChannels(mixed, null).map((c) => c.id)).toEqual(['c3'])
      expect(unreadChannels(mixed, 'ig')).toEqual([])
      expect(unreadChannels(mixed, 'c3').map((c) => c.id)).toEqual(['c3'])
      // Only browser channels and one unread: the unread one is named. Every channel unread: none is, as before.
      expect(unreadChannels([ig, channel('u', { reads: false })], null).map((c) => c.id)).toEqual(['u'])
      expect(unreadChannels([ig], null)).toEqual([])
      expect(unreadChannels([channel('u1', { reads: false }), channel('u2', { reads: false })], null)).toEqual([])
    })

    it('says in the channel pop-up how the app looks at the channel', () => {
      expect(channelOptionLabel(channel('c1'))).toBe('r/c1')
      expect(channelOptionLabel(channel('c3', { target: '@brand', reads: false }))).toBe('@brand (not read)')
      expect(channelOptionLabel(ig)).toBe('@brand (in the browser)')
      expect(channelOptionLabel(channel('x', { target: 'r/x', reads: true, watchedInBrowser: true }))).toBe('r/x')
    })

    it('knows the product is watched in the browser only when no connector reads any channel of it', () => {
      expect(onlyWatchedInBrowser([ig])).toBe(true)
      expect(onlyWatchedInBrowser([ig, channel('u', { reads: false })])).toBe(true)
      expect(onlyWatchedInBrowser(mixed)).toBe(false)
      expect(onlyWatchedInBrowser([channel('u', { reads: false })])).toBe(false)
      expect(onlyWatchedInBrowser([])).toBe(false)
      expect(NOTHING_FOUND_BROWSER_ONLY).toMatch(/Noted/)
      expect(NOTHING_FOUND_BROWSER_ONLY).toMatch(/Check now/)
    })

    it('says an empty To decide list stays empty only when nothing is replied to anywhere', () => {
      expect(nothingFoundWords([ig])).toBe(NOTHING_FOUND_BROWSER_ONLY)
      expect(nothingFoundWords(mixed)).toBe(NOTHING_FOUND)
      expect(nothingFoundWords(channels)).toBe(NOTHING_FOUND)
      expect(NOTHING_FOUND).toMatch(/replies to you and mentions/)
      expect(NOTHING_FOUND).not.toMatch(/in the browser/)
    })

    it('leaves the abilities of a channel without a connector out of the reading problems', () => {
      expect(readingProblems(mixed, { source: 'reply_to_me', channelId: 'ig' })).toEqual([])
      expect(readingProblems(mixed, { source: 'all', channelId: null }).map((p) => p.channelId)).toEqual(['c2'])
    })
  })

  it('says why a source is empty: the ability it depends on, in the channel\'s own words', () => {
    const problems = readingProblems(channels, { source: 'reply_to_me', channelId: null })
    expect(problems).toEqual([
      { channelId: 'c2', target: 'r/beta', key: 'read_inbox', ability: CAPABILITY_LABEL.read_inbox, status: 'Unavailable', detail: 'No inbox here' }
    ])
    expect(readingProblems(channels, { source: 'mention', channelId: null })).toHaveLength(1)
  })

  it('reads each source against its own abilities, and "All" against all three', () => {
    const c = [channel('c1', { capabilities: { read_posts: 'unavailable', read_comments: 'needs_user', read_inbox: 'restricted' } })]
    const keys = (source: Parameters<typeof readingProblems>[1]['source']): string[] => readingProblems(c, { source, channelId: null }).map((p) => p.key)
    expect(keys('new_post')).toEqual(['read_posts'])
    expect(keys('comment')).toEqual(['read_comments'])
    expect(keys('reply_to_me')).toEqual(['read_inbox'])
    expect(keys('mention')).toEqual(['read_inbox'])
    expect(keys('all')).toEqual(['read_posts', 'read_comments', 'read_inbox'])
    expect(readingProblems(c, { source: 'comment', channelId: null })[0].status).toBe('Needs you')
    expect(readingProblems(c, { source: 'mention', channelId: null })[0].status).toBe('Restricted')
  })

  it('is no problem when the ability only needs checking, is verified, or was never recorded; nor for a channel of another scope or one the app does not read', () => {
    const c = [channel('c1', { capabilities: { read_posts: 'needs_check', read_comments: 'verified' } }), channel('c2', { capabilities: {} })]
    expect(readingProblems(c, { source: 'all', channelId: null })).toEqual([])
    expect(readingProblems(channels, { source: 'new_post', channelId: 'c1' })).toEqual([])
    // c3 is unread: its abilities are not the Feed's to report, it is named as unread.
    expect(readingProblems(channels, { source: 'new_post', channelId: null })).toEqual([])
    expect(readingProblems(channels, { source: 'reply_to_me', channelId: 'c1' })).toEqual([])
    expect(readingProblems(channels, { source: 'reply_to_me', channelId: 'c2' })).toHaveLength(1)
    expect(readingProblems([], { source: 'all', channelId: null })).toEqual([])
  })
})

describe('emptyKind', () => {
  const read = [
    { reads: true, watchedInBrowser: false },
    { reads: false, watchedInBrowser: false }
  ]
  const some = [rowOf({ id: 'a' })]

  it('says why nothing is listed', () => {
    expect(emptyKind([], [], [])).toBe('no_channels')
    expect(
      emptyKind(
        [
          { reads: false, watchedInBrowser: false },
          { reads: false, watchedInBrowser: false }
        ],
        [],
        []
      )
    ).toBe('nothing_read')
    expect(emptyKind(read, [], [])).toBe('nothing_found')
    expect(emptyKind(read, some, [])).toBe('no_match')
    expect(emptyKind(read, some, some)).toBeNull()
  })

  it('is not "nothing read" for a product whose channels are watched in the browser (DEC-042)', () => {
    const browser = { reads: false, watchedInBrowser: true }
    expect(emptyKind([browser], [], [])).toBe('nothing_found')
    expect(emptyKind([browser, { reads: false, watchedInBrowser: false }], [], [])).toBe('nothing_found')
    expect(emptyKind([browser], some, [])).toBe('no_match')
    expect(emptyKind([browser], some, some)).toBeNull()
  })

  it('names the lack of a channel before anything else', () => {
    expect(emptyKind([], some, some)).toBe('no_channels')
    expect(emptyKind([], some, [])).toBe('no_channels')
  })
})
